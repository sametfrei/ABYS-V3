import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(
  os.tmpdir(),
  `abys-forecast-snapshots-${process.pid}-${randomUUID()}`
);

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
const { createSession, hashPassword } = await import("../src/lib/auth/core");
const { SESSION_COOKIE } = await import("../src/lib/auth/core");
const { GET, POST } = await import("../src/app/api/forecast/snapshots/route");
const { evaluateForecastSnapshot, summarizeForecastCalibration } = await import(
  "../src/lib/forecast-calibration"
);

const ORG = "org-forecast-snap";
const ORG_B = "org-forecast-snap-b";
const LABEL = "Günlük ciro";

function postRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/forecast/snapshots", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function getRequest(label?: string): NextRequest {
  return new NextRequest(
    `http://localhost/api/forecast/snapshots${label ? `?label=${encodeURIComponent(label)}` : ""}`
  );
}

describe("Tahmin anlık görüntüsü kalibrasyonu", () => {
  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [
      [ORG, "Forecast Org"],
      [ORG_B, "Forecast Org B"],
    ]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [
        id,
        name,
        "aviation",
      ]);
    }
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      ["user-forecast", ORG, "forecast@test.local", "Forecast CEO", "ceo", hashPassword("mevcut-parola-123")]
    );
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      ["user-forecast-b", ORG_B, "forecast-b@test.local", "Forecast B", "ceo", hashPassword("mevcut-parola-123")]
    );
    await db.query(
      "INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ($1, $2, $3, $4, $5, $6)",
      ["ds-forecast", ORG, "aviation", "test.csv", "kpi", "tester"]
    );
    // 8 geçmiş gözlem, artan zaman damgaları.
    for (let i = 0; i < 8; i++) {
      await db.query(
        "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
        [`kpi-${i}`, ORG, "ds-forecast", LABEL, String(100 + i * 10), `2026-01-0${i + 1}T00:00:00Z`]
      );
    }
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("user-forecast", ORG));
  });

  afterAll(async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("değerlendirme aralık isabetini ve hatayı doğru hesaplar", () => {
    const trip = evaluateForecastSnapshot({ p10: 150, p50: 170, p90: 190 }, 180);
    expect(trip).toMatchObject({ status: "evaluated", actual: 180, insideRange: true, absError: 10, rangeWidth: 40 });
    const miss = evaluateForecastSnapshot({ p10: 150, p50: 170, p90: 190 }, 220);
    expect(miss.insideRange).toBe(false);
    expect(miss.absError).toBe(50);
    const pending = evaluateForecastSnapshot({ p10: 150, p50: 170, p90: 190 }, null);
    expect(pending.status).toBe("pending");
    expect(pending.insideRange).toBeNull();

    const summary = summarizeForecastCalibration([trip, miss, pending]);
    expect(summary).toMatchObject({
      total: 3,
      evaluated: 2,
      pending: 1,
      hits: 1,
      misses: 1,
      hitRate: 0.5,
      meanAbsError: 30,
    });
  });

  it("tahmini kaydeder, sonraki gözlemle ölçer ve özet döndürür", async () => {
    const created = await POST(postRequest({ label: LABEL }));
    expect(created.status).toBe(200);

    const before = (await (await GET(getRequest(LABEL))).json()) as {
      snapshots: Array<{ evaluation: { status: string } }>;
      summary: { evaluated: number; pending: number };
    };
    expect(before.snapshots).toHaveLength(1);
    expect(before.summary).toMatchObject({ evaluated: 0, pending: 1 });

    // Snapshot'tan sonra gelen ilk gözlem gerçek değer olur.
    await getDb().query(
      "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
      ["kpi-later", ORG, "ds-forecast", LABEL, "175", "2026-02-01T00:00:00Z"]
    );

    const after = (await (await GET(getRequest(LABEL))).json()) as {
      snapshots: Array<{
        model: string;
        p10: number;
        p50: number;
        p90: number;
        evaluation: { status: string; actual: number; insideRange: boolean; absError: number };
      }>;
      summary: { evaluated: number; hitRate: number; meanAbsError: number };
    };
    expect(after.snapshots[0].evaluation).toMatchObject({
      status: "evaluated",
      actual: 175,
    });
    expect(after.snapshots[0].evaluation.absError).toBeCloseTo(
      Math.abs(175 - after.snapshots[0].p50),
      6
    );
    expect(after.summary.evaluated).toBe(1);
    expect(after.summary.hitRate).toBe(after.snapshots[0].evaluation.insideRange ? 1 : 0);
    const audited = await getDb().query<{ summary: string; prev_hash: string | null }>(
      "SELECT summary, prev_hash FROM audit_events WHERE org_id = $1 AND type = $2 ORDER BY created_at DESC LIMIT 1",
      [ORG, "forecast_snapshot_created"]
    );
    expect(audited.rows).toHaveLength(1);
    expect(audited.rows[0].summary).toContain(LABEL);
    expect(audited.rows[0].prev_hash).not.toBeNull();
  });

  it("gerçekleşen değer: güncel tanıma bağlı toplulaştırma kullanılır; tanım değişince yok sayılır, manuel kalır", async () => {
    const db = getDb();
    const label = "Teslim süresi";
    for (let i = 0; i < 8; i++) {
      await db.query(
        "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, 'ds-forecast', $3, $4, $5)",
        [`agg-hist-${i}`, ORG, label, String(50 + i), `2026-02-0${i + 1}T00:00:00Z`]
      );
    }
    await db.query(
      "INSERT INTO kpi_definitions (id, org_id, name, unit, formula_text) VALUES ('def-teslim', $1, $2, 'saat', 'toplam süre / teslim')",
      [ORG, label]
    );
    expect((await POST(postRequest({ label }))).status).toBe(200);
    const { listKpiDefinitionSnapshots } = await import("../src/lib/db/repos/kpi-definition-provenance");
    const hash = (await listKpiDefinitionSnapshots(db, ORG)).get(label)!.formulaHash!;
    await db.query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, entity, external_id)
       VALUES ('agg-value-1', $1, 'ds-forecast', $2, '61', '2026-03-01T00:00:00Z', 'measurement', 'aggregate:month')`,
      [ORG, label]
    );
    await db.query(
      `INSERT INTO kpi_aggregate_observations
         (id, org_id, config_id, dataset_id, entity, contract_key, label, pack_id, pack_version, granularity, timezone,
          period_key, period_start, period_end, status, value, kpi_value_id, method, formula, function_name, unit, currency,
          records_used, records_excluded, records_outside_population, reasons, detail, run_id, computed_at)
       VALUES ('agg-value-1', $1, 'cfg-x', 'ds-forecast', 'measurement', 'p:k', $2, 'p', 1, 'month', 'Europe/Istanbul',
          '2026-02', '2026-01-31T21:00:00Z', '2026-02-28T21:00:00Z', 'complete', '61', 'agg-value-1', 'ratio_of_sums', 'f', 'fn', 'saat', NULL,
          3, 0, 0, '[]'::jsonb, $3::jsonb, 'run', now())`,
      [ORG, label, JSON.stringify({ definition: { id: "def-teslim", formulaHash: hash } })]
    );
    const read = async () =>
      ((await (await GET(getRequest(label))).json()) as { snapshots: Array<{ evaluation: { status: string; actual: number | null } }> }).snapshots[0].evaluation;
    expect(await read()).toMatchObject({ status: "evaluated", actual: 61 });

    // Tanım değişti (promote yok): toplulaştırma gerçekleşen sayılmaz.
    await db.query("UPDATE kpi_definitions SET formula_text = 'toplam süre / teslim (revize)' WHERE org_id = $1 AND id = 'def-teslim'", [ORG]);
    expect((await read()).status).toBe("pending");

    // Sonraki manuel ölçüm gerçekleşen olarak kullanılır.
    await db.query(
      "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ('agg-manual-1', $1, 'ds-forecast', $2, '63', '2026-03-02T00:00:00Z')",
      [ORG, label]
    );
    expect(await read()).toMatchObject({ status: "evaluated", actual: 63 });
  });

  it("yetersiz gözlemde 422 döner ve kayıt oluşmaz", async () => {
    const res = await POST(postRequest({ label: "Hiç olmayan metrik" }));
    expect(res.status).toBe(422);
    const listed = (await (await GET(getRequest("Hiç olmayan metrik"))).json()) as { snapshots: unknown[] };
    expect(listed.snapshots).toHaveLength(0);
  });

  it("başka kurumun anlık görüntüleri görünmez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("user-forecast-b", ORG_B));
    const other = (await (await GET(getRequest())).json()) as { snapshots: unknown[] };
    expect(other.snapshots).toHaveLength(0);
  });

  it("limit parametresi doğrulanır ve sonuç sayısını sınırlar", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("user-forecast", ORG));
    for (const bad of ["abc", "0", "-2", "1.5", "201"]) {
      const res = await GET(
        new NextRequest(`http://localhost/api/forecast/snapshots?limit=${encodeURIComponent(bad)}`)
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toContain("limit");
    }
    const ok = await GET(new NextRequest("http://localhost/api/forecast/snapshots?limit=1"));
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { snapshots: unknown[] };
    expect(body.snapshots.length).toBeLessThanOrEqual(1);
  });
  it("ilk çağrıda yakalar, tekrar çağrıda atlar ve yetersiz veriyi raporlar", async () => {
    const { POST: capture } = await import("../src/app/api/forecast/snapshots/capture/route");
    const { migrate: mig, getDb: gdb } = await import("../src/lib/db/client");
    const { createSession: cs, hashPassword: hp } = await import("../src/lib/auth/core");
    await mig();
    const db = gdb();
    const org = "org-capture";
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [org, "Capture", "aviation"]);
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      ["user-capture", org, "capture@test.local", "Capture CEO", "ceo", hp("mevcut-parola-123")]
    );
    await db.query(
      "INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ('ds-cap', $1, 'aviation', 't', 'r', 't')",
      [org]
    );
    for (let i = 0; i < 8; i++) {
      await db.query(
        "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, 'ds-cap', 'Ciro', $3, $4)",
        [`cap-${i}`, org, String(200 + i * 5), `2026-03-${String(i + 1).padStart(2, "0")}T00:00:00Z`]
      );
    }
    await db.query(
      "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ('cap-x', $1, 'ds-cap', 'Az veri', '1', '2026-03-01T00:00:00Z')",
      [org]
    );
    nextHeaders.__setTestCookie(SESSION_COOKIE, await cs("user-capture", org));

    const first = (await (await capture()).json()) as {
      captured: number;
      skipped: number;
      results: Array<{ label: string; status: string }>;
    };
    expect(first.captured).toBe(1);
    expect(first.skipped).toBe(0);
    expect(first.results.find((r) => r.label === "Ciro")?.status).toBe("captured");
    expect(first.results.find((r) => r.label === "Az veri")?.status).toBe("insufficient_data");
    const audited = await db.query<{ summary: string }>(
      "SELECT summary FROM audit_events WHERE org_id = $1 AND type = $2 ORDER BY created_at DESC LIMIT 1",
      [org, "forecast_snapshots_captured"]
    );
    expect(audited.rows).toHaveLength(1);
    expect(audited.rows[0].summary).toContain("1");

    const second = (await (await capture()).json()) as {
      captured: number;
      skipped: number;
      results: Array<{ label: string; status: string }>;
    };
    expect(second.captured).toBe(0);
    expect(second.skipped).toBe(1);
    expect(second.results.find((r) => r.label === "Ciro")?.status).toBe("skipped_recent");
  });

  it("saklama planı yalnızca raporlar, kayıt silmez ve kurum kapsamlıdır", async () => {
    const { GET: retention } = await import("../src/app/api/forecast/snapshots/retention/route");
    const db = getDb();
    const rows: Array<[string, string, string]> = [
      ["ret-old", ORG, "2024-01-01T00:00:00Z"],
      ["ret-new", ORG, "2026-11-20T00:00:00Z"],
      ["ret-other", ORG_B, "2024-01-01T00:00:00Z"],
    ];
    for (const [id, org, createdAt] of rows) {
      await db.query(
        `INSERT INTO forecast_snapshots
           (id, org_id, label, model, evidence, horizon, series_points, p10, p50, p90, last_observed_at, created_by, created_at)
         VALUES ($1, $2, 'Saklama', 'naive', 'test', 1, 8, 1, 2, 3, $3, 'Test', $3)`,
        [id, org, createdAt]
      );
    }

    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("user-forecast", ORG));
    const res = await retention(
      new Request("http://localhost/api/forecast/snapshots/retention?maxAgeDays=365&maxPerLabel=60")
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      policy: { maxAgeDays: number; maxPerLabel: number };
      archiveIds: string[];
      reasons: Record<string, string>;
      dryRun: boolean;
    };
    expect(body.policy).toEqual({ maxAgeDays: 365, maxPerLabel: 60 });
    expect(body.dryRun).toBe(true);
    expect(body.archiveIds).toContain("ret-old");
    expect(body.archiveIds).not.toContain("ret-new");
    expect(body.archiveIds).not.toContain("ret-other");
    expect(body.reasons["ret-old"]).toBe("expired");

    const stillThere = await db.query("SELECT id FROM forecast_snapshots WHERE org_id = $1", [ORG]);
    expect(stillThere.rows.map((row) => (row as { id: string }).id).sort()).toEqual(
      expect.arrayContaining(["ret-old", "ret-new"])
    );
  });
});
