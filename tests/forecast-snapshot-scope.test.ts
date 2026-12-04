import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Tahmin anlık görüntüsü kaynak kapsamı bütünlüğü: anlık görüntü alındığı
 * andaki kaynak kapsamını saklar; gerçekleşen değer yalnızca aynı kapsamdan
 * seçilir. Sentetik veri, gerçek repository/kalıcılık ve API akışı.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-snapshot-scope-${process.pid}-${randomUUID()}`);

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
const { connectorDatasetId } = await import("../src/lib/db/repos/connector-dataset");
const { getKpiSeries } = await import("../src/lib/db/repos/forecast");
const { upsertKpiSeriesMergeContract, deleteKpiSeriesMergeContract } = await import(
  "../src/lib/db/repos/kpi-series-merge"
);
const {
  ForecastSnapshotScopeError,
  insertForecastSnapshot,
  listForecastSnapshots,
  snapshotSourceFromSeries,
  summarizeSnapshots,
} = await import("../src/lib/db/repos/forecast-snapshots");
const snapshotsRoute = await import("../src/app/api/forecast/snapshots/route");
const captureRoute = await import("../src/app/api/forecast/snapshots/capture/route");
const forecastRoute = await import("../src/app/api/forecast/route");

const LABEL = "Sevkiyat Süresi";
const DAY = 86_400_000;
const T0 = Date.parse("2026-10-01T00:00:00.000Z");
const day = (n: number) => new Date(T0 + n * DAY).toISOString();
let seq = 0;

async function seedOrg(orgId: string) {
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'logistics')", [orgId]);
}

async function erp(orgId: string, configId: string, sourceLabel: string): Promise<string> {
  const db = getDb();
  await db.query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', $3, '{}', 'test')`,
    [configId, orgId, sourceLabel]
  );
  const datasetId = connectorDatasetId(orgId, configId);
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, 'logistics', $3, '{}', 'connector-sync')`,
    [datasetId, orgId, sourceLabel]
  );
  return datasetId;
}

async function value(orgId: string, datasetId: string, v: number, at: string) {
  await getDb().query(
    "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
    [`kv-snap-${++seq}`, orgId, datasetId, LABEL, String(v), at]
  );
}

/** Altı günlük geçmiş: gün 0..5, değerler base..base+5. */
async function history(orgId: string, datasetId: string, base: number, startDay = 0) {
  for (let i = 0; i < 6; i++) await value(orgId, datasetId, base + i, day(startDay + i));
}

/** Gerçek repository akışı: seri → kapsam → kayıt. Aralık sabit (P10–P90 = p50 ± 10). */
async function snapshot(orgId: string, scope?: string, p50 = 100) {
  const series = await getKpiSeries(orgId, LABEL, 120, scope ? { scope } : {});
  return insertForecastSnapshot({
    orgId,
    label: LABEL,
    model: "naive",
    evidence: "test",
    horizon: 1,
    seriesPoints: Math.max(6, series.numericPoints),
    p10: p50 - 10,
    p50,
    p90: p50 + 10,
    lastObservedAt: series.timestamps[series.timestamps.length - 1],
    createdBy: "test",
    source: snapshotSourceFromSeries(orgId, series),
  });
}

async function legacySnapshot(orgId: string, lastObservedAt: string, p50 = 100) {
  // Migration 59 öncesi satır: kapsam sütunları NULL.
  const id = `legacy-${++seq}`;
  await getDb().query(
    `INSERT INTO forecast_snapshots
       (id, org_id, label, model, evidence, horizon, series_points, p10, p50, p90, last_observed_at, created_by, created_at)
     VALUES ($1, $2, $3, 'naive', 'test', 1, 6, $4, $5, $6, $7, 'eski', $7)`,
    [id, orgId, LABEL, p50 - 10, p50, p50 + 10, lastObservedAt]
  );
  return id;
}

async function find(orgId: string, id: string) {
  const record = (await listForecastSnapshots({ orgId, label: LABEL, limit: 200 })).find((item) => item.id === id);
  expect(record).toBeTruthy();
  return record!;
}

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("anlık görüntü kaynak kimliği", () => {
  it("tek kaynak: kapsam, çözüm ve veri kümesi saklanır; gerçekleşen değer aynı kaynaktan", async () => {
    const ORG = "org-snap-single";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-single-a", "ERP A");
    await history(ORG, a, 95);
    const id = await snapshot(ORG);
    const row = await getDb().query<{
      series_scope: string;
      scope_resolution: string;
      source_scopes: string[] | string;
      dataset_id: string;
      merge_contract: unknown;
    }>("SELECT series_scope, scope_resolution, source_scopes, dataset_id, merge_contract FROM forecast_snapshots WHERE id = $1", [id]);
    const stored = row.rows[0];
    expect(stored).toMatchObject({
      series_scope: `connector:${a}`,
      scope_resolution: "single",
      dataset_id: a,
      merge_contract: null,
    });
    const scopes = typeof stored.source_scopes === "string" ? JSON.parse(stored.source_scopes) : stored.source_scopes;
    expect(scopes).toEqual([`connector:${a}`]);

    await value(ORG, a, 104, day(7));
    const record = await find(ORG, id);
    expect(record.evaluation).toMatchObject({ status: "evaluated", actual: 104, insideRange: true });
    expect(record.sourceScope).toMatchObject({ check: "verified", seriesScope: `connector:${a}`, datasetId: a });
  });

  it("iki ERP: varsayılan seri belirsizdir ve anlık görüntü alınamaz; açık kapsamda B'nin değeri karışmaz", async () => {
    const ORG = "org-snap-two";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-two-a", "ERP A");
    const b = await erp(ORG, "cfg-two-b", "ERP B");
    await history(ORG, a, 95);
    await history(ORG, b, 300);
    const ambiguous = await getKpiSeries(ORG, LABEL);
    expect(ambiguous.resolution).toBe("ambiguous");
    expect(() => snapshotSourceFromSeries(ORG, ambiguous)).toThrow(ForecastSnapshotScopeError);

    const id = await snapshot(ORG, `connector:${a}`);
    await value(ORG, b, 500, day(6)); // önce B gelir (aralık dışı, başka kaynak)
    await value(ORG, a, 101, day(8)); // sonra A
    const record = await find(ORG, id);
    expect(record.evaluation).toMatchObject({ status: "evaluated", actual: 101, insideRange: true });
    expect(record.sourceScope).toMatchObject({ check: "verified", seriesScope: `connector:${a}`, resolution: "explicit" });
  });

  it("A kaynağında anlık görüntü, gerçekleşen değer yalnız B'de: kapsam uyuşmazlığı, kalibrasyona girmez", async () => {
    const ORG = "org-snap-mismatch";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-mm-a", "ERP A");
    const b = await erp(ORG, "cfg-mm-b", "ERP B");
    await history(ORG, a, 95);
    await history(ORG, b, 95);
    const id = await snapshot(ORG, `connector:${a}`);
    await value(ORG, b, 100, day(7)); // aralık içinde olsa bile başka kaynak
    const records = await listForecastSnapshots({ orgId: ORG, label: LABEL });
    const record = records.find((item) => item.id === id)!;
    expect(record.evaluation).toMatchObject({ status: "scope_mismatch", actual: null, insideRange: null });
    expect(record.sourceScope).toMatchObject({
      check: "actual_from_other_source",
      actualSource: { scope: `connector:${b}`, sourceLabel: "ERP B" },
    });
    expect(summarizeSnapshots(records)).toMatchObject({ total: 1, evaluated: 0, pending: 0, scopeMismatch: 1, hits: 0 });
  });

  it("kaynak sonradan değişir: tek kaynakta alınan görüntü yeni kaynağın değeriyle ölçülmez", async () => {
    const ORG = "org-snap-switch";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-sw-a", "ERP A");
    await history(ORG, a, 95);
    const id = await snapshot(ORG); // varsayılan, tek kaynak (A)
    const b = await erp(ORG, "cfg-sw-b", "ERP B");
    await value(ORG, b, 99, day(7));
    expect((await getKpiSeries(ORG, LABEL)).resolution).toBe("ambiguous");
    expect((await find(ORG, id)).sourceScope.check).toBe("actual_from_other_source");

    // A'nın değeri gelince sabitlenen kapsamla değerlendirilir.
    await value(ORG, a, 120, day(9));
    const record = await find(ORG, id);
    expect(record.evaluation).toMatchObject({ status: "evaluated", actual: 120, insideRange: false });
    expect(record.sourceScope.check).toBe("verified");
  });
});

describe("birleştirme sözleşmesi değişince eski kapsam korunur", () => {
  const ORG = "org-snap-contract";
  let a: string;
  let b: string;

  beforeAll(async () => {
    await seedOrg(ORG);
    a = await erp(ORG, "cfg-ct-a", "ERP A");
    b = await erp(ORG, "cfg-ct-b", "ERP B");
    await history(ORG, a, 95);
    await history(ORG, b, 95, 0);
  });

  it("sözleşme sonradan oluşturulursa tek kaynakta alınan görüntü o kaynakta kalır", async () => {
    const id = await snapshot(ORG, `connector:${a}`);
    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: LABEL,
      method: "union",
      configIds: ["cfg-ct-a", "cfg-ct-b"],
      rationale: "test",
      actor: "test",
    });
    await value(ORG, b, 500, day(6));
    await value(ORG, a, 102, day(7));
    const record = await find(ORG, id);
    expect(record.sourceScope).toMatchObject({ seriesScope: `connector:${a}`, check: "verified" });
    expect(record.evaluation).toMatchObject({ status: "evaluated", actual: 102 });
    await deleteKpiSeriesMergeContract(ORG, LABEL);
  });

  it("birleşik görüntü sözleşmeyi sabitler; sözleşme kaldırılır veya değişirse karşılaştırma yapılmaz", async () => {
    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: LABEL,
      method: "union",
      configIds: ["cfg-ct-a", "cfg-ct-b"],
      rationale: "test",
      actor: "test",
    });
    const id = await snapshot(ORG, undefined, 300);
    const stored = (await find(ORG, id)).sourceScope;
    expect(stored).toMatchObject({
      seriesScope: "merged",
      resolution: "merged",
      datasetId: null,
      mergeContract: { method: "union", configIds: ["cfg-ct-a", "cfg-ct-b"] },
    });
    expect([...stored.sourceScopes].sort()).toEqual([`connector:${a}`, `connector:${b}`].sort());

    await value(ORG, a, 305, day(20));
    expect((await find(ORG, id)).evaluation).toMatchObject({ status: "evaluated", actual: 305, insideRange: true });

    await deleteKpiSeriesMergeContract(ORG, LABEL);
    const removed = await find(ORG, id);
    expect(removed.evaluation.status).toBe("scope_mismatch");
    expect(removed.sourceScope).toMatchObject({ check: "merge_contract_changed", seriesScope: "merged" });
    expect(removed.sourceScope.detail).toContain("kaldırıldı");

    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: LABEL,
      method: "pooled_measures",
      configIds: ["cfg-ct-a", "cfg-ct-b"],
      rationale: "yöntem değişti",
      actor: "test",
    });
    const changed = await find(ORG, id);
    expect(changed.sourceScope.check).toBe("merge_contract_changed");
    expect(changed.sourceScope.detail).toContain("değişti");
    // Eski görüntünün saklanan kapsamı değişmez.
    expect(changed.sourceScope.mergeContract).toMatchObject({ method: "union" });
    await deleteKpiSeriesMergeContract(ORG, LABEL);
  });
});

describe("eski anlık görüntüler", () => {
  it("silinmez; tek kaynaklı etikette doğrulanmış, çok kaynakta güvenilir sayılmaz", async () => {
    const SINGLE = "org-snap-legacy-single";
    await seedOrg(SINGLE);
    const only = await erp(SINGLE, "cfg-lg-only", "Tek ERP");
    await history(SINGLE, only, 95);
    const single = await legacySnapshot(SINGLE, day(5));
    await value(SINGLE, only, 103, day(6));
    const verified = await find(SINGLE, single);
    expect(verified.evaluation).toMatchObject({ status: "evaluated", actual: 103 });
    expect(verified.sourceScope).toMatchObject({ check: "legacy_single_source", seriesScope: null });

    const MULTI = "org-snap-legacy-multi";
    await seedOrg(MULTI);
    const a = await erp(MULTI, "cfg-lg-a", "ERP A");
    const b = await erp(MULTI, "cfg-lg-b", "ERP B");
    await history(MULTI, a, 95);
    await history(MULTI, b, 95);
    const pendingId = await legacySnapshot(MULTI, day(5));
    const pending = await find(MULTI, pendingId);
    expect(pending.evaluation.status).toBe("pending");
    expect(pending.sourceScope.check).toBe("legacy_unverified");

    await value(MULTI, b, 100, day(6));
    const unverified = await find(MULTI, pendingId);
    expect(unverified.evaluation).toMatchObject({ status: "scope_mismatch", actual: null });
    expect(unverified.sourceScope.check).toBe("legacy_unverified");

    const count = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM forecast_snapshots WHERE org_id = ANY($1::text[]) AND series_scope IS NULL",
      [[SINGLE, MULTI]]
    );
    expect(count.rows[0].n).toBe(2);
  });
});

describe("API akışı, kiracı yalıtımı ve geriye uyumluluk", () => {
  const ORG = "org-snap-api";
  const OTHER = "org-snap-api-other";
  let a: string;
  let foreign: string;

  const json = (url: string, body?: unknown) =>
    new NextRequest(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  beforeAll(async () => {
    await seedOrg(ORG);
    await seedOrg(OTHER);
    a = await erp(ORG, "cfg-api-a", "ERP A");
    const b = await erp(ORG, "cfg-api-b", "ERP B");
    await history(ORG, a, 95);
    await history(ORG, b, 300);
    foreign = await erp(OTHER, "cfg-api-foreign", "Diğer ERP");
    await history(OTHER, foreign, 95);
    for (const [org, user] of [
      [ORG, "snap-api-ceo"],
      [OTHER, "snap-api-other"],
    ] as const) {
      await getDb().query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'ceo', $5)",
        [user, org, `${user}@snap.test`, user, hashPassword("parola-123456")]
      );
    }
  });

  const as = async (user: string, org: string) =>
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(user, org));

  it("belirsiz etikette POST açık kapsam ister; kapsamla alınan görüntü kapsamı döndürür", async () => {
    await as("snap-api-ceo", ORG);
    const refused = await snapshotsRoute.POST(json("http://localhost/api/forecast/snapshots", { label: LABEL }));
    expect(refused.status).toBe(422);
    const bad = await snapshotsRoute.POST(
      json("http://localhost/api/forecast/snapshots", { label: LABEL, scope: "connector:xyz" })
    );
    expect(bad.status).toBe(400);
    const ok = await snapshotsRoute.POST(
      json("http://localhost/api/forecast/snapshots", { label: LABEL, scope: `connector:${a}` })
    );
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { seriesScope: string }).seriesScope).toBe(`connector:${a}`);

    // Toplu capture belirsiz etikette varsayılan (birleşik) seri üretmez; her
    // kaynak kendi açık kapsamında ele alınır: A az önce alındı, B alınır.
    const capture = await captureRoute.POST();
    const captured = (await capture.json()) as {
      results: { label: string; status: string; scope?: string; sourceResolution: string }[];
    };
    const forLabel = captured.results.filter((item) => item.label === LABEL);
    expect(forLabel).toHaveLength(2);
    expect(forLabel.every((item) => item.sourceResolution === "ambiguous")).toBe(true);
    expect(forLabel.find((item) => item.scope === `connector:${a}`)?.status).toBe("skipped_recent");
    expect(forLabel.find((item) => item.scope === `connector:${connectorDatasetId(ORG, "cfg-api-b")}`)?.status).toBe(
      "captured"
    );
    const merged = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM forecast_snapshots WHERE org_id = $1 AND series_scope = 'merged'",
      [ORG]
    );
    expect(merged.rows[0].n).toBe(0);
  });

  it("başka kurumun veri kümesi kapsam olarak kullanılamaz; görüntüler ve gerçekleşen değerler kuruma özeldir", async () => {
    await as("snap-api-other", OTHER);
    const crossTenant = await snapshotsRoute.POST(
      json("http://localhost/api/forecast/snapshots", { label: LABEL, scope: `connector:${a}` })
    );
    expect(crossTenant.status).toBe(422);

    // Diğer kurumun varsayılan (tek kaynaklı) görüntüsü capture ile alınır.
    const capture = await captureRoute.POST();
    expect(((await capture.json()) as { captured: number }).captured).toBe(1);
    // ORG'da aynı etiketle yeni değer: OTHER'ın görüntüsünü değerlendirmez.
    await value(ORG, a, 100, day(7));
    const list = await snapshotsRoute.GET(json(`http://localhost/api/forecast/snapshots?label=${encodeURIComponent(LABEL)}`));
    const body = (await list.json()) as {
      snapshots: { sourceScope: { seriesScope: string; datasetId: string }; evaluation: { status: string } }[];
    };
    expect(body.snapshots).toHaveLength(1);
    expect(body.snapshots[0].sourceScope).toMatchObject({ seriesScope: `connector:${foreign}`, datasetId: foreign });
    expect(body.snapshots[0].evaluation.status).toBe("pending");
  });

  it("aralık kalibrasyonu yalnızca aynı kapsamdaki ölçülmüş görüntüleri kullanır", async () => {
    await as("snap-api-ceo", ORG);
    // ORG'da A kapsamında 5 ölçülmüş görüntü daha (toplam ≥ 5 değerlendirme).
    for (let i = 0; i < 5; i++) {
      await snapshot(ORG, `connector:${a}`);
      await value(ORG, a, 100, day(10 + i));
    }
    const scoped = await forecastRoute.GET(
      json(`http://localhost/api/forecast?label=${encodeURIComponent(LABEL)}&scope=connector:${a}`)
    );
    const scopedBody = (await scoped.json()) as { intervalAdjustment: { evaluated: number; status: string } };
    expect(scopedBody.intervalAdjustment.status).toBe("applied");
    expect(scopedBody.intervalAdjustment.evaluated).toBeGreaterThanOrEqual(5);

    const other = await forecastRoute.GET(
      json(
        `http://localhost/api/forecast?label=${encodeURIComponent(LABEL)}&scope=connector:${connectorDatasetId(ORG, "cfg-api-b")}`
      )
    );
    expect(((await other.json()) as { intervalAdjustment: { evaluated: number } }).intervalAdjustment.evaluated).toBe(0);
  });

  it("tek kaynaklı kurumda capture ve kalibrasyon önceki gibi çalışır; eski görüntüler katılır", async () => {
    const LEGACY = "org-snap-api-legacy";
    await seedOrg(LEGACY);
    const only = await erp(LEGACY, "cfg-api-legacy", "Tek ERP");
    await getDb().query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ('snap-api-legacy', $1, 'snap-legacy@snap.test', 'L', 'ceo', $2)",
      [LEGACY, hashPassword("parola-123456")]
    );
    await history(LEGACY, only, 95);
    // Migration öncesinden kalan 5 eski görüntü, her biri sonraki gözlemle ölçülmüş.
    for (let i = 0; i < 5; i++) {
      await legacySnapshot(LEGACY, day(5 + i));
      await value(LEGACY, only, 100, day(6 + i));
    }
    await as("snap-api-legacy", LEGACY);
    const res = await forecastRoute.GET(json(`http://localhost/api/forecast?label=${encodeURIComponent(LABEL)}`));
    const body = (await res.json()) as { intervalAdjustment: { evaluated: number; status: string } };
    expect(body.intervalAdjustment).toMatchObject({ status: "applied", evaluated: 5 });

    const capture = await captureRoute.POST();
    expect(((await capture.json()) as { captured: number }).captured).toBe(1);
    const stored = await getDb().query<{ series_scope: string; dataset_id: string }>(
      "SELECT series_scope, dataset_id FROM forecast_snapshots WHERE org_id = $1 AND series_scope IS NOT NULL",
      [LEGACY]
    );
    expect(stored.rows).toEqual([{ series_scope: `connector:${only}`, dataset_id: only }]);
  });
});
