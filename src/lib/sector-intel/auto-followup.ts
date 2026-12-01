import { claimFollowup, finishFollowup, hasRecordsSyncedSince } from "@/lib/db/repos/outcome-followups";
import { getSolutionRun, listMeasurableBaselines, recordMeasuredSolutionOutcome, recordSolutionRun, SolutionOutcomeError } from "@/lib/db/repos/sector-intel";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { buildConnectedRows, CONNECTED_REQUIREMENTS, supportsConnectedData } from "./connected-data";
import { compareOutcome, describeOutcome } from "./outcome";
import { getTool } from "./tools";

/**
 * SENKRON SONRASI OTOMATİK SONUÇ TAKİBİ. Yeni veri senkronlandığında, o varlık türünü kullanan ve
 * sonucu henüz ölçülmemiş KARARLAR için aynı analiz bağlı veriyle yeniden çalıştırılır, başlangıçla
 * karşılaştırılır ve sonuç kanıtıyla karar kaydına yazılır.
 *
 * Güvenceler:
 * - Yalnızca verilen kurum (org_id) verisi.
 * - Yalnızca kabul/değiştirilerek onaylanmış, onay bekleyen olmayan kararlar (listMeasurableBaselines).
 * - Yalnızca başlangıç analizi de bağlı veriyle yapılmışsa (aynı veri tanımı; dosya dışa aktarımıyla
 *   karşılaştırma yapılmaz).
 * - İzleme verisi karar anından SONRA senkronlanmış olmalı (yoksa ölçülmez).
 * - Veri yetersizse ölçüm yapılmaz; neden kaydedilir.
 * - (başlangıç, senkron) çifti başına en fazla bir deneme; karar başına en fazla bir sonuç.
 * - Hiçbir hata senkronu bozmaz; durum ve neden outcome_followups'a yazılır.
 * - Karar onaylamaz, aksiyon oluşturmaz/yürütmez; yalnızca analiz, ölçüm ve sonuç kaydı.
 * - Sonuç, değişimin karardan kaynaklandığını İDDİA ETMEZ (nedensellik kanıtlanmaz).
 */

export const AUTO_ACTOR = "system:auto-followup";

export interface AutoFollowupSummary {
  considered: number;
  measured: number;
  skipped: number;
  failed: number;
  details: { baselineRunId: string; status: "measured" | "skipped" | "failed"; reason?: string }[];
}

const EMPTY: AutoFollowupSummary = { considered: 0, measured: 0, skipped: 0, failed: 0, details: [] };

export async function runAutoOutcomeFollowUps(params: { orgId: string; syncRunId: string; syncedEntity: string }): Promise<AutoFollowupSummary> {
  const baselines = await listMeasurableBaselines(params.orgId);
  const summary: AutoFollowupSummary = { ...EMPTY, details: [] };
  for (const b of baselines) {
    if (!supportsConnectedData(b.toolId)) continue;
    const entities = CONNECTED_REQUIREMENTS[b.toolId].entities;
    // Yalnızca bu senkronda dokunulan varlık türünü kullanan analizler ilgilidir.
    if (!entities.includes(params.syncedEntity)) continue;
    summary.considered++;
    const claimed = await claimFollowup({ orgId: params.orgId, baselineRunId: b.runId, syncRunId: params.syncRunId, decisionId: null });
    if (!claimed) continue; // aynı senkron bu karar için zaten işlendi
    const finish = async (status: "measured" | "skipped" | "failed", reason?: string, extra: { followUpRunId?: string; outcomeId?: string } = {}) => {
      await finishFollowup({ orgId: params.orgId, id: claimed, status, reason, ...extra });
      summary[status]++;
      summary.details.push({ baselineRunId: b.runId, status, reason });
    };
    try {
      const baseline = await getSolutionRun(params.orgId, b.runId);
      if (!baseline || baseline.dataSource !== "connected") {
        await finish("skipped", "Başlangıç analizi bağlı veriyle yapılmamış; otomatik karşılaştırma yapılmaz (aynı veri tanımı gerekir).");
        continue;
      }
      if (!(await hasRecordsSyncedSince(params.orgId, entities, b.decidedAt))) {
        await finish("skipped", "Karar tarihinden sonra senkronlanmış yeni veri yok.");
        continue;
      }
      const dataset = await buildConnectedRows(params.orgId, b.toolId);
      const tool = getTool(b.toolId);
      if (!dataset || dataset.rows.length === 0 || !tool) {
        await finish("skipped", "Bağlı veri izleme analizi için yetersiz.");
        continue;
      }
      const computed = tool.run(dataset.rows);
      if (!computed.ok) {
        await finish("skipped", `İzleme analizi hesaplanamadı: ${computed.issues.join("; ")}`);
        continue;
      }
      const result = dataset.notes.length > 0 ? { ...computed, issues: [...dataset.notes, ...computed.issues] } : computed;
      const followUp = await recordSolutionRun({
        orgId: params.orgId,
        actor: AUTO_ACTOR,
        toolId: b.toolId,
        naceCode: baseline.naceCode,
        problemId: baseline.problemId,
        dataSource: "connected",
        sourceName: dataset.sourceName,
        result,
      });
      const measured = await recordMeasuredSolutionOutcome({
        orgId: params.orgId,
        baselineRunId: b.runId,
        followUpRunId: followUp.id,
        actor: AUTO_ACTOR,
        compare: (base, follow) => {
          const c = compareOutcome(tool, base.result, follow.result);
          return {
            result: c.result,
            note: "Otomatik izleme (senkron sonrası). " + describeOutcome(c, { baselineAt: base.createdAt, followUpAt: follow.createdAt, followUpSource: follow.sourceName ?? follow.dataSource }),
            evidence: { kind: "solution_run_comparison", trigger: "auto_sync", syncRunId: params.syncRunId, toolId: tool.id, baselineRunId: base.id, followUpRunId: follow.id, ...c },
          };
        },
      });
      await finish("measured", undefined, { followUpRunId: followUp.id, outcomeId: measured.outcomeId });
      await recordAuditEvent({ orgId: params.orgId, actor: AUTO_ACTOR, type: "outcome_followup_measured", summary: `Senkron sonrası otomatik sonuç ölçümü: ${b.caseTitle} → ${measured.result}`, detail: JSON.stringify({ baselineRunId: b.runId, syncRunId: params.syncRunId, outcomeId: measured.outcomeId }) }).catch(() => {});
    } catch (err) {
      const reason = err instanceof SolutionOutcomeError ? err.message : err instanceof Error ? err.message : "bilinmeyen hata";
      const status = err instanceof SolutionOutcomeError && ["already_measured", "before_decision", "not_measurable", "decision_not_actionable", "no_decision"].includes(err.code) ? "skipped" : "failed";
      await finish(status, reason).catch(() => {});
    }
  }
  return summary;
}

/** Senkron akışını asla bozmaz: hata özet olarak döner. */
export async function runAutoOutcomeFollowUpsSafely(params: { orgId: string; syncRunId: string; syncedEntity: string }): Promise<AutoFollowupSummary & { error?: string }> {
  try {
    return await runAutoOutcomeFollowUps(params);
  } catch (err) {
    return { ...EMPTY, details: [], error: err instanceof Error ? err.message : "bilinmeyen hata" };
  }
}
