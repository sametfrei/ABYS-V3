import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { CanonicalRecord, RestConnectorConfig } from "../src/lib/connectors/types";

/**
 * Veri bütünlüğü: (1) kaynak sürüm politikası: eski sürüm güncel kaydı ezemez;
 * (2) seri kimliği: aynı etiketli farklı konnektör kaynakları açık sözleşme
 * olmadan tek seride birleşmez. Gerçek repository + transaction akışı
 * (commitConnectorSync → connector_records → toplulaştırma → kpi_values →
 * tahmin serisi) kullanılır. Veri sentetiktir. ABYS_DB_BACKEND=postgres ile
 * izole PostgreSQL'de gerçek eşzamanlı transaction'larla çalışır.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-data-integrity-${process.pid}-${randomUUID()}`);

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

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { confirmBusinessProfile } = await import("../src/lib/db/repos/business-context");
const { commitConnectorSync } = await import("../src/lib/db/repos/connector-sync");
const { upsertCanonicalRecordsVersioned } = await import("../src/lib/db/repos/connectors");
const { listKpiAggregateObservations } = await import("../src/lib/db/repos/kpi-aggregation");
const { getKpiSeries, listKpiLabels, getAllKpiSeries } = await import("../src/lib/db/repos/forecast");
const { recordKpiValues } = await import("../src/lib/db/repos/kpi-values");
const { upsertKpiSeriesMergeContract, deleteKpiSeriesMergeContract, KpiSeriesMergeError } = await import(
  "../src/lib/db/repos/kpi-series-merge"
);
const { connectorDatasetId } = await import("../src/lib/db/repos/connector-dataset");
const { getPack } = await import("../src/lib/industry/packs");
const forecastRoute = await import("../src/app/api/forecast/route");
const mergeRoute = await import("../src/app/api/kpi-series-merge/route");

const YIELD = getPack("food_bakery")!.kpis.find((kpi) => kpi.id === "food_production_yield")!.name;

const config: RestConnectorConfig = {
  kind: "rest",
  baseUrl: "https://erp.example.test",
  path: "/batches",
  authType: "none",
  entity: "production_batch",
  idField: "id",
  fieldMap: {},
  pagination: { type: "none" },
};

function batch(id: string, updatedAt: string | null, output: number, date = "2026-11-04", input = 1000): CanonicalRecord {
  return {
    entity: "production_batch",
    externalId: id,
    sourceUpdatedAt: updatedAt,
    fields: { batch_date: date, line: "L1", output_weight: output, raw_material_input: input, raw_material_waste: 10 },
  };
}

let seq = 0;

async function ensureConfig(orgId: string, configId: string) {
  await getDb().query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', $3, $4, 'test') ON CONFLICT (id) DO NOTHING`,
    [configId, orgId, `Kaynak ${configId}`, JSON.stringify(config)]
  );
}

async function sync(orgId: string, configId: string, records: CanonicalRecord[]) {
  await ensureConfig(orgId, configId);
  const runId = `run-di-${++seq}-${randomUUID().slice(0, 8)}`;
  await getDb().query(
    "INSERT INTO connector_sync_runs (id, org_id, config_id, status) VALUES ($1, $2, $3, 'running')",
    [runId, orgId, configId]
  );
  return commitConnectorSync({
    orgId,
    configId,
    configName: `Kaynak ${configId}`,
    config,
    runId,
    records,
    rejected: [],
    pages: 1,
    readCount: records.length,
    skippedCount: 0,
    checkpoint: null,
    warnings: [],
    sourceSchema: [],
    mappingSuggestions: [],
  });
}

async function orgWithFoodPack(orgId: string) {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [orgId]);
  await ensureConfig(orgId, `seed-${orgId}`);
  await db.query(
    `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data, source_updated_at)
     VALUES ($1, $2, $3, 'production_batch', 'seed', $4, '2026-08-01T00:00:00Z')`,
    [
      `seedrec-${orgId}`,
      orgId,
      `seed-${orgId}`,
      JSON.stringify({ fields: { batch_date: "2026-08-01", output_weight: 1, raw_material_input: 1, raw_material_waste: 0 } }),
    ]
  );
  await confirmBusinessProfile({ orgId, packId: "food_bakery", acknowledgeConfidence: true, actor: "test" });
}

async function stored(orgId: string, configId: string, externalId: string) {
  const r = await getDb().query<{ data: { fields: Record<string, unknown> } | string; source_updated_at: string | Date | null }>(
    `SELECT data, source_updated_at FROM connector_records
      WHERE org_id = $1 AND config_id = $2 AND entity = 'production_batch' AND external_id = $3`,
    [orgId, configId, externalId]
  );
  const row = r.rows[0];
  const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
  return {
    fields: data.fields,
    sourceUpdatedAt: row.source_updated_at ? new Date(row.source_updated_at).toISOString() : null,
  };
}

async function issues(orgId: string, configId: string, code: string) {
  const r = await getDb().query<{ source_ref: string; payload: unknown }>(
    `SELECT source_ref, payload FROM data_quality_issues WHERE org_id = $1 AND source = $2 AND code = $3`,
    [orgId, `connector:${configId}`, code]
  );
  return r.rows;
}

async function yieldValues(orgId: string, configId: string) {
  const r = await getDb().query<{ value: string; created_at: string | Date }>(
    `SELECT value, created_at FROM kpi_values WHERE org_id = $1 AND label = $2 AND dataset_id = $3 ORDER BY created_at`,
    [orgId, YIELD, connectorDatasetId(orgId, configId)]
  );
  return r.rows.map((row) => Number(row.value));
}

beforeAll(async () => {
  await migrate();
});

describe("1. kaynak sürüm politikası: eski sürüm güncel kaydı ezemez", () => {
  const ORG = "org-di-version";
  const CFG = "cfg-di-version";

  beforeAll(async () => {
    await orgWithFoodPack(ORG);
  });

  it("önce güncel, sonra eski sürüm: kayıt, KPI ve köken güncel kalır; ret izlenir", async () => {
    const first = await sync(ORG, CFG, [batch("B-1", "2026-11-20T10:00:00.000Z", 900)]);
    expect(first.written).toBe(1);
    expect(await yieldValues(ORG, CFG)).toEqual([90]);

    const late = await sync(ORG, CFG, [batch("B-1", "2026-11-05T10:00:00.000Z", 500)]);
    expect(late.written).toBe(0);
    expect(late.sourceVersion.rejected).toEqual([
      {
        entity: "production_batch",
        externalId: "B-1",
        code: "STALE_SOURCE_VERSION",
        incomingSourceUpdatedAt: "2026-11-05T10:00:00.000Z",
        storedSourceUpdatedAt: "2026-11-20T10:00:00.000Z",
      },
    ]);
    expect(late.warnings.join(" ")).toContain("STALE_SOURCE_VERSION: 1");

    // Veritabanındaki güncel kayıt değişmedi.
    expect(await stored(ORG, CFG, "B-1")).toEqual({
      fields: expect.objectContaining({ output_weight: 900 }),
      sourceUpdatedAt: "2026-11-20T10:00:00.000Z",
    });
    // Toplulaştırma güncel veriyi kullanır.
    expect(await yieldValues(ORG, CFG)).toEqual([90]);
    const [november] = (await listKpiAggregateObservations(ORG, { label: YIELD })).filter((o) => o.configId === CFG);
    expect(november).toMatchObject({ periodKey: "2026-11", status: "complete", value: 90, recordsUsed: 1 });
    // Ret izlenebilir; eski sürüm geçmişe yazılmaz.
    const stale = await issues(ORG, CFG, "STALE_SOURCE_VERSION");
    expect(stale).toHaveLength(1);
    expect(stale[0].source_ref).toBe("B-1");
    const history = await getDb().query(
      "SELECT 1 FROM connector_record_history WHERE org_id = $1 AND config_id = $2 AND external_id = 'B-1'",
      [ORG, CFG]
    );
    expect(history.rows).toHaveLength(1);
    const run = await getDb().query<{ rejected_count: number; written_count: number }>(
      "SELECT rejected_count, written_count FROM connector_sync_runs WHERE org_id = $1 AND config_id = $2 ORDER BY started_at DESC LIMIT 1",
      [ORG, CFG]
    );
    expect(run.rows[0]).toMatchObject({ rejected_count: 1, written_count: 0 });
  });

  it("aynı eski sürüm tekrar gelirse sonuç ve inceleme kaydı değişmez", async () => {
    await sync(ORG, CFG, [batch("B-1", "2026-11-05T10:00:00.000Z", 500)]);
    expect(await issues(ORG, CFG, "STALE_SOURCE_VERSION")).toHaveLength(1);
    expect(await yieldValues(ORG, CFG)).toEqual([90]);
  });

  it("aynı sürümün tekrar işlenmesi değişiklik yok sayılır; yeni sürüm kabul edilir", async () => {
    const replay = await sync(ORG, CFG, [batch("B-1", "2026-11-20T10:00:00.000Z", 900)]);
    expect(replay.written).toBe(1);
    expect(replay.sourceVersion).toEqual({ unchanged: 1, rejected: [] });

    const newer = await sync(ORG, CFG, [batch("B-1", "2026-11-25T10:00:00.000Z", 950)]);
    expect(newer.sourceVersion.rejected).toEqual([]);
    expect(await yieldValues(ORG, CFG)).toEqual([95]);
  });

  it("eşit zaman damgasında farklı içerik: sonuç geliş sırasından bağımsızdır", async () => {
    const ts = "2026-11-10T00:00:00.000Z";
    await sync(ORG, "cfg-di-tie-x", [batch("T-1", ts, 700)]);
    const x = await sync(ORG, "cfg-di-tie-x", [batch("T-1", ts, 800)]);
    await sync(ORG, "cfg-di-tie-y", [batch("T-1", ts, 800)]);
    const y = await sync(ORG, "cfg-di-tie-y", [batch("T-1", ts, 700)]);
    const storedX = await stored(ORG, "cfg-di-tie-x", "T-1");
    const storedY = await stored(ORG, "cfg-di-tie-y", "T-1");
    expect(storedX).toEqual(storedY);
    // Tam olarak bir sıralamada gelen sürüm kaybeder ve çelişki olarak izlenir.
    const conflicts = [...x.sourceVersion.rejected, ...y.sourceVersion.rejected];
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].code).toBe("SOURCE_VERSION_CONFLICT");
    expect(await yieldValues(ORG, "cfg-di-tie-x")).toEqual(await yieldValues(ORG, "cfg-di-tie-y"));
  });

  it("zaman damgasız kayıt sürümlü kaydı ezemez; ayrıştırılamayan zaman yazılmaz", async () => {
    const unversioned = await upsertCanonicalRecordsVersioned(ORG, CFG, [batch("B-1", null, 10)]);
    expect(unversioned.rejected.map((item) => item.code)).toEqual(["UNVERSIONED_SOURCE_UPDATE"]);
    const invalid = await upsertCanonicalRecordsVersioned(ORG, CFG, [batch("B-9", "tarih-değil", 10)]);
    expect(invalid).toMatchObject({ written: 0, accepted: [] });
    expect(invalid.rejected.map((item) => item.code)).toEqual(["INVALID_SOURCE_TIMESTAMP"]);
    expect(await stored(ORG, CFG, "B-1")).toMatchObject({
      fields: expect.objectContaining({ output_weight: 950 }),
      sourceUpdatedAt: "2026-11-25T10:00:00.000Z",
    });
    const missing = await getDb().query(
      "SELECT 1 FROM connector_records WHERE org_id = $1 AND config_id = $2 AND external_id = 'B-9'",
      [ORG, CFG]
    );
    expect(missing.rows).toHaveLength(0);
    // Kaynak hiç sürüm vermiyorsa (saklı kayıt da sürümsüz) son yazan kazanır.
    await upsertCanonicalRecordsVersioned(ORG, CFG, [batch("U-1", null, 100)]);
    const second = await upsertCanonicalRecordsVersioned(ORG, CFG, [batch("U-1", null, 200)]);
    expect(second.rejected).toEqual([]);
    expect((await stored(ORG, CFG, "U-1")).fields.output_weight).toBe(200);
  });

  it("eşzamanlı senkronlarda en yeni sürüm kazanır, eski sürüm hiçbir sırada yazılmaz", async () => {
    const CC = "cfg-di-concurrent";
    await ensureConfig(ORG, CC);
    const versions = [3, 6, 1, 5, 2, 4].map((day) =>
      batch("C-1", `2026-11-0${day}T12:00:00.000Z`, 800 + day * 10, "2026-11-15")
    );
    const results = await Promise.all(versions.map((record) => sync(ORG, CC, [record])));
    expect(await stored(ORG, CC, "C-1")).toEqual({
      fields: expect.objectContaining({ output_weight: 860 }),
      sourceUpdatedAt: "2026-11-06T12:00:00.000Z",
    });
    expect(await yieldValues(ORG, CC)).toEqual([86]);
    const [observation] = (await listKpiAggregateObservations(ORG, { label: YIELD })).filter((o) => o.configId === CC);
    expect(observation).toMatchObject({ value: 86, recordsUsed: 1 });
    // Her sürüm ya yazıldı ya da izlenebilir biçimde reddedildi; toplam korunur.
    const written = results.reduce((sum, result) => sum + result.written, 0);
    const rejected = results.reduce((sum, result) => sum + result.sourceVersion.rejected.length, 0);
    expect(written + rejected).toBe(versions.length);
    expect(results.find((result) => result.written === 1 && result.sourceVersion.rejected.length === 0)).toBeDefined();
    for (const result of results) {
      for (const item of result.sourceVersion.rejected) expect(item.code).toBe("STALE_SOURCE_VERSION");
    }
  });
});

describe("2. aynı etiketli KPI'lar farklı kaynaklarda karışmaz", () => {
  const ORG = "org-di-series";
  const A = "cfg-di-plant-a";
  const B = "cfg-di-plant-b";
  const scopeA = () => `connector:${connectorDatasetId(ORG, A)}`;
  const scopeB = () => `connector:${connectorDatasetId(ORG, B)}`;
  let ceo = "";
  let analyst = "";

  beforeAll(async () => {
    await orgWithFoodPack(ORG);
    // Fabrika A: Ekim 90, Kasım 92. Fabrika B: Ekim 70, Kasım 72 (+ Aralık yalnız A'da yok).
    await sync(ORG, A, [
      batch("A-10", "2026-11-20T00:00:00.000Z", 900, "2026-10-05"),
      batch("A-11", "2026-11-20T00:00:00.000Z", 920, "2026-11-05"),
    ]);
    await sync(ORG, B, [
      batch("B-10", "2026-11-20T00:00:00.000Z", 700, "2026-10-06"),
      batch("B-11", "2026-11-20T00:00:00.000Z", 1440, "2026-11-06", 2000),
      batch("B-09", "2026-11-20T00:00:00.000Z", 600, "2026-09-06"),
    ]);
    await recordKpiValues(ORG, [{ label: YIELD, value: 85, observedAt: "2026-12-01T09:00:00.000Z" }]);

    const pw = hashPassword("parola-veri-butunlugu-1");
    for (const [id, role] of [
      ["di-ceo", "ceo"],
      ["di-analyst", "data_admin"],
    ] as const) {
      await getDb().query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, ORG, `${id}@di.test`, id, role, pw]
      );
    }
    ceo = await createSession("di-ceo", ORG);
    analyst = await createSession("di-analyst", ORG);
  });

  it("varsayılan seri belirsizdir: kaynaklar birleşmez, her kaynak ayrı okunur", async () => {
    const series = await getKpiSeries(ORG, YIELD);
    expect(series).toMatchObject({ resolution: "ambiguous", values: [], scope: null });
    expect(series.sources.map((source) => source.scope).sort()).toEqual(["org", scopeA(), scopeB()].sort());

    expect((await getKpiSeries(ORG, YIELD, 120, { scope: scopeA() })).values).toEqual([90, 92]);
    expect((await getKpiSeries(ORG, YIELD, 120, { scope: scopeB() })).values).toEqual([60, 70, 72]);
    // Elle girilen değer korunur ve kendi kapsamında okunur.
    expect((await getKpiSeries(ORG, YIELD, 120, { scope: "org" })).values).toEqual([85]);

    const [summary] = (await listKpiLabels(ORG)).filter((item) => item.label === YIELD);
    expect(summary).toMatchObject({ ambiguous: true, numericPoints: 0, totalPoints: 6 });
    expect((await getAllKpiSeries(ORG)).has(YIELD)).toBe(false);
  });

  it("tahmin API'si belirsiz seride kaynak seçimini ister, seçilen kaynakla çalışır", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    const ambiguous = await forecastRoute.GET(
      new NextRequest(`http://localhost/api/forecast?label=${encodeURIComponent(YIELD)}`)
    );
    const body = await ambiguous.json();
    expect(ambiguous.status).toBe(200);
    expect(body.forecast).toBeNull();
    expect(body.history.values).toEqual([]);
    expect(body.insufficiency.reason).toBe("ambiguous_sources");
    expect(body.series.ambiguous).toBe(true);

    const scoped = await forecastRoute.GET(
      new NextRequest(`http://localhost/api/forecast?label=${encodeURIComponent(YIELD)}&scope=${scopeB()}`)
    );
    expect((await scoped.json()).history.values).toEqual([60, 70, 72]);
    const bad = await forecastRoute.GET(
      new NextRequest(`http://localhost/api/forecast?label=${encodeURIComponent(YIELD)}&scope=connector:x`)
    );
    expect(bad.status).toBe(400);
  });

  it("açık pooled_measures sözleşmesiyle dönem toplamlarından yeniden hesaplanır", async () => {
    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: YIELD,
      method: "pooled_measures",
      configIds: [A, B],
      rationale: "İki fabrika aynı ürün grubunu üretir; verim kurum düzeyinde Σçıktı/Σhammadde.",
      actor: "test",
    });
    const series = await getKpiSeries(ORG, YIELD);
    expect(series.resolution).toBe("merged");
    // Ekim: (900+700)/(1000+1000) = 80. Kasım: (920+1440)/(1000+2000) = 78,67
    // (oranların ortalaması 82 olurdu). Eylül yalnız B'de: birleşik değer yok.
    // Elle girilen 85 korunur.
    expect(series.values[0]).toBe(80);
    expect(series.values[1]).toBeCloseTo((2360 / 3000) * 100, 9);
    expect(series.values[2]).toBe(85);
    expect(series.values).toHaveLength(3);
    expect(series.mergeExcludedPeriods).toBe(1);
    expect(series.mergeContract).toMatchObject({ method: "pooled_measures", configIds: [A, B].sort() });

    const [summary] = (await listKpiLabels(ORG)).filter((item) => item.label === YIELD);
    expect(summary).toMatchObject({ ambiguous: false, resolution: "merged", numericPoints: 3 });
    // Kaynaklar yine ayrı ayrı okunabilir.
    expect((await getKpiSeries(ORG, YIELD, 120, { scope: scopeA() })).values).toEqual([90, 92]);
  });

  it("union sözleşmesi aynı döneme ait iki toplulaştırılmış değeri birleştirmez", async () => {
    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: YIELD,
      method: "union",
      configIds: [A, B],
      rationale: "Union denemesi: aynı dönemdeki toplulaştırılmış değerler çakışır.",
      actor: "test",
    });
    const series = await getKpiSeries(ORG, YIELD);
    // Ekim ve Kasım iki kaynakta da var → 4 nokta dışlanır; Eylül (yalnız B) ve elle 85 kalır.
    expect(series.values).toEqual([60, 85]);
    expect(series.mergeExcludedPeriods).toBe(4);
    expect(await deleteKpiSeriesMergeContract(ORG, YIELD)).toBe(true);
    expect((await getKpiSeries(ORG, YIELD)).resolution).toBe("ambiguous");
  });

  it("sözleşme başka kurumun konnektörünü içeremez; API yetkisi ve denetim kaydı uygulanır", async () => {
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ('org-di-foreign', 'x', 'other')");
    await ensureConfig("org-di-foreign", "cfg-di-foreign");
    await expect(
      upsertKpiSeriesMergeContract({
        orgId: ORG,
        label: YIELD,
        method: "pooled_measures",
        configIds: [A, "cfg-di-foreign"],
        rationale: "Yabancı kaynak denemesi reddedilmeli.",
        actor: "test",
      })
    ).rejects.toBeInstanceOf(KpiSeriesMergeError);

    const post = (session: string, body: unknown) => {
      nextHeaders.__setTestCookie(SESSION_COOKIE, session);
      return mergeRoute.POST(
        new NextRequest("http://localhost/api/kpi-series-merge", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      );
    };
    const body = {
      label: YIELD,
      method: "pooled_measures",
      configIds: [A, B],
      rationale: "Kurum düzeyinde birleşik verim; iki fabrika aynı ürün grubu.",
    };
    expect((await post(analyst, body)).status).toBe(403);
    expect((await post(ceo, { ...body, configIds: [A, "cfg-di-foreign"] })).status).toBe(400);
    const saved = await post(ceo, body);
    expect(saved.status).toBe(200);
    const audit = await getDb().query(
      "SELECT 1 FROM audit_events WHERE org_id = $1 AND type = 'kpi_series_merge_contract_saved'",
      [ORG]
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(1);
    expect((await getKpiSeries(ORG, YIELD)).resolution).toBe("merged");
  });

  it("tek kaynaklı mevcut davranış korunur: tek konnektör + elle giriş tek seridir", async () => {
    const SINGLE = "org-di-single";
    await orgWithFoodPack(SINGLE);
    await sync(SINGLE, "cfg-di-single", [batch("S-10", "2026-11-20T00:00:00.000Z", 900, "2026-10-05")]);
    await recordKpiValues(SINGLE, [{ label: YIELD, value: 91, observedAt: "2026-12-01T09:00:00.000Z" }]);
    const series = await getKpiSeries(SINGLE, YIELD);
    expect(series).toMatchObject({ resolution: "single", values: [90, 91] });
    const [summary] = (await listKpiLabels(SINGLE)).filter((item) => item.label === YIELD);
    expect(summary).toMatchObject({ ambiguous: false, numericPoints: 2 });
    expect((await getAllKpiSeries(SINGLE)).get(YIELD)?.values).toEqual([90, 91]);
  });
});
