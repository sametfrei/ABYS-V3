import { createHash } from "node:crypto";
import { getDb, migrate } from "../client";
import { inferKpiDirection } from "@/lib/kpi-direction";
import { computeConfidence, type ConfidenceResult } from "@/lib/intelligence/confidence";
import {
  detectRiskSignals,
  RISK_SIGNAL_ENGINE_VERSION,
  type KpiObservationSeries,
  type RiskSignalParams,
} from "@/lib/intelligence/risk-signals";
import {
  detectForecastBreach,
  DEFAULT_FORECAST_HORIZON_DAYS,
  FORECAST_BREACH_ENGINE_VERSION,
} from "@/lib/risk/forecast-breach";
import {
  RISK_SIGNAL_CATEGORY,
  RISK_SIGNAL_CATEGORIES,
  riskSignalKindOf,
} from "@/lib/risk/signal-kinds";
import type { RiskScoreSignalInput } from "@/lib/risk/score";
import type { RiskForecastDetail } from "@/lib/risk/response";
import { loadKpiSeriesScopes, type KpiScopedSeries } from "./kpi-signals";
import { recordAuditEventInTransaction } from "./audit";

/**
 * Risk sinyali üretimi (VERİ → RİSK → TAHMİN). Onaylı KPI tanımı + eşik/hedef
 * olan, kapsamı ve tanım parmak izi doğrulanmış serilerde:
 *  - mevcut eşik/trend/anomali ihlalleri (`detectRiskSignals`),
 *  - tahmin ufku içinde eşik ihlali (`forecast_breach`, mevcut tahminciyle).
 * Sinyaller `signals` tablosuna kararlı kimlikle (org + seri + kural + dönem)
 * yazılır; tekrar çalıştırma kopya değil güncelleme üretir. Tüm sorgular org
 * kapsamlıdır. Nedensellik veya tahmin doğruluğu iddia edilmez.
 */

export const RISK_SIGNAL_PIPELINE_VERSION = `${RISK_SIGNAL_ENGINE_VERSION}+${FORECAST_BREACH_ENGINE_VERSION}`;
const MAX_ANOMALY_EVIDENCE = 30;

export interface RiskSignalRunOptions {
  now?: Date;
  actor?: string;
  horizonDays?: number;
  params?: Partial<RiskSignalParams>;
}

export interface RiskSignalRunResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
  /** Bu çalıştırmada çözülen (artık tetiklenmeyen) sinyal kimlikleri. */
  resolved?: string[];
}

export interface SeriesIdentity {
  label: string;
  datasetId: string;
  sectorId: string;
  entity: string | null;
  externalId: string | null;
  period: string | null;
  definitionId: string | null;
  definitionHash: string | null;
  definitionVersion: string | null;
}

/** Aynı ölçüm kapsamındaki tüm sinyalleri bağlayan kararlı seri anahtarı. */
export function seriesKeyOf(id: SeriesIdentity): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        id.label,
        id.datasetId,
        id.sectorId,
        id.entity,
        id.externalId,
        id.period,
        id.definitionId,
        id.definitionHash,
        id.definitionVersion,
      ])
    )
    .digest("hex")
    .slice(0, 16);
}

/** Dedupe anahtarı: org + seri (KPI) + kural + dönem. */
export function riskSignalId(orgId: string, seriesKey: string, rule: string, period: string | null): string {
  return createHash("sha256")
    .update(["risk-signal-v1", orgId, seriesKey, rule, period ?? ""].join("\u001f"))
    .digest("hex")
    .slice(0, 32);
}

interface PendingSignal {
  id: string;
  sectorId: string;
  datasetId: string;
  category: string;
  severity: "critical" | "warning";
  title: string;
  payload: Record<string, unknown>;
}

function definitionVerified(scope: KpiScopedSeries["scope"], def: { id: string; formulaHash: string | null } | undefined) {
  return (
    def !== undefined &&
    scope.definitionId !== null &&
    scope.definitionHash !== null &&
    scope.definitionId === def.id &&
    scope.definitionHash === def.formulaHash
  );
}

