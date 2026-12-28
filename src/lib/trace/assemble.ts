import { measurementPlanFromPayload, type MeasurementPlan } from "@/lib/measurement-plan";
import {
  calibrationForConfidence,
  type DecisionCalibration,
} from "@/lib/decision-calibration";

/**
 * Uçtan uca karar izi — saf birleştirme. Veritabanı okumaları read.ts'te
 * yapılır; burada yalnızca ham satırlar adımlara çevrilir. Eksik her adım
 * açıkça adlandırılır (`status: "missing"` + `reason` kodu); hiçbir değer
 * uydurulmaz veya hesaplanmaz.
 */

export type TraceStepStatus = "present" | "missing";

export interface TraceRaw {
  caseRow: {
    id: string;
    sectorId: string;
    severity: string;
    title: string;
    confidence: number;
    status: string;
    payload: Record<string, unknown>;
    createdAt: string;
  };
  signals: Array<{
    id: string;
    severity: string;
    title: string;
    status: string;
    datasetId: string | null;
    payload: Record<string, unknown>;
    linkReason: string;
    linkedBy: string;
    linkedAt: string;
  }>;
  datasets: Array<{ id: string; sourceLabel: string; sectorId: string; createdAt: string }>;
  observations: Array<{
    id: string;
    datasetId: string;
    label: string;
    value: string;
    createdAt: string;
  }>;
  forecast: {
    id: string;
    label: string;
    model: string;
    evidence: string;
    horizon: number;
    seriesPoints: number;
    p10: number;
    p50: number;
    p90: number;
    lastObservedAt: string;
    createdAt: string;
  } | null;
  decisions: Array<{
    id: string;
    choice: string;
    decidedBy: string;
    decidedRole: string | null;
    approvedAt: string | null;
    createdAt: string;
    state: string | null;
    payload: Record<string, unknown>;
  }>;
  actions: Array<{
    id: string;
    decisionId: string;
    title: string;
    owner: string;
    status: string;
    dueAt: string | null;
    progressNote: string | null;
    updatedAt: string;
  }>;
  measurements: Array<{
    id: string;
    decisionId: string;
    outcomeId: string;
    kpiLabel: string;
    direction: string;
    beforeValue: number;
    beforeAt: string;
    beforeDatasetId: string;
    afterValue: number;
    afterAt: string;
    afterDatasetId: string;
    delta: number;
    pctChange: number | null;
    result: string;
    method: string;
    measurementAt: string;
    outcomeNote: string | null;
    outcomeLesson: string | null;
  }>;
  /** KPI ölçümü olmayan, insan beyanlı sonuçlar. */
  declaredOutcomes: Array<{
    id: string;
    decisionId: string;
    result: string;
    note: string;
    recordedBy: string;
    createdAt: string;
  }>;
  calibration: DecisionCalibration | null;
}

export type TraceMissingReason =
  | "no_dataset"
  | "no_signal"
  | "no_forecast"
  | "no_decision"
  | "decision_not_accepted"
  | "no_plan"
  | "plan_awaiting_baseline"
  | "plan_no_measurable_kpi"
  | "no_action"
  | "not_measured"
  | "not_measured_due"
  | "no_outcome_no_calibration_effect";

export interface TraceStep<T> {
  status: TraceStepStatus;
  /** status=missing olduğunda neden (UI çevirir). */
  reason: TraceMissingReason | null;
  data: T | null;
}

