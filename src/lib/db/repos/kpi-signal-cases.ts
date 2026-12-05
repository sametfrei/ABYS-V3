import { createHash } from "node:crypto";
import { getDb, migrate } from "../client";
import type { AiDecisionCase, AssessedSeverity } from "@/lib/ai/provider";
import { computeKpiDefinitionHash } from "@/lib/kpi-definition-provenance";
import {
  ANOMALY_DEFAULT_THRESHOLD,
  ANOMALY_DEFAULT_WINDOW,
  detectAnomalies,
} from "@/lib/anomaly";
import { classifyKpiAnomaly } from "./kpi-signals";
import { recordAuditEventInTransaction } from "./audit";
import { getConfidenceCalibration } from "./decision-ledger";
import { withCalibratedConfidence } from "@/lib/decision-calibration";
import { RISK_SIGNAL_CATEGORIES, riskSignalKindOf } from "@/lib/risk/signal-kinds";
import { scoreSignal, RISK_SCORE_ENGINE_VERSION, type RiskScoreComponents } from "@/lib/risk/score";
import { seriesKeyOf } from "./forecast-signals";

/**
 * KPI sinyalinden deterministik karar vakası taslağı.
 *
 * Kaynak: `signals` tablosundaki kpi_anomaly / kpi_opportunity satırları.
 * Yalnızca eşik yönüyle risk/fırsat olarak sınıflandırılmış, KPI tanımı ve
 * formülü bulunan, veri seti kökeni olan sinyaller işlenir. Eksik kanıt varsa
 * vaka üretilmez. Aynı sinyal için tekrar vaka oluşmaz: vaka kimliği
 * org+signal'den türetilir ve `decision_case_signals` bağlantısı kontrol edilir.
 *
 * Nedensellik iddia edilmez; sayı uydurulmaz; ekonomik etki yalnızca
 * hesaplanabiliyorsa hesaplanır (bu sürümde para birimi/etki katsayısı yoksa
 * açıkça "hesaplanmadı" denir).
 */

const RISK_ENGINE_CATEGORIES = new Set<string>(RISK_SIGNAL_CATEGORIES);
const ELIGIBLE_CATEGORIES = new Set(["kpi_anomaly", "kpi_opportunity", ...RISK_SIGNAL_CATEGORIES]);

export interface KpiSignalCaseResult {
  scannedSignals: number;
  generated: number;
  existing: number;
  skipped: number;
  skippedReasons: Record<string, number>;
  cases: Array<{ id: string; signalId: string; title: string; signalIds?: string[] }>;
  /** Mevcut açık birleşik vakaya eklenen yeni sinyal sayısı. */
  attached?: number;
  /** İçeriği bağlı sinyallerle yeniden uzlaştırılan (eski) birleşik vaka sayısı. */
  reconciled?: number;
}

export const CASE_MERGE_VERSION = "kpi-case-merge-v1";
export const CASE_RECONCILE_VERSION = "kpi-case-reconcile-v1";

interface SignalRow {
  id: string;
  sector_id: string;
  category_id: string;
  severity: string;
  title: string;
  payload: {
    kind?: string;
    classification?: string;
    label?: string;
    metricValue?: number;
    baseline?: number;
    score?: number;
    direction?: string;
    timestamp?: string | null;
    observationId?: string;
    scale?: number;
    analysisWindow?: number;
    sampleSize?: number;
    seriesPoints?: number;
    classificationReason?: string;
    series?: {
      datasetId?: string;
      datasetLabel?: string | null;
      sectorId?: string;
      entity?: string | null;
      externalId?: string | null;
      period?: string | null;
      periodKnown?: boolean;
      reportingFrequency?: string | null;
      definitionId?: string | null;
      definitionHash?: string | null;
      definitionVersion?: string | null;
      definitionUnit?: string | null;
      scopeVerified?: boolean;
      definitionVerified?: boolean;
    };
    thresholds?: { warn: number | null; critical: number | null; target: number | null } | null;
    /** Risk motoru sinyalleri (eşik/trend/anomali/tahmin). */
    engineVersion?: string;
    rule?: string;
    ruleId?: string;
    formula?: string;
    asOf?: string;
    observed?: Record<string, unknown>;
    evidence?: { datasetId?: string; kpiId?: string; observationIds?: string[] };
    confidence?: { score?: number; rationale?: string[] };
    limits?: string[];
    forecast?: {
      horizonDays?: number;
      level?: string;
      basis?: string;
      limit?: number;
      daysToBreach?: number;
      predicted?: number;
      interval?: { p10?: number; p90?: number };
      model?: string;
      backtest?: { mae?: number; mape?: number | null; points?: number };
    };
    method?: { engine?: string; window?: number; threshold?: number };
    note?: string;
  };
  dataset_id: string | null;
  created_at: string | Date;
  dataset_label: string | null;
  formula_text: string | null;
  definition_id: string | null;
  definition_unit: string | null;
  definition_source: string | null;
  definition_source_ref: string | null;
  warn_threshold: string | number | null;
  critical_threshold: string | number | null;
  target: string | number | null;
  update_frequency?: string | null;
}