/** Saf adım: yüklenmiş serilerden kaydedilecek sinyal listesini üretir. */
export function buildRiskSignals(
  orgId: string,
  loaded: Pick<Awaited<ReturnType<typeof loadKpiSeriesScopes>>, "series" | "definitions">,
  opts: { asOf: string; horizonDays: number; params?: Partial<RiskSignalParams> }
): { signals: PendingSignal[]; skipped: number } {
  let skipped = 0;
  const detectInput: KpiObservationSeries[] = [];
  const byKey = new Map<string, { bucket: KpiScopedSeries; key: string }>();

  for (const bucket of loaded.series) {
    const { scope, points } = bucket;
    const def = loaded.definitions.get(scope.label);
    const hasThreshold = def && (def.warn !== null || def.critical !== null || def.target !== null);
    if (!bucket.scopeVerified || !def || !hasThreshold || !definitionVerified(scope, def) || points.length < 3) {
      skipped++;
      continue;
    }
    const key = seriesKeyOf(scope as SeriesIdentity);
    byKey.set(key, { bucket, key });
    detectInput.push({
      kpiId: key,
      label: scope.label,
      datasetId: scope.datasetId,
      scopeVerified: true,
      points: points.map((p) => ({ id: p.id, value: p.value, at: p.timestamp })),
      definition: { target: def.target, warnThreshold: def.warn, criticalThreshold: def.critical },
    });
  }

  const detected = detectRiskSignals(detectInput, opts.asOf, opts.params);
  const out: PendingSignal[] = [];
  const asOfMs = Date.parse(opts.asOf);

  const baseSeries = (bucket: KpiScopedSeries) => ({
    datasetId: bucket.scope.datasetId,
    datasetLabel: bucket.scope.datasetLabel,
    sectorId: bucket.scope.sectorId,
    entity: bucket.scope.entity,
    externalId: bucket.scope.externalId,
    period: bucket.scope.period,
    periodKnown: bucket.scope.period !== null,
    reportingFrequency: bucket.scope.reportingFrequency,
    definitionId: bucket.scope.definitionId,
    definitionHash: bucket.scope.definitionHash,
    definitionVersion: bucket.scope.definitionVersion,
    definitionUnit: bucket.scope.definitionUnit,
    scopeVerified: true,
    definitionVerified: true,
  });

  for (const sig of detected.signals) {
    if (sig.severity === "info") continue;
    const entry = byKey.get(sig.kpiId);
    if (!entry) continue;
    const { bucket, key } = entry;
    const latest = bucket.points[bucket.points.length - 1];
    const def = loaded.definitions.get(bucket.scope.label)!;
    out.push({
      id: riskSignalId(orgId, key, sig.rule, bucket.scope.period),
      sectorId: bucket.scope.sectorId,
      datasetId: bucket.scope.datasetId,
      category: RISK_SIGNAL_CATEGORY[sig.rule],
      severity: sig.severity,
      title: `KPI riski: ${bucket.scope.label} — ${sig.title}`,
      payload: {
        kind: RISK_SIGNAL_CATEGORY[sig.rule],
        ...(sig.titleKey ? { titleKey: sig.titleKey, titleParams: { ...sig.titleParams, label: bucket.scope.label } } : {}),
        engineVersion: detected.engineVersion,
        rule: sig.rule,
        ruleId: sig.ruleId,
        classification: "risk",
        label: bucket.scope.label,
        seriesKey: key,
        series: baseSeries(bucket),
        observationId: latest.id,
        metricValue: latest.value,
        timestamp: latest.timestamp,
        seriesPoints: bucket.points.length,
        direction: sig.direction,
        thresholds: { warn: def.warn, critical: def.critical, target: def.target },
        formula: sig.formula,
        observed: sig.observed,
        params: detected.params,
        asOf: opts.asOf,
        evidence: {
          datasetId: sig.evidence.datasetId,
          kpiId: bucket.scope.label,
          observationIds: sig.evidence.observationIds.slice(-MAX_ANOMALY_EVIDENCE),
        },
        confidence: sig.confidence,
        limits: sig.limits,
        note: "İstatistiksel/eşik gözlemidir; nedensellik iddiası değildir.",
      },
    });
  }

  // Tahmin: yalnızca yönü çıkarılabilen serilerde.
  for (const { bucket, key } of byKey.values()) {
    const def = loaded.definitions.get(bucket.scope.label)!;
    const direction = inferKpiDirection(def.warn, def.critical, def.target);
    const breach = detectForecastBreach({
      values: bucket.points.map((p) => p.value),
      timestamps: bucket.points.map((p) => p.timestamp),
      direction,
      warn: def.warn,
      critical: def.critical,
      horizonDays: opts.horizonDays,
    });
    if (breach.status !== "breach") continue;
    const latest = bucket.points[bucket.points.length - 1];
    const evidencePts = bucket.points.slice(-12);
    const ageMs = asOfMs - Date.parse(latest.timestamp);
    const confidence: ConfidenceResult = computeConfidence({
      evidence: evidencePts.map(() => ({ reliability: "verified" as const, scope: "organization" as const })),
      coverage: { requiredKpis: 1, presentKpis: 1 },
      dataAgeDays: Number.isFinite(ageMs) ? ageMs / 86_400_000 : null,
      maxAgeDays: 45,
      agreement: null,
    });
    out.push({
      id: riskSignalId(orgId, key, "forecast_breach", bucket.scope.period),
      sectorId: bucket.scope.sectorId,
      datasetId: bucket.scope.datasetId,
      category: RISK_SIGNAL_CATEGORY.forecast_breach,
      severity: breach.severity,
      title:
        `Tahmin riski: ${bucket.scope.label} ~${breach.daysToBreach} gün içinde ` +
        `${breach.level === "critical" ? "kritik" : "uyarı"} eşiğini (${breach.limit}) aşabilir`,
      payload: {
        kind: RISK_SIGNAL_CATEGORY.forecast_breach,
        titleKey: "signal.forecast",
        titleParams: {
          label: bucket.scope.label,
          days: breach.daysToBreach,
          level: breach.level === "critical" ? "critical" : "warning",
          limit: breach.limit,
        },
        engineVersion: breach.engineVersion,
        rule: "forecast_breach",
        ruleId: "forecast.interval_vs_limit",
        classification: "risk",
        label: bucket.scope.label,
        seriesKey: key,
        series: baseSeries(bucket),
        observationId: latest.id,
        metricValue: latest.value,
        timestamp: latest.timestamp,
        seriesPoints: bucket.points.length,
        direction,
        thresholds: { warn: def.warn, critical: def.critical, target: def.target },
        formula: breach.formula,
        params: { horizonDays: opts.horizonDays, steps: breach.steps, cadenceDays: breach.cadenceDays },
        asOf: opts.asOf,
        forecast: {
          horizonDays: breach.horizonDays,
          requestedHorizonDays: breach.requestedHorizonDays,
          level: breach.level,
          basis: breach.basis,
          limit: breach.limit,
          step: breach.step,
          daysToBreach: breach.daysToBreach,
          predicted: breach.predicted,
          interval: { p10: breach.p10, p90: breach.p90 },
          model: breach.model,
          modelParams: breach.modelParams,
          backtest: breach.backtest,
          evidenceLevel: breach.forecastEvidence,
        },
        evidence: {
          datasetId: bucket.scope.datasetId,
          kpiId: bucket.scope.label,
          observationIds: evidencePts.map((p) => p.id),
        },
        confidence,
        limits: breach.limits,
        note: "Tahmin istatistiksel ekstrapolasyondur; doğruluk iddiası değildir.",
      },
    });
  }

  out.sort((a, b) => a.id.localeCompare(b.id));
  return { signals: out, skipped };
}

