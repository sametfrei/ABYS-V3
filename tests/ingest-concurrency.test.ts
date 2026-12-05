import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-ingest-conc-${process.pid}-${randomUUID()}`);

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
const { POST } = await import("../src/app/api/datasets/upload/route");
const { withOrgLock } = await import("../src/lib/db/org-lock");
const { runPostIngest } = await import("../src/lib/learning/post-ingest");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");

const ORG_A = "org-cc-a";
const ORG_B = "org-cc-b";
const ORG_P = "org-cc-p";
const LABEL = "Teslim Süresi";
const HASH = computeKpiDefinitionHash({
  formulaText: "ortalama(teslim - sipariş)", unit: "saat", source: "manual", sourceRef: null, warn: 36, critical: 48, target: 24,
})!;
let ceoA = "";
let ceoB = "";

function upload() {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(readFileSync(path.join(__dirname, "fixtures", "kpi", "verim-long-tr.csv")))], "verim-long-tr.csv", { type: "text/csv" }));
  form.set("mode", "commit");
  return POST(new NextRequest("http://localhost/api/datasets/upload", { method: "POST", body: form }));
}

async function n(sql: string, params: unknown[]): Promise<number> {
  return (await getDb().query<{ n: number }>(sql, params)).rows[0].n;
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  const pw = hashPassword("mevcut-parola-123");
  for (const org of [ORG_A, ORG_B, ORG_P]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'retail')", [org]);
  }
  for (const [id, org] of [["cc-ceo-a", ORG_A], ["cc-ceo-b", ORG_B], ["cc-ceo-p", ORG_P]]) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $1, 'ceo', $4)",
      [id, org, `${id}@cc.test`, pw]
    );
  }
  ceoA = await createSession("cc-ceo-a", ORG_A);
  ceoB = await createSession("cc-ceo-b", ORG_B);

  // post-ingest tohumu (post-ingest.test.ts ile aynı senaryo)
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ('ds-cc-p', $1, 'retail', 'Sipariş sistemi', '{}', 'test')`, [ORG_P]);
  await db.query(
    `INSERT INTO kpi_definitions (id, org_id, name, unit, formula_text, target, warn_threshold, critical_threshold, governance_state)
     VALUES ('def-cc-p', $1, $2, 'saat', 'ortalama(teslim - sipariş)', 24, 36, 48, 'approved')`, [ORG_P, LABEL]);
  const days = ["2025-12-01", "2025-12-05", "2025-12-10", "2025-12-12", "2025-12-15", "2025-12-19", "2026-01-10"];
  for (const [i, d] of days.entries()) {
    await db.query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, definition_id, definition_hash, definition_version)
       VALUES ($1, $2, 'ds-cc-p', $3, $4, $5, 'def-cc-p', $6, NULL)`,
      [`ccp${i}`, ORG_P, LABEL, String(i === 6 ? 30 : 60 + i), `${d}T09:00:00Z`, HASH]);
  }
  await db.query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
     VALUES ('case-cc', $1, 'retail', 'kpi_anomaly', 'high', 'decided', 'Teslim süresi riski', 80, $2::jsonb)`,
    [ORG_P, JSON.stringify({ origin: { kind: "kpi_signal", label: LABEL } })]);
  await db.query(
    `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload,
        decided_by_id, decided_role, approval_permission, approval_source, approved_at, approval_audit_id)
     VALUES ('rec-cc', $1, 'case-cc', 'retail', 'accepted', 'CEO', '{"measurementPlan":{"version":1,"status":"planned","measureAfter":"2000-01-01T00:00:00Z","note":"test: resmî ölçüm vadesi geçmiş"}}'::jsonb,
        'cc-ceo-p', 'ceo', 'record_decision', 'human', '2025-12-19T10:00:00Z', 'audit-cc')`, [ORG_P]);
  await db.query(
    `INSERT INTO audit_events (id, org_id, actor, type, summary, detail)
     VALUES ('audit-cc', $1, 'CEO', 'decision_made', 'Test', $2)`, [ORG_P, JSON.stringify({ decisionId: "rec-cc" })]);
  await db.query(
    `INSERT INTO actions (id, org_id, decision_id, case_id, title, owner, status, created_at)
     VALUES ('act-cc', $1, 'rec-cc', 'case-cc', 'Rota', 'CEO', 'done', '2025-12-20T08:00:00Z')`, [ORG_P]);
  await db.query(
    `INSERT INTO action_events (id, org_id, action_id, decision_id, from_status, to_status, actor_id, actor_name, created_at)
     VALUES ('evc1', $1, 'act-cc', 'rec-cc', NULL, 'open', 'cc-ceo-p', 'CEO', '2025-12-20T08:00:00Z'),
            ('evc2', $1, 'act-cc', 'rec-cc', 'in_progress', 'done', 'cc-ceo-p', 'CEO', '2026-01-05T17:00:00Z')`, [ORG_P]);
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("withOrgLock", () => {
  it("aynı (org, kapsam) serileştirilir; farklı org/kapsam bloklamaz", async () => {
    const order: string[] = [];
    let openGate!: () => void;
    const gate = new Promise<void>((r) => { openGate = r; });
    const a1 = withOrgLock("lk-1", "s", async () => { order.push("a1-start"); await gate; order.push("a1-end"); });
    const a2 = withOrgLock("lk-1", "s", async () => { order.push("a2"); });
    const other = withOrgLock("lk-2", "s", async () => { order.push("other"); });
    const otherScope = withOrgLock("lk-1", "t", async () => { order.push("scope-t"); });
    await Promise.all([other, otherScope]);
    expect(order).toContain("other");
    expect(order).toContain("scope-t");
    expect(order).not.toContain("a2");
    openGate();
    await Promise.all([a1, a2]);
    expect(order.indexOf("a1-end")).toBeLessThan(order.indexOf("a2"));
  });

  it("fn hata verse de kilit bırakılır", async () => {
    await expect(withOrgLock("lk-3", "s", async () => { throw new Error("x"); })).rejects.toThrow("x");
    await expect(withOrgLock("lk-3", "s", async () => 7)).resolves.toBe(7);
  });
});

