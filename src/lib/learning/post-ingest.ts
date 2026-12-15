import { getDb, migrate } from "@/lib/db/client";
import { withOrgLock } from "@/lib/db/org-lock";
import { getKpiSeries, listKpiLabels } from "@/lib/db/repos/forecast";
import {
  FORECAST_CAPTURE_LOCK,
  findSnapshotForScope,
  insertForecastSnapshot,
  snapshotSourceFromSeries,
} from "@/lib/db/repos/forecast-snapshots";
import { KpiOutcomeError, recordVerifiedKpiOutcome } from "@/lib/db/repos/kpi-outcomes";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { MIN_FORECAST_POINTS, forecastSeries, inferSeasonLength } from "@/lib/forecasting";

/**
 * Veri girişi sonrası ortak öğrenme hattı (manuel/dosya/konnektör).
 *  (a) Yeterli geçmişi olan KPI'lar için, son anlık görüntüden sonra yeni
 *      gözlem geldiyse tahmin anlık görüntüsü yakalar.
 *  (b) Aksiyonu tamamlanmış, insan onaylı kararları KPI verisinden doğrulanmış
 *      sonuç olarak ölçer (yetersizse sessizce atlanır; sahte değer yok).
 * İdempotent: veri değişmediyse ikinci çalıştırma hiçbir şey yazmaz.
 * ASLA fırlatmaz; hata özetin `errors` alanına düşer. Dış çağrı yoktur.
 */

const MAX_DECISIONS_PER_RUN = 50;

export interface PostIngestOptions {
  actor?: string;
  /** Saat (test/zamanlayıcı); resmî ölçüm vadesi bununla karşılaştırılır. */
  now?: Date;
}

export interface PostIngestSummary {
  snapshotsCaptured: number;
  snapshotsSkipped: number;
  outcomesMeasured: number;
  outcomesSkipped: number;
  /** WP4: eşik/eğilim/anomali/tahmin-aşımı risk sinyalleri. */
  riskSignalsCreated: number;
  riskSignalsUpdated: number;
  /** Sinyallerden üretilen yeni karar vakaları (kalibrasyonlu). */
  casesGenerated: number;
  errors: string[];
}

/** Hata metni; kaynak/bağlantı sırrı sızdırmamak için yalnızca kısaltılmış mesaj. */
function safeMessage(stage: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : "bilinmeyen hata";
  return `${stage}: ${msg.slice(0, 200)}`;
}

async function captureSnapshots(orgId: string, actor: string, summary: PostIngestSummary): Promise<void> {
  const labels = await listKpiLabels(orgId);
  let captured = 0;
  for (const label of labels) {
    try {
      if (label.numericPoints < MIN_FORECAST_POINTS) {
        summary.snapshotsSkipped += 1;
        continue;
      }
      const series = await getKpiSeries(orgId, label.label);
      const lastObservedAt = series.timestamps[series.timestamps.length - 1];
      const forecast = forecastSeries(series.values, 3, { seasonLength: inferSeasonLength(series.timestamps) });
      const first = forecast?.points[0];
      if (!forecast || !first || !lastObservedAt) {
        summary.snapshotsSkipped += 1;
        continue;
      }
      // Yeni gözlem yoksa (aynı KPI + aynı kaynak kapsamındaki son görüntü
      // aynı/daha yeni gözlemi kapsıyorsa) atla. Başka kaynağın görüntüsü engellemez.
      const source = snapshotSourceFromSeries(orgId, series);
      if (await findSnapshotForScope(orgId, label.label, source, { coversObservedAt: lastObservedAt })) {
        summary.snapshotsSkipped += 1;
        continue;
      }
      await insertForecastSnapshot({
        orgId,
        label: label.label,
        model: forecast.model,
        evidence: forecast.evidence,
        horizon: forecast.horizon,
        seriesPoints: series.numericPoints,
        p10: first.p10,
        p50: first.value,
        p90: first.p90,
        lastObservedAt,
        createdBy: actor,
        source,
      });
      captured += 1;
    } catch (err) {
      summary.errors.push(safeMessage(`snapshot:${label.label.slice(0, 40)}`, err));
    }
  }
  summary.snapshotsCaptured = captured;
  if (captured > 0) {
    await recordAuditEvent({
      orgId,
      actor,
      type: "forecast_snapshots_captured",
      summary: `${captured} tahmin anlık görüntüsü yakalandı`,
      detail: "veri girişi sonrası otomatik",
    });
  }
}