export async function generateRiskSignals(
  orgId: string,
  opts: RiskSignalRunOptions = {}
): Promise<RiskSignalRunResult> {
  await migrate();
  const now = opts.now ?? new Date();
  const horizonDays = opts.horizonDays ?? DEFAULT_FORECAST_HORIZON_DAYS;
  const loaded = await loadKpiSeriesScopes(orgId);
  const built = buildRiskSignals(orgId, loaded, {
    asOf: now.toISOString(),
    horizonDays,
    params: opts.params,
  });
  const result: RiskSignalRunResult = { created: 0, updated: 0, skipped: built.skipped, errors: [], resolved: [] };

  await getDb().transaction(async (tx) => {
    await tx.query("SELECT id FROM organizations WHERE id = $1 FOR UPDATE", [orgId]);
    for (const s of built.signals) {
      const r = await tx.query<{ inserted: boolean }>(
        `INSERT INTO signals (id, org_id, sector_id, dataset_id, category_id, severity, title, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE
           SET severity = EXCLUDED.severity,
               title = EXCLUDED.title,
               -- Olay dönemi: çözülmüş sinyal yeniden tetiklenirse yeni dönem başlar
               -- (önceki dönemin vaka bağı yeni dönemi kapsamaz); aksi halde korunur.
               payload = EXCLUDED.payload || jsonb_build_object(
                 'episodeStartedAt',
                 CASE WHEN signals.status = 'resolved' THEN to_jsonb(now())
                      ELSE COALESCE(signals.payload->'episodeStartedAt', to_jsonb(signals.created_at)) END,
                 'episode',
                 COALESCE((signals.payload->>'episode')::int, 1) + CASE WHEN signals.status = 'resolved' THEN 1 ELSE 0 END),
               status = CASE WHEN signals.status = 'resolved' THEN 'open' ELSE signals.status END
           WHERE signals.org_id = EXCLUDED.org_id
         RETURNING (xmax = 0) AS inserted`,
        [
          s.id,
          orgId,
          s.sectorId,
          s.datasetId,
          s.category,
          s.severity,
          s.title,
          JSON.stringify({ ...s.payload, episodeStartedAt: now.toISOString(), episode: 1 }),
        ]
      );
      if (r.rows[0]?.inserted) result.created++;
      else if (r.rows[0]) result.updated++;
    }
    // Artık ihlal etmeyen açık motor sinyallerini "resolved" yap (insan triage durumlarına dokunma).
    // Kayıt silinmez; çözüm gerekçesi payload.resolution'a yazılır ve audit'e düşülür.
    const resolvedRows = await tx.query<{ id: string }>(
      `UPDATE signals
          SET status = 'resolved',
              payload = jsonb_set(payload, '{resolution}', $4::jsonb, true)
        WHERE org_id = $1 AND category_id = ANY($2::text[]) AND status = 'open'
          AND id <> ALL($3::text[])
        RETURNING id`,
      [
        orgId,
        [...RISK_SIGNAL_CATEGORIES],
        built.signals.map((s) => s.id),
        JSON.stringify({
          version: "risk-resolution-v1",
          reason: "rule_no_longer_triggered",
          resolvedAt: now.toISOString(),
          asOf: now.toISOString(),
        }),
      ]
    );
    result.resolved = resolvedRows.rows.map((r) => r.id);
    if (result.resolved.length > 0) {
      await recordAuditEventInTransaction(tx, {
        orgId,
        actor: opts.actor ?? "ABYS risk motoru",
        type: "risk_signals_resolved",
        summary: `${result.resolved.length} risk sinyali kural artık tetiklenmediği için çözüldü.`,
        detail: JSON.stringify({ signalIds: result.resolved }),
      });
    }
  });
  return result;
}

