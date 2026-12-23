import { SsrfError } from "@/lib/net/ssrf";
import { createConnectorSyncContext } from "./context";
import {
  partitionCanonicalRecords,
  suggestCanonicalMappings,
  type MappingSuggestion,
} from "@/lib/connectors/contracts";
import { getAdapter } from "@/lib/connectors/registry";
import { assertSameErp12Source } from "./erp12-source-guard";
import type { ObservedSourceField } from "@/lib/connectors/types";
import {
  finishSyncRun,
  getLastCheckpoint,
  type ConnectorConfigRow,
  type ConnectorSyncTrigger,
} from "@/lib/db/repos/connectors";
import { commitConnectorSync } from "@/lib/db/repos/connector-sync";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { recordSyncIntelligence } from "@/lib/db/repos/connectors";
import { runKpiIntelligenceSafely, type KpiIntelligenceResult } from "./kpi-intelligence";
import { runPostIngest } from "@/lib/learning/post-ingest";
import { runAutoOutcomeFollowUpsSafely, type AutoFollowupSummary } from "@/lib/sector-intel/auto-followup";
import { sanitizeDiagnosticText } from "@/lib/server-diagnostics";

export type ConnectorIntelligenceResult = KpiIntelligenceResult;

export interface ConnectorSyncExecutionResult {
  runId: string;
  status: "success";
  trigger: ConnectorSyncTrigger;
  pages: number;
  readCount: number;
  writtenCount: number;
  fetchedCount: number;
  canonicalizedCount: number;
  kpiObservationCount: number;
  computedKpiObservationCount: number;
  processEventCount: number;
  rejectedCount: number;
  quarantinedCount: number;
  promotionSkippedCount: number;
  skippedCount: number;
  checkpoint: string | null;
  warnings: string[];
  intelligence: ConnectorIntelligenceResult;
  /** Senkron sonrası otomatik sonuç takibi (hata senkronu bozmaz). */
  outcomeFollowUp: AutoFollowupSummary & { error?: string };
  sourceSchema: ObservedSourceField[];
  mappingSuggestions: MappingSuggestion[];
}

export class ConnectorSyncExecutionError extends Error {
  readonly code = "CONNECTOR_SYNC_FAILED";

  constructor(
    message: string,
    public readonly runId: string,
    public readonly cause: unknown
  ) {
    super(message);
    this.name = "ConnectorSyncExecutionError";
  }
}

function syncErrorMessage(err: unknown): string {
  if (err instanceof SsrfError) return err.message;
  // Kalıcı çalıştırma kaydına yazılır: ilk satır, sırlar maskeli, uzunluk sınırlı (yığın yok).
  if (err instanceof Error && err.message.trim()) return sanitizeDiagnosticText(err.message) || "Senkron başarısız oldu.";
  return "Senkron başarısız oldu.";
}

const DEEP_READ_DAYS = 32;
const DEEP_READ_EVERY_MS = 20 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const deepReads = globalThis as typeof globalThis & { __abysDeepReads?: Map<string, number> };

/**
 * Geriye dönük düzeltilen fişler (iptal, sonradan girilen iade) 3 günlük örtüşmenin
 * dışında kalabilir: günde bir kez zamanlanmış turda son 32 gün yeniden okunur.
 * Bağlantı güncel değilse (yetişme sürüyorsa) geri alınmaz.
 */
export function deepReadCheckpoint(key: string, checkpoint: string | null, now: number): string | null {
  if (!checkpoint) return null;
  const at = new Date(checkpoint).getTime();
  const last = (deepReads.__abysDeepReads ??= new Map()).get(key);
  if (now - at > 3 * DAY_MS || (last !== undefined && now - last < DEEP_READ_EVERY_MS)) return null;
  return new Date(at - DEEP_READ_DAYS * DAY_MS).toISOString();
}

/**
 * Başlatılmış bir senkron çalıştırmasını yürütür ve sonucu tek transaction'da
 * kalıcılaştırır. Manuel ve zamanlanmış yollar aynı kod hattını kullanır; bu
 * yüzden kanonik yazım, KPI/olay promosyonu, checkpoint ve audit kuralları
 * aralarında farklılaşamaz.
 */