function stableCaseId(orgId: string, signalId: string): string {
  return createHash("sha256")
    .update(["kpi-signal-case", orgId, signalId].join("\u001f"))
    .digest("hex")
    .slice(0, 24);
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function num(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

type SignalEligibility =
  | {
      ok: true;
      classification: "risk" | "opportunity";
      warn: number | null;
      critical: number | null;
      target: number | null;
    }
  | { ok: false; reason: string };

/**
 * Vaka üretiminin savunma katmanı. Kalıcı payload'daki `classification`,
 * `scopeVerified` ve `definitionVerified` bayrakları tek başına yeterli
 * sayılmaz: kapsam veri setinden, tanım kimliği ve hash'i güncel
 * `kpi_definitions` satırından yeniden doğrulanır; sınıflandırma güncel
 * eşiklerle yeniden hesaplanır. Uyuşmazlıkta vaka üretilmez.
 */
type Queryable = Pick<ReturnType<typeof getDb>, "query">;
type AuditTx = Parameters<typeof recordAuditEventInTransaction>[0];

interface SourceObservationRow {
  id: string;
  dataset_id: string;
  label: string;
  value: string;
  created_at: string | Date;
  entity: string | null;
  external_id: string | null;
  period: string | null;
  definition_id: string | null;
  definition_hash: string | null;
  definition_version: string | null;
  dataset_sector_id: string;
  dataset_source_label: string;
}

interface HistoricalObservationRow {
  id: string;
  value: string;
  created_at: string | Date;
}

function sameNumber(left: unknown, right: number): boolean {
  return typeof left === "number" && Number.isFinite(left) && left === right;
}

/**
 * Sinyalin yalnızca kendi payload'ına değil, kaynak KPI gözlemine ve aynı
 * kapsamın geçmiş serisine dayandığını yeniden doğrular. Kaynak kayıt veya
 * hesaplanan anomali değişmişse eski sinyalden karar vakası üretilmez.
 */
async function verifySignalObservation(
  db: Queryable,
  orgId: string,
  signal: SignalRow
): Promise<string | null> {
  const payload = signal.payload ?? {};
  const series = payload.series;
  const observationId = payload.observationId;
  if (!observationId || typeof observationId !== "string") {
    return "missing_observation_reference";
  }

  const observationResult = await db.query<SourceObservationRow>(
    `SELECT v.id, v.dataset_id, v.label, v.value, v.created_at,
            v.entity, v.external_id, v.period,
            v.definition_id, v.definition_hash, v.definition_version,
            d.sector_id AS dataset_sector_id, d.source_label AS dataset_source_label
       FROM kpi_values v
       JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
      WHERE v.org_id = $1 AND v.id = $2`,
    [orgId, observationId]
  );
  const observation = observationResult.rows[0];
  if (observationResult.rows.length !== 1 || !observation) {
    return "source_observation_missing";
  }

  const observedValue = Number(observation.value);
  const observedAt = iso(observation.created_at);
  if (
    observation.dataset_id !== signal.dataset_id ||
    observation.dataset_source_label !== signal.dataset_label ||
    observation.dataset_sector_id !== signal.sector_id ||
    observation.dataset_id !== series?.datasetId ||
    observation.dataset_source_label !== series?.datasetLabel ||
    observation.dataset_sector_id !== series?.sectorId ||
    observation.label !== payload.label ||
    observation.entity !== (series?.entity ?? null) ||
    observation.external_id !== (series?.externalId ?? null) ||
    observation.period !== (series?.period ?? null) ||
    observation.definition_id !== (series?.definitionId ?? null) ||
    observation.definition_hash !== (series?.definitionHash ?? null) ||
    observation.definition_version !== (series?.definitionVersion ?? null) ||
    !Number.isFinite(observedValue) ||
    !sameNumber(payload.metricValue, observedValue) ||
    payload.timestamp !== observedAt
  ) {
    return "source_observation_mismatch";
  }

  const window = payload.method?.window;
  const threshold = payload.method?.threshold;
  if (
    !Number.isInteger(window) ||
    (window as number) < 3 ||
    (window as number) !== ANOMALY_DEFAULT_WINDOW ||
    typeof threshold !== "number" ||
    threshold !== ANOMALY_DEFAULT_THRESHOLD ||
    payload.analysisWindow !== window
  ) {
    return "invalid_anomaly_parameters";
  }

  // Sinyal üreticisi en fazla 500 aynı kapsam gözlemi kullanır. Aynı zaman
  // damgasındaki sıralama da dahil olmak üzere hedef gözlemde biten pencereyi
  // yeniden kur; böylece payload'daki baseline/score/direction doğrulanır.
  const historyResult = await db.query<HistoricalObservationRow>(
    `SELECT id, value, created_at
       FROM kpi_values
      WHERE org_id = $1
        AND dataset_id = $2
        AND label = $3
        AND entity IS NOT DISTINCT FROM $4
        AND external_id IS NOT DISTINCT FROM $5
        AND period IS NOT DISTINCT FROM $6
        AND definition_id IS NOT DISTINCT FROM $7
        AND definition_hash IS NOT DISTINCT FROM $8
        AND definition_version IS NOT DISTINCT FROM $9
        AND (created_at < $10 OR (created_at = $10 AND id <= $11))
        AND value ~ $12
      ORDER BY created_at DESC, id DESC
      LIMIT 500`,
    [
      orgId,
      observation.dataset_id,
      observation.label,
      observation.entity,
      observation.external_id,
      observation.period,
      observation.definition_id,
      observation.definition_hash,
      observation.definition_version,
      observation.created_at,
      observation.id,
      "^[+-]?[0-9]+(\\.[0-9]+)?$",
    ]
  );
  const history = historyResult.rows.reverse();
  const values = history.map((row) => Number(row.value));
  const timestamps = history.map((row) => iso(row.created_at));
  const anomalies = detectAnomalies(values, {
    window: window as number,
    threshold,
    timestamps,
    maxResults: 1,
  });
  const latest = anomalies[0];
  if (!latest || latest.index !== values.length - 1) {
    return "anomaly_recalculation_mismatch";
  }

  if (
    history.length !== payload.seriesPoints ||
    payload.sampleSize !== Math.min(window as number, latest.index) ||
    !sameNumber(payload.baseline, latest.baseline) ||
    !sameNumber(payload.scale, latest.scale) ||
    !sameNumber(payload.score, latest.score) ||
    payload.direction !== latest.direction ||
    payload.timestamp !== latest.timestamp
  ) {
    return "anomaly_recalculation_mismatch";
  }
  return null;
}

async function verifySignalProvenance(
  db: Queryable,
  orgId: string,
  signal: SignalRow
): Promise<SignalEligibility> {
  const payload = signal.payload ?? {};
  const classification = payload.classification;
  if (classification !== "risk" && classification !== "opportunity") {
    return { ok: false, reason: "unclassified_signal" };
  }
  const series = payload.series;
  if (!signal.dataset_id || !signal.dataset_label) {
    return { ok: false, reason: "missing_dataset" };
  }

  // Connector kapsamı, payload bayrağına güvenmeden yeniden hesaplanır.
  const isConnector = signal.dataset_label.startsWith("Konnektör:");
  const scopeVerified =
    !isConnector ||
    ((series?.entity ?? null) !== null && (series?.externalId ?? null) !== null);
  if (!scopeVerified || series?.scopeVerified !== true) {
    return { ok: false, reason: "scope_unverified" };
  }
  if (
    series?.datasetId !== signal.dataset_id ||
    series.datasetLabel !== signal.dataset_label ||
    series.sectorId !== signal.sector_id
  ) {
    return { ok: false, reason: "source_observation_mismatch" };
  }
  if (series?.definitionVerified !== true) {
    return { ok: false, reason: "definition_unverified" };
  }
  if (!signal.definition_id || !signal.formula_text || signal.formula_text.trim() === "") {
    return { ok: false, reason: "missing_definition" };
  }

  const warn = num(signal.warn_threshold);
  const critical = num(signal.critical_threshold);
  const target = num(signal.target);
  const currentHash = computeKpiDefinitionHash({
    formulaText: signal.formula_text,
    unit: signal.definition_unit,
    source: signal.definition_source ?? "manual",
    sourceRef: signal.definition_source_ref,
    warn,
    critical,
    target,
  });
  if (
    !currentHash ||
    series.definitionId !== signal.definition_id ||
    series.definitionHash !== currentHash ||
    series.definitionUnit !== signal.definition_unit
  ) {
    return { ok: false, reason: "definition_mismatch" };
  }

  const metricValue = payload.metricValue;
  const direction = payload.direction;
  if (
    typeof metricValue !== "number" ||
    !Number.isFinite(metricValue) ||
    (direction !== "above" && direction !== "below")
  ) {
    return { ok: false, reason: "insufficient_evidence" };
  }

  const recomputed = classifyKpiAnomaly({
    value: metricValue,
    anomalyDirection: direction,
    warn,
    critical,
    target,
    definitionVerified: true,
  });
  const expectedCategory =
    recomputed.classification === "opportunity" ? "kpi_opportunity" : "kpi_anomaly";
  if (
    recomputed.classification !== classification ||
    signal.category_id !== expectedCategory ||
    signal.severity !== recomputed.severity ||
    payload.classificationReason !== recomputed.reason
  ) {
    return { ok: false, reason: "classification_mismatch" };
  }

  const observationError = await verifySignalObservation(db, orgId, signal);
  if (observationError) return { ok: false, reason: observationError };

  return { ok: true, classification, warn, critical, target };
}

/**
 * Risk motoru sinyalleri (kpi_risk_* / kpi_forecast_breach) için savunma
 * katmanı: kapsam/tanım parmak izi güncel `kpi_definitions` satırından, kanıt
 * gözlemleri org kapsamlı `kpi_values` kaydından yeniden doğrulanır.
 */
async function verifyRiskSignalProvenance(
  db: Queryable,
  orgId: string,
  signal: SignalRow
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const payload = signal.payload ?? {};
  const series = payload.series;
  if (payload.classification !== "risk") return { ok: false, reason: "unclassified_signal" };
  if (!signal.dataset_id || !signal.dataset_label) return { ok: false, reason: "missing_dataset" };
  if (series?.scopeVerified !== true) return { ok: false, reason: "scope_unverified" };
  if (series.definitionVerified !== true) return { ok: false, reason: "definition_unverified" };
  if (!signal.definition_id || !signal.formula_text || signal.formula_text.trim() === "") {
    return { ok: false, reason: "missing_definition" };
  }
  const currentHash = computeKpiDefinitionHash({
    formulaText: signal.formula_text,
    unit: signal.definition_unit,
    source: signal.definition_source ?? "manual",
    sourceRef: signal.definition_source_ref,
    warn: num(signal.warn_threshold),
    critical: num(signal.critical_threshold),
    target: num(signal.target),
  });
  if (!currentHash || series.definitionId !== signal.definition_id || series.definitionHash !== currentHash) {
    return { ok: false, reason: "definition_mismatch" };
  }
  const ids = payload.evidence?.observationIds;
  if (!payload.engineVersion || !Array.isArray(ids) || ids.length === 0 || typeof payload.confidence?.score !== "number") {
    return { ok: false, reason: "insufficient_evidence" };
  }
  const found = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM kpi_values
      WHERE org_id = $1 AND dataset_id = $2 AND label = $3 AND id = ANY($4::text[])`,
    [orgId, signal.dataset_id, payload.label ?? "", ids]
  );
  if (Number(found.rows[0]?.n ?? 0) !== new Set(ids).size) {
    return { ok: false, reason: "source_observation_missing" };
  }
  return { ok: true };
}

function buildRiskCase(signal: SignalRow): AiDecisionCase | null {
  const payload = signal.payload ?? {};
  const label = payload.label;
  const metricValue = payload.metricValue;
  const confidence = payload.confidence?.score;
  if (!label || typeof metricValue !== "number" || typeof confidence !== "number") return null;
  if (!signal.dataset_id || !signal.dataset_label) return null;
  if (!signal.formula_text || signal.formula_text.trim() === "") return null;
  const forecast = payload.forecast;
  const warn = num(signal.warn_threshold);
  const critical = num(signal.critical_threshold);
  const target = num(signal.target);
  const thresholdText = `uyarı ${warn ?? "—"}, kritik ${critical ?? "—"}, hedef ${target ?? "—"}`;
  const isForecast = signal.category_id === "kpi_forecast_breach";
  const categoryLabel = isForecast ? "Tahmin riski" : "KPI riski";
  const formulaVersion =
    signal.definition_source_ref ?? (signal.definition_source === "manual" ? "manual" : "unknown");
  const observed = payload.observed ? JSON.stringify(payload.observed) : "—";
  const impact = isForecast && forecast
    ? `${label} son değeri ${metricValue}; ${forecast.model ?? "model"} tahmini ${forecast.daysToBreach} gün içinde ` +
      `${forecast.predicted} (aralık ${forecast.interval?.p10}–${forecast.interval?.p90}) ile ${forecast.level === "critical" ? "kritik" : "uyarı"} ` +
      `eşiğini (${forecast.limit}) aşabilir. Tanımlı eşikler: ${thresholdText}.`
    : `${label} son değeri ${metricValue}: ${signalReason(signal.title)}. Tanımlı eşikler: ${thresholdText}.`;
  return {
    categoryId: signal.category_id,
    categoryLabel,
    severity: (["critical", "warning", "info", "healthy"].includes(signal.severity)
      ? signal.severity
      : "warning") as AssessedSeverity,
    title: signal.title,
    businessImpact: `${impact} Ekonomik etki hesaplanmadı: para birimi ve etki katsayısı tanımlı değil.`,
    confidence: Math.max(0, Math.min(100, Math.round(confidence))),
    confidenceRationale: (payload.confidence?.rationale ?? []).join(" ") || "Güven skoru kanıt ve veri durumundan hesaplandı.",
    evidence: [
      {
        source: `Veri seti: ${signal.dataset_label}`,
        fact:
          `${label} = ${metricValue}; veri seti ${signal.dataset_id}; ` +
          `${payload.evidence?.observationIds?.length ?? 0} kanıt gözlemi (son: ${payload.observationId ?? "—"}); ` +
          `tanım hash ${payload.series?.definitionHash ?? "—"}.`,
        reliability: "verified" as const,
      },
      {
        source: "KPI tanımı",
        fact: `Formül: ${signal.formula_text} (sürüm/köken: ${formulaVersion}).`,
        reliability: "verified" as const,
      },
      {
        source: "Risk motoru",
        fact:
          `Motor ${payload.engineVersion}; kural ${payload.ruleId ?? payload.rule ?? "—"}; ` +
          `formül: ${payload.formula ?? "—"}; gözlenen: ${observed}.`,
        reliability: "verified" as const,
      },
      ...(isForecast && forecast
        ? [
            {
              source: "Tahmin motoru",
              fact:
                `Model ${forecast.model}; ufuk ${forecast.horizonDays} gün; geriye dönük test MAE ${forecast.backtest?.mae ?? "—"} ` +
                `(${forecast.backtest?.points ?? "—"} nokta). Doğruluk veya kalibrasyon iddiası yoktur.`,
              reliability: "estimated" as const,
            },
          ]
        : []),
      {
        source: "Sinyal kaydı",
        fact: `Sinyal ${signal.id} · ${signal.category_id} · ${signal.severity}.`,
        reliability: "verified" as const,
      },
      {
        source: "Nedensellik",
        fact: "Eşik/trend/tahmin sinyali nedensellik kanıtı değildir; kök neden ayrıca doğrulanmalıdır.",
        reliability: "unknown" as const,
      },
    ],
    assumptions: [
      "Risk yönü KPI tanımındaki tutarlı eşik konumundan türetildi.",
      ...(isForecast
        ? ["Tahmin, geçmiş serinin istatistiksel ekstrapolasyonudur; serinin aynı davranışı sürdüreceği varsayılır."]
        : ["Serinin gelecekte aynı yönde süreceği varsayılmadı."]),
    ],
    historicalComparison: `Seri ${payload.seriesPoints ?? "—"} gözlem; son değer ${metricValue}.`,
    counterfactual: {
      narrative: isForecast
        ? "Aksiyon alınmazsa tahmin edilen eşik aşımı gerçekleşebilir; bu bir olasılık değil, ekstrapolasyon sonucudur."
        : "Aksiyon alınmazsa eşik dışı durumun sürüp sürmeyeceği sonraki gözlemlerle doğrulanmalıdır.",
      projectedImpact: "Ölçülmedi (ekonomik etki için yeterli veri yok).",
      timeHorizon: isForecast && forecast?.horizonDays ? `${forecast.horizonDays} gün` : "Sonraki ölçüm dönemi",
    },
    options: buildOptions("risk"),
    recommendedOptionRank: 1,
  };
}

function buildRiskOrigin(signal: SignalRow): Record<string, unknown> {
  const payload = signal.payload ?? {};
  return {
    kind: "kpi_risk_signal",
    signalId: signal.id,
    signalCategory: signal.category_id,
    engineVersion: payload.engineVersion ?? null,
    rule: payload.rule ?? null,
    ruleId: payload.ruleId ?? null,
    label: payload.label,
    datasetId: signal.dataset_id,
    datasetLabel: signal.dataset_label,
    observationId: payload.observationId ?? null,
    evidenceObservationIds: payload.evidence?.observationIds ?? [],
    metricValue: payload.metricValue,
    forecast: payload.forecast ?? null,
    definitionHash: payload.series?.definitionHash ?? null,
    scopeVerified: payload.series?.scopeVerified ?? false,
    definitionVerified: payload.series?.definitionVerified ?? false,
    formulaText: signal.formula_text,
  };
}

function confidenceFor(
  signal: SignalRow,
  seriesPointCount: number
): { value: number; rationale: string } {
  let value = 55;
  const reasons = ["Kanıt zinciri kayıtlı (gözlem + veri seti + KPI tanımı)."];
  if (seriesPointCount >= 10) {
    value += 10;
    reasons.push("Seri en az 10 gözlem içeriyor.");
  }
  if (num(signal.warn_threshold) !== null || num(signal.critical_threshold) !== null) {
    value += 10;
    reasons.push("Tanımlı eşik yönü sınıflandırmayı destekliyor.");
  }
  if (signal.definition_source_ref) {
    value += 5;
    reasons.push(`Sürümlü KPI tanımı: ${signal.definition_source_ref}.`);
  }
  value = Math.min(80, value);
  reasons.push("İstatistiksel aykırılık nedensellik kanıtı değildir.");
  return { value, rationale: reasons.join(" ") };
}

function buildOptions(classification: "risk" | "opportunity"): AiDecisionCase["options"] {
  if (classification === "risk") {
    return [
      {
        title: "Kök nedeni incele ve doğrula",
        detail: `${"KPI değerini etkileyen süreç, olay ve kayıtları inceleyerek aykırılığın nedenini doğrula."}`,
        feasible: true,
        feasibilityNote: "Mevcut veri ve süreç kayıtlarıyla yapılabilir.",
        tradeoffs: "Analiz süresi gerektirir; acil düzeltici aksiyonu geciktirir.",
        expectedOutcome: "Nedensel kanıt veya çürütme; düzeltici aksiyon için güvenilir temel.",
        rank: 1,
      },
      {
        title: "Kök neden doğrulanmadan düzeltici aksiyon başlatma",
        detail: "Aykırılık sürüyorsa süreç sahibiyle acil düzeltici plan başlat.",
        feasible: true,
        feasibilityNote: "Kök neden doğrulanmadığı için etkisiz kalma riski vardır.",
        tradeoffs: "Hızlı müdahale; yanlış nedene müdahale riski.",
        expectedOutcome: "Sapmanın sürmesi durumunda olası etkiyi sınırlar.",
        rank: 2,
      },
      {
        title: "Sonraki gözlemi bekle ve izle",
        detail: "Seriyi bir sonraki ölçüm döneminde yeniden değerlendir.",
        feasible: true,
        feasibilityNote: "Ek veri gerektirmez.",
        tradeoffs: "Sapma sürerse müdahale gecikir.",
        expectedOutcome: "Aykırılığın geçici mi kalıcı mı olduğu netleşir.",
        rank: 3,
      },
    ];
  }
  return [
    {
      title: "Fırsatın sürdürülebilirliğini doğrula",
      detail: "Olumlu aykırılığın tek seferlik mi yoksa sürdürülebilir mi olduğunu sonraki gözlemlerle doğrula.",
      feasible: true,
      feasibilityNote: "Mevcut seri ve KPI tanımıyla yapılabilir.",
      tradeoffs: "Hızlı aksiyon almayı geciktirir.",
      expectedOutcome: "Fırsatın gerçekliği ve kalıcılığı hakkında kanıt.",
      rank: 1,
    },
    {
      title: "Olumlu sonucu besleyen süreci incele",
      detail: "Fırsatı üreten süreç adımlarını ve kaynakları tespit et.",
      feasible: true,
      feasibilityNote: "Süreç ve kaynak kayıtları gerektirir.",
      tradeoffs: "Analiz yükü; nedensellik doğrulanmadan genelleme riski.",
      expectedOutcome: "Tekrarlanabilir iyileştirme için aday süreçler.",
      rank: 2,
    },
    {
      title: "Mevcut performansı koru ve izle",
      detail: "Ek müdahale olmadan seriyi izlemeye devam et.",
      feasible: true,
      feasibilityNote: "Ek veri gerektirmez.",
      tradeoffs: "Fırsat kaçabilir.",
      expectedOutcome: "Mevcut seviyenin kalıcılığı görülür.",
      rank: 3,
    },
  ];
}

function buildCase(signal: SignalRow): AiDecisionCase | null {
  const payload = signal.payload ?? {};
  const label = payload.label;
  const metricValue = payload.metricValue;
  const baseline = payload.baseline;
  const score = payload.score;
  const direction = payload.direction;
  const sampleSize = payload.sampleSize ?? 0;
  // sampleSize yalnızca aykırılık anındaki baz penceresidir; güven kuralındaki
  // "yeterli gözlem" değerlendirmesi serinin toplam gözlem sayısını kullanır.
  const seriesPointCount = payload.seriesPoints ?? sampleSize;
  const classification =
    payload.classification === "risk" || payload.classification === "opportunity"
      ? payload.classification
      : null;
  if (!label || metricValue === undefined || baseline === undefined || score === undefined) {
    return null;
  }
  if (direction !== "above" && direction !== "below") return null;
  if (!classification) return null;
  if (!signal.dataset_id || !signal.dataset_label) return null;
  if (!signal.formula_text || signal.formula_text.trim() === "") return null;

  const formulaVersion =
    signal.definition_source_ref ??
    (signal.definition_source === "manual" ? "manual" : "unknown");
  const warn = num(signal.warn_threshold);
  const critical = num(signal.critical_threshold);
  const target = num(signal.target);
  const confidence = confidenceFor(signal, seriesPointCount);
  const directionLabel = direction === "above" ? "üst" : "alt";
  const categoryLabel = classification === "risk" ? "KPI riski" : "KPI fırsatı";
  const title = `${categoryLabel}: ${label} (${directionLabel} yönde)`;
  const observedAt = payload.timestamp ?? iso(signal.created_at);
  const thresholdText = `uyarı ${warn ?? "—"}, kritik ${critical ?? "—"}, hedef ${target ?? "—"}`;

  return {
    categoryId: signal.category_id,
    categoryLabel,
    severity: (["critical", "warning", "info", "healthy"].includes(signal.severity)
      ? signal.severity
      : "warning") as AssessedSeverity,
    title,
    businessImpact:
      `${label} değeri ${metricValue}; baz çizgi ${baseline}. ` +
      `Aykırılık skoru ${score} (${directionLabel} yönde). Tanımlı eşikler: ${thresholdText}. ` +
      `İstatistiksel olarak ${classification === "risk" ? "risk" : "fırsat"} yönünde sınıflandırıldı. ` +
      "Ekonomik etki hesaplanmadı: para birimi ve etki katsayısı tanımlı değil.",
    confidence: confidence.value,
    confidenceRationale: confidence.rationale,
    evidence: [
      {
        source: `Veri seti: ${signal.dataset_label}`,
        fact:
          `${label} = ${metricValue}; gözlem zamanı ${observedAt}; veri seti ${signal.dataset_id}; ` +
          `kaynak gözlem ${payload.observationId ?? "—"}; ` +
          `entity ${signal.payload.series?.entity ?? "—"}; dış kimlik ${signal.payload.series?.externalId ?? "—"}; ` +
          `gözlem dönemi ${signal.payload.series?.period ?? "bilinmiyor"}; ` +
          `raporlama sıklığı ${signal.payload.series?.reportingFrequency ?? "—"}; ` +
          `tanım hash ${signal.payload.series?.definitionHash ?? "—"}.`,
        reliability: "verified",
      },
      {
        source: "KPI tanımı",
        fact: `Formül: ${signal.formula_text} (sürüm/köken: ${formulaVersion}).`,
        reliability: "verified",
      },
      {
        source: "Anomali motoru",
        fact: `Yöntem: ${payload.method?.engine ?? "median/MAD"}; pencere ${payload.method?.window ?? "—"}; eşik ${payload.method?.threshold ?? "—"}; baz penceresi ${sampleSize}; seri gözlemi ${seriesPointCount}; baz çizgi ${baseline}; skor ${score}.`,
        reliability: "verified",
      },
      {
        source: "Sinyal kaydı",
        fact: `Sinyal ${signal.id} · ${signal.category_id} · ${signal.severity}.`,
        reliability: "verified",
      },
      {
        source: "Nedensellik",
        fact: "Aykırılık tek başına nedensellik kanıtı değildir; kök neden ayrıca doğrulanmalıdır.",
        reliability: "unknown",
      },
    ],
    assumptions: [
      "Aykırılık, önceki gözlemlerin medyanına ve medyan mutlak sapmasına göre ölçüldü.",
      "Risk/fırsat yönü KPI tanımındaki tutarlı eşik konumundan türetildi.",
      "Fırsat sınıflandırması yalnızca tanımlı hedefin iyi yönde aşılmasıyla yapıldı; hedef yoksa fırsat denmedi.",
      "Serinin gelecekte aynı yönde süreceği varsayılmadı.",
    ],
    historicalComparison:
      `Son ${sampleSize} baz gözlemi (seri ${signal.payload.seriesPoints ?? sampleSize} gözlem); ` +
      `baz çizgi ${baseline}; aykırılık skoru ${score}.`,
    counterfactual: {
      narrative:
        "Mevcut gözlem tek başına eğilim kanıtı değildir. Aksiyon alınmazsa serinin eşik dışında kalıp kalmayacağı sonraki gözlemlerle doğrulanmalıdır.",
      projectedImpact: "Ölçülmedi (ekonomik etki için yeterli veri yok).",
      timeHorizon: "Sonraki ölçüm dönemi",
    },
    options: buildOptions(classification),
    recommendedOptionRank: 1,
  };
}

export async function generateDecisionCasesFromKpiSignals(
  orgId: string
): Promise<KpiSignalCaseResult> {
  await migrate();
  const db = getDb();
  const rows = await db.query<SignalRow>(
    `SELECT s.id, s.sector_id, s.category_id, s.severity, s.title, s.payload::jsonb AS payload,
            s.dataset_id, s.created_at,
            d.source_label AS dataset_label,
            kd.id AS definition_id, kd.unit AS definition_unit,
            kd.formula_text, kd.source AS definition_source, kd.source_ref AS definition_source_ref,
            kd.warn_threshold, kd.critical_threshold, kd.target
       FROM signals s
       LEFT JOIN datasets d ON d.id = s.dataset_id AND d.org_id = s.org_id
       LEFT JOIN kpi_definitions kd
         ON kd.org_id = s.org_id AND kd.name = (s.payload->>'label')
      WHERE s.org_id = $1
        AND s.category_id = ANY($2::text[])
      ORDER BY s.created_at ASC, s.id ASC`,
    [orgId, [...ELIGIBLE_CATEGORIES]]
  );

  const result: KpiSignalCaseResult = {
    scannedSignals: rows.rows.length,
    generated: 0,
    existing: 0,
    skipped: 0,
    skippedReasons: {},
    cases: [],
  };
  // Kurumun kendi ölçülmüş sonuçlarından kalibrasyon (org izolasyonlu).
  // Transaction dışında okunur; aynı çalıştırmadaki tüm vakalara aynı profil uygulanır.
  const calibration = await getConfidenceCalibration(orgId);
  const skip = (reason: string) => {
    result.skipped++;
    result.skippedReasons[reason] = (result.skippedReasons[reason] ?? 0) + 1;
  };

  return db.transaction(async (tx) => {
    // Aynı org için eşzamanlı üretimi sıraya al.
    await tx.query("SELECT id FROM organizations WHERE id = $1 FOR UPDATE", [orgId]);

    // 1) Uygun, henüz bağlanmamış sinyaller için tek-sinyal vaka taslağı.
    const members: CaseMember[] = [];
    for (const signal of rows.rows) {
      // Yalnızca sinyalin GÜNCEL olay dönemindeki bağ sayılır: çözülüp yeniden
      // tetiklenen sinyal yeni bir dönemdir ve eski (kararı verilmiş) vakaya karışmaz.
      const episodeStart = episodeStartOf(signal);
      const already = await tx.query<{ case_id: string }>(
        `SELECT case_id FROM decision_case_signals
          WHERE org_id = $1 AND signal_id = $2
            AND ($3::timestamptz IS NULL OR created_at >= $3::timestamptz)
          LIMIT 1`,
        [orgId, signal.id, episodeStart]
      );
      if (already.rows[0]) {
        result.existing++;
        continue;
      }
      const isRisk = RISK_ENGINE_CATEGORIES.has(signal.category_id);
      const eligibility = isRisk
        ? await verifyRiskSignalProvenance(tx, orgId, signal)
        : await verifySignalProvenance(tx, orgId, signal);
      if (!eligibility.ok) {
        skip(eligibility.reason);
        continue;
      }
      const built = isRisk ? buildRiskCase(signal) : buildCase(signal);
      if (!built) {
        skip("insufficient_evidence");
        continue;
      }
      members.push(toMember(signal, built, isRisk));
    }

    // 2) Aynı KPI serisi (kapsam + dönem + tanım sürümü) ve aynı sınıf → tek vaka.
    const groups = new Map<string, CaseMember[]>();
    for (const m of members) {
      const key = `${m.classification}\u001f${m.seriesKey}`;
      groups.set(key, [...(groups.get(key) ?? []), m]);
    }

    for (const group of [...groups.values()].sort((a, b) => a[0].signal.id.localeCompare(b[0].signal.id))) {
      group.sort(compareMembers);
      const primary = group[0];

      // 2a) Aynı seri için hâlâ açık birleşik vaka varsa (aynı olay dönemi) ona ekle.
      const open = await tx.query<{ id: string; severity: string; title: string }>(
        `SELECT id, severity, title FROM decision_cases
          WHERE org_id = $1 AND status = 'open'
            AND payload->'origin'->>'seriesKey' = $2
            AND payload->'origin'->>'classification' = $3
            AND payload ? 'mergedSignals'
          ORDER BY created_at DESC, id DESC LIMIT 1`,
        [orgId, primary.seriesKey, primary.classification]
      );
      if (open.rows[0]) {
        const caseId = open.rows[0].id;
        const worst = worstSeverity([open.rows[0].severity, ...group.map((m) => m.built.severity)]);
        const current = await tx.query<{ payload: Record<string, unknown> }>(
          "SELECT payload FROM decision_cases WHERE org_id = $1 AND id = $2 FOR UPDATE",
          [orgId, caseId]
        );
        const payload = current.rows[0].payload;
        const known = new Set(mergedEntriesOf(payload).map((e) => e.signalId));
        const attachedAt = new Date().toISOString();
        const entries: MergedEntry[] = [
          ...mergedEntriesOf(payload),
          ...group
            .filter((m) => !known.has(m.signal.id))
            .map((m) => ({ ...mergedSignalEntry(m, "supporting"), attachedLater: true, attachedAt })),
        ];
        const rendered = renderMergedCase(payload, entries, worst);
        await tx.query(
          `UPDATE decision_cases SET severity = $3, payload = $4::jsonb
            WHERE org_id = $1 AND id = $2 AND status = 'open'`,
          [orgId, caseId, worst, JSON.stringify(rendered)]
        );
        for (const m of group) await linkSignal(tx, orgId, caseId, m.signal.id, LINK_REASON_ATTACHED);
        await recordAuditEventInTransaction(tx, {
          orgId,
          actor: "ABYS KPI motoru",
          type: "decision_case_signals_attached",
          summary: `Açık birleşik vakaya ${group.length} yeni sinyal eklendi: ${open.rows[0].title}`,
          detail: JSON.stringify({ caseId, signalIds: group.map((m) => m.signal.id), severity: worst }),
        });
        result.attached = (result.attached ?? 0) + group.length;
        continue;
      }

      // 2b) Yeni birleşik vaka.
      const merged = mergeCaseGroup(group);
      const decisionCase = withCalibratedConfidence(merged, calibration);
      // Kimlik olay dönemini içerir; ilk dönemde eski kimlik biçimi korunur (geriye uyum).
      const episodeKey = (m: CaseMember) => {
        const ep = Number((m.signal.payload as { episode?: unknown }).episode ?? 1);
        return ep > 1 ? `${m.signal.id}#${ep}` : m.signal.id;
      };
      const caseId =
        group.length === 1
          ? stableCaseId(orgId, episodeKey(primary))
          : stableCaseId(orgId, `merged:${group.map(episodeKey).sort().join(",")}`);
      const origin = {
        ...(primary.isRisk ? buildRiskOrigin(primary.signal) : buildAnomalyOrigin(primary.signal)),
        seriesKey: primary.seriesKey,
        classification: primary.classification,
        mergeVersion: CASE_MERGE_VERSION,
        signalIds: group.map((m) => m.signal.id),
      };
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO decision_cases
           (id, org_id, sector_id, category_id, severity, title, confidence, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [
          caseId,
          orgId,
          primary.signal.sector_id,
          decisionCase.categoryId,
          decisionCase.severity,
          decisionCase.title,
          decisionCase.confidence,
          JSON.stringify({
            ...decisionCase,
            origin,
            mergedSignals: group.map((m, i) => mergedSignalEntry(m, i === 0 ? "primary" : "supporting")),
            mergeRationale: MERGE_RATIONALE,
          }),
        ]
      );
      if (!inserted.rows[0]) {
        result.existing += group.length;
        continue;
      }
      for (const m of group) {
        await linkSignal(tx, orgId, caseId, m.signal.id, m === primary ? LINK_REASON_PRIMARY : LINK_REASON_SUPPORTING);
      }
      await recordAuditEventInTransaction(tx, {
        orgId,
        actor: "ABYS KPI motoru",
        type: "decision_case_generated_from_signal",
        summary: `KPI sinyalinden karar taslağı: ${decisionCase.title}`,
        detail: JSON.stringify({
          caseId,
          signalId: primary.signal.id,
          signalIds: group.map((m) => m.signal.id),
          label: primary.signal.payload.label,
          datasetId: primary.signal.dataset_id,
          classification: primary.classification,
        }),
      });
      result.generated++;
      result.cases.push({
        id: caseId,
        signalId: primary.signal.id,
        title: decisionCase.title,
        signalIds: group.map((m) => m.signal.id),
      });
    }

    // Eski birleşik vakaların içeriğini bağlı sinyallerle uzlaştır (idempotent, silmez).
    const reconciled = await reconcileMergedCasesInTx(tx, orgId, new Date());
    if (reconciled.updated > 0) result.reconciled = reconciled.updated;
    return result;
  });
}