describe("eşzamanlı KPI dosya yükleme", () => {
  it("aynı dosyanın iki eşzamanlı commit'i satırları bir kez yazar", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const [r1, r2] = await Promise.all([upload(), upload()]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const written = [(await r1.json()).written, (await r2.json()).written].sort((a, b) => a - b);
    expect(written).toEqual([0, 12]);
    expect(await n("SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1", [ORG_A])).toBe(12);
  });

  it("farklı kurumların yüklemeleri birbirini engellemez", async () => {
    // Oturum çerezi test deposunda tek; sıralı kurulumla iki org'un yüklemesi ardışık başlatılır.
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const pb = upload();
    const body = await (await pb).json();
    expect(body.written).toBe(12);
    expect(await n("SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1", [ORG_B])).toBe(12);
    expect(await n("SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1", [ORG_A])).toBe(12);
  });
});

describe("eşzamanlı runPostIngest", () => {
  it("iki eşzamanlı çalıştırma tek snapshot ve tek ölçüm üretir; diğer org paralel çalışır", async () => {
    const [s1, s2, sOther] = await Promise.all([
      runPostIngest(ORG_P, { actor: "T1" }),
      runPostIngest(ORG_P, { actor: "T2" }),
      runPostIngest(ORG_A, { actor: "T3" }),
    ]);
    expect(s1.errors).toEqual([]);
    expect(s2.errors).toEqual([]);
    expect(sOther.errors).toEqual([]);
    expect(s1.snapshotsCaptured + s2.snapshotsCaptured).toBe(1);
    expect(s1.outcomesMeasured + s2.outcomesMeasured).toBe(1);
    expect(await n("SELECT count(*)::int AS n FROM forecast_snapshots WHERE org_id = $1 AND label = $2", [ORG_P, LABEL])).toBe(1);
    expect(await n("SELECT count(*)::int AS n FROM decision_kpi_measurements WHERE org_id = $1", [ORG_P])).toBe(1);
  });
});
