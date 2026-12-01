import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * GERÇEK VERİ → KONNEKTÖR → KANONİK KAYIT → SEKTÖR ARACI → KARAR VAKASI →
 * KARAR → AKSİYON → YENİ VERİ → VERİYLE ÖLÇÜLEN SONUÇ (uçtan uca, sentetik veri,
 * ağ çağrısı yok). Kanonik veri dosya konnektörüyle gerçek içe aktarma
 * hattından geçer; doğrudan tabloya yazılmaz.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-connected-outcome-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

const nextHeaders = (await import("next/headers")) as unknown as { __setTestCookie: (n: string, v: string | undefined) => void };
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const connectorsRoute = await import("../src/app/api/connectors/route");
const importRoute = await import("../src/app/api/connectors/[id]/import/route");
const runRoute = await import("../src/app/api/sector-intel/tools/[toolId]/run/route");
const caseRoute = await import("../src/app/api/sector-intel/runs/[id]/case/route");
const outcomeRoute = await import("../src/app/api/sector-intel/runs/[id]/outcome/route");
const decisionsRoute = await import("../src/app/api/decisions/route");
const { compareOutcome } = await import("../src/lib/sector-intel/outcome");
const { GET: commandCenterGET } = await import("../src/app/api/command-center/route");
const catalogRoute = await import("../src/app/api/sector-intel/route");
const { getTool, SOLUTION_TOOLS } = await import("../src/lib/sector-intel/tools");

const ORG_A = "org-co-a";
const ORG_B = "org-co-b";
const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

