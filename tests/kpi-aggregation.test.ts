import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  CanonicalEntity,
  CanonicalRecord,
  ConnectorRecordRejection,
  RestConnectorConfig,
} from "../src/lib/connectors/types";

/**
 * Ham operasyon kaydı → doğrulama → gerçek senkron commit'i (transaction)
 * → dönemsel toplulaştırma → kpi_values + köken tablosu. Dokuz paketin her
 * biri için uçtan uca. Tüm veriler sentetiktir; izole PGlite dizini
 * (ABYS_DB_BACKEND=postgres ile izole PostgreSQL) kullanılır.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-kpi-aggregation-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { confirmBusinessProfile } = await import("../src/lib/db/repos/business-context");
const { commitConnectorSync } = await import("../src/lib/db/repos/connector-sync");
const { listKpiAggregateObservations } = await import("../src/lib/db/repos/kpi-aggregation");
const { getKpiSeries } = await import("../src/lib/db/repos/forecast");
const { validateCanonicalRecord } = await import("../src/lib/connectors/contracts");
const { getPack } = await import("../src/lib/industry/packs");

type Fields = CanonicalRecord["fields"];

function kpiName(packId: string, kpiId: string): string {
  const spec = getPack(packId)?.kpis.find((item) => item.id === kpiId);
  if (!spec) throw new Error(`${packId}:${kpiId}`);
  return spec.name;
}

function restConfig(entity: CanonicalEntity): RestConnectorConfig {
  return {
    kind: "rest",
    baseUrl: "https://erp.example.test",
    path: `/${entity}`,
    authType: "none",
    entity,
    idField: "id",
    fieldMap: {},
    pagination: { type: "none" },
  };
}

/** Konnektör adaptörünün yaptığı gibi: kanonik sözleşme doğrulaması. */
function validate(entity: CanonicalEntity, raw: Array<{ id: string; updatedAt?: string; fields: Fields }>) {
  const records: CanonicalRecord[] = [];
  const rejected: ConnectorRecordRejection[] = [];
  for (const item of raw) {
    const result = validateCanonicalRecord({
      entity,
      externalId: item.id,
      sourceUpdatedAt: item.updatedAt ?? "2026-11-15T00:00:00.000Z",
      fields: item.fields,
    });
    if (result.record) records.push(result.record);
    else {
      rejected.push({
        entity,
        sourceRef: item.id,
        code: result.violations[0]?.code ?? "INVALID",
        reason: result.violations.map((v) => v.code).join(","),
      });
    }
  }
  return { records, rejected };
}

let runSeq = 0;

async function sync(orgId: string, configId: string, entity: CanonicalEntity, raw: Array<{ id: string; updatedAt?: string; fields: Fields }>) {
  const db = getDb();
  await db.query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', $3, $4, 'test')
     ON CONFLICT (id) DO NOTHING`,
    [configId, orgId, `Kaynak ${configId}`, JSON.stringify(restConfig(entity))]
  );
  const runId = `run-agg-${++runSeq}`;
  await db.query(
    "INSERT INTO connector_sync_runs (id, org_id, config_id, status) VALUES ($1, $2, $3, 'running')",
    [runId, orgId, configId]
  );
  const { records, rejected } = validate(entity, raw);
  const result = await commitConnectorSync({
    orgId,
    configId,
    configName: `Kaynak ${configId}`,
    config: restConfig(entity),
    runId,
    records,
    rejected,
    pages: 1,
    readCount: raw.length,
    skippedCount: 0,
    checkpoint: null,
    warnings: [],
    sourceSchema: [],
    mappingSuggestions: [],
  });
  return { ...result, rejected };
}

/** Org + keşif kanıtı (ayrı tohum konnektörü) + onaylı sektör profili. */
async function orgWithPack(orgId: string, packId: string, entity: CanonicalEntity, seed: Fields) {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [orgId, orgId]);
  await db.query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', 'Tohum', $3, 'test')`,
    [`seed-${orgId}`, orgId, JSON.stringify(restConfig(entity))]
  );
  await db.query(
    `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data, source_updated_at)
     VALUES ($1, $2, $3, $4, 'seed-1', $5, '2026-09-01T00:00:00Z')`,
    [`seed-rec-${orgId}`, orgId, `seed-${orgId}`, entity, JSON.stringify({ fields: seed })]
  );
  const confirmed = await confirmBusinessProfile({ orgId, packId, acknowledgeConfidence: true, actor: "test" });
  expect(confirmed.profile.industryPackId).toBe(packId);
}

