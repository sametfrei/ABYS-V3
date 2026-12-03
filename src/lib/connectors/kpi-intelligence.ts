import { generateKpiAnomalySignals } from "@/lib/db/repos/kpi-signals";
import { generateDecisionCasesFromKpiSignals } from "@/lib/db/repos/kpi-signal-cases";
import { recordAuditEvent } from "@/lib/db/repos/audit";

export type KpiIntelligenceStage = "kpi_anomaly_signals" | "decision_cases";

/** Hangi zekâ aşamasının başarısız olduğunu taşır (önceki aşamaların sonucu korunur). */
export class KpiIntelligenceStageError extends Error {
  constructor(
    readonly stage: KpiIntelligenceStage,
    readonly cause: unknown,
    readonly completed: { signalsGenerated?: number }
  ) {
    super(cause instanceof Error && cause.message.trim() ? cause.message : "Bilinmeyen hata");
    this.name = "KpiIntelligenceStageError";
  }
}

/** Tenant-scoped shared KPI signal and decision-draft orchestration. */
export async function runKpiIntelligencePipeline(orgId: string, actor: string) {
  let signals: Awaited<ReturnType<typeof generateKpiAnomalySignals>>;
  try {
    signals = await generateKpiAnomalySignals(orgId);
  } catch (error) {
    throw new KpiIntelligenceStageError("kpi_anomaly_signals", error, {});
  }
  if (signals.generated > 0) {
    await recordAuditEvent({
      orgId,
      actor,
      type: "kpi_anomaly_signals_generated",
      summary: `${signals.generated} KPI aykırılık sinyali üretildi (${signals.scannedLabels} seri tarandı).`,
      detail: JSON.stringify({
        generated: signals.generated,
        existing: signals.existing,
        scannedLabels: signals.scannedLabels,
        signalIds: signals.signals.map((signal) => signal.id),
      }),
    });
  }
  if ((signals.resolved ?? []).length > 0) {
    await recordAuditEvent({
      orgId,
      actor,
      type: "kpi_anomaly_signals_resolved",
      summary: `${signals.resolved.length} KPI aykırılık sinyali seri normale döndüğü için çözüldü.`,
      detail: JSON.stringify({ resolved: signals.resolved }),
    });
  }
  let decisionCases: Awaited<ReturnType<typeof generateDecisionCasesFromKpiSignals>>;
  try {
    decisionCases = await generateDecisionCasesFromKpiSignals(orgId);
  } catch (error) {
    throw new KpiIntelligenceStageError("decision_cases", error, { signalsGenerated: signals.generated });
  }
  return { signals, decisionCases };
}

export type KpiIntelligenceResult =
  | {
      status: "success";
      signals: { generated: number; existing: number; scannedLabels: number };
      decisionCases: { generated: number; existing: number; scannedSignals: number; skipped: number };
    }
  | { status: "skipped"; reason: "no_kpi_observations" }
  | { status: "failed"; stage: KpiIntelligenceStage | "unknown"; error: string };

/**
 * Veri girişi sonrası (konnektör senkronu, manuel/toplu KPI girişi) ortak
 * zekâ hattı çağrısı. Asla fırlatmaz: hata aşama bilgisiyle sonuç olarak
 * döner; daha önce commit edilmiş kaynak veri etkilenmez.
 */
export async function runKpiIntelligenceSafely(
  orgId: string,
  actor: string,
  newObservationCount: number
): Promise<KpiIntelligenceResult> {
  if (newObservationCount <= 0) return { status: "skipped", reason: "no_kpi_observations" };
  try {
    const result = await runKpiIntelligencePipeline(orgId, actor);
    return {
      status: "success",
      signals: {
        generated: result.signals.generated,
        existing: result.signals.existing,
        scannedLabels: result.signals.scannedLabels,
      },
      decisionCases: {
        generated: result.decisionCases.generated,
        existing: result.decisionCases.existing,
        scannedSignals: result.decisionCases.scannedSignals,
        skipped: result.decisionCases.skipped,
      },
    };
  } catch (error) {
    return {
      status: "failed",
      stage: error instanceof KpiIntelligenceStageError ? error.stage : "unknown",
      error: error instanceof Error && error.message.trim() ? error.message : "Bilinmeyen hata",
    };
  }
}