const json = (body: unknown) =>
  new NextRequest("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });
const upload = (csv: string, name: string) => {
  const form = new FormData();
  form.append("file", new File([csv], name, { type: "text/csv" }));
  return new Request("http://localhost/api/connectors/x/import", { method: "POST", body: form });
};

async function createFileConnector(name: string, entity: string, idField: string, fieldMap: Record<string, string>) {
  const res = await connectorsRoute.POST(json({ connectorId: "file-import", name, config: { kind: "file", entity, idField, fieldMap } }));
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return (JSON.parse(text) as { id: string }).id;
}

async function importCsv(configId: string, csv: string, name: string) {
  const res = await importRoute.POST(upload(csv, name), p({ id: configId }));
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return JSON.parse(text) as { writtenCount: number; quarantinedCount: number };
}

const CUSTOMERS = "id,name\nC1,Anadolu Gıda\nC2,Ege Market\nC3,Marmara Toptan";
const invoicesCsv = () =>
  [
    "no,customer_id,amount,due_date,currency,status",
    `INV-1,C1,100000,${day(-100)},TRY,open`,
    `INV-2,C1,50000,${day(20)},TRY,open`,
    `INV-3,C2,40000,${day(-10)},TRY,open`,
    `INV-4,C2,25000,${day(-40)},TRY,paid`,
    `INV-5,C3,10000,${day(-30)},USD,open`,
    `INV-6,C3,99000,${day(-60)},TRY,cancelled`,
  ].join("\n");
const PAYMENTS_BASE = ["id,invoice_id,amount,status", "P1,INV-3,10000,completed", "P2,,5000,completed", "P3,INV-1,100000,failed"];

describe("Bağlı veri → sektör aracı → karar → aksiyon → veriyle ölçülen sonuç", () => {
  let adminA: string;
  let ceoA: string;
  let adminB: string;
  let ceoB: string;
  let paymentConfig: string;
  let baselineRunId: string;
  let caseId: string;

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [[ORG_A, "Bağlı A"], [ORG_B, "Bağlı B"]]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [id, name]);
    }
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [["co-admin-a", ORG_A, "data_admin"], ["co-ceo-a", ORG_A, "ceo"], ["co-admin-b", ORG_B, "data_admin"], ["co-ceo-b", ORG_B, "ceo"]] as const) {
      await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, org, `${id}@co.test`, id, role, pw]);
    }
    adminA = await createSession("co-admin-a", ORG_A);
    ceoA = await createSession("co-ceo-a", ORG_A);
    adminB = await createSession("co-admin-b", ORG_B);
    ceoB = await createSession("co-ceo-b", ORG_B);
  });

  it("her aracın sonuç metriği örnek veride hesaplanır (ölçülebilirlik sözleşmesi)", () => {
    for (const tool of SOLUTION_TOOLS) {
      const r = tool.run(tool.sampleRows(), { asOf: "2026-12-01" });
      const m = r.metrics.find((x) => x.key === tool.outcomeMetric.key);
      expect(typeof m?.value, `${tool.id} → ${tool.outcomeMetric.key}`).toBe("number");
    }
  });

  it("konnektör verisi yokken bağlı veri analizi dürüstçe reddedilir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const none = await runRoute.POST(json({ source: "connected" }), p({ toolId: "receivables_risk" }));
    expect(none.status).toBe(422);
    expect(((await none.json()) as { code: string }).code).toBe("connected_no_data");
    // Tüm araçlar bağlı veriyi destekler; desteklenmeyen araç kimliği 404 verir.
    const unknown = await runRoute.POST(json({ source: "connected" }), p({ toolId: "yok_boyle_arac" }));
    expect(unknown.status).toBe(404);
  });

  it("dosya konnektörleriyle müşteri, fatura ve tahsilat kanonik kayda yazılır (kurum B ayrı)", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const cust = await createFileConnector("Müşteriler", "customer", "id", { name: "name" });
    const inv = await createFileConnector("Faturalar", "invoice", "no", { customerId: "customer_id", invoice_number: "no", amount: "amount", due_date: "due_date", currency: "currency", status: "status" });
    paymentConfig = await createFileConnector("Tahsilatlar", "payment", "id", { invoiceId: "invoice_id", amount: "amount", status: "status" });
    expect((await importCsv(cust, CUSTOMERS, "musteri.csv")).writtenCount).toBe(3);
    expect((await importCsv(inv, invoicesCsv(), "fatura.csv")).writtenCount).toBe(6);
    expect((await importCsv(paymentConfig, PAYMENTS_BASE.join("\n"), "tahsilat.csv")).writtenCount).toBe(3);

    // Kurum B: kendi büyük gecikmiş faturası — A'nın analizine asla girmemeli.
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminB);
    const invB = await createFileConnector("B faturalar", "invoice", "no", { customerId: "customer_id", amount: "amount", due_date: "due_date", currency: "currency" });
    await importCsv(invB, `no,customer_id,amount,due_date,currency\nB-1,BX,9000000,${day(-200)},TRY`, "b.csv");
  });

  it("alacak riski bağlı veriden çalışır: iptal/döviz dışlanır, ödenmiş fatura kapanır, tenant izole", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await runRoute.POST(json({ source: "connected", naceCode: "46", problemId: "46-ar" }), p({ toolId: "receivables_risk" }));
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const body = JSON.parse(text) as { run: { id: string; dataSource: string; sourceName: string; result: { metrics: { key: string; value: number }[]; issues: string[]; table: { rows: unknown[][] } } }; canCreateCase: boolean };
    expect(body.run.dataSource).toBe("connected");
    expect(body.run.sourceName).toMatch(/^Bağlı veri/);
    const metric = (k: string) => body.run.result.metrics.find((m) => m.key === k)?.value;
    // Açık: INV-1 100.000 + INV-2 50.000 + INV-3 30.000 = 180.000; gecikmiş: 130.000
    expect(metric("open_balance")).toBe(180000);
    expect(metric("overdue")).toBe(130000);
    expect(metric("overdue_ratio")).toBe(72.2);
    expect(body.run.result.issues.join(" ")).toMatch(/1 fatura dönüştürülemedi ve dışlandı — kur bulunamadı/);
    expect(body.run.result.issues.join(" ")).toMatch(/bilinen bir faturaya bağlı olmadığı/);
    // Müşteri adı kanonik müşteri kaydından çözülür; kurum B verisi yok.
    const names = body.run.result.table.rows.map((r) => r[1]);
    expect(names).toEqual(expect.arrayContaining(["Anadolu Gıda", "Ege Market"]));
    expect(names).not.toContain("BX");
    expect(body.canCreateCase).toBe(true);
    baselineRunId = body.run.id;

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const resB = await runRoute.POST(json({ source: "connected" }), p({ toolId: "receivables_risk" }));
    const bodyB = (await resB.json()) as { run: { result: { metrics: { key: string; value: number }[] } } };
    expect(bodyB.run.result.metrics.find((m) => m.key === "overdue")?.value).toBe(9000000);
  });

  it("bağlı veri analizi karar vakasına ve kabul edilen karar aksiyona dönüşür", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const conv = await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: baselineRunId }));
    const convText = await conv.text();
    expect(conv.status, convText).toBe(201);
    caseId = (JSON.parse(convText) as { caseId: string }).caseId;

    // Karar verilmeden ölçüm yapılamaz.
    const early = await outcomeRoute.POST(json({ followUpRunId: baselineRunId }) as never, p({ id: baselineRunId }));
    expect(early.status).toBe(404);

    const decision = await decisionsRoute.POST(json({ caseId, sectorId: "retail", choice: "accepted", chosenAction: "Tahsilat önceliği listesine göre aranacak müşteriler", reason: "Bağlı veri testi" }) as never);
    expect(decision.status, await decision.text()).toBe(200);
    const actions = await getDb().query<{ status: string; due_at: string | Date | null }>("SELECT status, due_at FROM actions WHERE org_id = $1 AND case_id = $2", [ORG_A, caseId]);
    expect(actions.rows).toHaveLength(1);
    expect(actions.rows[0].due_at).not.toBeNull();
    const cat = (await (await catalogRoute.GET()).json()) as { measurableBaselines: { runId: string; toolId: string }[] };
    expect(cat.measurableBaselines).toEqual([expect.objectContaining({ runId: baselineRunId, toolId: "receivables_risk" })]);
  });

  it("örnek veriyle sonuç ölçülmez; başka kurum ölçemez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const sample = await runRoute.POST(json({ source: "sample" }), p({ toolId: "receivables_risk" }));
    const sampleRun = ((await sample.json()) as { run: { id: string } }).run.id;
    const res = await outcomeRoute.POST(json({ followUpRunId: sampleRun }) as never, p({ id: baselineRunId }));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { code: string }).code).toBe("sample_data");

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const foreign = await outcomeRoute.POST(json({ followUpRunId: sampleRun }) as never, p({ id: baselineRunId }));
    expect(foreign.status).toBe(404);
  });

  it("yeni tahsilat senkronlanınca sonuç OTOMATİK ölçülür: kanıtlı, idempotent, Komuta Merkezi'nde; elle ölçüm tekrar edilemez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const imp1 = await importRoute.POST(upload([...PAYMENTS_BASE, "P4,INV-1,100000,completed"].join("\n"), "tahsilat-2.csv"), p({ id: paymentConfig }));
    const imp1Body = (await imp1.json()) as { runId: string; outcomeFollowUp: { considered: number; measured: number; failed: number } };
    expect(imp1Body.outcomeFollowUp).toMatchObject({ considered: 1, measured: 1, failed: 0 });

    const db = getDb();
    const outcomes = await db.query<{ id: string; result: string; note: string; evidence: string; recorded_by: string; decision_id: string }>("SELECT id, result, note, evidence, recorded_by, decision_id FROM outcomes WHERE org_id = $1", [ORG_A]);
    expect(outcomes.rows).toHaveLength(1);
    const o = outcomes.rows[0];
    expect(o.result).toBe("improved");
    expect(o.recorded_by).toBe("system:auto-followup");
    expect(o.note).toMatch(/^Otomatik izleme \(senkron sonrası\)\. Veriyle ölçülen sonuç/);
    expect(o.note).toMatch(/72,2 % → 37,5 %/);
    expect(o.note).toMatch(/kanıtlanmış değildir/); // nedensellik iddiası yok
    expect(JSON.parse(o.evidence)).toMatchObject({ trigger: "auto_sync", syncRunId: imp1Body.runId, baselineRunId, baseline: 72.2, followUp: 37.5 });
    const follow = await db.query<{ status: string; outcome_id: string }>("SELECT status, outcome_id FROM outcome_followups WHERE org_id = $1 AND baseline_run_id = $2", [ORG_A, baselineRunId]);
    expect(follow.rows).toEqual([{ status: "measured", outcome_id: o.id }]);
    const record = await db.query<{ outcome: { result: string } }>("SELECT outcome FROM decision_records WHERE org_id = $1 AND id = $2", [ORG_A, o.decision_id]);
    expect(record.rows[0].outcome.result).toBe("improved");
    // Otomatik yol karar onaylamaz ve aksiyon üretmez/değiştirmez.
    const actions = await db.query<{ n: number; status: string }>("SELECT count(*)::int n, min(status) status FROM actions WHERE org_id = $1", [ORG_A]);
    expect(actions.rows[0]).toEqual({ n: 1, status: "open" });

    // Yönetici ekranı ve ledger aynı sonucu gösterir.
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const cc = (await (await commandCenterGET()).json()) as { outcomes: { result: string; note: string }[]; outcomesImprovedTotal: number };
    expect(cc.outcomesImprovedTotal).toBe(1);
    expect(cc.outcomes[0].note).toMatch(/^Otomatik izleme/);
    const cat = (await (await catalogRoute.GET()).json()) as { measurableBaselines: { runId: string }[] };
    expect(cat.measurableBaselines.map((b) => b.runId)).not.toContain(baselineRunId);

    // Aynı dosyanın yeniden yüklenmesi ikinci sonuç üretmez (karar artık ölçülebilir değil).
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const imp2 = await importRoute.POST(upload([...PAYMENTS_BASE, "P4,INV-1,100000,completed"].join("\n"), "tahsilat-2.csv"), p({ id: paymentConfig }));
    expect(((await imp2.json()) as { outcomeFollowUp: { considered: number } }).outcomeFollowUp.considered).toBe(0);
    expect((await db.query("SELECT 1 FROM outcomes WHERE org_id = $1", [ORG_A])).rows).toHaveLength(1);

    // Elle ölçüm aynı karar için artık 409.
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const again = await runRoute.POST(json({ source: "connected" }), p({ toolId: "receivables_risk" }));
    const againId = ((await again.json()) as { run: { id: string } }).run.id;
    const dup = await outcomeRoute.POST(json({ followUpRunId: againId }) as never, p({ id: baselineRunId }));
    expect(dup.status).toBe(409);
  });

  it("dosyayla yapılan başlangıç analizi otomatik karşılaştırılmaz (farklı veri tanımı); sebep kaydedilir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const csv = "Müşteri;Tutar;Vade;Ödenen\nX;1000;2026-01-01;0\n";
    const form = new FormData();
    form.set("file", new File([csv], "alacak.csv", { type: "text/csv" }));
    const run = await runRoute.POST(new Request("http://localhost", { method: "POST", body: form }), p({ toolId: "receivables_risk" }));
    const runId = ((await run.json()) as { run: { id: string } }).run.id;
    const conv = await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: runId }));
    const cid = ((await conv.json()) as { caseId: string }).caseId;
    const dec = await decisionsRoute.POST(json({ caseId: cid, sectorId: "retail", choice: "accepted", chosenAction: "Tahsilat", reason: "dosya" }) as never);
    expect(dec.status).toBe(200);
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const imp = await importRoute.POST(upload([...PAYMENTS_BASE, "P7,INV-3,1,completed"].join("\n"), "t3.csv"), p({ id: paymentConfig }));
    const body = (await imp.json()) as { runId: string; outcomeFollowUp: { skipped: number; measured: number; details: { reason?: string }[] } };
    expect(body.outcomeFollowUp).toMatchObject({ skipped: 1, measured: 0 });
    expect(body.outcomeFollowUp.details[0].reason).toMatch(/bağlı veriyle yapılmamış/);
    const rows = await getDb().query<{ status: string; sync_run_id: string }>("SELECT status, sync_run_id FROM outcome_followups WHERE org_id = $1 AND baseline_run_id = $2", [ORG_A, runId]);
    expect(rows.rows).toEqual([{ status: "skipped", sync_run_id: body.runId }]);
    // Aynı (başlangıç, senkron) çifti yeniden talep edilemez.
    const { claimFollowup } = await import("../src/lib/db/repos/outcome-followups");
    expect(await claimFollowup({ orgId: ORG_A, baselineRunId: runId, syncRunId: body.runId, decisionId: null })).toBeNull();
  });

  it("izleme verisi karardan sonra olmalı; veri yetersizse ölçüm yapılmaz ve neden kaydedilir (kurum B)", async () => {
    const { hasRecordsSyncedSince } = await import("../src/lib/db/repos/outcome-followups");
    expect(await hasRecordsSyncedSince(ORG_A, ["payment"], "2999-01-01T00:00:00Z")).toBe(false);
    expect(await hasRecordsSyncedSince(ORG_A, ["payment"], "2000-01-01T00:00:00Z")).toBe(true);
    expect(await hasRecordsSyncedSince(ORG_B, ["shipment"], "2000-01-01T00:00:00Z")).toBe(false); // varlık/kurum ayrımı

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const run = await runRoute.POST(json({ source: "connected" }), p({ toolId: "receivables_risk" }));
    const runId = ((await run.json()) as { run: { id: string } }).run.id;
    const conv = await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: runId }));
    const cid = ((await conv.json()) as { caseId: string }).caseId;
    const dec = await decisionsRoute.POST(json({ caseId: cid, sectorId: "retail", choice: "accepted", chosenAction: "Tahsilat", reason: "yetersiz veri" }) as never);
    expect(dec.status).toBe(200);
    // Kaynak fatura kayıtları kalktı: izleme analizi için veri yetersiz.
    await getDb().query("DELETE FROM connector_records WHERE org_id = $1 AND entity = 'invoice'", [ORG_B]);
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminB);
    const payB = await createFileConnector("B tahsilat", "payment", "id", { amount: "amount" });
    const imp = await importRoute.POST(upload("id,amount\nBP1,10", "b.csv"), p({ id: payB }));
    const body = (await imp.json()) as { outcomeFollowUp: { skipped: number; measured: number; details: { reason?: string }[] } };
    expect(body.outcomeFollowUp).toMatchObject({ skipped: 1, measured: 0 });
    expect(body.outcomeFollowUp.details[0].reason).toMatch(/yetersiz/);
    expect((await getDb().query("SELECT 1 FROM outcomes WHERE org_id = $1", [ORG_B])).rows).toHaveLength(0);
  });

  it("alakasız varlık senkronu takibi tetiklemez; takip hatası senkronu bozmaz ve duruma yazılır", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const cust = await createFileConnector("Alakasız ürün", "product", "id", { name: "name" });
    const unrelated = await importRoute.POST(upload("id,name\nQ1,Ürün", "q.csv"), p({ id: cust }));
    expect(((await unrelated.json()) as { outcomeFollowUp: { considered: number } }).outcomeFollowUp.considered).toBe(0);

    // Takip tablosu kullanılamaz hâle gelse bile senkron başarılı döner ve uyarı verir.
    const db = getDb();
    await db.query("ALTER TABLE outcome_followups RENAME TO outcome_followups_x");
    try {
      const res = await importRoute.POST(upload([...PAYMENTS_BASE, "P8,INV-3,2,completed"].join("\n"), "t4.csv"), p({ id: paymentConfig }));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status: string; writtenCount: number; outcomeFollowUp: { error?: string } };
      expect(body.status).toBe("success");
      expect(body.writtenCount).toBeGreaterThan(0);
      expect(body.outcomeFollowUp.error).toBeTruthy();
    } finally {
      await db.query("ALTER TABLE outcome_followups_x RENAME TO outcome_followups");
    }
  });

  it("müşteri kaybı analizi bağlı sipariş verisinden çalışır", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const orders = await createFileConnector("Siparişler", "order", "id", { customerId: "customer_id", order_date: "date", total_amount: "total", currency: "currency", status: "status" });
    const lines = ["id,customer_id,date,total,currency,status"];
    let n = 0;
    for (let m = 11; m >= 0; m--) {
      lines.push(`O${++n},C1,${day(-m * 30)},20000,TRY,completed`);
      if (m >= 4) lines.push(`O${++n},C2,${day(-m * 30)},15000,TRY,completed`); // C2 son 4 ayda sipariş vermedi
    }
    lines.push(`O${++n},C3,${day(-5)},500,TRY,cancelled`);
    await importCsv(orders, lines.join("\n"), "siparis.csv");

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await runRoute.POST(json({ source: "connected" }), p({ toolId: "customer_churn" }));
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const body = JSON.parse(text) as { run: { dataSource: string; rowsUsed: number; result: { ok: boolean; table: { rows: unknown[][] } } } };
    expect(body.run.dataSource).toBe("connected");
    expect(body.run.rowsUsed).toBe(n - 1); // iptal sipariş dışlandı
    expect(body.run.result.ok).toBe(true);
    expect(body.run.result.table.rows.map((r) => r.join(" ")).join(" | ")).toMatch(/Ege Market/);
  });
});

