import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const dir = path.join(os.tmpdir(), `abys-sales-report-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
delete process.env.ABYS_CONN_ERP12;

const state = vi.hoisted(() => ({
  session: null as null | { role: string; orgId: string; userId: string; displayName: string },
  erp: [] as Record<string, unknown>[],
  queries: [] as string[],
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "x" }) }) }));
vi.mock("@/lib/auth/core", async (orig) => ({ ...(await orig<object>()), getSession: async () => state.session }));
vi.mock("@/lib/connectors/sql-adapter", async (orig) => ({
  ...(await orig<object>()),
  readSqlRows: async (_source: unknown, query: string) => { state.queries.push(query); return state.erp; },
}));

// Kaynak kimliği ayrı dosyada sınanır (erp12-source-guard.test.ts); burada geçirilir ya da reddedilir.
const guard = vi.hoisted(() => ({ blocked: false }));
vi.mock("@/lib/connectors/erp12-source-guard", () => ({ assertSameErp12Source: async () => { if (guard.blocked) throw new Error("engellendi"); } }));

const { migrate, getDb } = await import("../src/lib/db/client");
const { createConnectorConfig, upsertCanonicalRecords } = await import("../src/lib/db/repos/connectors");
const { ERP12_TEMPLATES } = await import("../src/lib/connectors/templates/erp12-sqlserver");
const { readOnlyQueryViolation } = await import("../src/lib/connectors/sql-target-policy");
const { erp12RangeTotalsQuery } = await import("../src/lib/connectors/erp12-direct");
const { buildSalesReport, compareLive, periodStart } = await import("../src/lib/reports/sales-report");
const { GET } = await import("../src/app/api/sales-report/route");

const ORG = "org-report";
type Rec = Parameters<typeof upsertCanonicalRecords>[2][number];
const rec = (entity: Rec["entity"], externalId: string, fields: Rec["fields"]): Rec => ({ entity, externalId, sourceUpdatedAt: null, fields });
const get = (q: string) => GET(new NextRequest(`http://localhost/api/sales-report?${q}`));
const as = (role: string, orgId = ORG) => (state.session = { role, orgId, userId: "u", displayName: "Test" });
const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;

beforeAll(async () => {
  await migrate();
  for (const id of [ORG, "org-bos"]) await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'retail')", [id]);
  const ids: Record<string, string> = {};
  for (const tpl of ERP12_TEMPLATES) ids[tpl.key] = await createConnectorConfig({ orgId: ORG, connectorId: "sqlserver", name: tpl.name, config: tpl.config, createdBy: "t" });
  await upsertCanonicalRecords(ORG, ids.products, [rec("product", "1", { name: "=Kahve", category: "İçecek", unit_cost: 60 }), rec("product", "2", { name: "Hizmet", unit_cost: null })]);
  const lines: Rec[] = [];
  // 1–20 Kasım: her gün ürün 1'den net 200 (2 adet × maliyet 60). Ürün 2 yalnızca 15'inde, maliyeti yok.
  for (let d = 1; d <= 20; d++) lines.push(rec("order_line", `1-${d}`, { productId: "1", order_date: `${day(d)}T00:00:00.000Z`, quantity: 2, line_amount: 200, unit_cost: 60 }));
  lines.push(rec("order_line", "2-15", { productId: "2", order_date: `${day(15)}T00:00:00.000Z`, quantity: 1, line_amount: 100, unit_cost: null }));
  await upsertCanonicalRecords(ORG, ids.sales, lines);
  // Günlük ERP özeti: 11–20 arasında brüt/iade ayrımlı, öncesinde (eski sürüm) ayrımsız.
  await upsertCanonicalRecords(ORG, ids.summary, Array.from({ length: 20 }, (_, i) => i + 1).map((d) => {
    const net = d === 15 ? 300 : 200;
    return rec("measurement", `g${d}`, { metric: "Günlük net satış", observed_at: `${day(d)}T00:00:00.000Z`, value: net, net_sales: net, transactions: 4, ...(d > 10 ? { gross_sales: net + 50, returns_total: 50 } : {}) });
  }));
});
afterAll(async () => {
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});