/* ------------------------------------------------------------------ */
/* Birleştirme                                                          */
/* ------------------------------------------------------------------ */

interface CaseMember {
  signal: SignalRow;
  built: AiDecisionCase;
  isRisk: boolean;
  seriesKey: string;
  classification: string;
  priority: RiskScoreComponents;
}

const LINK_REASON_PRIMARY =
  "KPI sinyalinden deterministik olarak üretildi (ana gerekçe); kanıtlar sinyal ve KPI tanımına bağlıdır.";
const LINK_REASON_SUPPORTING =
  "Aynı KPI serisi ve olay dönemi: destekleyici sinyal olarak birleşik vakaya bağlandı.";
const LINK_REASON_ATTACHED =
  "Aynı KPI serisi için açık birleşik vakaya, sonradan oluşan destekleyici sinyal olarak bağlandı.";

/**
 * Birleştirme kuralları (keyfî ağırlık yok; her biri gerekçeli):
 * - Gruplama: aynı seri anahtarı (KPI + veri seti + kapsam + gözlem dönemi + tanım sürümü)
 *   ve aynı sınıf (risk/fırsat). Farklı gözlem dönemi farklı seri anahtarıdır, birleşmez.
 *   Vaka karar verilip kapandıktan sonra gelen sinyaller yeni vaka (yeni olay dönemi) açar.
 * - Ana gerekçe: Risk Merkezi ile aynı öncelik skoru (risk-score-v1: önem ağırlığı ×
 *   güven × yakınlık); eşitlikte sinyal kimliği.
 * - Önem: alt sinyallerin en kötüsü — herhangi bir alt sinyal kritikse durum kritiktir.
 * - Güven: ana sinyalin güveni. Alt sinyaller aynı gözlemlerden türediği için bağımsız
 *   kanıt değildir; birleştirmek güveni yapay olarak artırırdı, bu yüzden artırılmaz.
 */