export interface DecisionTrace {
  caseId: string;
  steps: {
    data: TraceStep<{
      datasets: TraceRaw["datasets"];
      observations: TraceRaw["observations"];
    }>;
    signals: TraceStep<{
      signals: Array<{
        id: string;
        severity: string;
        title: string;
        status: string;
        datasetId: string | null;
        observationId: string | null;
        linkReason: string;
        linkedBy: string;
        linkedAt: string;
      }>;
    }>;
    forecast: TraceStep<NonNullable<TraceRaw["forecast"]> & { linkage: "label_match" }>;
    case: TraceStep<{
      id: string;
      title: string;
      severity: string;
      sectorId: string;
      status: string;
      /** Can güvenliği kartında null: puan hesaplanmaz. */
      confidence: number | null;
      rawConfidence: number | null;
      confidenceCalibration: Record<string, unknown> | null;
      confidenceRationale: string | null;
      originKind: string | null;
      createdAt: string;
    }>;
    decision: TraceStep<{
      id: string;
      choice: string;
      decidedBy: string;
      decidedRole: string | null;
      approvedAt: string | null;
      createdAt: string;
      reason: string | null;
      chosenAction: string | null;
      measurementPlan:
        | (Pick<
            MeasurementPlan,
            "status" | "kpiLabel" | "direction" | "measureAfter" | "baseline" | "note"
          >)
        | null;
      /** Plan yoksa/eksikse neden (adlandırılmış eksik durum). */
      planReason: TraceMissingReason | null;
    }>;
    action: TraceStep<{
      id: string;
      title: string;
      owner: string;
      status: string;
      dueAt: string | null;
      progressNote: string | null;
      updatedAt: string;
    }>;
    outcome: TraceStep<{
      verified: boolean;
      outcomeId: string;
      result: string;
      measurementId: string | null;
      kpiLabel: string | null;
      direction: string | null;
      before: { value: number; at: string; datasetId: string } | null;
      after: { value: number; at: string; datasetId: string } | null;
      delta: number | null;
      pctChange: number | null;
      method: string | null;
      measurementAt: string | null;
      note: string | null;
      lesson: string | null;
    }>;
    calibration: TraceStep<{
      atCreation: Record<string, unknown> | null;
      bucketKey: string | null;
      bucketLabel: string | null;
      bucketSamples: number | null;
      observedImprovedRate: number | null;
      /** Bu kararın sonucu kovaya sayılıyor mu (ham güvenle). */
      outcomeCounted: boolean;
      outcomeResult: string | null;
      note: string | null;
    }>;
  };
  /** Eksik adımların adları (zincirde bulunmayanlar). */
  missingSteps: Array<keyof DecisionTrace["steps"]>;
  /**
   * Ara değerlendirme: resmî ölçüm vadesinden önceki veriyle hesaplanır, KAYDEDİLMEZ,
   * sonuç/kalibrasyon sayılmaz. Resmî ölçüm varsa veya hesaplanamıyorsa null/gerekçeli.
   */
  interim?: InterimEvaluation | null;
}

export type InterimEvaluation =
  | {
      status: "ready";
      kpiLabel: string;
      direction: string;
      before: { value: number; at: string };
      after: { value: number; at: string };
      delta: number;
      pctChange: number | null;
      result: string;
      measureAfter: string | null;
      evaluatedAt: string;
    }
  | { status: "insufficient"; reason: string; measureAfter: string | null };