describe("bağlı veriyle tedarikçi yoğunlaşması", () => {
  it("satın alma siparişlerinden hesaplanır; satış analizine karışmaz; yön boşsa uyarır", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("co-admin-b", ORG_B));
    const sup = await createFileConnector("SC tedarikçi", "supplier", "id", { name: "name" });
    const po = await createFileConnector("SC satın alma", "order", "id", { supplierId: "supplier_id", direction: "type", total_amount: "total", order_date: "date", currency: "cur" });
    await importCsv(sup, "id,name\nS1,Akın Çelik\nS2,Boran Plastik", "s.csv");
    await importCsv(po, ["id,supplier_id,type,total,date,cur", "P1,S1,purchase,700000,2026-10-01,TRY", "P2,S1,purchase,100000,2026-11-01,TRY", "P3,S2,purchase,200000,2026-11-05,TRY", "P4,,purchase,5000,2026-11-06,TRY", "P5,S2,,9000,2026-11-07,TRY"].join("\n"), "po.csv");
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("co-ceo-b", ORG_B));
    const res = await runRoute.POST(json({ source: "connected" }), p({ toolId: "supplier_concentration" }));
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const run = (JSON.parse(text) as { run: { dataSource: string; result: { metrics: { key: string; value: number }[]; issues: string[] } } }).run;
    const m = (k: string) => run.result.metrics.find((x) => x.key === k)?.value;
    expect(run.dataSource).toBe("connected");
    expect(m("suppliers")).toBe(2);
    expect(m("top_share")).toBe(80); // 800.000 / 1.000.000
    expect(run.result.issues.join(" ")).toMatch(/'direction' boş/);
    expect(run.result.issues.join(" ")).toMatch(/tedarikçi yok/);
    // Satın alma siparişleri müşteri kaybı analizine girmez.
    const churn = await runRoute.POST(json({ source: "connected" }), p({ toolId: "customer_churn" }));
    expect(churn.status).toBe(422); // kurum B'de satış siparişi yok
  });
});