async function kpiRows(orgId: string, label: string) {
  const r = await getDb().query<{ id: string; value: string; created_at: string | Date; external_id: string | null; entity: string | null; definition_hash: string | null }>(
    `SELECT id, value, created_at, external_id, entity, definition_hash
       FROM kpi_values WHERE org_id = $1 AND label = $2 ORDER BY created_at ASC`,
    [orgId, label]
  );
  return r.rows.map((row) => ({
    ...row,
    value: Number(row.value),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
  }));
}

async function origin(orgId: string, label: string) {
  return (await listKpiAggregateObservations(orgId, { label })).sort((a, b) => a.periodKey.localeCompare(b.periodKey));
}

beforeAll(async () => {
  await migrate();
});

describe("gıda/fırın: üretim partisi → dönemsel verim ve fire", () => {
  const ORG = "org-agg-food";
  const batch = (id: string, date: string, output: number, input: number, waste: number, unit = "kg") => ({
    id,
    fields: { batch_date: date, line: "L1", output_weight: output, raw_material_input: input, raw_material_waste: waste, weight_unit: unit, good_units: 95, planned_units: 100 },
  });

  beforeAll(async () => {
    await orgWithPack(ORG, "food_bakery", "production_batch", batch("x", "2026-09-01", 1, 1, 0).fields);
  });

  it("partiler aylık toplanır, kg'a çevrilir ve tam dönemler seriye yazılır", async () => {
    const result = await sync(ORG, "cfg-food", "production_batch", [
      batch("B-1", "2026-10-03", 920, 1000, 30),
      batch("B-2", "2026-10-17", 450_000, 500_000, 20_000, "g"),
      batch("B-3", "2026-11-04", 880, 1000, 60),
    ]);
    expect(result.written).toBe(3);
    expect(result.promotion.aggregatedObservationCount).toBeGreaterThan(0);

    const yieldRows = await kpiRows(ORG, kpiName("food_bakery", "food_production_yield"));
    expect(yieldRows.map((row) => [row.created_at, row.external_id])).toEqual([
      ["2026-09-30T21:00:00.000Z", "aggregate:month"],
      ["2026-10-31T21:00:00.000Z", "aggregate:month"],
    ]);
    expect(yieldRows[0].value).toBeCloseTo((1370 / 1500) * 100, 9);
    expect(yieldRows[1].value).toBe(88);
    expect(yieldRows[0].definition_hash).toMatch(/^[0-9a-f]{32}$/);

    const waste = await kpiRows(ORG, kpiName("food_bakery", "raw_material_waste_rate"));
    expect(waste.map((row) => row.value)).toEqual([(50 / 1500) * 100, 6]);

    const october = (await origin(ORG, kpiName("food_bakery", "food_production_yield")))[0];
    expect(october).toMatchObject({
      periodKey: "2026-10",
      timezone: "Europe/Istanbul",
      granularity: "month",
      status: "complete",
      recordsUsed: 2,
      recordsExcluded: 0,
      configId: "cfg-food",
      entity: "production_batch",
      contractKey: "food_bakery:food_production_yield",
      kpiValueId: yieldRows[0].id,
    });
    expect(october.detail.sourceRecordIds).toEqual(["B-1", "B-2"]);
    expect(october.detail.sourceRecordsHash).toMatch(/^[0-9a-f]{64}$/);

    // Kaynak enerji/maliyet alanı hiç taşımıyor: bu KPI'lar için her dönem
    // "hesaplanamadı" gürültüsü üretilmez, hiç değerlendirilmez.
    expect(await origin(ORG, kpiName("food_bakery", "energy_intensity"))).toEqual([]);
    expect(await origin(ORG, kpiName("food_bakery", "food_unit_production_cost"))).toEqual([]);
  });

  it("aynı ham kayıtların yeniden işlenmesi çift KPI değeri üretmez", async () => {
    const label = kpiName("food_bakery", "food_production_yield");
    const before = await kpiRows(ORG, label);
    const originBefore = await origin(ORG, label);
    await sync(ORG, "cfg-food", "production_batch", [
      batch("B-1", "2026-10-03", 920, 1000, 30),
      batch("B-2", "2026-10-17", 450_000, 500_000, 20_000, "g"),
      batch("B-3", "2026-11-04", 880, 1000, 60),
    ]);
    const after = await kpiRows(ORG, label);
    expect(after).toEqual(before);
    expect((await origin(ORG, label)).map((o) => [o.id, o.value])).toEqual(originBefore.map((o) => [o.id, o.value]));
  });

  it("geç gelen ve güncellenen kayıt yalnızca kendi dönemini deterministik yeniden hesaplar", async () => {
    const label = kpiName("food_bakery", "food_production_yield");
    const before = await kpiRows(ORG, label);
    // Ekim'e geç gelen parti + Kasım partisinin güncel sürümü, tek senkronda.
    await sync(ORG, "cfg-food", "production_batch", [
      { ...batch("B-4", "2026-10-28", 500, 500, 0), updatedAt: "2026-11-20T00:00:00.000Z" },
      { ...batch("B-3", "2026-11-04", 900, 1000, 40), updatedAt: "2026-11-20T00:00:00.000Z" },
    ]);
    const after = await kpiRows(ORG, label);
    expect(after.map((row) => row.id)).toEqual(before.map((row) => row.id));
    expect(after[0].value).toBeCloseTo((1870 / 2000) * 100, 9);
    expect(after[1].value).toBe(90);
    const october = (await origin(ORG, label))[0];
    expect(october.recordsUsed).toBe(3);
    expect(october.detail.sourceRecordIds).toEqual(["B-1", "B-2", "B-4"]);
  });

  it("güncelleme dönemi hesaplanamaz yaparsa önceki değer geri çekilir ve nedeni saklanır", async () => {
    const label = kpiName("food_bakery", "food_production_yield");
    await sync(ORG, "cfg-food", "production_batch", [
      { ...batch("B-3", "2026-11-04", 900, 1000, 40, "lbs?"), updatedAt: "2026-11-25T00:00:00.000Z" },
    ]);
    const rows = await kpiRows(ORG, label);
    expect(rows.map((row) => row.created_at)).toEqual(["2026-09-30T21:00:00.000Z"]);
    const november = (await origin(ORG, label))[1];
    expect(november).toMatchObject({ periodKey: "2026-11", status: "not_calculable", value: null, kpiValueId: null });
    expect(november.reasons).toEqual(["no_valid_records"]);
    expect(november.detail.exclusions).toEqual({ incompatible_unit: 1 });
  });
});