export const MERGE_RATIONALE = {
  version: CASE_MERGE_VERSION,
  grouping: "same_series_key_and_classification_while_case_open",
  primary: `max_priority_${RISK_SCORE_ENGINE_VERSION}`,
  severity: "worst_of_signals",
  confidence: "primary_signal_not_combined",
  note:
    "Alt sinyaller aynı KPI gözlemlerinden türediği için bağımsız kanıt sayılmaz; birleşik güven ana sinyalin güvenidir. " +
    "Önem, alt sinyallerin en kötüsüdür.",
} as const;

const SEVERITY_ORDER: Record<string, number> = { critical: 0, warning: 1, info: 2, healthy: 3 };

function worstSeverity(list: string[]): AssessedSeverity {
  const sorted = [...list].sort((a, b) => (SEVERITY_ORDER[a] ?? 9) - (SEVERITY_ORDER[b] ?? 9));
  const top = sorted[0];
  return (top in SEVERITY_ORDER ? top : "warning") as AssessedSeverity;
}

/** Yalnızca 2. ve sonraki olay dönemleri için başlangıç (ilk dönemde tüm bağlar geçerlidir). */
function episodeStartOf(signal: SignalRow): string | null {
  const p = signal.payload as { episodeStartedAt?: unknown; episode?: unknown };
  if (Number(p.episode ?? 1) <= 1) return null;
  const v = p.episodeStartedAt;
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
}