describe("bağlı veriyle ürün kârlılığı ve stok sağlığı", () => {
  it("sipariş satırlarından kâr, stok bakiyesinden stoksuzluk/fazla stok hesaplar; eksik maliyet/tedarik süresi uydurulmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("co-admin-a", ORG_A));
    const prod = await createFileConnector("PL ürün", "product", "id", { name: "name", unit_cost: "cost", price: "price", lead_time_days: "lead" });
    const ord = await createFileConnector("PL sipariş", "order", "id", { status: "status", total_amount: "total" });
    const line = await createFileConnector("PL satır", "order_line", "id", { orderId: "order_id", productId: "product_id", quantity: "qty", line_amount: "amount", unit_cost: "cost", order_date: "date" });
    const inv = await createFileConnector("PL stok", "inventory", "id", { productId: "product_id", quantity: "qty" });
    await importCsv(prod, ["id,name,cost,price,lead", "P1,Kalem A,60,100,5", "P2,Kalem B,100,150,10", "P3,Kalem C,,120,7", "P4,Kalem D,50,80,"].join("\n"), "p.csv");
    await importCsv(ord, ["id,status,total", "O1,open,1000", "O2,open,1000", "O3,open,400", "O4,open,300", "O9,cancelled,99999"].join("\n"), "o.csv");
    await importCsv(line, ["id,order_id,product_id,qty,amount,cost,date",
      `L1,O1,P1,10,1000,60,${day(-10)}`, `L2,O2,P1,10,1000,60,${day(-20)}`, `L3,O3,P2,5,400,,${day(-15)}`, `L4,O4,P3,3,300,,${day(-5)}`, `L5,O9,P1,1000,99999,60,${day(-3)}`].join("\n"), "l.csv");
    await importCsv(inv, ["id,product_id,qty", "W1-P1,P1,1", "W2-P1,P1,1", "W1-P2,P2,5000", "W1-P4,P4,10"].join("\n"), "i.csv");

    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("co-ceo-a", ORG_A));
    const pr = await runRoute.POST(json({ source: "connected" }), p({ toolId: "product_profitability" }));
    const prText = await pr.text();
    expect(pr.status, prText).toBe(200);
    const prRun = (JSON.parse(prText) as { run: { result: { metrics: { key: string; value: number }[]; issues: string[] } } }).run;
    const pm = (k: string) => prRun.result.metrics.find((x) => x.key === k)?.value;
    expect(pm("revenue")).toBe(2400); // iptal siparişin satırı dışlandı, maliyetsiz P3 dışlandı
    expect(pm("contribution")).toBe(700); // P1 +800, P2 -100 (maliyet üründen)
    expect(pm("loss_makers")).toBe(1);
    expect(prRun.result.issues.join(" ")).toMatch(/1 ürün için birim maliyet bilinmediğinden/);

    const iv = await runRoute.POST(json({ source: "connected" }), p({ toolId: "inventory_health" }));
    const ivText = await iv.text();
    expect(iv.status, ivText).toBe(200);
    const ivRun = (JSON.parse(ivText) as { run: { result: { metrics: { key: string; value: number }[]; issues: string[]; table: { rows: unknown[][] } } } }).run;
    const im = (k: string) => ivRun.result.metrics.find((x) => x.key === k)?.value;
    expect(im("stockout_risk")).toBe(1); // P1: 2 adet / (20 adet / 30 gün) = 3 gün < 5 gün tedarik
    expect(im("overstock")).toBe(1); // P2
    expect(ivRun.result.issues.join(" ")).toMatch(/tedarik süresi \(lead_time_days\) bilinmediğinden/);
    expect(ivRun.result.table.rows.map((r) => r[0])).toEqual(expect.arrayContaining(["Kalem A", "Kalem B"]));
  });
});

