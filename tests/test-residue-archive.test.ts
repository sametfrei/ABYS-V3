import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-residue-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { archiveTestResidueCases } = await import("../src/lib/db/repos/test-residue");
const { listCasesForOrg } = await import("../src/lib/db/repos/decisions");
const { recordAuditEvent, verifyAuditChain } = await import("../src/lib/db/repos/audit");

const ORG = "org-residue-a";
const OTHER = "org-residue-b";
const FROM = "2026-12-01T06:00:00Z";
const TO = "2026-12-01T11:00:00Z";
const OPTS = { actor: "QA", reason: "P0.8 test kalıntısı", evidenceRef: "docs/ops/P0.8-data-cleanup-dry-run.md" };

async function addCase(org: string, id: string, category: string, at: string, status = "open") {
  await getDb().query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload, created_at)
     VALUES ($1, $2, 'other', $3, 'critical', $4, $5, 80, $6::jsonb, $7)`,
    [id, org, category, status, `Vaka ${id}`, JSON.stringify({ title: `Vaka ${id}`, categoryId: category }), at]
  );
}

beforeAll(async () => {
  await migrate();
  for (const o of [ORG, OTHER]) {
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [o]);
    await recordAuditEvent({ orgId: o, actor: "QA", type: "seed", summary: "başlangıç", detail: null });
  }
  const times = ["06:09:41", "06:41:15", "08:13:56", "08:13:57", "10:41:16"];
  for (let i = 0; i < 5; i++) await addCase(ORG, `res-${i}`, `sector_solution:t${i}`, `2026-12-01T${times[i]}Z`);
  await addCase(ORG, "real-kpi", "kpi_risk_threshold", "2026-12-01T07:00:00Z");
  await addCase(ORG, "later", "sector_solution:x", "2026-12-02T07:00:00Z");
  await addCase(OTHER, "other-0", "sector_solution:t0", "2026-12-01T07:00:00Z");
});

afterAll(async () => {
  await getDb().close();
});

const statuses = async (org: string) =>
  Object.fromEntries(
    (await getDb().query<{ id: string; status: string }>("SELECT id, status FROM decision_cases WHERE org_id = $1", [org])).rows.map(
      (r) => [r.id, r.status]
    )
  );

describe("P0.8 test kalıntısı arşivleme (silmeden)", () => {
  it("varsayılan dry-run: adayları ve kanıtı listeler, hiçbir şey yazmaz", async () => {
    const r = await archiveTestResidueCases(
      { orgId: ORG, categoryPrefix: "sector_solution:", createdFrom: FROM, createdTo: TO, expectedCount: 5 },
      OPTS
    );
    expect(r).toMatchObject({ dryRun: true, archived: 5, blockers: [] });
    expect(r.candidates.map((c) => c.id)).toEqual(["res-0", "res-1", "res-2", "res-3", "res-4"]);
    expect(Object.values(await statuses(ORG)).every((s) => s === "open")).toBe(true);
    const audit = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'test_residue_archived'", [ORG]);
    expect(audit.rows[0].n).toBe(0);
  });

  it("beklenen sayı tutmazsa veya karar kaydı bağlıysa hiçbir şey yazılmaz", async () => {
    const wrong = await archiveTestResidueCases(
      { orgId: ORG, categoryPrefix: "sector_solution:", createdFrom: FROM, createdTo: TO, expectedCount: 4 },
      { ...OPTS, dryRun: false }
    );
    expect(wrong.archived).toBe(0);
    expect(wrong.blockers[0]).toContain("beklenen 4");
    await getDb().query(
      `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload)
       VALUES ('rec-1', $1, 'res-2', 'other', 'accepted', 'u', '{}'::jsonb)`, [ORG]);
    const blocked = await archiveTestResidueCases(
      { orgId: ORG, categoryPrefix: "sector_solution:", createdFrom: FROM, createdTo: TO, expectedCount: 5 },
      { ...OPTS, dryRun: false }
    );
    expect(blocked.archived).toBe(0);
    expect(blocked.blockers).toContain("res-2: 1 karar kaydı bağlı");
    await getDb().query("DELETE FROM decision_records WHERE id = 'rec-1'");
    expect(Object.values(await statuses(ORG)).every((s) => s === "open")).toBe(true);
  });

  it("onaylı çalıştırma: yalnızca 5 vaka arşivlenir, kayıt silinmez, audit zinciri geçerli, tekrar idempotent", async () => {
    const before = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM decision_cases");
    const r = await archiveTestResidueCases(
      { orgId: ORG, categoryPrefix: "sector_solution:", createdFrom: FROM, createdTo: TO, expectedCount: 5 },
      { ...OPTS, dryRun: false }
    );
    expect(r).toMatchObject({ dryRun: false, archived: 5, blockers: [] });
    const s = await statuses(ORG);
    expect(["res-0", "res-1", "res-2", "res-3", "res-4"].every((id) => s[id] === "archived")).toBe(true);
    expect(s["real-kpi"]).toBe("open");
    expect(s["later"]).toBe("open");
    expect((await statuses(OTHER))["other-0"]).toBe("open");
    expect((await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM decision_cases")).rows[0].n).toBe(before.rows[0].n);
    const p = await getDb().query<{ a: Record<string, unknown> }>("SELECT payload->'archive' AS a FROM decision_cases WHERE id = 'res-0'");
    expect(p.rows[0].a).toMatchObject({ version: "p08-test-residue-archive-v1", previousStatus: "open", evidenceRef: OPTS.evidenceRef });
    const audit = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'test_residue_archived'", [ORG]);
    expect(audit.rows[0].n).toBe(5);
    expect((await verifyAuditChain(ORG)).valid).toBe(true);
    // Ekranlarda görünmez.
    expect((await listCasesForOrg(ORG)).map((c) => c.id).sort()).toEqual(["later", "real-kpi"]);
    // Tekrar: aday kalmadığı için kilit tutar, yazma yok.
    const again = await archiveTestResidueCases(
      { orgId: ORG, categoryPrefix: "sector_solution:", createdFrom: FROM, createdTo: TO, expectedCount: 5 },
      { ...OPTS, dryRun: false }
    );
    expect(again.archived).toBe(0);
    expect(again.candidates).toHaveLength(0);
  });
});