function rec(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function missing<T>(reason: TraceMissingReason): TraceStep<T> {
  return { status: "missing", reason, data: null };
}
function present<T>(data: T): TraceStep<T> {
  return { status: "present", reason: null, data };
}

/** Karar seçimi: insan onaylı kabul/değişiklik önce, yoksa en yeni kayıt. */
function pickDecision(rows: TraceRaw["decisions"]): TraceRaw["decisions"][number] | null {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const human = sorted.find(
    (r) => (r.choice === "accepted" || r.choice === "modified") && r.decidedBy.toLowerCase() !== "sistem"
  );
  return human ?? sorted[0]!;
}

export function assembleDecisionTrace(raw: TraceRaw, now: Date = new Date()): DecisionTrace {
  const c = raw.caseRow;
  const origin = rec(c.payload.origin);

  // 1) Veri
  const data: DecisionTrace["steps"]["data"] =
    raw.datasets.length === 0 && raw.observations.length === 0
      ? missing("no_dataset")
      : present({ datasets: raw.datasets, observations: raw.observations });

  // 2) Sinyaller
  const signals: DecisionTrace["steps"]["signals"] =
    raw.signals.length === 0
      ? missing("no_signal")
      : present({
          signals: raw.signals.map((s) => ({
            id: s.id,
            severity: s.severity,
            title: s.title,
            status: s.status,
            datasetId: s.datasetId,
            observationId: str(s.payload.observationId),
            linkReason: s.linkReason,
            linkedBy: s.linkedBy,
            linkedAt: s.linkedAt,
          })),
        });

  // 3) Tahmin anlık görüntüsü (KPI etiketiyle eşleşme; doğrudan FK yoktur)
  const forecast: DecisionTrace["steps"]["forecast"] = raw.forecast
    ? present({ ...raw.forecast, linkage: "label_match" as const })
    : missing("no_forecast");

  // 4) Vaka
  const lifeSafety = Array.isArray(c.payload.safetyHazards) && c.payload.safetyHazards.length > 0;
  const caseStep: DecisionTrace["steps"]["case"] = present({
    id: c.id,
    title: c.title,
    severity: c.severity,
    sectorId: c.sectorId,
    status: c.status,
    confidence: lifeSafety ? null : c.confidence,
    rawConfidence: num(c.payload.rawConfidence),
    confidenceCalibration: rec(c.payload.confidenceCalibration),
    confidenceRationale: str(c.payload.confidenceRationale),
    originKind: str(origin?.kind),
    createdAt: c.createdAt,
  });

  // 5) İnsan kararı + ölçüm planı
  const dec = pickDecision(raw.decisions);
  let decision: DecisionTrace["steps"]["decision"];
  if (!dec) {
    decision = missing("no_decision");
  } else {
    const plan = measurementPlanFromPayload(dec.payload);
    const accepted = dec.choice === "accepted" || dec.choice === "modified";
    let planReason: TraceMissingReason | null = null;
    if (!accepted) planReason = "decision_not_accepted";
    else if (!plan) planReason = "no_plan";
    else if (plan.status === "awaiting_baseline") planReason = "plan_awaiting_baseline";
    else if (plan.status === "no_measurable_kpi") planReason = "plan_no_measurable_kpi";
    decision = present({
      id: dec.id,
      choice: dec.choice,
      decidedBy: dec.decidedBy,
      decidedRole: dec.decidedRole,
      approvedAt: dec.approvedAt,
      createdAt: dec.createdAt,
      reason: str(dec.payload.reason),
      chosenAction: str(dec.payload.chosenAction),
      measurementPlan: plan
        ? {
            status: plan.status,
            kpiLabel: plan.kpiLabel,
            direction: plan.direction,
            measureAfter: plan.measureAfter,
            baseline: plan.baseline,
            note: plan.note,
          }
        : null,
      planReason,
    });
  }

  // 6) Aksiyon
  const act = dec
    ? raw.actions
        .filter((a) => a.decisionId === dec.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    : undefined;
  const action: DecisionTrace["steps"]["action"] = act
    ? present({
        id: act.id,
        title: act.title,
        owner: act.owner,
        status: act.status,
        dueAt: act.dueAt,
        progressNote: act.progressNote,
        updatedAt: act.updatedAt,
      })
    : missing("no_action");

  // 7) Sonuç ölçümü
  const meas = dec ? raw.measurements.find((m) => m.decisionId === dec.id) : undefined;
  const declared = dec
    ? raw.declaredOutcomes
        .filter((o) => o.decisionId === dec.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    : undefined;
  let outcome: DecisionTrace["steps"]["outcome"];
  if (meas) {
    outcome = present({
      verified: true,
      outcomeId: meas.outcomeId,
      result: meas.result,
      measurementId: meas.id,
      kpiLabel: meas.kpiLabel,
      direction: meas.direction,
      before: { value: meas.beforeValue, at: meas.beforeAt, datasetId: meas.beforeDatasetId },
      after: { value: meas.afterValue, at: meas.afterAt, datasetId: meas.afterDatasetId },
      delta: meas.delta,
      pctChange: meas.pctChange,
      method: meas.method,
      measurementAt: meas.measurementAt,
      note: meas.outcomeNote,
      lesson: meas.outcomeLesson,
    });
  } else if (declared) {
    outcome = present({
      verified: false,
      outcomeId: declared.id,
      result: declared.result,
      measurementId: null,
      kpiLabel: null,
      direction: null,
      before: null,
      after: null,
      delta: null,
      pctChange: null,
      method: null,
      measurementAt: null,
      note: declared.note,
      lesson: null,
    });
  } else {
    const planAfter =
      decision.data?.measurementPlan?.status === "planned"
        ? Date.parse(decision.data.measurementPlan.measureAfter)
        : NaN;
    outcome = missing(
      Number.isFinite(planAfter) && planAfter <= now.getTime() ? "not_measured_due" : "not_measured"
    );
  }

  // 8) Kalibrasyon etkisi
  const cc = rec(c.payload.confidenceCalibration);
  const rawConf = num(c.payload.rawConfidence) ?? c.confidence;
  const bucket = raw.calibration && !lifeSafety ? calibrationForConfidence(rawConf, raw.calibration) : null;
  const calibrationStep: DecisionTrace["steps"]["calibration"] =
    cc || bucket
      ? present({
          atCreation: cc,
          bucketKey: bucket?.key ?? null,
          bucketLabel: bucket?.label ?? null,
          bucketSamples: bucket?.withOutcome ?? null,
          observedImprovedRate: bucket?.improvedRate ?? null,
          outcomeCounted: outcome.status === "present",
          outcomeResult: outcome.data?.result ?? null,
          note: raw.calibration?.note ?? null,
        })
      : missing("no_outcome_no_calibration_effect");

  const steps = {
    data,
    signals,
    forecast,
    case: caseStep,
    decision,
    action,
    outcome,
    calibration: calibrationStep,
  };
  const missingSteps = (Object.keys(steps) as Array<keyof typeof steps>).filter(
    (k) => steps[k].status === "missing"
  );
  return { caseId: c.id, steps, missingSteps };
}