describe("lojistik: sevkiyat → ağırlıklı zamanında teslimat", () => {
  const ORG = "org-agg-logistics";
  const ship = (id: string, carrier: string, promised: string, delivered: string | null, extra: Fields = {}) => ({
    id,
    fields: { carrier, promised_date: promised, delivered_date: delivered, ...extra },
  });

  beforeAll(async () => {
    await orgWithPack(ORG, "logistics", "shipment", ship("x", "A", "2026-09-01", "2026-09-01").fields);
  });

  it("oran Σ zamanında / Σ teslimat; taşıyıcı kırılımı kökende", async () => {
    await sync(ORG, "cfg-ship", "shipment", [
      ship("S-1", "A", "2026-10-10", "2026-10-10T12:00:00.000Z", { shipment_cost: 100, currency: "TRY" }),
      ship("S-2", "B", "2026-10-11", "2026-10-12T08:00:00.000Z", { shipment_cost: 200, currency: "TRY" }),
      ship("S-3", "B", "2026-10-11", "2026-10-13T08:00:00.000Z", { shipment_cost: 300, currency: "TRY" }),
      ship("S-4", "B", "2026-10-15", "2026-10-14T08:00:00.000Z", { shipment_cost: 400, currency: "TRY" }),
      ship("S-5", "A", "2026-10-20", null),
    ]);
    const label = kpiName("logistics", "logistics_on_time_delivery");
    const rows = await kpiRows(ORG, label);
    expect(rows.map((row) => row.value)).toEqual([50]);
    const [october] = await origin(ORG, label);
    expect(october.recordsUsed).toBe(4);
    expect((october.detail.groups as Array<{ group: { carrier: string }; value: number }>).map((g) => g.group.carrier)).toEqual(["A", "B"]);
    expect((await kpiRows(ORG, kpiName("logistics", "cost_per_shipment"))).map((row) => row.value)).toEqual([250]);
  });

  it("farklı para birimi aynı dönemde birleştirilmez; değer yazılmaz", async () => {
    await sync(ORG, "cfg-ship", "shipment", [
      ship("S-6", "A", "2026-10-25", "2026-10-25T08:00:00.000Z", { shipment_cost: 50, currency: "EUR" }),
    ]);
    const label = kpiName("logistics", "cost_per_shipment");
    expect(await kpiRows(ORG, label)).toEqual([]);
    const [october] = await origin(ORG, label);
    expect(october).toMatchObject({ status: "not_calculable", reasons: ["incompatible_currency"], value: null });
    // Para birimi gerektirmeyen OTD etkilenmez.
    expect((await kpiRows(ORG, kpiName("logistics", "logistics_on_time_delivery"))).map((row) => row.value)).toEqual([60]);
  });
});