describe("kanonik referans bütünlüğü", () => {
  let adminA: string;
  let adminB: string;
  beforeAll(async () => {
    adminA = await createSession("co-admin-a", ORG_A);
    adminB = await createSession("co-admin-b", ORG_B);
  });
  it("sarkan referans veri kalitesi kaydı açar (kayıt yazılır), referans gelince otomatik kapanır, kurumlar arası sızmaz", async () => {
    const mk = async (cookie: string, name: string, entity: string, id: string, map: Record<string, string>) => {
      nextHeaders.__setTestCookie(SESSION_COOKIE, cookie);
      return createFileConnector(name, entity, id, map);
    };
    const pending = async (org: string) =>
      (await getDb().query<{ n: number }>("SELECT count(*)::int n FROM data_quality_issues WHERE org_id=$1 AND code='DANGLING_REFERENCE' AND status='pending'", [org])).rows[0].n;

    // Kurum B'de önceki testten kalan bir sarkan referans (B-1 → BX) zaten var.
    const base = await pending(ORG_B);
    expect(base).toBe(1);
    const ordersCfg = await mk(adminB, "RI siparişler", "order", "id", { customerId: "customer_id", total_amount: "total" });
    const r1 = await importRoute.POST(upload("id,customer_id,total\nRO1,ZZ9,100\nRO2,ZZ9,200", "o.csv"), p({ id: ordersCfg }));
    const b1 = (await r1.json()) as { writtenCount: number; warnings: string[] };
    expect(b1.writtenCount).toBe(2); // karantinaya alınmadı, yazıldı
    expect(b1.warnings.join(" ")).toMatch(/2 kayıt bu kurumda bulunmayan/);
    expect(await pending(ORG_B)).toBe(base + 2);
    expect(await pending(ORG_A)).toBe(0);

    // Aynı dosya tekrar: ikinci açık kayıt açılmaz.
    await importRoute.POST(upload("id,customer_id,total\nRO1,ZZ9,100\nRO2,ZZ9,200", "o.csv"), p({ id: ordersCfg }));
    expect(await pending(ORG_B)).toBe(base + 2);

    // Başvurulan müşteri başka KURUMDA varsa çözülmez (A'da ZZ9 olsa bile).
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const custA = await createFileConnector("RI müşteri A", "customer", "id", { name: "name" });
    await importRoute.POST(upload("id,name\nZZ9,Yabancı", "c.csv"), p({ id: custA }));
    expect(await pending(ORG_B)).toBe(base + 2);

    // Müşteri kendi kurumuna gelince otomatik kapanır.
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminB);
    const custB = await createFileConnector("RI müşteri B", "customer", "id", { name: "name" });
    const r2 = await importRoute.POST(upload("id,name\nZZ9,Gerçek", "c.csv"), p({ id: custB }));
    expect(((await r2.json()) as { warnings: string[] }).warnings.join(" ")).toMatch(/2 önceki sarkan referans/);
    expect(await pending(ORG_B)).toBe(base);
    const resolved = await getDb().query<{ resolved_by: string }>("SELECT resolved_by FROM data_quality_issues WHERE org_id=$1 AND code='DANGLING_REFERENCE' AND status='resolved'", [ORG_B]);
    expect(resolved.rows.map((x) => x.resolved_by)).toEqual(["system:reference-check", "system:reference-check"]);
  });
});