function seriesKeyForSignal(signal: SignalRow): string {
  const p = signal.payload ?? {};
  if (typeof (p as { seriesKey?: unknown }).seriesKey === "string") return (p as { seriesKey: string }).seriesKey;
  const s = p.series ?? {};
  return seriesKeyOf({
    label: p.label ?? signal.title,
    datasetId: s.datasetId ?? signal.dataset_id ?? "",
    sectorId: s.sectorId ?? signal.sector_id,
    entity: s.entity ?? null,
    externalId: s.externalId ?? null,
    period: s.period ?? null,
    definitionId: s.definitionId ?? null,
    definitionHash: s.definitionHash ?? null,
    definitionVersion: s.definitionVersion ?? null,
  });
}

function toMember(signal: SignalRow, built: AiDecisionCase, isRisk: boolean): CaseMember {
  const sev = signal.severity === "critical" || signal.severity === "warning" ? signal.severity : "info";
  const kind = riskSignalKindOf(signal.category_id) ?? "kpi_anomaly";
  const priority = scoreSignal({
    signalId: signal.id,
    kpiKey: "",
    kpiLabel: signal.payload.label ?? "",
    areaId: signal.sector_id,
    kind,
    severity: sev,
    confidence: built.confidence,
    daysToBreach: signal.payload.forecast?.daysToBreach ?? null,
    horizonDays: signal.payload.forecast?.horizonDays ?? null,
  }).components;
  return {
    signal,
    built,
    isRisk,
    seriesKey: seriesKeyForSignal(signal),
    classification: signal.payload.classification ?? "unclassified",
    priority,
  };
}