describe("havacılık: uçuş bacağı → OTP ve yolcu doluluk oranı", () => {
  const ORG = "org-agg-aviation";
  const leg = (id: string, fields: Fields) => ({
    id,
    fields: { scheduled_departure: "2026-10-01T08:00:00.000Z", origin: "IST", destination: "ESB", ...fields },
  });

  beforeAll(async () => {
    await orgWithPack(ORG, "aviation", "flight_leg", leg("x", { flight_number: "X", status: "operated", seats_offered: 1, passengers: 1 }).fields);
  });

  it("15 dk toleranslı dakiklik ve RPK/ASK doluluk; aynı uçuşun ikinci kopyası dışlanır", async () => {
    await sync(ORG, "cfg-flight", "flight_leg", [
      leg("F-1", { flight_number: "AB1", status: "operated", actual_departure: "2026-10-01T08:10:00.000Z", seats_offered: 180, passengers: 150, distance: 1000 }),
      leg("F-2", { flight_number: "AB2", status: "operated", actual_departure: "2026-10-01T08:30:00.000Z", seats_offered: 200, passengers: 180, distance: 500 }),
      leg("F-3", { flight_number: "AB3", status: "cancelled" }),
      leg("F-4", { flight_number: "AB4", status: "operated", actual_departure: "2026-10-01T08:00:00.000Z", seats_offered: 100, passengers: 90, distance: 400 }),
      leg("F-4b", { flight_number: "AB4", status: "operated", actual_departure: "2026-10-01T08:00:00.000Z", seats_offered: 100, passengers: 90, distance: 400 }),
    ]);
    const otp = await kpiRows(ORG, kpiName("aviation", "on_time_departure_rate"));
    expect(otp).toEqual([]);
    const [otpOrigin] = await origin(ORG, kpiName("aviation", "on_time_departure_rate"));
    // İki kopya belirsiz: tam olmayan dönem seriye yazılmaz, ama değer ve neden saklanır.
    expect(otpOrigin).toMatchObject({ status: "partial", recordsUsed: 2, recordsExcluded: 2, reasons: ["records_excluded"], value: 50 });
    expect(otpOrigin.detail.exclusions).toEqual({ ambiguous_duplicate: 2 });

    // Kaynak düzeltir: kopya kayıt kaldırılamaz ama gerçek kimlikle güncellenir.
    await sync(ORG, "cfg-flight", "flight_leg", [
      { ...leg("F-4b", { flight_number: "AB5", status: "operated", actual_departure: "2026-10-01T08:05:00.000Z", seats_offered: 100, passengers: 80, distance: 400 }), updatedAt: "2026-11-20T00:00:00.000Z" },
    ]);
    expect((await kpiRows(ORG, kpiName("aviation", "on_time_departure_rate"))).map((row) => row.value)).toEqual([75]);
    const lf = await kpiRows(ORG, kpiName("aviation", "passenger_load_factor"));
    expect(lf).toHaveLength(1);
    expect(lf[0].value).toBeCloseTo(((150_000 + 90_000 + 36_000 + 32_000) / (180_000 + 100_000 + 40_000 + 40_000)) * 100, 9);
  });
});