async function measureDueDecisions(
  orgId: string,
  actor: string,
  summary: PostIngestSummary,
  now: Date
): Promise<void> {
  const due = await getDb().query<{ id: string }>(
    `SELECT r.id
       FROM decision_records r
      WHERE r.org_id = $1
        AND r.choice IN ('accepted', 'modified')
        AND EXISTS (SELECT 1 FROM actions a
                     WHERE a.org_id = r.org_id AND a.decision_id = r.id AND a.status = 'done')
        AND NOT EXISTS (SELECT 1 FROM decision_kpi_measurements m
                         WHERE m.org_id = r.org_id AND m.decision_id = r.id)
        -- Resmî ölçüm vadesi: plan measureAfter; plan yoksa onay + 30 gün.
        AND COALESCE(
              (r.payload->'measurementPlan'->>'measureAfter')::timestamptz,
              COALESCE(r.approved_at, r.created_at) + interval '30 days'
            ) <= $3
      ORDER BY r.created_at ASC, r.id ASC
      LIMIT $2`,
    [orgId, MAX_DECISIONS_PER_RUN, now.toISOString()]
  );
  for (const row of due.rows) {
    try {
      await recordVerifiedKpiOutcome({
        orgId,
        decisionId: row.id,
        recordedBy: actor,
        now,
      });
      summary.outcomesMeasured += 1;
    } catch (err) {
      if (err instanceof KpiOutcomeError) {
        summary.outcomesSkipped += 1; // yetersiz kanıt / zaten ölçülmüş: beklenen durum
      } else {
        summary.errors.push(safeMessage(`outcome:${row.id.slice(0, 40)}`, err));
      }
    }
  }
}

export async function runPostIngest(orgId: string, opts: PostIngestOptions = {}): Promise<PostIngestSummary> {
  const summary: PostIngestSummary = {
    snapshotsCaptured: 0,
    snapshotsSkipped: 0,
    outcomesMeasured: 0,
    outcomesSkipped: 0,
    riskSignalsCreated: 0,
    riskSignalsUpdated: 0,
    casesGenerated: 0,
    errors: [],
  };
  const actor = opts.actor?.trim() || "ABYS otomasyon";
  try {
    await migrate();
  } catch (err) {
    summary.errors.push(safeMessage("migrate", err));
    return summary;
  }
  // Kurum başına serileştirilir: eşzamanlı iki çalıştırma çift snapshot/ölçüm yazamaz.
  try {
    // Toplu capture ile aynı kilit: iki yol aynı kapsam için aynı anda yazamaz.
    await withOrgLock(orgId, FORECAST_CAPTURE_LOCK, async () => {
      try {
        await captureSnapshots(orgId, actor, summary);
      } catch (err) {
        summary.errors.push(safeMessage("snapshots", err));
      }
    });
  } catch (err) {
    summary.errors.push(safeMessage("snapshots-lock", err));
  }
  // PREDICTION → RISK → DECISION: risk sinyalleri, ardından sinyallerden karar vakaları.
  try {
    await withOrgLock(orgId, "post-ingest:risk", async () => {
      const { runRiskSignalsSafely } = await import("@/lib/db/repos/forecast-signals");
      const risk = await runRiskSignalsSafely(orgId, { actor });
      summary.riskSignalsCreated = risk.created;
      summary.riskSignalsUpdated = risk.updated;
      for (const e of risk.errors) summary.errors.push(safeMessage("risk", new Error(e)));
      try {
        const { generateDecisionCasesFromKpiSignals } = await import("@/lib/db/repos/kpi-signal-cases");
        summary.casesGenerated = (await generateDecisionCasesFromKpiSignals(orgId)).generated;
      } catch (err) {
        summary.errors.push(safeMessage("cases", err));
      }
    });
  } catch (err) {
    summary.errors.push(safeMessage("risk-lock", err));
  }
  try {
    await withOrgLock(orgId, "post-ingest:outcomes", async () => {
      try {
        await measureDueDecisions(orgId, actor, summary, opts.now ?? new Date());
      } catch (err) {
        summary.errors.push(safeMessage("outcomes", err));
      }
    });
  } catch (err) {
    summary.errors.push(safeMessage("outcomes-lock", err));
  }
  if (summary.errors.length > 0) {
    console.warn("[post-ingest] kısmi hata", { orgId, count: summary.errors.length });
  }
  return summary;
}