function compareMembers(a: CaseMember, b: CaseMember): number {
  return (
    b.priority.score - a.priority.score ||
    (SEVERITY_ORDER[a.signal.severity] ?? 9) - (SEVERITY_ORDER[b.signal.severity] ?? 9) ||
    a.signal.id.localeCompare(b.signal.id)
  );
}

function mergedSignalEntry(m: CaseMember, role: "primary" | "supporting") {
  return {
    role,
    signalId: m.signal.id,
    categoryId: m.signal.category_id,
    rule: m.signal.payload.rule ?? null,
    severity: m.signal.severity,
    title: m.signal.title,
    titleKey: (m.signal.payload as { titleKey?: string }).titleKey ?? null,
    titleParams: (m.signal.payload as { titleParams?: Record<string, unknown> }).titleParams ?? null,
    confidence: m.built.confidence,
    priority: m.priority,
    observationId: m.signal.payload.observationId ?? null,
    metricValue: m.signal.payload.metricValue ?? null,
    formula: m.signal.payload.formula ?? m.signal.payload.method?.engine ?? null,
    observed: m.signal.payload.observed ?? null,
  };
}

function mergeCaseGroup(group: CaseMember[]): AiDecisionCase {
  const [primary, ...rest] = group;
  if (rest.length === 0) return primary.built;
  const severity = worstSeverity(group.map((m) => m.built.severity));
  const seen = new Set<string>();
  const evidence: AiDecisionCase["evidence"] = [];
  for (const m of group) {
    for (const e of m.built.evidence) {
      const k = `${e.source}\u001f${e.fact}`;
      if (seen.has(k)) continue;
      seen.add(k);
      evidence.push(e);
    }
  }
  return {
    ...primary.built,
    severity,
    evidence: [
      ...evidence,
      {
        source: MERGE_EVIDENCE_SOURCE,
        fact: mergeEvidenceFact(group.length, primary.signal.id, primary.priority.score, severity),
        reliability: "verified" as const,
      },
    ],
    businessImpact:
      primary.built.businessImpact +
      supportingSegment(rest.map((m) => ({ title: m.signal.title, severity: m.signal.severity }))),
    confidenceRationale: primary.built.confidenceRationale + mergeRationaleClause(rest.length),
  };
}

