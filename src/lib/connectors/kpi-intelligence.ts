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
  let decisionCases: Awaited<ReturnType<typeof generateDecisionCasesFromKpiSignals>>;
  try {
    decisionCases = await generateDecisionCasesFromKpiSignals(orgId);
  } catch (error) {
    throw new KpiIntelligenceStageError("decision_cases", error, { signalsGenerated: signals.generated });
  }
  return { signals, decisionCases };
}
