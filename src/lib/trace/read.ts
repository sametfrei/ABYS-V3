import { interimKpiEvaluation } from "@/lib/db/repos/kpi-outcomes";
import { getDb, migrate } from "@/lib/db/client";
import { getConfidenceCalibration } from "@/lib/db/repos/decision-ledger";
import { measurementPlanFromPayload } from "@/lib/measurement-plan";
import { assembleDecisionTrace, type DecisionTrace, type InterimEvaluation, type TraceRaw } from "./assemble";

/**
 * Karar izi okuma sorguları — YALNIZCA okuma; her sorgu org_id ile kapsamlıdır
 * (org_id oturumdan gelir, çağıran bunu geçirir).
 */

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  const s = String(v ?? "");
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}
function isoOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : iso(v);
}
function obj(v: unknown): Record<string, unknown> {
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v) as unknown;
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}
function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

/**
 * `id` bir vaka kimliği ya da bu kurumdaki bir karar kaydı kimliği olabilir
 * (karar defteri satırları karar kimliği taşır). Başka kurumun satırı
 * görünmez: hiçbir sorgu org_id dışına çıkmaz.
 */
export async function loadDecisionTraceRaw(orgId: string, id: string): Promise<TraceRaw | null> {
  await migrate();
  const db = getDb();

  let caseResult = await db.query<{
    id: string;
    sector_id: string;
    severity: string;
    title: string;
    confidence: number;
    status: string;
    payload: unknown;
    created_at: unknown;
  }>(
    `SELECT id, sector_id, severity, title, confidence, status, payload, created_at
       FROM decision_cases WHERE id = $1 AND org_id = $2`,
    [id, orgId]
  );
  if (!caseResult.rows[0]) {
    caseResult = await db.query(
      `SELECT c.id, c.sector_id, c.severity, c.title, c.confidence, c.status, c.payload, c.created_at
         FROM decision_records r
         JOIN decision_cases c ON c.id = r.case_id AND c.org_id = r.org_id
        WHERE r.id = $1 AND r.org_id = $2`,
      [id, orgId]
    );
  }
  const c = caseResult.rows[0];
  if (!c) return null;
  const casePayload = obj(c.payload);
  const origin = obj(casePayload.origin);

  const signalRows = await db.query<{
    id: string;
    severity: string;
    title: string;
    status: string;
    dataset_id: string | null;
    payload: unknown;
    link_reason: string;
    linked_by_name: string;
    linked_at: unknown;
  }>(
    `SELECT s.id, s.severity, s.title, s.status, s.dataset_id, s.payload,
            l.link_reason, l.linked_by_name, l.created_at AS linked_at
       FROM decision_case_signals l
       JOIN signals s ON s.id = l.signal_id AND s.org_id = l.org_id
      WHERE l.org_id = $1 AND l.case_id = $2
      ORDER BY l.created_at ASC, l.id ASC`,
    [orgId, c.id]
  );
  const signals = signalRows.rows.map((s) => ({
    id: s.id,
    severity: s.severity,
    title: s.title,
    status: s.status,
    datasetId: s.dataset_id,
    payload: obj(s.payload),
    linkReason: s.link_reason,
    linkedBy: s.linked_by_name,
    linkedAt: iso(s.linked_at),
  }));

  const decisionRows = await db.query<{
    id: string;
    choice: string;
    decided_by: string;
    decided_role: string | null;
    approved_at: unknown;
    created_at: unknown;
    state: string | null;
    payload: unknown;
  }>(
    `SELECT id, choice, decided_by, decided_role, approved_at, created_at, state, payload
       FROM decision_records WHERE org_id = $1 AND case_id = $2
      ORDER BY created_at ASC, id ASC`,
    [orgId, c.id]
  );
  const decisions = decisionRows.rows.map((d) => ({
    id: d.id,
    choice: d.choice,
    decidedBy: d.decided_by,
    decidedRole: d.decided_role,
    approvedAt: isoOrNull(d.approved_at),
    createdAt: iso(d.created_at),
    state: d.state,
    payload: obj(d.payload),
  }));
  const decisionIds = decisions.map((d) => d.id);

  // Gözlem ve veri seti kimlikleri: vaka kökeni, bağlı sinyaller, ölçüm planı bazı.
  const observationIds = new Set<string>();
  const datasetIds = new Set<string>();
  const addObs = (v: unknown) => {
    const s = strOrNull(v);
    if (s) observationIds.add(s);
  };
  const addDs = (v: unknown) => {
    const s = strOrNull(v);
    if (s) datasetIds.add(s);
  };
  addObs(origin.observationId);
  addDs(origin.datasetId);
  for (const s of signals) {
    addObs(s.payload.observationId);
    addDs(s.datasetId);
  }
  for (const d of decisions) {
    const plan = measurementPlanFromPayload(d.payload);
    addObs(plan?.baseline?.observationId);
    addDs(plan?.baseline?.datasetId);
  }

  const observations: TraceRaw["observations"] = [];
  if (observationIds.size > 0) {
    const r = await db.query<{
      id: string;
      dataset_id: string;
      label: string;
      value: string;
      created_at: unknown;
    }>(
      `SELECT id, dataset_id, label, value, created_at FROM kpi_values
        WHERE org_id = $1 AND id = ANY($2::text[]) ORDER BY created_at ASC, id ASC`,
      [orgId, [...observationIds]]
    );
    for (const o of r.rows) {
      observations.push({
        id: o.id,
        datasetId: o.dataset_id,
        label: o.label,
        value: String(o.value),
        createdAt: iso(o.created_at),
      });
      datasetIds.add(o.dataset_id);
    }
  }
  const datasets: TraceRaw["datasets"] = [];
  if (datasetIds.size > 0) {
    // raw_content (ham girdi) bilerek okunmaz: iz yalnızca köken kimliğini taşır.
    const r = await db.query<{
      id: string;
      source_label: string;
      sector_id: string;
      created_at: unknown;
    }>(
      `SELECT id, source_label, sector_id, created_at FROM datasets
        WHERE org_id = $1 AND id = ANY($2::text[]) ORDER BY created_at ASC, id ASC`,
      [orgId, [...datasetIds]]
    );
    for (const d of r.rows) {
      datasets.push({
        id: d.id,
        sourceLabel: d.source_label,
        sectorId: d.sector_id,
        createdAt: iso(d.created_at),
      });
    }
  }

  // Tahmin: KPI etiketiyle eşleşen, vakadan önceki en yeni anlık görüntü.
  const kpiLabel =
    strOrNull(origin.label) ?? strOrNull(signals.find((s) => strOrNull(s.payload.label))?.payload.label);
  let forecast: TraceRaw["forecast"] = null;
  if (kpiLabel) {
    const r = await db.query<{
      id: string;
      label: string;
      model: string;
      evidence: string;
      horizon: number;
      series_points: number;
      p10: number;
      p50: number;
      p90: number;
      last_observed_at: unknown;
      created_at: unknown;
    }>(
      `SELECT id, label, model, evidence, horizon, series_points, p10, p50, p90,
              last_observed_at, created_at
         FROM forecast_snapshots
        WHERE org_id = $1 AND label = $2 AND created_at <= $3
        ORDER BY created_at DESC, id DESC LIMIT 1`,
      [orgId, kpiLabel, iso(c.created_at)]
    );
    const f = r.rows[0];
    if (f) {
      forecast = {
        id: f.id,
        label: f.label,
        model: f.model,
        evidence: f.evidence,
        horizon: Number(f.horizon),
        seriesPoints: Number(f.series_points),
        p10: Number(f.p10),
        p50: Number(f.p50),
        p90: Number(f.p90),
        lastObservedAt: iso(f.last_observed_at),
        createdAt: iso(f.created_at),
      };
    }
  }

  let actions: TraceRaw["actions"] = [];
  let measurements: TraceRaw["measurements"] = [];
  let declaredOutcomes: TraceRaw["declaredOutcomes"] = [];
  if (decisionIds.length > 0) {
    const a = await db.query<{
      id: string;
      decision_id: string;
      title: string;
      owner: string;
      status: string;
      due_at: unknown;
      progress_note: string | null;
      updated_at: unknown;
    }>(
      `SELECT id, decision_id, title, owner, status, due_at, progress_note, updated_at
         FROM actions WHERE org_id = $1 AND decision_id = ANY($2::text[])`,
      [orgId, decisionIds]
    );
    actions = a.rows.map((r) => ({
      id: r.id,
      decisionId: r.decision_id,
      title: r.title,
      owner: r.owner,
      status: r.status,
      dueAt: isoOrNull(r.due_at),
      progressNote: r.progress_note,
      updatedAt: iso(r.updated_at),
    }));

    const m = await db.query<{
      id: string;
      decision_id: string;
      outcome_id: string;
      kpi_label: string;
      direction: string;
      before_value: unknown;
      before_at: unknown;
      before_dataset_id: string;
      after_value: unknown;
      after_at: unknown;
      after_dataset_id: string;
      delta: unknown;
      pct_change: unknown;
      result: string;
      method: string;
      measurement_at: unknown;
      note: string | null;
      lesson: string | null;
    }>(
      `SELECT m.id, m.decision_id, m.outcome_id, m.kpi_label, m.direction,
              m.before_value, m.before_at, m.before_dataset_id,
              m.after_value, m.after_at, m.after_dataset_id,
              m.delta, m.pct_change, m.result, m.method, m.measurement_at,
              o.note, o.lesson
         FROM decision_kpi_measurements m
         LEFT JOIN outcomes o ON o.id = m.outcome_id AND o.org_id = m.org_id
        WHERE m.org_id = $1 AND m.decision_id = ANY($2::text[])`,
      [orgId, decisionIds]
    );
    measurements = m.rows.map((r) => ({
      id: r.id,
      decisionId: r.decision_id,
      outcomeId: r.outcome_id,
      kpiLabel: r.kpi_label,
      direction: r.direction,
      beforeValue: Number(r.before_value),
      beforeAt: iso(r.before_at),
      beforeDatasetId: r.before_dataset_id,
      afterValue: Number(r.after_value),
      afterAt: iso(r.after_at),
      afterDatasetId: r.after_dataset_id,
      delta: Number(r.delta),
      pctChange: r.pct_change === null || r.pct_change === undefined ? null : Number(r.pct_change),
      result: r.result,
      method: r.method,
      measurementAt: iso(r.measurement_at),
      outcomeNote: r.note,
      outcomeLesson: r.lesson,
    }));

    const o = await db.query<{
      id: string;
      decision_id: string;
      result: string;
      note: string;
      recorded_by: string;
      created_at: unknown;
    }>(
      `SELECT id, decision_id, result, note, recorded_by, created_at
         FROM outcomes
        WHERE org_id = $1 AND decision_id = ANY($2::text[])
          AND NOT EXISTS (
            SELECT 1 FROM decision_kpi_measurements m
             WHERE m.org_id = $1 AND m.outcome_id = outcomes.id
          )`,
      [orgId, decisionIds]
    );
    declaredOutcomes = o.rows.map((r) => ({
      id: r.id,
      decisionId: r.decision_id,
      result: r.result,
      note: r.note,
      recordedBy: r.recorded_by,
      createdAt: iso(r.created_at),
    }));
  }

  return {
    caseRow: {
      id: c.id,
      sectorId: c.sector_id,
      severity: c.severity,
      title: c.title,
      confidence: Number(c.confidence),
      status: c.status,
      payload: casePayload,
      createdAt: iso(c.created_at),
    },
    signals,
    datasets,
    observations,
    forecast,
    decisions,
    actions,
    measurements,
    declaredOutcomes,
    calibration: await getConfidenceCalibration(orgId),
  };
}

