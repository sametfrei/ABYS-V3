import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-trace-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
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
const { createSession, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { generateKpiAnomalySignals } = await import("../src/lib/db/repos/kpi-signals");
const { generateDecisionCasesFromKpiSignals } = await import("../src/lib/db/repos/kpi-signal-cases");
const { recordHumanDecision } = await import("../src/lib/db/repos/decision-lifecycle");
const { transitionAction } = await import("../src/lib/db/repos/actions");
const { recordVerifiedKpiOutcome } = await import("../src/lib/db/repos/kpi-outcomes");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");
const { GET: traceGET } = await import("../src/app/api/trace/[caseId]/route");
const { assembleDecisionTrace } = await import("../src/lib/trace/assemble");
const { getDecisionTrace } = await import("../src/lib/trace/read");

const ORG_A = "org-trace-a";
const ORG_B = "org-trace-b";
const SECTOR = "retail";
const LABEL = "Gecikme Süresi";
const DEF_ID = "kpi-def-trace";
const HASH = computeKpiDefinitionHash({
  formulaText: "ortalama(bitis - planlanan_bitis)",
  unit: "dk",
  source: "manual",
  sourceRef: null,
  warn: 15,
  critical: 20,
  target: 10,
})!;

function req(id: string) {
  return new NextRequest(`http://localhost/api/trace/${id}`);
}
async function call(id: string, cookie?: string) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, cookie);
  return traceGET(req(id), { params: Promise.resolve({ caseId: id }) });
}

let caseId = "";
let decisionId = "";
let actionId = "";
let outcomeId = "";
let ceoA = "";
let guestA = "";
let ceoB = "";

