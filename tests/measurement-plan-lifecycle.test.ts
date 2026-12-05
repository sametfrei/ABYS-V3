import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(
  os.tmpdir(),
  `abys-measurement-plan-${process.pid}-${randomUUID()}`
);

const { migrate, getDb } = await import("../src/lib/db/client");
const { recordHumanDecision, getDueMeasurementPlans } = await import(
  "../src/lib/db/repos/decision-lifecycle"
);

const ORG_A = "org-mplan-a";
const ORG_B = "org-mplan-b";
const DAY = 86_400_000;

async function insertCase(id: string, orgId: string, payload: unknown) {
  await getDb().query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, title, confidence, payload)
     VALUES ($1, $2, 'other', 'kpi_anomaly', 'warning', 'Plan vakası', 70, $3)`,
    [id, orgId, JSON.stringify(payload)]
  );
}

async function decide(orgId: string, caseId: string, choice: "accepted" | "rejected" = "accepted") {
  return recordHumanDecision({
    orgId,
    caseId,
    choice,
    chosenAction: "Kök nedeni incele",
    actorId: "user-1",
    actorName: "Test CEO",
    actorRole: "ceo",
  });
}

async function planOf(decisionId: string, orgId: string) {
  const r = await getDb().query<{ payload: Record<string, unknown> }>(
    "SELECT payload FROM decision_records WHERE id = $1 AND org_id = $2",
    [decisionId, orgId]
  );
  return r.rows[0].payload.measurementPlan as Record<string, unknown> | undefined;
}

const KPI_PAYLOAD = {
  origin: { kind: "kpi_signal", label: "Fire oranı", classification: "risk", direction: "above" },
};

describe("onayda ölçüm planı ve vadesi gelen planlar", () => {
  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const org of [ORG_A, ORG_B]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [org]);
      await db.query(
        `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
         VALUES ($1, $2, 'other', 'test.csv', '{}', 'test')`,
        [`ds-${org}`, org]
      );
    }
    await db.query(
      `INSERT INTO kpi_definitions (id, org_id, name, warn_threshold, critical_threshold, target)
       VALUES ('kd-a', $1, 'Fire oranı', 8, 12, 5)`,
      [ORG_A]
    );
    const values: Array<[string, string, string]> = [
      ["kv-a-1", "9", "2026-01-01T00:00:00Z"],
      ["kv-a-2", "15", "2026-02-01T00:00:00Z"],
      ["kv-a-3", "n/a", "2026-02-15T00:00:00Z"],
    ];
    for (const [id, value, at] of values) {
      await db.query(
        `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at)
         VALUES ($1, $2, $3, 'Fire oranı', $4, $5)`,
        [id, ORG_A, `ds-${ORG_A}`, value, at]
      );
    }
    // Başka kurumun daha yeni gözlemi baz olarak seçilmemeli.
    await db.query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at)
       VALUES ('kv-b-1', $1, $2, 'Fire oranı', '99', '2026-02-20T00:00:00Z')`,
      [ORG_B, `ds-${ORG_B}`]
    );
    await insertCase("case-kpi-a", ORG_A, KPI_PAYLOAD);
    await insertCase("case-ai-a", ORG_A, { title: "AI vakası" });
    await insertCase("case-sol-a", ORG_A, {
      origin: { kind: "sector_solution", successKpi: "Fire oranı", dueInDays: 10 },
    });
    await insertCase("case-rej-a", ORG_A, KPI_PAYLOAD);
    await insertCase("case-kpi-b", ORG_B, { origin: { ...KPI_PAYLOAD.origin, label: "Yok KPI" } });
  });

  afterAll(async () => {
    await getDb().close();
  });

  it("KPI vakası onaylanınca baz gözlem ve varsayılan vade ile plan yazılır", async () => {
    const before = Date.now();
    const result = await decide(ORG_A, "case-kpi-a");
    const plan = await planOf(result.recordId, ORG_A);
    expect(plan).toMatchObject({
      status: "planned",
      kpiLabel: "Fire oranı",
      definitionId: "kd-a",
      direction: "lower_is_better",
      directionBasis: "kpi_definition",
      dueInDays: 30,
      dueInDaysSource: "default",
      baseline: {
        value: 15,
        observedAt: "2026-02-01T00:00:00.000Z",
        observationId: "kv-a-2",
        datasetId: `ds-${ORG_A}`,
      },
    });
    const measureAfter = new Date(String(plan!.measureAfter)).getTime();
    expect(measureAfter).toBeGreaterThanOrEqual(before + 30 * DAY);
    const action = await getDb().query<{ due_at: string | Date }>(
      "SELECT due_at FROM actions WHERE id = $1 AND org_id = $2",
      [result.actionId, ORG_A]
    );
    expect(new Date(action.rows[0].due_at).toISOString()).toBe(plan!.actionDueAt);
  });

  it("KPI'sız vaka açık 'no_measurable_kpi' planı ve varsayılan vadeli aksiyon alır", async () => {
    const result = await decide(ORG_A, "case-ai-a");
    const plan = await planOf(result.recordId, ORG_A);
    expect(plan).toMatchObject({ status: "no_measurable_kpi", baseline: null });
    const action = await getDb().query<{ due_at: string | Date | null }>(
      "SELECT due_at FROM actions WHERE id = $1",
      [result.actionId]
    );
    expect(action.rows[0].due_at).not.toBeNull();
  });

  it("çözüm vakası tanımlı başarı KPI'sıyla vaka süresine göre planlanır", async () => {
    const result = await decide(ORG_A, "case-sol-a");
    const plan = await planOf(result.recordId, ORG_A);
    expect(plan).toMatchObject({
      status: "planned",
      kpiSource: "sector_solution",
      dueInDays: 10,
      dueInDaysSource: "case",
    });
  });

  it("reddedilen kararda plan yazılmaz", async () => {
    const result = await decide(ORG_A, "case-rej-a", "rejected");
    expect(await planOf(result.recordId, ORG_A)).toBeUndefined();
  });

  it("baz yoksa awaiting_baseline; başka kurumun gözlemi kullanılmaz", async () => {
    const result = await decide(ORG_B, "case-kpi-b");
    const plan = await planOf(result.recordId, ORG_B);
    expect(plan).toMatchObject({ status: "awaiting_baseline", kpiLabel: "Yok KPI", baseline: null });
  });

  it("getDueMeasurementPlans yalnızca vadesi gelen, ölçülmemiş, kurumun planlarını döndürür", async () => {
    const now = Date.now();
    expect(await getDueMeasurementPlans(ORG_A, new Date(now + 5 * DAY))).toEqual([]);

    const at11 = await getDueMeasurementPlans(ORG_A, new Date(now + 11 * DAY));
    expect(at11.map((due) => due.caseId)).toEqual(["case-sol-a"]);

    const at31 = await getDueMeasurementPlans(ORG_A, new Date(now + 31 * DAY));
    expect(at31.map((due) => due.caseId)).toEqual(["case-sol-a", "case-kpi-a"]);
    expect(at31[1]).toMatchObject({
      choice: "accepted",
      actionStatus: "open",
      plan: { status: "planned", baseline: { value: 15 } },
    });
    expect(at31[1].actionId).toBeTruthy();

    // B'nin planı awaiting_baseline: vadesi geçse de ölçülebilir değildir.
    expect(await getDueMeasurementPlans(ORG_B, new Date(now + 400 * DAY))).toEqual([]);
  });
});