/** Hiçbir zaman fırlatmaz; post-ingest hattı için güvenli sarmalayıcı. */
export async function runRiskSignalsSafely(
  orgId: string,
  opts: { now?: Date; actor?: string } = {}
): Promise<{ created: number; updated: number; skipped: number; errors: string[] }> {
  try {
    return await generateRiskSignals(orgId, opts);
  } catch (error) {
    return {
      created: 0,
      updated: 0,
      skipped: 0,
      errors: [error instanceof Error ? error.message : "risk signal generation failed"],
    };
  }
}

/* ------------------------------------------------------------------ */
/* Okuma: skor girdileri                                                */
/* ------------------------------------------------------------------ */

interface OpenSignalRow {
  id: string;
  sector_id: string;
  dataset_id: string | null;
  category_id: string;
  severity: string;
  title: string;
  created_at: string | Date;
  payload: {
    label?: string;
    classification?: string;
    seriesKey?: string;
    series?: Partial<SeriesIdentity> & { sectorId?: string };
    seriesPoints?: number;
    observationId?: string;
    evidence?: { datasetId?: string; observationIds?: string[] };
    confidence?: { score?: number };
    forecast?: {
      daysToBreach?: number;
      horizonDays?: number;
      predicted?: number;
      interval?: { p10?: number; p90?: number };
      model?: string;
      backtest?: { mae?: number; rmse?: number; mape?: number | null; points?: number };
      evidenceLevel?: string;
    };
  } | null;
  case_id: string | null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export interface RiskSignalView extends RiskScoreSignalInput {
  title: string;
  forecast: RiskForecastDetail | null;
  createdAt: string;
  categoryId: string;
}

/** Açık riskli sinyalleri org kapsamlı okur ve skor girdisine çevirir. */
export async function loadRiskScoreInputs(orgId: string): Promise<RiskSignalView[]> {
  await migrate();
  const rows = await getDb().query<OpenSignalRow>(
    `SELECT s.id, s.sector_id, s.dataset_id, s.category_id, s.severity, s.title, s.created_at,
            s.payload::jsonb AS payload,
            (SELECT dcs.case_id FROM decision_case_signals dcs
              WHERE dcs.org_id = s.org_id AND dcs.signal_id = s.id
              ORDER BY dcs.created_at ASC, dcs.id ASC LIMIT 1) AS case_id
       FROM signals s
      WHERE s.org_id = $1 AND s.status = 'open'
        AND s.category_id = ANY($2::text[])
      ORDER BY s.id ASC`,
    [orgId, [...RISK_SIGNAL_CATEGORIES, "kpi_anomaly"]]
  );
  const out: RiskSignalView[] = [];
  for (const row of rows.rows) {
    const payload = row.payload ?? {};
    if (payload.classification !== "risk") continue;
    if (row.severity !== "critical" && row.severity !== "warning" && row.severity !== "info") continue;
    const kind = riskSignalKindOf(row.category_id) ?? "kpi_anomaly";
    const label = payload.label ?? row.title;
    const series = payload.series ?? {};
    const kpiKey =
      payload.seriesKey ??
      seriesKeyOf({
        label,
        datasetId: series.datasetId ?? row.dataset_id ?? "",
        sectorId: series.sectorId ?? row.sector_id,
        entity: series.entity ?? null,
        externalId: series.externalId ?? null,
        period: series.period ?? null,
        definitionId: series.definitionId ?? null,
        definitionHash: series.definitionHash ?? null,
        definitionVersion: series.definitionVersion ?? null,
      });
    const confidence =
      typeof payload.confidence?.score === "number"
        ? payload.confidence.score
        : computeConfidence({
            evidence: Array.from({ length: Math.min(12, payload.seriesPoints ?? 1) }, () => ({
              reliability: "verified" as const,
              scope: "organization" as const,
            })),
            coverage: { requiredKpis: 1, presentKpis: 1 },
            dataAgeDays: null,
            agreement: null,
          }).score;
    out.push({
      signalId: row.id,
      kpiKey,
      kpiLabel: label,
      areaId: row.sector_id,
      kind,
      severity: row.severity,
      confidence,
      daysToBreach: payload.forecast?.daysToBreach ?? null,
      horizonDays: payload.forecast?.horizonDays ?? null,
      impactWeight: null,
      datasetId: row.dataset_id,
      observationIds:
        payload.evidence?.observationIds ?? (payload.observationId ? [payload.observationId] : []),
      decisionCaseId: row.case_id,
      title: row.title,
      forecast: payload.forecast
        ? {
            predicted: num(payload.forecast.predicted),
            p10: num(payload.forecast.interval?.p10),
            p90: num(payload.forecast.interval?.p90),
            model: typeof payload.forecast.model === "string" ? payload.forecast.model : null,
            backtestMae: num(payload.forecast.backtest?.mae),
            backtestMape: num(payload.forecast.backtest?.mape),
            backtestPoints: num(payload.forecast.backtest?.points),
            evidenceLevel: typeof payload.forecast.evidenceLevel === "string" ? payload.forecast.evidenceLevel : null,
          }
        : null,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      categoryId: row.category_id,
    });
  }
  return out;
}