describe("karar izi (uçtan uca zincir)", () => {
  beforeAll(async () => {
    await migrate();
    const db = getDb();
    await db.exec(`
      CREATE OR REPLACE FUNCTION test_mark_kpi_definition_approved()
      RETURNS trigger AS $$ BEGIN
        NEW.governance_state := 'approved'; NEW.approved_revision := 1; RETURN NEW;
      END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER test_kpi_definition_approved BEFORE INSERT ON kpi_definitions
        FOR EACH ROW EXECUTE FUNCTION test_mark_kpi_definition_approved();
    `);
    for (const [id, name] of [[ORG_A, "Trace A"], [ORG_B, "Trace B"]]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [id, name, SECTOR]);
    }
    for (const [id, org, role] of [
      ["u-ceo-a", ORG_A, "ceo"],
      ["u-guest-a", ORG_A, "guest"],
      ["u-ceo-b", ORG_B, "ceo"],
    ]) {
      await db.query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, 'x:x')",
        [id, org, `${id}@trace.test`, id, role]
      );
    }
    ceoA = await createSession("u-ceo-a", ORG_A);
    guestA = await createSession("u-guest-a", ORG_A);
    ceoB = await createSession("u-ceo-b", ORG_B);

    await db.query(
      `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
       VALUES ('ds-trace', $1, $2, 'ERP gecikme aktarımı', '{}', 'test')`,
      [ORG_A, SECTOR]
    );
    await db.query(
      `INSERT INTO kpi_definitions
         (id, org_id, name, description, unit, formula_text, target, warn_threshold, critical_threshold)
       VALUES ($1, $2, $3, 'Ortalama gecikme', 'dk', 'ortalama(bitis - planlanan_bitis)', 10, 15, 20)`,
      [DEF_ID, ORG_A, LABEL]
    );
    const baseline = [10, 11, 10, 12, 11, 10, 11, 10, 12, 11, 10, 40];
    const first = Date.parse("2025-12-25T09:00:00.000Z");
    for (let i = 0; i < baseline.length; i += 1) {
      await db.query(
        `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at,
            definition_id, definition_hash, definition_version)
         VALUES ($1, $2, 'ds-trace', $3, $4, $5, $6, $7, NULL)`,
        [`trace-kv-${i + 1}`, ORG_A, LABEL, String(baseline[i]), new Date(first + i * 86_400_000).toISOString(), DEF_ID, HASH]
      );
    }
    // Tahmin anlık görüntüsü (vakadan önce; etiketle eşleşir).
    await db.query(
      `INSERT INTO forecast_snapshots
         (id, org_id, label, model, evidence, horizon, series_points, p10, p50, p90, last_observed_at, created_by, created_at)
       VALUES ('fs-trace', $1, $2, 'holt', 'test', 3, 12, 9, 12, 20, $3, 'test', $3)`,
      [ORG_A, LABEL, "2026-01-05T09:00:00.000Z"]
    );

    expect((await generateKpiAnomalySignals(ORG_A)).generated).toBeGreaterThan(0);
    const cases = await generateDecisionCasesFromKpiSignals(ORG_A);
    caseId = cases.cases[0]!.id;
  });

  afterAll(async () => {
    await getDb().close();
  });

  it("karar öncesi: vaka var, sonraki adımlar adlandırılmış eksik", async () => {
    const trace = await getDecisionTrace(ORG_A, caseId);
    expect(trace).not.toBeNull();
    const t = trace!;
    expect(t.steps.case.status).toBe("present");
    expect(t.steps.signals.status).toBe("present");
    expect(t.steps.data.data?.observations.length).toBe(1);
    expect(t.steps.data.data?.datasets[0]?.id).toBe("ds-trace");
    expect(t.steps.forecast.data?.id).toBe("fs-trace");
    expect(t.steps.decision).toMatchObject({ status: "missing", reason: "no_decision" });
    expect(t.steps.action).toMatchObject({ status: "missing", reason: "no_action" });
    expect(t.steps.outcome).toMatchObject({ status: "missing", reason: "not_measured" });
    expect(t.missingSteps).toEqual(expect.arrayContaining(["decision", "action", "outcome"]));
    // Kalibrasyon: vaka oluşturulurken yazılan açıklama okunur.
    expect(t.steps.calibration.status).toBe("present");
    expect(t.steps.calibration.data?.atCreation).toHaveProperty("explanation");
    expect(t.steps.calibration.data?.outcomeCounted).toBe(false);
  });

  it("kabul → aksiyon → ölçüm sonrası tüm adımlar gerçek satır kimlikleriyle gelir", async () => {
    const decision = await recordHumanDecision({
      orgId: ORG_A,
      caseId,
      choice: "accepted",
      reason: "Gecikme müşteri kaybına yol açıyor",
      chosenAction: "Operasyon planını düzelt",
      actorId: "u-ceo-a",
      actorName: "CEO A",
      actorRole: "ceo",
    });
    decisionId = decision.recordId;
    actionId = decision.actionId!;

    const mid = (await getDecisionTrace(ORG_A, caseId))!;
    expect(mid.steps.decision.data).toMatchObject({
      id: decisionId,
      choice: "accepted",
      measurementPlan: { status: "planned", kpiLabel: LABEL, direction: "lower_is_better" },
      planReason: null,
    });
    expect(mid.steps.decision.data?.measurementPlan?.baseline?.value).toBe(40);
    expect(mid.steps.action.data).toMatchObject({ id: actionId, status: "open" });
    expect(mid.steps.action.data?.dueAt).toBeTruthy();
    expect(mid.steps.outcome.status).toBe("missing");

    for (const status of ["in_progress", "done"] as const) {
      await transitionAction({
        orgId: ORG_A,
        actionId,
        status,
        progressNote: status === "done" ? "Plan düzeltildi" : undefined,
        actorId: "u-ceo-a",
        actorName: "CEO A",
      });
    }
    await new Promise((r) => setTimeout(r, 20));
    await getDb().query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at,
          definition_id, definition_hash, definition_version)
       VALUES ('trace-kv-after', $1, 'ds-trace', $2, '12', $3, $4, $5, NULL)`,
      [ORG_A, LABEL, new Date(Date.now() + 31 * 86_400_000).toISOString(), DEF_ID, HASH]
    );
    // Vade (onay + 30 gün) öncesi resmî kayıt reddedilir; vade sonrası gözlemle kaydedilir.
    await expect(
      recordVerifiedKpiOutcome({ orgId: ORG_A, decisionId, recordedBy: "CEO A" })
    ).rejects.toMatchObject({ reason: "measurement_not_due" });
    const recorded = await recordVerifiedKpiOutcome({
      orgId: ORG_A,
      decisionId,
      note: "Gecikme indi",
      recordedBy: "CEO A",
      now: new Date(Date.now() + 32 * 86_400_000),
    });
    outcomeId = recorded.outcomeId;

    const t = (await getDecisionTrace(ORG_A, caseId))!;
    expect(t.missingSteps).toEqual([]);
    expect(t.steps.action.data?.status).toBe("done");
    expect(t.steps.outcome.data).toMatchObject({
      verified: true,
      outcomeId,
      result: "improved",
      kpiLabel: LABEL,
      delta: -28,
      before: { value: 40, datasetId: "ds-trace" },
      after: { value: 12, datasetId: "ds-trace" },
    });
    expect(t.steps.calibration.data?.outcomeCounted).toBe(true);
    expect(t.steps.calibration.data?.outcomeResult).toBe("improved");
    // Karar kimliğiyle de çözülür.
    expect((await getDecisionTrace(ORG_A, decisionId))?.caseId).toBe(caseId);
  });

  it("API: 401 / 403 / 404 (başka kurum) / 200", async () => {
    expect((await call(caseId, undefined)).status).toBe(401);
    expect((await call(caseId, guestA)).status).toBe(403);
    expect((await call(caseId, ceoB)).status).toBe(404);
    expect((await call(decisionId, ceoB)).status).toBe(404);
    expect((await call("yok-boyle-vaka", ceoA)).status).toBe(404);
    const ok = await call(caseId, ceoA);
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { trace: { caseId: string; steps: Record<string, { status: string }> } };
    expect(body.trace.caseId).toBe(caseId);
    expect(body.trace.steps.outcome?.status).toBe("present");
  });
});

describe("assembleDecisionTrace (saf): plan eksik durumları", () => {
  const base = {
    caseRow: {
      id: "c1",
      sectorId: "retail",
      severity: "warning",
      title: "Vaka",
      confidence: 60,
      status: "decided",
      payload: {},
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    signals: [],
    datasets: [],
    observations: [],
    forecast: null,
    actions: [],
    measurements: [],
    declaredOutcomes: [],
    calibration: null,
  };
  const dec = (payload: Record<string, unknown>, choice = "accepted") => ({
    id: "d1",
    choice,
    decidedBy: "CEO",
    decidedRole: "ceo",
    approvedAt: null,
    createdAt: "2026-01-02T00:00:00.000Z",
    state: null,
    payload,
  });

  it("başlangıç değeri bekleniyor / ölçülebilir KPI yok / reddedildi adlandırılır", () => {
    const plan = (status: string) => ({
      measurementPlan: {
        version: 1,
        status,
        kpiLabel: "X",
        baseline: null,
        direction: null,
        measureAfter: "2026-02-01T00:00:00.000Z",
        note: "n",
      },
    });
    const a = assembleDecisionTrace({ ...base, decisions: [dec(plan("awaiting_baseline"))] });
    expect(a.steps.decision.data?.planReason).toBe("plan_awaiting_baseline");
    const b = assembleDecisionTrace({ ...base, decisions: [dec(plan("no_measurable_kpi"))] });
    expect(b.steps.decision.data?.planReason).toBe("plan_no_measurable_kpi");
    const c = assembleDecisionTrace({ ...base, decisions: [dec({}, "rejected")] });
    expect(c.steps.decision.data?.planReason).toBe("decision_not_accepted");
    const d = assembleDecisionTrace({ ...base, decisions: [dec({})] });
    expect(d.steps.decision.data?.planReason).toBe("no_plan");
    expect(d.steps.data.reason).toBe("no_dataset");
    expect(d.steps.signals.reason).toBe("no_signal");
    expect(d.steps.forecast.reason).toBe("no_forecast");
  });

  it("ölçüm zamanı geçmiş ama ölçülmemişse not_measured_due", () => {
    const planned = {
      measurementPlan: {
        version: 1,
        status: "planned",
        kpiLabel: "X",
        baseline: { value: 1, observedAt: "2026-01-01T00:00:00.000Z", datasetId: "d", observationId: "o" },
        direction: "lower_is_better",
        measureAfter: "2026-02-01T00:00:00.000Z",
        note: "n",
      },
    };
    const t = assembleDecisionTrace({ ...base, decisions: [dec(planned)] }, new Date("2026-03-01T00:00:00Z"));
    expect(t.steps.outcome.reason).toBe("not_measured_due");
  });
});