// ---------------------------------------------------------------------------
// Birleşik vaka metinlerinin TEK kaynaktan üretilmesi (oluşturma, sonradan ekleme
// ve geriye dönük uzlaştırma aynı biçimi verir; tekrar çalıştırma metni değiştirmez).

const MERGE_EVIDENCE_SOURCE = "Birleşik vaka";
const SUPPORTING_MARKER = " Destekleyen sinyaller: ";
const ATTACHED_SUFFIX = " (sonradan eklendi)";
const RATIONALE_MARKER = " Birleşik vaka: güven ana sinyalin güvenidir; ";

interface MergedEntry {
  role: "primary" | "supporting";
  signalId: string;
  severity: string;
  title: string;
  attachedLater?: boolean;
  attachedAt?: string;
  priority?: { score?: number } | null;
  [key: string]: unknown;
}

function mergedEntriesOf(payload: Record<string, unknown>): MergedEntry[] {
  const raw = payload.mergedSignals;
  return Array.isArray(raw)
    ? raw.filter((e): e is MergedEntry => !!e && typeof e === "object" && typeof (e as MergedEntry).signalId === "string")
    : [];
}

function supportingSegment(items: Array<{ title: string; severity: string; attachedLater?: boolean }>): string {
  if (items.length === 0) return "";
  const list = items
    .map((e) => `${signalReason(e.title)} (${e.severity})${e.attachedLater ? ATTACHED_SUFFIX : ""}`)
    .join("; ");
  return `${SUPPORTING_MARKER}${list}.`;
}

function mergeEvidenceFact(count: number, primaryId: string, score: unknown, severity: string): string {
  return (
    `${count} sinyal aynı KPI serisinde birleştirildi; ana gerekçe en yüksek öncelik skorlu sinyal ` +
    `(${primaryId}, skor ${score ?? "—"}). Önem alt sinyallerin en kötüsüdür (${severity}).`
  );
}

function mergeRationaleClause(supportingCount: number): string {
  return supportingCount > 0
    ? `${RATIONALE_MARKER}${supportingCount} destekleyici sinyal aynı gözlemlerden türediği için bağımsız kanıt sayılmadı ve güveni artırmadı.`
    : "";
}

/**
 * Vaka yükünü verilen alt sinyal listesine göre yeniden çizer: destekleyici sinyal
 * listesi, birleşik vaka kanıtı ve güven gerekçesi. Temel (ana sinyal) metinleri korunur.
 */
function renderMergedCase(
  payload: Record<string, unknown>,
  entries: MergedEntry[],
  severity: string
): Record<string, unknown> {
  const primary = entries.find((e) => e.role === "primary") ?? entries[0];
  const supporting = entries.filter((e) => e !== primary);
  const baseOf = (text: unknown, marker: string) => {
    const t = typeof text === "string" ? text : "";
    const i = t.indexOf(marker.trim() === "" ? marker : marker.trimEnd());
    return i >= 0 ? t.slice(0, i).trimEnd() : t;
  };
  // Birleşik kanıt öğesi yerinde güncellenir (sıra korunur); yoksa sona eklenir.
  const mergeItem =
    entries.length > 1 && primary
      ? {
          source: MERGE_EVIDENCE_SOURCE,
          fact: mergeEvidenceFact(entries.length, primary.signalId, primary.priority?.score, severity),
          reliability: "verified",
        }
      : null;
  const evidence: Array<Record<string, unknown>> = [];
  let placed = false;
  for (const e of Array.isArray(payload.evidence) ? (payload.evidence as Array<Record<string, unknown>>) : []) {
    if (e?.source !== MERGE_EVIDENCE_SOURCE) evidence.push(e);
    else if (mergeItem && !placed) {
      evidence.push({ ...e, ...mergeItem });
      placed = true;
    }
  }
  if (mergeItem && !placed) evidence.push(mergeItem);
  return {
    ...payload,
    severity,
    mergedSignals: entries,
    evidence,
    businessImpact: baseOf(payload.businessImpact, SUPPORTING_MARKER) + supportingSegment(supporting),
    confidenceRationale: baseOf(payload.confidenceRationale, RATIONALE_MARKER) + mergeRationaleClause(supporting.length),
  };
}

export interface MergedCaseReconcileResult {
  scanned: number;
  updated: number;
  cases: Array<{ id: string; status: string; addedSignalIds: string[]; changed: string[] }>;
}

/**
 * Geriye dönük uzlaştırma: daha önce oluşturulmuş birleşik vakaların içeriğini
 * (destekleyici sinyal listesi, birleşik kanıt, güven gerekçesi) bağlı sinyallerle
 * tutarlı hâle getirir. Hiçbir şey silinmez: önceki metinler `payload.reconciliations`
 * altında saklanır ve her değişiklik audit olayı olarak yazılır. Karar verilmiş
 * vakalarda önem ve kararın kendisi değiştirilmez. İdempotenttir.
 */
