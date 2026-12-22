import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-pulse-${process.pid}-${randomUUID()}`);
process.env.AI_POLICY = "DEMO_DETERMINISTIC";

const state = vi.hoisted(() => ({ session: null as null | { role: string; orgId: string; userId: string; displayName: string; sectorId: string } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "x" }) }) }));
vi.mock("@/lib/auth/core", async (orig) => ({ ...(await orig<object>()), getSession: async () => state.session }));

const { migrate, getDb } = await import("../src/lib/db/client");
const { createConnectorConfig, upsertCanonicalRecords } = await import("../src/lib/db/repos/connectors");
const { ERP12_TEMPLATES } = await import("../src/lib/connectors/templates/erp12-sqlserver");
const { loadCostPressureInputs } = await import("../src/lib/db/repos/cost-pressure");
const { analyzeCostPressure } = await import("../src/lib/intelligence/cost-pressure");
const { resolveSalesSource } = await import("../src/lib/db/repos/sales-facts");
const { answerBusinessQuestion } = await import("../src/lib/ai/ask-business");
const { addDays, businessDay } = await import("../src/lib/intelligence/business-pulse");
const { buildPriorityQueue } = await import("../src/lib/db/repos/priorities");
const { GET, POST, PATCH } = await import("../src/app/api/business-pulse/route");
const ask = await import("../src/app/api/ask/route");

const ORG = "org-pulse-a";
const OTHER = "org-pulse-b";
const TODAY = businessDay(new Date());
const at = (daysAgo: number) => `${addDays(TODAY, -daysAgo)}T00:00:00.000Z`;
const ids: Record<string, string> = {};
const as = (orgId: string, role = "owner") => (state.session = { role, orgId, userId: "u", displayName: "Test", sectorId: "retail" });
const send = (method: string, body: unknown) => new NextRequest("http://localhost/api/business-pulse", { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const question = async (q: string) => (await ask.POST(new NextRequest("http://localhost/api/ask", { method: "POST", body: JSON.stringify({ question: q }), headers: { "content-type": "application/json" } }))).json();
type Rec = Parameters<typeof upsertCanonicalRecords>[2][number];
const rec = (entity: Rec["entity"], externalId: string, fields: Rec["fields"]): Rec => ({ entity, externalId, sourceUpdatedAt: null, fields });

describe("ERP12 kurulum biçimi: ürün, stok ve satış AYRI bağlantılarda", () => {
  beforeAll(async () => {
    await migrate();
    for (const id of [ORG, OTHER]) await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'retail')", [id]);
    for (const tpl of ERP12_TEMPLATES) ids[tpl.key] = await createConnectorConfig({ orgId: ORG, connectorId: "sqlserver", name: tpl.name, config: tpl.config, createdBy: "t" });
    await upsertCanonicalRecords(ORG, ids.products, [
      rec("product", "1", { name: "ÇİKOLATA Bitter 80g", category: "Kakao", unit_cost: 13 }),
      rec("product", "2", { name: "Kahve 250g", category: "İçecek", unit_cost: 60 }),
      rec("product", "3", { name: "Süt 1L", category: "Süt", unit_cost: 20 }),
      rec("product", "4", { name: "Eski Takvim", category: "Kırtasiye", unit_cost: 50 }),
    ]);
    await upsertCanonicalRecords(ORG, ids.inventory, [["1", 900], ["2", 800], ["3", 10], ["4", 40]].map(([id, q]) => rec("inventory", String(id), { productId: String(id), quantity: Number(q) })));
    const lines: Rec[] = [];
    for (let d = 0; d <= 120; d++) {
      const day = at(d);
      lines.push(rec("order_line", `1-${d}`, { productId: "1", order_date: day, quantity: 10, line_amount: 100, unit_cost: 12 }));
      lines.push(rec("order_line", `2-${d}`, { productId: "2", order_date: day, quantity: 2, line_amount: 200, unit_cost: 50 }));
      lines.push(rec("order_line", `3-${d}`, { productId: "3", order_date: day, quantity: 5, line_amount: 150, unit_cost: 20 }));
    }
    await upsertCanonicalRecords(ORG, ids.sales, lines);
    await upsertCanonicalRecords(ORG, ids.summary, Array.from({ length: 40 }, (_, d) => rec("measurement", `g${d}`, { metric: "Günlük net satış", observed_at: at(d), value: 450, net_sales: d === 5 ? 500 : 450 })));
    // Başka bir kaynak aynı numaraları kullanıyor: karışmamalı.
    const foreign = await createConnectorConfig({ orgId: ORG, connectorId: "file-import", name: "Eski liste", config: { kind: "file", entity: "product", idField: "id", fieldMap: {} }, createdBy: "t" });
    await upsertCanonicalRecords(ORG, foreign, [rec("product", "1", { name: "YANLIŞ ÜRÜN", unit_cost: 1 })]);
  });

  it("satışı aynı sunucunun ürün ve stok bağlantısıyla eşler", async () => {
    expect(await resolveSalesSource(ORG, ids.sales)).toMatchObject({ productConfigId: ids.products, inventoryConfigId: ids.inventory });
    expect(await resolveSalesSource(OTHER, ids.sales)).toBeNull();
  });

  it("Maliyet Baskısı ERP12'de boş kalmaz", async () => {
    const input = (await loadCostPressureInputs(ORG, ids.sales, 60))!;
    const r = analyzeCostPressure(input.products, input.stock, input.sales, { asOf: input.latestSaleAt!, windowDays: 60 });
    expect(r.productsAnalyzed).toBe(3);
    expect(r.topImpacts.find((x) => x.productId === "2")).toMatchObject({ name: "Kahve 250g", avgPrice: 100, costAtSale: 50, replacementCost: 60, stockQty: 800, monthlyGrossProfitChange: -600 });
  });

  it("özet gerçek satışlardan; başka kurum göremez, yetkisiz okuyamaz", async () => {
    as(ORG);
    const body = await (await GET(new NextRequest("http://localhost/api/business-pulse"))).json();
    expect(body.pulse).toMatchObject({ asOf: addDays(TODAY, -1), day: { revenue: 450, profit: 130 }, month: { revenue: 13_500 }, costCoveragePct: 100, today: { revenue: 450 } });
    expect(body.reconciliation).toEqual({ days: 30, matched: 29, mismatches: [{ date: addDays(TODAY, -5), source: 500, lines: 450 }] });
    expect(body.sync).toEqual({ lastSuccessAt: null, error: null });
    expect(body.pulse.daily).toHaveLength(30);
    expect(body.pulse.categories[0]).toEqual({ name: "İçecek", revenue: 6000, sharePct: 44.4, profit: 3000, marginPct: 50, revenueChangePct: 0 });
    expect(body.pulse.findings.below_cost[0]).toMatchObject({ name: "ÇİKOLATA Bitter 80g", impact: 600, suggestedPrice: 13 });
    expect(body.pulse.findings.margin_squeeze[0]).toMatchObject({ productId: "2", suggestedPrice: 120 });
    expect(body.pulse.findings.stockout[0]).toMatchObject({ productId: "3", coverDays: 2, impact: 600 });
    expect(body.pulse.findings.dead_stock[0]).toMatchObject({ productId: "4", impact: 2000 });
    as(OTHER);
    expect(await (await GET(new NextRequest("http://localhost/api/business-pulse"))).json()).toMatchObject({ source: null, pulse: null, followups: [] });
    as(ORG, "yok");
    expect((await GET(new NextRequest("http://localhost/api/business-pulse"))).status).toBe(403);
    state.session = null;
    expect((await GET(new NextRequest("http://localhost/api/business-pulse"))).status).toBe(401);
  });

  it("ABYS sorusu yapay zekâsız, doğru sayıyla yanıtlanır", async () => {
    as(ORG);
    const top = await question("Son 30 gün en çok satan 2 ürün hangisi?");
    expect(top).toMatchObject({ evidenceAvailable: true, synthesis: "records" });
    expect(top.statements[0].text).toBe("1. ÇİKOLATA Bitter 80g: 300 adet, 3.000 TL, kâr -600 TL");
    expect(top.statements).toHaveLength(2);
    expect((await question("dün cirom ne kadar")).answer).toContain("450 TL");
    expect((await question("hangi ürünlerin stoğu bitiyor")).answer).toContain("1 ürünün stoğu 7 günden az");
    expect((await question("çikolatanın stoğu kaç")).statements[0].text).toContain("900 adet, yaklaşık 90 gün");
    expect((await question("son 30 gün kahve cirosu")).answer).toContain("Kahve 250g");
    expect((await question("son 30 gün bisküvi cirosu")).statements[0].text).toContain("eşleşmedi");
    expect((await question("zürafa stoğu kaç")).answer).toContain("bulamadım");
    expect((await question("Hangi ürünlerde para kaybediyorum?")).answer).toContain("1 ürün maliyetinin altında");
    expect((await answerBusinessQuestion(ORG, "which products are losing money", "en"))!.answer).toContain("sell below cost");
    expect(await answerBusinessQuestion(OTHER, "dün cirom ne kadar", "tr")).toBeNull();
  });

  it("Öncelikler aynı bulguları gösterir; satışsız kurumda değişmez", async () => {
    const q = await buildPriorityQueue({ orgId: ORG, userId: "u", role: "owner" });
    expect(q.counts.business_finding).toBe(3);
    expect(q.items[0]).toMatchObject({ kind: "business_finding", href: "/dashboard/profit", refId: "below_cost:1" });
    expect((await buildPriorityQueue({ orgId: OTHER, userId: "u", role: "owner" })).total).toBe(0);
  });

  it("takip: başlangıç sunucudan, tekrar açılmaz, sonuç satıştan ölçülür", async () => {
    as(ORG, "analyst");
    expect((await POST(send("POST", { kind: "below_cost", productId: "1" }))).status).toBe(403);
    as(ORG);
    expect((await POST(send("POST", { kind: "below_cost", productId: "2" }))).status).toBe(409);
    expect((await POST(send("POST", { kind: "uydurma", productId: "1" }))).status).toBe(400);
    expect((await POST(send("POST", { kind: "below_cost", productId: "1", baseline: { impact: 9e9 } }))).status).toBe(201);
    expect((await POST(send("POST", { kind: "below_cost", productId: "1" }))).status).toBe(200);
    const read = async () => (await (await GET(new NextRequest("http://localhost/api/business-pulse"))).json()).followups;
    let [f] = await read();
    expect(f).toMatchObject({ baseline: { impact: 600, dailyProfit: -20 }, measurement: { state: "waiting" } });
    // 11 gün önce başlatılmış gibi: fiyat 10 → 15 oldu.
    await getDb().query("UPDATE insight_followups SET created_at = $2 WHERE org_id = $1", [ORG, `${addDays(TODAY, -11)}T09:00:00Z`]);
    await upsertCanonicalRecords(ORG, ids.sales, Array.from({ length: 10 }, (_, i) => rec("order_line", `1-${i + 1}`, { productId: "1", order_date: at(i + 1), quantity: 10, line_amount: 150, unit_cost: 12 })));
    [f] = await read();
    // 10 günde kâr 300; başlangıç hızıyla -200 olurdu.
    expect(f.measurement).toMatchObject({ state: "measured", days: 10, gain: 500, priceNow: 15 });
    as(OTHER);
    expect((await PATCH(send("PATCH", { id: f.id }))).status).toBe(404);
    as(ORG);
    expect((await PATCH(send("PATCH", { id: f.id }))).status).toBe(200);
    expect((await read())[0].closedAt).not.toBeNull();
  });
});
