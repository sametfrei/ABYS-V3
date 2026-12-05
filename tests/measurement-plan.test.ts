import { describe, expect, it } from "vitest";
import {
  kpiLabelForCasePayload,
  measurementPlanFor,
  measurementPlanFromPayload,
} from "@/lib/measurement-plan";
import { DEFAULT_ACTION_DUE_DAYS, resolveActionDueDays } from "@/lib/action-deadline";

const APPROVED = new Date("2026-03-01T10:00:00.000Z");
const KPI_PAYLOAD = {
  origin: { kind: "kpi_signal", label: "Fire oranı", classification: "risk", direction: "above" },
};
const BASELINE = {
  value: 15,
  observedAt: "2026-02-11T00:00:00.000Z",
  datasetId: "ds-1",
  observationId: "kv-1",
};

describe("measurementPlanFor", () => {
  it("KPI vakasında baz, yön ve varsayılan ölçüm tarihi ile plan kurar", () => {
    const plan = measurementPlanFor({
      casePayload: KPI_PAYLOAD,
      approvedAt: APPROVED,
      baseline: BASELINE,
      definition: { id: "kd-1", warn: 8, critical: 12, target: 5 },
    });
    expect(plan).toMatchObject({
      version: 1,
      status: "planned",
      kpiLabel: "Fire oranı",
      kpiSource: "kpi_signal",
      definitionId: "kd-1",
      baseline: BASELINE,
      direction: "lower_is_better",
      directionBasis: "kpi_definition",
      approvedAt: APPROVED.toISOString(),
      dueInDays: DEFAULT_ACTION_DUE_DAYS,
      dueInDaysSource: "default",
      measureAfter: "2026-03-31T10:00:00.000Z",
      actionDueAt: "2026-03-31T10:00:00.000Z",
    });
    expect(measurementPlanFromPayload({ measurementPlan: plan })).toEqual(plan);
  });

  it("tanım yön vermezse sinyal sınıflandırmasından yön türetir; vaka süresini kullanır", () => {
    const plan = measurementPlanFor({
      casePayload: {
        origin: { ...KPI_PAYLOAD.origin, classification: "opportunity", direction: "above", dueInDays: 14 },
      },
      approvedAt: APPROVED,
      baseline: BASELINE,
      definition: null,
    });
    expect(plan.direction).toBe("higher_is_better");
    expect(plan.directionBasis).toBe("signal_classification");
    expect(plan.dueInDays).toBe(14);
    expect(plan.dueInDaysSource).toBe("case");
    expect(plan.measureAfter).toBe("2026-03-15T10:00:00.000Z");
  });

  it("baz gözlem yoksa awaiting_baseline durumunda kalır", () => {
    const plan = measurementPlanFor({
      casePayload: KPI_PAYLOAD,
      approvedAt: APPROVED,
      baseline: null,
      definition: null,
    });
    expect(plan.status).toBe("awaiting_baseline");
    expect(plan.kpiLabel).toBe("Fire oranı");
    expect(plan.direction).toBe("lower_is_better");
  });

  it("KPI'sız vaka açık 'no_measurable_kpi' planı alır", () => {
    const ai = measurementPlanFor({ casePayload: {}, approvedAt: APPROVED, baseline: null, definition: null });
    expect(ai.status).toBe("no_measurable_kpi");
    expect(ai.kpiLabel).toBeNull();
    expect(ai.note).toContain("Ölçülebilir KPI yok");
    expect(ai.actionDueAt).toBe("2026-03-31T10:00:00.000Z");

    const solution = measurementPlanFor({
      casePayload: { origin: { kind: "sector_solution", successKpi: "Stok devir hızı", dueInDays: 21 } },
      approvedAt: APPROVED,
      baseline: null,
      definition: null,
    });
    expect(solution.status).toBe("no_measurable_kpi");
    expect(solution.kpiLabel).toBe("Stok devir hızı");
    expect(solution.dueInDays).toBe(21);
  });

  it("vade ve KPI etiketi girdileri doğrulanır", () => {
    expect(resolveActionDueDays("7")).toEqual({ days: 7, source: "case" });
    expect(resolveActionDueDays(0)).toEqual({ days: DEFAULT_ACTION_DUE_DAYS, source: "default" });
    expect(resolveActionDueDays(400).source).toBe("default");
    expect(resolveActionDueDays(2.5).source).toBe("default");
    expect(resolveActionDueDays(null).source).toBe("default");
    expect(kpiLabelForCasePayload({ origin: { kind: "kpi_signal", label: "  " } })).toBeNull();
    expect(measurementPlanFromPayload({ measurementPlan: { version: 2, status: "planned" } })).toBeNull();
  });
});
