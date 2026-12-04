import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Toplu tahmin anlık görüntüsü yakalamada 20 saatlik tekrar engeli:
 * anahtar KPI etiketi + kanonik kaynak kapsamıdır. Gerçek API (bulk capture),
 * veri girişi sonrası hat ve kalıcı kayıt akışı; sentetik veri.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-capture-dedup-${process.pid}-${randomUUID()}`);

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
const { upsertKpiSeriesMergeContract, deleteKpiSeriesMergeContract } = await import(
  "../src/lib/db/repos/kpi-series-merge"
);
const { snapshotScopeKey } = await import("../src/lib/db/repos/forecast-snapshots");
const { runPostIngest } = await import("../src/lib/learning/post-ingest");
const captureRoute = await import("../src/app/api/forecast/snapshots/capture/route");

const LABEL = "Hat Verimliliği";
const DAY = 86_400_000;
let seq = 0;

interface CaptureItem {
  label: string;
  status: string;
  scope?: string;
  sourceResolution: string;
}

async function seedOrg(orgId: string) {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'manufacturing')", [orgId]);
  await db.query(
    "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'CEO', 'ceo', $4)",
    [`u-${orgId}`, orgId, `${orgId}@dedup.test`, hashPassword("parola-123456")]
  );
}

async function erp(orgId: string, configId: string): Promise<string> {
  const db = getDb();
  await db.query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', $1, '{}', 'test')`,
    [configId, orgId]
  );
  const datasetId = connectorDatasetId(orgId, configId);
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, 'manufacturing', $3, '{}', 'connector-sync')`,
    [datasetId, orgId, configId]
  );
  return datasetId;
}

async function upload(orgId: string, id: string): Promise<string> {
  await getDb().query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, 'manufacturing', 'Dosya', '{}', 'user-upload')`,
    [id, orgId]
  );
  return id;
}

/** Sekiz günlük geçmiş (tahmin için yeterli). */
async function history(orgId: string, datasetId: string, base: number, startMs = Date.now() - 30 * DAY) {
  for (let i = 0; i < 8; i++) {
    await getDb().query(
      "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [`kv-dd-${++seq}`, orgId, datasetId, LABEL, String(base + (i % 3)), new Date(startMs + i * DAY).toISOString()]
    );
  }
}

