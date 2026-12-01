import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * 17 aracın tamamı bağlı veriyle: sentetik kayıtlar dosya konnektörüyle gerçek içe aktarma
 * hattından (doğrulama → kanonik kayıt) geçer; araç kullanıcı dosyası olmadan bağlı veriden çalışır.
 * Beklenen değerler elle hesaplanmıştır.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-connected-tools-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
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
const { SOLUTION_TOOLS } = await import("../src/lib/sector-intel/tools");
const { supportsConnectedData, CONNECTED_REQUIREMENTS } = await import("../src/lib/sector-intel/connected-data");

const ORG = "org-ct-a";
const EMPTY_ORG = "org-ct-empty";
const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(Date.now() - n * DAY);
const weekStartMs = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
};

const json = (body: unknown) => new NextRequest("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });
const upload = (csv: string) => {
  const form = new FormData();
  form.append("file", new File([csv], "d.csv", { type: "text/csv" }));
  return new Request("http://localhost/api/connectors/x/import", { method: "POST", body: form });
};

let adminSession: string;
let ceoSession: string;
let emptyCeoSession: string;

/** Kanonik alan adlarıyla aynı sütunlara sahip CSV'yi konnektörle içe aktarır. */
async function feed(entity: string, columns: string[], rows: (string | number)[][]) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, adminSession);
  const fieldMap = Object.fromEntries(columns.filter((c) => c !== "id").map((c) => [c, c]));
  const created = await connectorsRoute.POST(json({ connectorId: "file-import", name: `CT ${entity} ${randomUUID().slice(0, 6)}`, config: { kind: "file", entity, idField: "id", fieldMap } }));
  const createdText = await created.text();
  expect(created.status, createdText).toBe(200);
  const id = (JSON.parse(createdText) as { id: string }).id;
  const csv = [columns.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const res = await importRoute.POST(upload(csv), p({ id }));
  const text = await res.text();
  expect(res.status, text).toBe(200);
  const body = JSON.parse(text) as { writtenCount: number; quarantinedCount: number };
  expect(body.quarantinedCount, `${entity} karantina`).toBe(0);
  expect(body.writtenCount).toBe(rows.length);
}

type RunBody = { run: { dataSource: string; rowsUsed: number; result: { ok: boolean; metrics: { key: string; value: number | string | null }[]; issues: string[]; table: { rows: unknown[][] } } }; canCreateCase: boolean };
async function runConnected(toolId: string, session = ceoSession): Promise<{ status: number; body: RunBody }> {
  nextHeaders.__setTestCookie(SESSION_COOKIE, session);
  const res = await runRoute.POST(json({ source: "connected" }), p({ toolId }));
  return { status: res.status, body: (await res.json()) as RunBody };
}
const metric = (b: RunBody, k: string) => b.run.result.metrics.find((m) => m.key === k)?.value;