describe("kamu: hizmet talebi → SLA ve çözüm süresi", () => {
  const ORG = "org-agg-public";
  const req = (id: string, fields: Fields) => ({ id, fields: { unit: "Fen", ...fields } });

  beforeAll(async () => {
    await orgWithPack(ORG, "public_services", "service_request", req("x", { created_at: "2026-09-01T00:00:00.000Z", resolved_at: "2026-09-02T00:00:00.000Z", sla_due_at: "2026-09-03T00:00:00.000Z" }).fields);
  });

  it("SLA uyumu ve ortalama çözüm süresi çözülen talepler üzerinden", async () => {
    await sync(ORG, "cfg-req", "service_request", [
      req("R-1", { created_at: "2026-10-01T09:00:00.000Z", resolved_at: "2026-10-01T13:00:00.000Z", sla_due_at: "2026-10-02T00:00:00.000Z" }),
      req("R-2", { created_at: "2026-10-02T00:00:00.000Z", resolved_at: "2026-10-04T00:00:00.000Z", sla_due_at: "2026-10-03T00:00:00.000Z" }),
      req("R-3", { created_at: "2026-10-05T00:00:00.000Z", sla_due_at: "2026-10-06T00:00:00.000Z" }),
    ]);
    expect((await kpiRows(ORG, kpiName("public_services", "sla_compliance_rate"))).map((row) => row.value)).toEqual([50]);
    expect((await kpiRows(ORG, kpiName("public_services", "avg_request_resolution_time"))).map((row) => row.value)).toEqual([26]);
    expect((await kpiRows(ORG, kpiName("public_services", "request_resolution_rate"))).map((row) => row.value)).toEqual([(2 / 3) * 100]);
  });
});

describe("sağlık: yalnızca anonim birim dönem özetleri", () => {
  const ORG = "org-agg-health";
  const unit = (id: string, fields: Fields) => ({ id, fields: { department: "Acil", ...fields } });

  beforeAll(async () => {
    await orgWithPack(ORG, "healthcare", "care_unit_period", unit("x", { period_start: "2026-09-01", period_end: "2026-09-30", patients_served: 1, total_wait_minutes: 1 }).fields);
  });

  it("hasta ağırlıklı bekleme süresi; kişisel veri içeren kayıt saklanmaz ve sayılmaz", async () => {
    const result = await sync(ORG, "cfg-care", "care_unit_period", [
      unit("C-1", { period_start: "2026-10-01", period_end: "2026-10-15", patients_served: 100, total_wait_minutes: 3000 }),
      unit("C-2", { period_start: "2026-10-16", period_end: "2026-10-31", patients_served: 50, total_wait_minutes: 2500 }),
      unit("C-3", { period_start: "2026-10-16", period_end: "2026-10-31", patients_served: 1, total_wait_minutes: 900, patient_id: "H-123", tckn: "00000000000" }),
    ]);
    expect(result.written).toBe(2);
    expect(result.rejected).toEqual([expect.objectContaining({ sourceRef: "C-3", code: "PERSONAL_DATA_FIELD" })]);

    const label = kpiName("healthcare", "avg_patient_wait_time");
    const rows = await kpiRows(ORG, label);
    expect(rows).toHaveLength(1);
    expect(rows[0].value).toBeCloseTo(5500 / 150, 9);

    const stored = await getDb().query<{ external_id: string; data: unknown }>(
      "SELECT external_id, data FROM connector_records WHERE org_id = $1 AND config_id = 'cfg-care' ORDER BY external_id",
      [ORG]
    );
    expect(stored.rows.map((row) => row.external_id)).toEqual(["C-1", "C-2"]);
    expect(JSON.stringify(stored.rows)).not.toMatch(/H-123|patient_id|tckn/);
    const provenance = JSON.stringify(await origin(ORG, label));
    expect(provenance).not.toMatch(/H-123|C-3/);
  });
});