export async function reconcileMergedDecisionCases(
  orgId: string,
  options: { dryRun?: boolean; now?: Date } = {}
): Promise<MergedCaseReconcileResult> {
  await migrate();
  const db = getDb();
  // Dry-run: aynı işlem yolu çalışır, sonra her iki arka uçta da (PGlite/Postgres)
  // geri alınması için işaretli bir hata fırlatılır; sonuç dışarıda yakalanır.
  class DryRunRollback extends Error {
    constructor(readonly result: MergedCaseReconcileResult) {
      super("dry-run rollback");
    }
  }
  try {
    return await db.transaction(async (tx) => {
      const r = await reconcileMergedCasesInTx(tx, orgId, options.now ?? new Date());
      if (options.dryRun) throw new DryRunRollback(r);
      return r;
    });
  } catch (error) {
    if (error instanceof DryRunRollback) return error.result;
    throw error;
  }
}

async function reconcileMergedCasesInTx(tx: AuditTx, orgId: string, now: Date): Promise<MergedCaseReconcileResult> {
  const result: MergedCaseReconcileResult = { scanned: 0, updated: 0, cases: [] };
  const cases = await tx.query<{ id: string; status: string; severity: string; title: string; payload: Record<string, unknown> }>(
    `SELECT id, status, severity, title, payload FROM decision_cases
      WHERE org_id = $1 AND payload ? 'mergedSignals'
      ORDER BY created_at, id FOR UPDATE`,
    [orgId]
  );
  for (const c of cases.rows) {
    result.scanned++;
    const links = await tx.query<{ signal_id: string; link_reason: string; created_at: unknown }>(
      `SELECT l.signal_id, l.link_reason, l.created_at FROM decision_case_signals l
        WHERE l.org_id = $1 AND l.case_id = $2 ORDER BY l.created_at, l.signal_id`,
      [orgId, c.id]
    );
    const reasonOf = new Map(links.rows.map((l) => [l.signal_id, l.link_reason]));
    const entries = mergedEntriesOf(c.payload).map((e) =>
      e.role === "supporting" && e.attachedLater === undefined && reasonOf.get(e.signalId) === LINK_REASON_ATTACHED
        ? { ...e, attachedLater: true }
        : e
    );
    const known = new Set(entries.map((e) => e.signalId));
    const missing = links.rows.filter((l) => !known.has(l.signal_id));
    const addedSignalIds: string[] = [];
    if (missing.length > 0) {
      const sig = await tx.query<{ id: string; category_id: string; severity: string; title: string; payload: SignalRow["payload"] }>(
        `SELECT id, category_id, severity, title, payload FROM signals WHERE org_id = $1 AND id = ANY($2::text[])`,
        [orgId, missing.map((l) => l.signal_id)]
      );
      const byId = new Map(sig.rows.map((x) => [x.id, x]));
      for (const l of missing) {
        const x = byId.get(l.signal_id);
        if (!x) continue; // bağlı sinyal yoksa (silinmiş) uydurulmaz
        entries.push({
          role: "supporting",
          signalId: x.id,
          categoryId: x.category_id,
          rule: x.payload.rule ?? null,
          severity: x.severity,
          title: x.title,
          titleKey: (x.payload as { titleKey?: string }).titleKey ?? null,
          titleParams: (x.payload as { titleParams?: Record<string, unknown> }).titleParams ?? null,
          confidence: null,
          priority: null,
          observationId: x.payload.observationId ?? null,
          metricValue: x.payload.metricValue ?? null,
          formula: x.payload.formula ?? x.payload.method?.engine ?? null,
          observed: x.payload.observed ?? null,
          attachedLater: l.link_reason !== LINK_REASON_PRIMARY && l.link_reason !== LINK_REASON_SUPPORTING,
          reconciledFromLink: true,
        });
        addedSignalIds.push(x.id);
      }
    }
    // Karar verilmiş/kapanmış vakada önem değişmez (karar anındaki kayıt korunur).
    const severity =
      c.status === "open" ? worstSeverity([c.severity, ...entries.map((e) => e.severity)]) : c.severity;
    const rendered = renderMergedCase(c.payload, entries, severity);
    const fields = ["mergedSignals", "evidence", "businessImpact", "confidenceRationale", "severity"] as const;
    const changed = fields.filter((f) => JSON.stringify(rendered[f] ?? null) !== JSON.stringify(c.payload[f] ?? null));
    if (changed.length === 0) continue;
    const previous = Object.fromEntries(changed.map((f) => [f, c.payload[f] ?? null]));
    const history = Array.isArray(c.payload.reconciliations) ? (c.payload.reconciliations as unknown[]) : [];
    const next = {
      ...rendered,
      reconciliations: [
        ...history,
        { version: CASE_RECONCILE_VERSION, at: now.toISOString(), caseStatus: c.status, addedSignalIds, changed, previous },
      ],
    };
    await tx.query(
      `UPDATE decision_cases SET severity = $3, payload = $4::jsonb WHERE org_id = $1 AND id = $2`,
      [orgId, c.id, severity, JSON.stringify(next)]
    );
    await recordAuditEventInTransaction(tx, {
      orgId,
      actor: "ABYS KPI motoru",
      type: "decision_case_merge_reconciled",
      summary: `Birleşik vaka içeriği bağlı sinyallerle uzlaştırıldı: ${c.title}`,
      detail: JSON.stringify({ caseId: c.id, status: c.status, addedSignalIds, changed, version: CASE_RECONCILE_VERSION }),
    });
    result.updated++;
    result.cases.push({ id: c.id, status: c.status, addedSignalIds, changed });
  }
  return result;
}

function buildAnomalyOrigin(signal: SignalRow): Record<string, unknown> {
  return {
    kind: "kpi_signal",
    signalId: signal.id,
    observationId: signal.payload.observationId ?? null,
    label: signal.payload.label,
    datasetId: signal.dataset_id,
    datasetLabel: signal.dataset_label,
    classification: signal.payload.classification,
    classificationReason: signal.payload.classificationReason ?? null,
    metricValue: signal.payload.metricValue,
    baseline: signal.payload.baseline,
    score: signal.payload.score,
    direction: signal.payload.direction,
    sampleSize: signal.payload.sampleSize ?? null,
    seriesPoints: signal.payload.seriesPoints ?? null,
    entity: signal.payload.series?.entity ?? null,
    externalId: signal.payload.series?.externalId ?? null,
    period: signal.payload.series?.period ?? null,
    periodKnown: signal.payload.series?.periodKnown ?? false,
    reportingFrequency: signal.payload.series?.reportingFrequency ?? null,
    definitionHash: signal.payload.series?.definitionHash ?? null,
    definitionVersion: signal.payload.series?.definitionVersion ?? null,
    definitionUnit: signal.payload.series?.definitionUnit ?? null,
    scopeVerified: signal.payload.series?.scopeVerified ?? false,
    definitionVerified: signal.payload.series?.definitionVerified ?? false,
    formulaVersion:
      signal.definition_source_ref ?? (signal.definition_source === "manual" ? "manual" : "unknown"),
    formulaText: signal.formula_text,
    method: signal.payload.method ?? null,
  };
}

async function linkSignal(tx: Queryable, orgId: string, caseId: string, signalId: string, reason: string) {
  await tx.query(
    `INSERT INTO decision_case_signals
       (id, org_id, case_id, signal_id, link_reason, linked_by_id, linked_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (org_id, case_id, signal_id) DO NOTHING`,
    [`${caseId}-${signalId}`.slice(0, 60), orgId, caseId, signalId, reason, "abys-kpi-engine", "ABYS KPI motoru"]
  );
}

/**
 * Sinyal başlığı "KPI riski: <KPI> — <gerekçe>" biçimindedir; vaka metninde KPI adı
 * zaten geçtiği için yalnızca gerekçe kullanılır (başlık tekrarı ve eksik nokta olmaz).
 */
function signalReason(title: string): string {
  const parts = title.split(" — ");
  const reason = (parts.length > 1 ? parts.slice(1).join(" — ") : title).trim();
  return reason.replace(/[.\s]+$/, "");
}