async function capture(orgId: string): Promise<CaptureItem[]> {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${orgId}`, orgId));
  const res = await captureRoute.POST();
  expect(res.status).toBe(200);
  return ((await res.json()) as { results: CaptureItem[] }).results.filter((item) => item.label === LABEL);
}

const statusOf = (items: CaptureItem[], scope: string) => items.find((item) => item.scope === scope)?.status;

async function snapshotRows(orgId: string) {
  return (
    await getDb().query<{ id: string; series_scope: string | null; scope_resolution: string | null }>(
      "SELECT id, series_scope, scope_resolution FROM forecast_snapshots WHERE org_id = $1 AND label = $2 ORDER BY created_at, id",
      [orgId, LABEL]
    )
  ).rows;
}

async function age(orgId: string, hours: number) {
  await getDb().query(
    "UPDATE forecast_snapshots SET created_at = now() - make_interval(hours => $2) WHERE org_id = $1",
    [orgId, hours]
  );
}

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("kanonik kapsam anahtarı", () => {
  it("sıra ve özellik sırası anahtarı değiştirmez; kapsam, kaynak ve sözleşme farkı değiştirir", () => {
    const base = {
      seriesScope: "merged",
      sourceScopes: ["connector:b", "org", "connector:a"],
      mergeContract: { id: "c1", method: "union", configIds: ["cfg-2", "cfg-1"] },
    };
    const reordered = {
      mergeContract: { configIds: ["cfg-1", "cfg-2", "cfg-1"], method: "union", id: "c2-yeniden-olusturuldu" },
      sourceScopes: ["org", "connector:a", "connector:b"],
      seriesScope: "merged",
    };
    expect(snapshotScopeKey(reordered)).toBe(snapshotScopeKey(base));
    expect(snapshotScopeKey({ ...base, mergeContract: { ...base.mergeContract, method: "pooled_measures" } })).not.toBe(
      snapshotScopeKey(base)
    );
    expect(snapshotScopeKey({ ...base, mergeContract: { ...base.mergeContract, configIds: ["cfg-1", "cfg-3"] } })).not.toBe(
      snapshotScopeKey(base)
    );
    expect(
      snapshotScopeKey({ seriesScope: "connector:a", sourceScopes: ["connector:a"], mergeContract: null })
    ).not.toBe(snapshotScopeKey({ seriesScope: "connector:b", sourceScopes: ["connector:b"], mergeContract: null }));
  });
});

describe("toplu capture: KPI + kaynak kapsamı tekrar engeli", () => {
  it("aynı KPI, aynı veri kümesi ve kapsam: 20 saat içinde ikinci capture engellenir, sonra yeniden alınır", async () => {
    const ORG = "org-dd-same";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-same-a");
    await history(ORG, a, 80);
    expect(statusOf(await capture(ORG), `connector:${a}`)).toBe("captured");
    expect(statusOf(await capture(ORG), `connector:${a}`)).toBe("skipped_recent");
    await age(ORG, 19);
    expect(statusOf(await capture(ORG), `connector:${a}`)).toBe("skipped_recent");
    expect(await snapshotRows(ORG)).toHaveLength(1);

    await age(ORG, 21);
    expect(statusOf(await capture(ORG), `connector:${a}`)).toBe("captured");
    expect(await snapshotRows(ORG)).toHaveLength(2);
  });

  it("aynı KPI, farklı veri kümesi: yeni kaynak eskinin kaydı tarafından engellenmez", async () => {
    const ORG = "org-dd-dataset";
    await seedOrg(ORG);
    const file = await upload(ORG, "ds-dd-file");
    await history(ORG, file, 80);
    expect(statusOf(await capture(ORG), "org")).toBe("captured");

    // Kaynak kapsamı değişir: aynı etikete bir konnektör eklenir (org + konnektör tek seri).
    const a = await erp(ORG, "cfg-ds-a");
    await history(ORG, a, 81, Date.now() - 10 * DAY);
    const items = await capture(ORG);
    expect(statusOf(items, `connector:${a}`)).toBe("captured");
    const rows = await snapshotRows(ORG);
    expect(rows.map((row) => row.series_scope)).toEqual(["org", `connector:${a}`]);
  });

  it("aynı KPI, farklı konnektörler: her kaynak kendi görüntüsünü alır, birbirini engellemez", async () => {
    const ORG = "org-dd-connectors";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-cn-a");
    await history(ORG, a, 80);
    expect(statusOf(await capture(ORG), `connector:${a}`)).toBe("captured");

    const b = await erp(ORG, "cfg-cn-b");
    await history(ORG, b, 200);
    const second = await capture(ORG);
    // Belirsiz etiket: kaynak başına ayrı aday, birleşik seri yok.
    expect(second.every((item) => item.sourceResolution === "ambiguous")).toBe(true);
    expect(statusOf(second, `connector:${a}`)).toBe("skipped_recent");
    expect(statusOf(second, `connector:${b}`)).toBe("captured");

    const third = await capture(ORG);
    expect(statusOf(third, `connector:${a}`)).toBe("skipped_recent");
    expect(statusOf(third, `connector:${b}`)).toBe("skipped_recent");
    const rows = await snapshotRows(ORG);
    expect(rows.map((row) => row.series_scope).sort()).toEqual([`connector:${a}`, `connector:${b}`].sort());
    expect(rows.some((row) => row.series_scope === "merged")).toBe(false);
  });

  it("aynı KPI, farklı birleştirme sözleşmesi: kapsamlar ayrıdır; aynı sözleşme yeniden kurulursa aynı kapsamdır", async () => {
    const ORG = "org-dd-contract";
    await seedOrg(ORG);
    for (const [config, base] of [
      ["cfg-ct-a", 80],
      ["cfg-ct-b", 90],
      ["cfg-ct-c", 100],
    ] as const) {
      await history(ORG, await erp(ORG, config), base);
    }
    const contract = (configIds: string[]) =>
      upsertKpiSeriesMergeContract({ orgId: ORG, label: LABEL, method: "union", configIds, rationale: "test", actor: "test" });

    await contract(["cfg-ct-a", "cfg-ct-b"]);
    expect(statusOf(await capture(ORG), "merged")).toBe("captured");
    expect(statusOf(await capture(ORG), "merged")).toBe("skipped_recent");

    await contract(["cfg-ct-c", "cfg-ct-a"]); // farklı sözleşme
    expect(statusOf(await capture(ORG), "merged")).toBe("captured");

    // Aynı sözleşme silinip farklı sırayla yeniden kurulur (yeni id): aynı kapsam.
    await deleteKpiSeriesMergeContract(ORG, LABEL);
    await contract(["cfg-ct-a", "cfg-ct-c"]);
    expect(statusOf(await capture(ORG), "merged")).toBe("skipped_recent");
    expect((await snapshotRows(ORG)).filter((row) => row.series_scope === "merged")).toHaveLength(2);
  });

  it("aynı kapsam farklı dizi/özellik sırasıyla saklanmış olsa da tekrar engeli çalışır", async () => {
    const ORG = "org-dd-order";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-or-a");
    const b = await erp(ORG, "cfg-or-b");
    await history(ORG, a, 80);
    await history(ORG, b, 90);
    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: LABEL,
      method: "union",
      configIds: ["cfg-or-a", "cfg-or-b"],
      rationale: "test",
      actor: "test",
    });
    // Başka bir yazıcının (ör. eski sürüm) ters sırayla ve farklı özellik sırasıyla sakladığı kayıt.
    await getDb().query(
      `INSERT INTO forecast_snapshots
         (id, org_id, label, model, evidence, horizon, series_points, p10, p50, p90, last_observed_at, created_by,
          series_scope, scope_resolution, source_scopes, dataset_id, merge_contract)
       VALUES ('dd-order', $1, $2, 'naive', 'test', 1, 8, 70, 85, 100, now(), 'test',
               'merged', 'merged', $3::jsonb, NULL, $4::jsonb)`,
      [
        ORG,
        LABEL,
        JSON.stringify([`connector:${b}`, `connector:${a}`]),
        `{"configIds":["cfg-or-b","cfg-or-a"],"method":"union","id":"baska-id"}`,
      ]
    );
    expect(statusOf(await capture(ORG), "merged")).toBe("skipped_recent");
    expect(await snapshotRows(ORG)).toHaveLength(1);
  });

  it("eşzamanlı capture yarışında aynı kapsam için tek kayıt oluşur (bulk + veri girişi sonrası hat)", async () => {
    const ORG = "org-dd-race";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-race-a");
    const b = await erp(ORG, "cfg-race-b");
    await history(ORG, a, 80);
    await history(ORG, b, 90);
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${ORG}`, ORG));
    await Promise.all([captureRoute.POST(), captureRoute.POST(), captureRoute.POST(), runPostIngest(ORG)]);
    const rows = await snapshotRows(ORG);
    expect(rows.map((row) => row.series_scope).sort()).toEqual([`connector:${a}`, `connector:${b}`].sort());

    const SINGLE = "org-dd-race-single";
    await seedOrg(SINGLE);
    await history(SINGLE, await erp(SINGLE, "cfg-race-single"), 80);
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${SINGLE}`, SINGLE));
    await Promise.all([runPostIngest(SINGLE), captureRoute.POST(), runPostIngest(SINGLE), captureRoute.POST()]);
    expect(await snapshotRows(SINGLE)).toHaveLength(1);
  });

  it("kiracı yalıtımı: başka kurumun aynı etiketli görüntüsü engellemez", async () => {
    const A = "org-dd-tenant-a";
    const B = "org-dd-tenant-b";
    await seedOrg(A);
    await seedOrg(B);
    await history(A, await erp(A, "cfg-tenant"), 80);
    const bDataset = await erp(B, "cfg-tenant-b");
    await history(B, bDataset, 80);
    expect((await capture(A)).map((item) => item.status)).toEqual(["captured"]);
    expect(statusOf(await capture(B), `connector:${bDataset}`)).toBe("captured");
    expect(await snapshotRows(A)).toHaveLength(1);
    expect(await snapshotRows(B)).toHaveLength(1);
  });

  it("kapsamı kayıtlı olmayan eski görüntü: tek kaynaklı seride engeller (eski davranış), belirsiz kaynakları engellemez", async () => {
    const legacy = async (orgId: string) =>
      getDb().query(
        `INSERT INTO forecast_snapshots
           (id, org_id, label, model, evidence, horizon, series_points, p10, p50, p90, last_observed_at, created_by, created_at)
         VALUES ($1, $2, $3, 'naive', 'test', 1, 8, 70, 85, 100, now() - interval '2 days', 'eski', now() - interval '1 hour')`,
        [`dd-legacy-${++seq}`, orgId, LABEL]
      );

    const SINGLE = "org-dd-legacy-single";
    await seedOrg(SINGLE);
    const only = await erp(SINGLE, "cfg-lg-only");
    await history(SINGLE, only, 80);
    await legacy(SINGLE);
    expect(statusOf(await capture(SINGLE), `connector:${only}`)).toBe("skipped_recent");

    const MULTI = "org-dd-legacy-multi";
    await seedOrg(MULTI);
    const a = await erp(MULTI, "cfg-lg-a");
    const b = await erp(MULTI, "cfg-lg-b");
    await history(MULTI, a, 80);
    await history(MULTI, b, 90);
    await legacy(MULTI);
    const items = await capture(MULTI);
    // Belirsiz etiket tek kaynakmış gibi değerlendirilmez: eski kayıt hiçbir kaynağı engellemez.
    expect(statusOf(items, `connector:${a}`)).toBe("captured");
    expect(statusOf(items, `connector:${b}`)).toBe("captured");
    const rows = await snapshotRows(MULTI);
    expect(rows.filter((row) => row.series_scope === null)).toHaveLength(1);
    expect(rows.filter((row) => row.scope_resolution === "explicit")).toHaveLength(2);
  });

  it("veri girişi sonrası hat kapsam bazlı kapsama kontrolü yapar: başka kaynağın görüntüsü yenisini engellemez", async () => {
    const ORG = "org-dd-postingest";
    await seedOrg(ORG);
    const file = await upload(ORG, "ds-pi-file");
    await history(ORG, file, 80);
    expect((await runPostIngest(ORG)).snapshotsCaptured).toBe(1);
    expect((await runPostIngest(ORG)).snapshotsCaptured).toBe(0); // aynı kapsam, yeni gözlem yok

    const a = await erp(ORG, "cfg-pi-a");
    // Konnektör gözlemleri dosyanınkinden eski: etiket bazlı eski kontrol bunu "kapsanmış" sayardı.
    await history(ORG, a, 81, Date.now() - 60 * DAY);
    expect((await runPostIngest(ORG)).snapshotsCaptured).toBe(1);
    expect((await snapshotRows(ORG)).map((row) => row.series_scope)).toEqual(["org", `connector:${a}`]);
  });
});