describe("Satış raporu", () => {
  it("oturum, yetki ve tarih aralığı denetlenir", async () => {
    state.session = null;
    expect((await get(`from=${day(11)}&to=${day(20)}`)).status).toBe(401);
    as("yetkisiz-rol");
    expect((await get(`from=${day(11)}&to=${day(20)}`)).status).toBe(403);
    as("owner");
    for (const q of ["", `from=${day(20)}&to=${day(11)}`, "from=2026-02-31&to=2026-03-01", "from=2024-01-01&to=2026-11-01", `from=${day(1)}&to=${day(2)}&group=yil`]) expect((await get(q)).status).toBe(400);
  });

  it("brüt − iade = net; brüt kâr yalnızca maliyeti bilinen satıştan; net kâr hesaplanmaz", async () => {
    as("owner");
    const { report } = await (await get(`from=${day(11)}&to=${day(20)}`)).json();
    expect(report.total).toMatchObject({ gross: 2600, returns: 500, net: 2100, costedNet: 2000, cost: 1200, grossProfit: 800, marginPct: 40, receipts: 40 });
    expect(report.total.gross - report.total.returns).toBe(report.total.net);
    expect(report.costCoveragePct).toBe(95.2);
    expect(report.netProfit).toBeNull();
    expect(report.previous).toMatchObject({ from: day(1), to: day(10), net: 2000, netChangePct: 5, profitChangePct: 0 });
    expect(report.reconciliation.mismatches).toEqual([]);
    expect(report.products.find((p: { key: string }) => p.key === "2")).toMatchObject({ net: 100, grossProfit: null, marginPct: null });
    expect(report.categories.map((c: { name: string | null }) => c.name)).toEqual(["İçecek", null]);
  });

  it("ayrımı olmayan günlerde brüt ve iade 0 değil, bilinmiyor", async () => {
    as("owner");
    const { report } = await (await get(`from=${day(9)}&to=${day(12)}`)).json();
    expect(report).toMatchObject({ daysWithoutReturnsSplit: 2, total: { gross: null, returns: null, net: 800 } });
    expect(report.rows.map((r: { gross: number | null }) => r.gross)).toEqual([null, null, 250, 250]);
  });

  it("günlük, haftalık ve aylık toplamlar aynı; önceki dönem eksikse kıyas verilmez", async () => {
    as("owner");
    const totals = [];
    for (const group of ["day", "week", "month"]) {
      const { report } = await (await get(`from=${day(1)}&to=${day(30)}&group=${group}`)).json();
      totals.push(report.rows.reduce((s: number, r: { net: number }) => s + r.net, 0));
      expect(report).toMatchObject({ previous: null, daysWithoutSales: 10 });
    }
    expect(totals).toEqual([4100, 4100, 4100]);
    expect([periodStart("2026-11-01", "week"), periodStart("2026-11-02", "week")]).toEqual(["2026-10-26", "2026-11-02"]);
  });

  it("Excel gerçek sayılar içerir, ürün adı formül olmaz, denetim kaydı düşer", async () => {
    as("owner");
    const res = await get(`from=${day(11)}&to=${day(20)}&format=xlsx`);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    const book = XLSX.read(await res.arrayBuffer(), { type: "array" });
    expect(book.SheetNames).toHaveLength(4);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[1]], { header: 1 });
    expect(rows).toHaveLength(11);
    expect(rows[1].slice(0, 5)).toEqual([day(11), day(11), 250, 50, 200]);
    const product = Object.values(book.Sheets[book.SheetNames[3]]).find((c) => (c as { v?: unknown }).v === "=Kahve") as { t: string; f?: string };
    expect(product).toMatchObject({ t: "s" });
    expect(product.f).toBeUndefined();
    const audit = await getDb().query<{ n: number }>("SELECT count(*)::int n FROM audit_events WHERE org_id = $1 AND type = 'sales_report_exported'", [ORG]);
    expect(audit.rows[0].n).toBe(1);
  });

  it("canlı karşılaştırma ERP'yi yalnızca okur, farkı gün gün gösterir ve dakikada bir çalışır", async () => {
    as("owner");
    state.erp = Array.from({ length: 10 }, (_, i) => ({ day: `202611${11 + i}`, net: i === 4 ? 340 : 200, gross: 250, returns_total: 50, without_product: 0, receipts: 4, cancelled: 1 }));
    const live = await (await get(`from=${day(11)}&to=${day(20)}&live=1`)).json();
    expect(live.comparison).toMatchObject({ days: 10, matched: 9, erpTotal: 2140, abysTotal: 2100, mismatches: [{ date: day(15), erp: 340, abys: 300 }] });
    expect(live.erp).toMatchObject({ receipts: 40, cancelledReceipts: 10 });
    expect(state.queries).toHaveLength(1);
    expect((await get(`from=${day(11)}&to=${day(20)}&live=1`)).status).toBe(429);
    expect(readOnlyQueryViolation("mssql", erp12RangeTotalsQuery(day(1), day(2)))).toBeNull();
    expect(() => erp12RangeTotalsQuery("2026-01-01'; DROP TABLE x", day(2))).toThrow();
  });

  it("kaynak güvenilir değilse canlı karşılaştırma ERP satışını hiç okumaz ve başka işletmenin rakamını göstermez", async () => {
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ["Date"] });
    guard.blocked = true;
    state.queries.length = 0;
    try {
      as("owner");
      const live = await (await get(`from=${day(11)}&to=${day(20)}&live=1`)).json();
      expect([live.comparison ?? null, live.erp ?? null, state.queries.length]).toEqual([null, null, 0]);
    } finally {
      guard.blocked = false;
      vi.useRealTimers();
    }
  });

  it("ERP'de hiç olmayan gün de fark sayılır", () => {
    const daily = [{ date: day(1), revenue: 10, units: 1, costedRevenue: 0, cost: 0 }];
    expect(compareLive(daily, [{ day: day(2), net: 5 }], day(1), day(3))).toMatchObject({ days: 2, matched: 0 });
  });

  it("bitmemiş gün önceki dönemle kıyaslanmaz; sahte düşüş görünmez", () => {
    const daily = Array.from({ length: 20 }, (_, i) => ({ date: day(i + 1), revenue: i === 19 ? 10 : 100, units: 1, costedRevenue: 0, cost: 0 }));
    const report = buildSalesReport({ from: day(11), to: day(20), group: "day", daily, source: new Map(), items: [], firstDay: day(1), today: day(20) });
    expect(report.total.net).toBe(910);
    expect(report.previous).toMatchObject({ from: day(2), to: day(10), net: 900, netChangePct: 0, openDayExcluded: true });
    expect(buildSalesReport({ from: day(20), to: day(20), group: "day", daily, source: new Map(), items: [], firstDay: day(1), today: day(20) }).previous).toBeNull();
  });

  it("satışı olmayan ve başka kurum rapor görmez", async () => {
    as("owner", "org-bos");
    expect(await (await get(`from=${day(11)}&to=${day(20)}`)).json()).toMatchObject({ available: null, report: null });
    expect(buildSalesReport({ from: day(1), to: day(2), group: "day", daily: [], source: new Map(), items: [], firstDay: day(1), today: day(30) })).toMatchObject({ total: { net: 0, gross: null, grossProfit: null, marginPct: null }, costCoveragePct: null });
  });
});