describe("sonuç karşılaştırması (saf)", () => {
  const tool = getTool("water_balance")!;
  const res = (v: number) => ({ ok: true, issues: [], rowsUsed: 1, rowsRejected: 0, metrics: [{ key: "nrw_rate", label: "NRW oranı", value: v, unit: "%" }], findings: [], recommendation: null, table: { columns: [], rows: [] }, financialImpact: null, method: "" });
  it("yönü dikkate alır ve tolerans içini değişmedi sayar", () => {
    expect(compareOutcome(tool, res(30), res(25)).result).toBe("improved");
    expect(compareOutcome(tool, res(30), res(34)).result).toBe("worsened");
    expect(compareOutcome(tool, res(30), res(30.5)).result).toBe("unchanged");
    expect(compareOutcome(getTool("shift_coverage")!, { ...res(0), metrics: [{ key: "coverage", label: "Kapsama", value: 80, unit: "%" }] }, { ...res(0), metrics: [{ key: "coverage", label: "Kapsama", value: 95, unit: "%" }] }).result).toBe("improved");
  });
  it("metrik hesaplanamadıysa ölçüm uydurmaz", () => {
    expect(() => compareOutcome(tool, res(30), { ...res(0), metrics: [] })).toThrow(/hesaplanamadı/);
  });
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});