/** Org kapsamlı tam iz; kayıt yoksa (veya başka kurumundaysa) null. */
export async function getDecisionTrace(orgId: string, id: string): Promise<DecisionTrace | null> {
  const raw = await loadDecisionTraceRaw(orgId, id);
  if (!raw) return null;
  const trace = assembleDecisionTrace(raw);
  const dec = trace.steps.decision.data;
  const accepted = dec && (dec.choice === "accepted" || dec.choice === "modified");
  const official = trace.steps.outcome.status === "present" && trace.steps.outcome.data?.verified;
  if (accepted && !official && trace.steps.action.status === "present") {
    trace.interim = await interimFor(orgId, dec.id, dec.measurementPlan?.measureAfter ?? null);
  } else {
    trace.interim = null;
  }
  return trace;
}

async function interimFor(orgId: string, decisionId: string, planAfter: string | null): Promise<InterimEvaluation> {
  const r = await interimKpiEvaluation({ orgId, decisionId });
  if (r.status === "insufficient") return { status: "insufficient", reason: r.reason, measureAfter: planAfter };
  const m = r.measurement;
  return {
    status: "ready",
    kpiLabel: m.kpiLabel,
    direction: m.direction,
    before: { value: m.before.value, at: m.before.at },
    after: { value: m.after.value, at: m.after.at },
    delta: m.delta,
    pctChange: m.pctChange,
    result: m.result,
    measureAfter: m.measureAfter ?? planAfter,
    evaluatedAt: m.measurementAt,
  };
}