describe("mevcut paketler: konnektör gözlem zamanına göre dönem toplamı", () => {
  const cases: Array<{ org: string; packId: string; entity: CanonicalEntity; kpiId: string; seed: Fields; records: Array<{ id: string; updatedAt: string; fields: Fields }>; expected: number }> = [
    {
      org: "org-agg-mfg",
      packId: "manufacturing",
      entity: "product",
      kpiId: "first_pass_yield",
      seed: { good_units: 1, total_units: 1, scrap_units: 0, planned_production_time: 1, downtime_minutes: 0 },
      records: [
        { id: "P-1", updatedAt: "2026-10-05T10:00:00.000Z", fields: { good_units: 90, total_units: 100 } },
        { id: "P-2", updatedAt: "2026-10-06T10:00:00.000Z", fields: { good_units: 290, total_units: 300 } },
      ],
      expected: 95,
    },
    {
      org: "org-agg-retail",
      packId: "retail",
      entity: "order",
      kpiId: "conversion_rate",
      seed: { units_sold: 1, transactions: 1, footfall: 1, net_sales: 1, stockout_units: 0 },
      records: [
        { id: "D-1", updatedAt: "2026-10-05T10:00:00.000Z", fields: { transactions: 20, footfall: 100 } },
        { id: "D-2", updatedAt: "2026-10-06T10:00:00.000Z", fields: { transactions: 10, footfall: 300 } },
      ],
      expected: 7.5,
    },
    {
      org: "org-agg-bank",
      packId: "banking",
      entity: "account",
      kpiId: "npl_ratio",
      seed: { non_performing_loans: 1, total_loans: 10, total_deposits: 10, interest_income: 1 },
      records: [
        { id: "BR-1", updatedAt: "2026-10-15T00:00:00.000Z", fields: { non_performing_loans: 30, total_loans: 100 } },
        { id: "BR-2", updatedAt: "2026-10-31T12:00:00.000Z", fields: { non_performing_loans: 5, total_loans: 100 } },
        { id: "BR-3", updatedAt: "2026-10-31T12:00:00.000Z", fields: { non_performing_loans: 15, total_loans: 300 } },
      ],
      expected: 5,
    },
    {
      org: "org-agg-tech",
      packId: "technology",
      entity: "customer",
      kpiId: "cloud_cost_ratio",
      seed: { mrr: 1, cloud_cost: 1, revenue: 1, churned_customers: 0 },
      records: [
        { id: "T-1", updatedAt: "2026-10-05T10:00:00.000Z", fields: { cloud_cost: 10, revenue: 100 } },
        { id: "T-2", updatedAt: "2026-10-06T10:00:00.000Z", fields: { cloud_cost: 50, revenue: 200 } },
      ],
      expected: 20,
    },
  ];

  for (const testCase of cases) {
    it(`${testCase.packId}: ${testCase.kpiId} dönem toplamlarından hesaplanır`, async () => {
      await orgWithPack(testCase.org, testCase.packId, testCase.entity, testCase.seed);
      await sync(testCase.org, `cfg-${testCase.org}`, testCase.entity, testCase.records);
      const label = kpiName(testCase.packId, testCase.kpiId);
      const rows = await kpiRows(testCase.org, label);
      expect(rows).toHaveLength(1);
      expect(rows[0].value).toBeCloseTo(testCase.expected, 9);
      expect(rows[0].external_id).toBe("aggregate:month");
      const [october] = await origin(testCase.org, label);
      expect(october).toMatchObject({ periodKey: "2026-10", status: "complete" });
      // Kayıt başına seri yazılmaz: aynı etiket tek, dönemsel seridir.
      const perRecord = await getDb().query(
        "SELECT 1 FROM kpi_values WHERE org_id = $1 AND label = $2 AND external_id NOT LIKE 'aggregate:%'",
        [testCase.org, label]
      );
      expect(perRecord.rows).toHaveLength(0);
    });
  }

  it("yapılandırma gerektiren KPI için sayı uydurulmaz", async () => {
    await sync("org-agg-retail", "cfg-org-agg-retail-2", "order", [
      { id: "D-9", updatedAt: "2026-10-07T10:00:00.000Z", fields: { net_sales: 1000, active_stores: 4 } },
    ]);
    const rows = await kpiRows("org-agg-retail", kpiName("retail", "sales_per_store"));
    expect(rows.every((row) => row.external_id !== "aggregate:month")).toBe(true);
    expect(await origin("org-agg-retail", kpiName("retail", "sales_per_store"))).toEqual([]);
  });
});

