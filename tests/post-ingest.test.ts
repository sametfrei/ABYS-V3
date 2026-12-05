import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-post-ingest-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { hashPassword } = await import("../src/lib/auth/core");
const { runPostIngest } = await import("../src/lib/learning/post-ingest");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");

const ORG_A = "org-pi-a";
const ORG_B = "org-pi-b";
const LABEL = "Teslim Süresi";
const HASH = computeKpiDefinitionHash({
  formulaText: "ortalama(teslim - sipariş)", unit: "saat", source: "manual", sourceRef: null, warn: 36, critical: 48, target: 24,
})!;

async function seedKpi(orgId: string, dsId: string, id: string, value: number, at: string) {
  await getDb().query(
    `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, definition_id, definition_hash, definition_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL)`,
    [id, orgId, dsId, LABEL, String(value), at, `def-${orgId}`, HASH]
  );
}

async function n(sql: string, params: unknown[]): Promise<number> {
  return (await getDb().query<{ n: number }>(sql, params)).rows[0].n;
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const org of [ORG_A, ORG_B]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [org, org]);
    await db.query(
      `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
       VALUES ($1, $2, 'retail', 'Sipariş sistemi', '{}', 'test')`, [`ds-${org}`, org]);
  }
  await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ('pi-ceo', $1, 'ceo@pi.test', 'CEO', 'ceo', $2)", [ORG_A, hashPassword("mevcut-parola-123")]);
  await db.query(
    `INSERT INTO kpi_definitions (id, org_id, name, unit, formula_text, target, warn_threshold, critical_threshold, governance_state)
     VALUES ('def-org-pi-a', $1, $2, 'saat', 'ortalama(teslim - sipariş)', 24, 36, 48, 'approved')`, [ORG_A, LABEL]);
  // geçmiş: eylem öncesi 60, sonrası henüz yok
  const days = ["2025-12-01", "2025-12-05", "2025-12-10", "2025-12-12", "2025-12-15", "2025-12-19"];
  for (const [i, d] of days.entries()) await seedKpi(ORG_A, `ds-${ORG_A}`, `k${i}`, 60 + i, `${d}T09:00:00Z`);

  await db.query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
     VALUES ('case-pi', $1, 'retail', 'kpi_anomaly', 'high', 'decided', 'Teslim süresi riski', 80, $2::jsonb)`,
    [ORG_A, JSON.stringify({ origin: { kind: "kpi_signal", label: LABEL } })]);
  await db.query(
    `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload,
        decided_by_id, decided_role, approval_permission, approval_source, approved_at, approval_audit_id)
     VALUES ('rec-pi', $1, 'case-pi', 'retail', 'accepted', 'CEO', '{"measurementPlan":{"version":1,"status":"planned","measureAfter":"2000-01-01T00:00:00Z","note":"test: resmî ölçüm vadesi geçmiş"}}'::jsonb,
        'pi-ceo', 'ceo', 'record_decision', 'human', '2025-12-19T10:00:00Z', 'audit-pi')`, [ORG_A]);
  await db.query(
    `INSERT INTO audit_events (id, org_id, actor, type, summary, detail)
     VALUES ('audit-pi', $1, 'CEO', 'decision_made', 'Test', $2)`, [ORG_A, JSON.stringify({ decisionId: "rec-pi" })]);
  await db.query(
    `INSERT INTO actions (id, org_id, decision_id, case_id, title, owner, status, created_at)
     VALUES ('act-pi', $1, 'rec-pi', 'case-pi', 'Rota', 'CEO', 'done', '2025-12-20T08:00:00Z')`, [ORG_A]);
  await db.query(
    `INSERT INTO action_events (id, org_id, action_id, decision_id, from_status, to_status, actor_id, actor_name, created_at)
     VALUES ('ev1', $1, 'act-pi', 'rec-pi', NULL, 'open', 'pi-ceo', 'CEO', '2025-12-20T08:00:00Z'),
            ('ev2', $1, 'act-pi', 'rec-pi', 'in_progress', 'done', 'pi-ceo', 'CEO', '2026-01-05T17:00:00Z')`, [ORG_A]);
});

afterAll(async () => {
  await getDb().close();
});

describe("runPostIngest", () => {
  it("snapshot yakalar; sonuç ölçmek için sonraki gözlem yokken ölçmez", async () => {
    const s = await runPostIngest(ORG_A, { actor: "Test" });
    expect(s.errors).toEqual([]);
    expect(s.snapshotsCaptured).toBe(1);
    expect(s.outcomesMeasured).toBe(0);
    expect(await n("SELECT count(*)::int AS n FROM decision_kpi_measurements WHERE org_id = $1", [ORG_A])).toBe(0);
  });

  it("yeni KPI noktası gelince uygun karar otomatik doğrulanmış sonuç alır", async () => {
    await seedKpi(ORG_A, `ds-${ORG_A}`, "k-after", 30, "2026-01-10T09:00:00Z");
    const s = await runPostIngest(ORG_A, { actor: "Test" });
    expect(s.errors).toEqual([]);
    expect(s.outcomesMeasured).toBe(1);
    expect(s.snapshotsCaptured).toBe(1); // yeni gözlem -> yeni snapshot
    const r = await getDb().query<{ result: string }>(
      "SELECT result FROM outcomes WHERE org_id = $1 AND decision_id = 'rec-pi'", [ORG_A]);
    expect(r.rows).toEqual([{ result: "improved" }]);
  });

  it("ikinci çalıştırma hiçbir şey yazmaz (idempotent)", async () => {
    const before = [
      await n("SELECT count(*)::int AS n FROM outcomes WHERE org_id = $1", [ORG_A]),
      await n("SELECT count(*)::int AS n FROM forecast_snapshots WHERE org_id = $1", [ORG_A]),
      await n("SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1", [ORG_A]),
    ];
    const s = await runPostIngest(ORG_A);
    expect(s).toMatchObject({ snapshotsCaptured: 0, outcomesMeasured: 0, errors: [] });
    const after = [
      await n("SELECT count(*)::int AS n FROM outcomes WHERE org_id = $1", [ORG_A]),
      await n("SELECT count(*)::int AS n FROM forecast_snapshots WHERE org_id = $1", [ORG_A]),
      await n("SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1", [ORG_A]),
    ];
    expect(after).toEqual(before);
  });

  it("başka org etkilenmez", async () => {
    const s = await runPostIngest(ORG_B);
    expect(s).toMatchObject({ snapshotsCaptured: 0, outcomesMeasured: 0 });
    expect(await n("SELECT count(*)::int AS n FROM forecast_snapshots WHERE org_id = $1", [ORG_B])).toBe(0);
  });

  it("iç hata fırlatılmaz, özete düşer", async () => {
    const db = getDb();
    const orig = db.query.bind(db);
    (db as unknown as { query: unknown }).query = async (sql: string, ...rest: unknown[]) => {
      if (/FROM decision_records r/.test(sql)) throw new Error("boom");
      return (orig as (...a: unknown[]) => unknown)(sql, ...rest);
    };
    try {
      const s = await runPostIngest(ORG_A);
      expect(s.errors.join(" ")).toContain("boom");
    } finally {
      (db as unknown as { query: unknown }).query = orig;
    }
  });
});