describe("17 araç bağlı veriyle", () => {
  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [[ORG, "CT A"], [EMPTY_ORG, "CT boş"]]) await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'manufacturing')", [id, name]);
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [["ct-admin", ORG, "data_admin"], ["ct-ceo", ORG, "ceo"], ["ct-empty-ceo", EMPTY_ORG, "ceo"]] as const) {
      await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, org, `${id}@ct.test`, id, role, pw]);
    }
    adminSession = await createSession("ct-admin", ORG);
    ceoSession = await createSession("ct-ceo", ORG);
    emptyCeoSession = await createSession("ct-empty-ceo", EMPTY_ORG);
  });
  afterAll(async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("17 aracın tamamı bağlı veriyi destekler ve gereken varlıkları tanımlar", () => {
    for (const t of SOLUTION_TOOLS) {
      expect(supportsConnectedData(t.id), t.id).toBe(true);
      expect(CONNECTED_REQUIREMENTS[t.id as keyof typeof CONNECTED_REQUIREMENTS].entities.length, t.id).toBeGreaterThan(0);
    }
  });

  it("veri yokken her araç 422 verir ve hangi varlıkların gerektiğini söyler (veri uydurmaz)", async () => {
    for (const t of SOLUTION_TOOLS) {
      const { status, body } = await runConnected(t.id, emptyCeoSession);
      const err = (body as unknown as { error: string; code: string });
      expect(status, t.id).toBe(422);
      expect(err.code, t.id).toBe("connected_no_data");
      expect(err.error, t.id).toMatch(/Gerekli:/);
    }
  });

  it("üretim verimliliği (OEE): üretim çalışmalarından", async () => {
    await feed("production_run", ["id", "line", "run_date", "planned_minutes", "downtime_minutes", "ideal_cycle_seconds", "total_units", "good_units"], [["R1", "Hat-1", daysAgo(3), 480, 48, 30, 700, 665], ["R2", "Hat-2", daysAgo(3), 480, 0, 30, 900, 900]]);
    const { status, body } = await runConnected("production_efficiency");
    expect(status).toBe(200);
    expect(body.run.dataSource).toBe("connected");
    expect(body.run.rowsUsed).toBe(2);
    expect(Number(metric(body, "worst_oee"))).toBeCloseTo(69.3, 0);
    expect(body.run.result.table.rows.map((r) => r[0])).toContain("Hat-1");
  });

  it("kapasite kullanımı: günlük kapasite/kullanım kayıtlarından", async () => {
    const rows = Array.from({ length: 7 }, (_, i) => [`U${i}`, "Oda", daysAgo(i + 1), 80, 60, 1000]);
    await feed("resource_usage", ["id", "resource", "usage_date", "capacity", "used", "revenue"], rows);
    const { status, body } = await runConnected("capacity_utilization");
    expect(status).toBe(200);
    expect(metric(body, "occupancy")).toBe(75);
  });

  it("teslimat güvenilirliği: sevkiyatlardan; açık sevkiyat sayılmaz", async () => {
    await feed("shipment", ["id", "promised_date", "delivered_date", "carrier"], [["S1", "2026-10-01", "2026-10-01", "Aras"], ["S2", "2026-10-02", "2026-10-01", "Aras"], ["S3", "2026-10-03", "2026-10-03", "Yurtiçi"], ["S4", "2026-10-04", "2026-10-07", "Yurtiçi"], ["S5", "2026-10-05", "", "Yurtiçi"]]);
    const { status, body } = await runConnected("delivery_reliability");
    expect(status).toBe(200);
    expect(metric(body, "otd")).toBe(75);
    expect(body.run.result.issues.join(" ")).toMatch(/1 sevkiyat henüz teslim edilmediği/);
  });

  it("talep tahmini: satış siparişleri haftalık toplanır; satın alma ve eksik hafta hesaba girmez", async () => {
    const thisWeek = weekStartMs(Date.now());
    const rows: (string | number)[][] = [];
    for (let k = 10; k >= 1; k--) rows.push([`D${k}`, iso(thisWeek - k * 7 * DAY + DAY), 100 + (10 - k) * 10, "sales", "open"]);
    rows.push(["DP", iso(thisWeek - 7 * DAY + 2 * DAY), 99999, "purchase", "open"]);
    rows.push(["DC", iso(thisWeek + DAY / 2), 5000, "sales", "open"]);
    await feed("order", ["id", "order_date", "total_amount", "direction", "status"], rows);
    const { status, body } = await runConnected("demand_forecast");
    expect(status).toBe(200);
    expect(body.run.rowsUsed).toBe(10);
    expect(metric(body, "last")).toBe(190);
    expect(body.run.result.issues.join(" ")).toMatch(/tamamlanmamış\) haftaya/);
  });

  it("proje sapması: bütçe/gerçekleşen/ilerlemeden; tamamlanan proje alınmaz", async () => {
    await feed("project", ["id", "name", "status", "budget", "actual_cost", "progress_pct", "start_date", "end_date"], [["J1", "Blok A", "active", 1000, 600, 50, "2026-01-01", "2027-06-30"], ["J2", "Blok B", "active", 1000, 400, 50, "2026-01-01", "2027-06-30"], ["J3", "Eski", "completed", 500, 700, 100, "2025-01-01", "2025-12-31"]]);
    const { status, body } = await runConnected("project_variance");
    expect(status).toBe(200);
    expect(metric(body, "projects")).toBe(2);
    expect(metric(body, "over_budget")).toBe(1);
    expect(body.run.result.issues.join(" ")).toMatch(/1 tamamlanmış\/iptal proje/);
  });

  it("iş gücü devri: çalışan kayıtlarından; kişisel ad kullanılmaz", async () => {
    await feed("employee", ["id", "department", "hire_date", "termination_date"], [["E1", "Üretim", "2020-01-01", ""], ["E2", "Üretim", "2021-01-01", ""], ["E3", "Üretim", "2022-01-01", ""], ["E4", "Depo", "2023-01-01", daysAgo(120)], ["E5", "Depo", "2025-09-01", daysAgo(30)]]);
    const { status, body } = await runConnected("workforce_turnover");
    expect(status).toBe(200);
    expect(metric(body, "headcount")).toBe(3);
    expect(metric(body, "leavers")).toBe(2);
  });

  it("maliyet aktarımı: dönemsel maliyet/fiyattan marj erimesi", async () => {
    await feed("price_history", ["id", "product", "period", "unit_cost", "unit_price"], [["H1", "Profil", "2026-07-01", 100, 150], ["H2", "Profil", "2026-08-01", 110, 150], ["H3", "Profil", "2026-09-01", 120, 150]]);
    const { status, body } = await runConnected("cost_pass_through");
    expect(status).toBe(200);
    expect(metric(body, "products")).toBe(1);
    expect(metric(body, "eroded")).toBe(1);
  });

  it("varlık güvenilirliği: arıza kayıtlarından MTBF/MTTR", async () => {
    await feed("asset_failure", ["id", "asset", "failure_start", "failure_end", "cause"], [["F1", "Pres-1", "2026-09-01T08:00:00Z", "2026-09-01T10:00:00Z", "Hidrolik"], ["F2", "Pres-1", "2026-09-10T08:00:00Z", "2026-09-10T10:00:00Z", "Hidrolik"], ["F3", "Pres-1", "2026-09-20T08:00:00Z", "2026-09-20T10:00:00Z", "Elektrik"]]);
    const { status, body } = await runConnected("asset_reliability");
    expect(status).toBe(200);
    expect(metric(body, "failures")).toBe(3);
    expect(metric(body, "downtime_h")).toBe(6);
    expect(metric(body, "worst_asset")).toBe("Pres-1");
    expect(metric(body, "top_cause")).toBe("Hidrolik");
  });

  it("nakit akışı: hareketler haftalık toplanır, açılış nakdi nakit hesabından", async () => {
    await feed("account", ["id", "name", "type", "balance"], [["A1", "Kasa", "cash", 100000], ["A2", "Kredi", "loan", -500000]]);
    const w1 = weekStartMs(Date.now()) + 7 * DAY;
    await feed("cash_movement", ["id", "movement_date", "direction", "amount"], [["M1", iso(w1 + 2 * DAY), "inflow", 50000], ["M2", iso(w1 + 3 * DAY), "outflow", 160000], ["M3", iso(w1 + 9 * DAY), "inflow", 40000], ["M4", iso(w1 + 10 * DAY), "outflow", 20000], ["M5", iso(w1 + 11 * DAY), "transfer", 1000]]);
    const { status, body } = await runConnected("cash_flow_runway");
    expect(status).toBe(200);
    expect(metric(body, "opening_cash")).toBe(100000);
    expect(metric(body, "min_balance")).toBe(-10000);
    expect(metric(body, "funding_gap")).toBe(10000);
    expect(body.run.result.issues.join(" ")).toMatch(/1 nakit hareketinde yön/);
  });

  it("vardiya kapsamı: gereken ve planlanan personelden", async () => {
    await feed("shift", ["id", "slot", "location", "required_staff", "scheduled_staff"], [["V1", "Pzt 08-16", "Acil", 10, 8], ["V2", "Sal 08-16", "Acil", 5, 8]]);
    const { status, body } = await runConnected("shift_coverage");
    expect(status).toBe(200);
    expect(metric(body, "coverage")).toBe(86.7);
    expect(metric(body, "under_hours")).toBe(16);
  });

  it("anomali tespiti: ölçümlerden son tarihte sıçramayı yakalar", async () => {
    const values = [10, 11, 10, 12, 11, 10, 11, 12, 10, 11, 11, 30];
    await feed("measurement", ["id", "metric", "observed_at", "value"], values.map((v, i) => [`X${i}`, "Çağrı", daysAgo(values.length - i), v]));
    const { status, body } = await runConnected("metric_anomaly");
    expect(status).toBe(200);
    expect(metric(body, "current_anomalies")).toBe(1);
  });

  it("su dengesi: bölge başına son dönem kullanılır", async () => {
    await feed("zone_balance", ["id", "zone", "period_end", "system_input", "billed", "unbilled_authorized", "length_km", "period_days"], [["Z1", "DMA-1", "2026-09-30", 1000, 900, 0, 10, 30], ["Z2", "DMA-1", "2026-10-31", 1000, 700, 50, 10, 30], ["Z3", "DMA-2", "2026-10-31", 500, 450, 0, 5, 30]]);
    const { status, body } = await runConnected("water_balance");
    expect(status).toBe(200);
    expect(body.run.rowsUsed).toBe(2);
    expect(metric(body, "nrw")).toBe(350); // 300 + 50
    expect(metric(body, "nrw_rate")).toBe(23.3); // 350 / 1500
    expect(body.run.result.issues.join(" ")).toMatch(/son dönem kullanıldı/);
  });

  it("eksik zorunlu alan uydurulmaz: kayıt sayılır ve bildirilir", async () => {
    await feed("shift", ["id", "slot", "location", "required_staff", "scheduled_staff"], [["V9", "Çar 08-16", "Acil", 4, ""]]);
    const { status, body } = await runConnected("shift_coverage");
    expect(status).toBe(200);
    expect(body.run.rowsUsed).toBe(2); // yalnızca tam kayıtlar
    expect(body.run.result.issues.join(" ")).toMatch(/1 vardiyada gerekli alan/);
  });
});