describe("kiracı izolasyonu ve tahmin serisi", () => {
  it("aynı kaynak kimlikleri iki org'da karışmaz", async () => {
    const A = "org-agg-iso-a";
    const B = "org-agg-iso-b";
    const seed = { batch_date: "2026-09-01", output_weight: 1, raw_material_input: 1, raw_material_waste: 0 };
    await orgWithPack(A, "food_bakery", "production_batch", seed);
    await orgWithPack(B, "food_bakery", "production_batch", seed);
    const rec = (output: number) => [{ id: "B-1", fields: { batch_date: "2026-10-03", output_weight: output, raw_material_input: 100, raw_material_waste: 0 } }];
    await sync(A, "cfg-iso-a", "production_batch", rec(90));
    await sync(B, "cfg-iso-b", "production_batch", rec(70));
    const label = kpiName("food_bakery", "food_production_yield");
    expect((await kpiRows(A, label)).map((row) => row.value)).toEqual([90]);
    expect((await kpiRows(B, label)).map((row) => row.value)).toEqual([70]);
    const originA = await listKpiAggregateObservations(A);
    expect(originA.length).toBeGreaterThan(0);
    expect(originA.every((row) => row.configId === "cfg-iso-a")).toBe(true);
    expect(JSON.stringify(await listKpiAggregateObservations(B))).not.toContain("cfg-iso-a");
  });

  it("tahmin serisi toplulaştırılmış seri varken kayıt başına satırları karıştırmaz", async () => {
    const ORG = "org-agg-iso-a";
    const label = kpiName("food_bakery", "food_production_yield");
    const dataset = await getDb().query<{ dataset_id: string }>(
      "SELECT dataset_id FROM kpi_values WHERE org_id = $1 AND label = $2 LIMIT 1",
      [ORG, label]
    );
    const datasetId = dataset.rows[0].dataset_id;
    // Toplulaştırma öncesinden kalmış kayıt başına konnektör satırı ve elle girilmiş nokta.
    await getDb().query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, entity, external_id)
       VALUES ('legacy-per-record', $1, $3, $2, '12', '2026-10-05T00:00:00Z', 'production_batch', 'B-old')`,
      [ORG, label, datasetId]
    );
    await getDb().query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at)
       VALUES ('manual-entry', $1, $3, $2, '91', '2026-12-01T00:00:00Z')`,
      [ORG, label, datasetId]
    );
    const series = await getKpiSeries(ORG, label);
    expect(series.values).toEqual([90, 91]);
  });
});