export async function executeConnectorSync(params: {
  configRow: ConnectorConfigRow;
  runId: string;
  actor: string;
  trigger: ConnectorSyncTrigger;
  /** Dosya konnektörü: yüklenen dosyanın satırları (ağ çağrısı yerine). */
  inlineRows?: Record<string, unknown>[];
}): Promise<ConnectorSyncExecutionResult> {
  const { configRow, runId, actor, trigger } = params;
  const checkpoint = await getLastCheckpoint(configRow.orgId, configRow.id);

  try {
    const adapter = getAdapter(configRow.connectorId);
    if (!adapter) throw new Error("Adaptör bulunamadı.");
    const readFrom = await assertSameErp12Source(configRow);

    const deepKey = `${configRow.orgId}:${configRow.id}`;
    const deep = trigger === "scheduled" && configRow.config.kind === "sql" && configRow.config.dayWindow ? deepReadCheckpoint(deepKey, checkpoint, Date.now()) : null;
    const ctx = createConnectorSyncContext(configRow, deep ?? checkpoint);
    if (params.inlineRows) ctx.inlineRows = params.inlineRows;

    const outcome = await adapter.sync(configRow.config, ctx);
    // Okuma sırasında veritabanı değiştirilmiş olabilir: yazmadan hemen önce kaynak yeniden denetlenir.
    await assertSameErp12Source(configRow, readFrom);
    const partition = partitionCanonicalRecords(outcome.records);
    const rejected = [
      ...outcome.rejected,
      ...partition.rejected.map((item) => ({
        entity: item.record.entity,
        sourceRef: item.record.externalId,
        code: item.violations[0]?.code ?? "CONTRACT_VALIDATION_FAILED",
        reason: item.violations.map((violation) => violation.message).join("; "),
      })),
    ];
    const mappingSuggestions = suggestCanonicalMappings(
      configRow.config.entity,
      outcome.sourceSchema
    );
    const committed = await commitConnectorSync({
      orgId: configRow.orgId,
      configId: configRow.id,
      configName: configRow.name,
      config: configRow.config,
      records: partition.accepted,
      rejected,
      runId,
      pages: outcome.pages,
      readCount: outcome.readCount,
      skippedCount: outcome.skipped,
      checkpoint: outcome.checkpoint,
      warnings: outcome.warnings,
      sourceSchema: outcome.sourceSchema,
      mappingSuggestions,
    });

    if (deep) deepReads.__abysDeepReads!.set(deepKey, Date.now());
    const warnings = [...committed.warnings];
    // P1 WP2 (anomali zekâsından önce, izde tahmin adımı görünsün): yeni KPI noktaları geldiyse tahmin anlık görüntüsü + vadesi gelen karar
    // sonuçlarının otomatik ölçümü. Fırlatmaz; hatalar uyarıya düşer, senkron korunur.
    if (committed.promotion.kpiObservationCount > 0) {
      const post = await runPostIngest(configRow.orgId, { actor });
      for (const e of post.errors) warnings.push(`Veri sonrası öğrenme adımı: ${e}`);
    }
    const intelligence = await runKpiIntelligenceSafely(
      configRow.orgId,
      actor,
      committed.promotion.kpiObservationCount
    );
    if (intelligence.status === "failed") {
      warnings.push(
        `Kaynak senkronu tamamlandı ancak KPI zekâ hattı (${intelligence.stage}) başarısız: ${intelligence.error}`
      );
    }
    // Zekâ hattı sonucu çalıştırma kaydına yazılır: zamanlanmış senkronda da
    // hangi aşamanın başarısız olduğu kalıcı olarak görülebilir. Kaynak verisi
    // zaten commit edildiği için bu yazım başarısız olsa bile veri korunur.
    try {
      await recordSyncIntelligence({
        orgId: configRow.orgId,
        runId,
        status: intelligence.status,
        detail: intelligence as unknown as Record<string, unknown>,
      });
    } catch (recordErr) {
      warnings.push(
        `Zekâ hattı sonucu çalıştırma kaydına yazılamadı: ${
          recordErr instanceof Error ? recordErr.message : "bilinmeyen hata"
        }`
      );
    }
    // Karar sonrası sonuç takibi: yeni veri ilgili kararların sonucunu ölçer (analiz/ölçüm; karar veya aksiyon üretmez).
    const outcomeFollowUp = await runAutoOutcomeFollowUpsSafely({
      orgId: configRow.orgId,
      syncRunId: runId,
      syncedEntity: String((configRow.config as { entity?: unknown }).entity ?? ""),
    });
    if (outcomeFollowUp.error) warnings.push(`Otomatik sonuç takibi başarısız (senkron etkilenmedi): ${outcomeFollowUp.error}`);
    if (outcomeFollowUp.failed > 0) warnings.push(`${outcomeFollowUp.failed} otomatik sonuç takibi başarısız oldu (ayrıntı outcome_followups).`);
    if (intelligence.status === "failed") {
      try {
        await recordAuditEvent({
          orgId: configRow.orgId,
          actor,
          type: "connector_intelligence_failed",
          summary: `Senkron sonrası zekâ hattı başarısız (${intelligence.stage}): ${configRow.name}`,
          detail: runId,
        });
      } catch {
        // Denetim yazımı sonucu değiştirmez; durum zaten çalıştırma kaydında.
      }
    }
    try {
      await recordAuditEvent({
        orgId: configRow.orgId,
        actor,
        type: "connector_sync_completed",
        summary:
          `${trigger === "scheduled" ? "Zamanlanmış konnektör senkronu" : "Konnektör senkronu"}: ` +
          `${configRow.name} (${committed.written} kanonik kayıt, ` +
          `${committed.promotion.kpiObservationCount} KPI, ` +
          `${committed.promotion.computedKpiObservationCount} hesaplanan KPI, ` +
          `${committed.promotion.processEventCount} olay)`,
        detail: runId,
      });
    } catch (auditErr) {
      warnings.push(
        `Senkron tamamlandı ancak denetim kaydı yazılamadı: ${
          auditErr instanceof Error ? auditErr.message : "bilinmeyen hata"
        }`
      );
    }

    return {
      runId,
      status: "success",
      trigger,
      pages: outcome.pages,
      readCount: outcome.readCount,
      writtenCount: committed.written,
      fetchedCount: outcome.readCount,
      canonicalizedCount: committed.written,
      kpiObservationCount: committed.promotion.kpiObservationCount,
      computedKpiObservationCount: committed.promotion.computedKpiObservationCount,
      processEventCount: committed.promotion.processEventCount,
      rejectedCount: rejected.length,
      quarantinedCount: rejected.length,
      promotionSkippedCount:
        committed.promotion.skippedKpiCount +
        committed.promotion.skippedComputedKpiCount +
        committed.promotion.skippedEventCount,
      skippedCount: outcome.skipped,
      checkpoint: outcome.checkpoint,
      warnings: warnings.slice(0, 50),
      intelligence,
      outcomeFollowUp,
      sourceSchema: outcome.sourceSchema,
      mappingSuggestions,
    };
  } catch (err) {
    const message = syncErrorMessage(err);
    try {
      await finishSyncRun({
        orgId: configRow.orgId,
        runId,
        status: "failed",
        pages: 0,
        readCount: 0,
        writtenCount: 0,
        skippedCount: 0,
        checkpoint,
        error: message,
        warnings: [],
      });
    } catch {
      // Run kaydı kapatılamazsa iki saatlik stale-kilit kurtarması devreye girer.
    }
    try {
      await recordAuditEvent({
        orgId: configRow.orgId,
        actor,
        type: "connector_sync_failed",
        summary: `Konnektör senkronu başarısız: ${configRow.name}`,
        detail: runId,
      });
    } catch {
      // Asıl hata çağırana döner; denetim yazımı sonucu değiştirmez.
    }
    throw new ConnectorSyncExecutionError(message, runId, err);
  }
}
