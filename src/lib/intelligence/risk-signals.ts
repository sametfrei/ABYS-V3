import { inferKpiDirection, type KpiDirection } from "@/lib/kpi-direction";
import { computeConfidence, type ConfidenceResult } from "./confidence";

/**
 * VERİ → RİSK bağlantısının saf çekirdeği. Girdi: KPI gözlem serileri ve
 * tanımları. Çıktı: kural kimliği, eşik/formül ve kanıt referanslı risk
 * sinyalleri. Veritabanı, saat, ağ, rastgelelik yok; "şimdi" `asOf` ile gelir.
 * Nedensellik iddia edilmez; sinyaller istatistiksel/eşik gözlemidir.
 */

export const RISK_SIGNAL_ENGINE_VERSION = "risk-signals-v1";

export type RiskRule = "threshold" | "trend" | "anomaly";
export type RiskSeverity = "critical" | "warning" | "info";

export interface KpiObservationPoint {
  /** gözlem kimliği (kpi_values.id vb.) */
  id: string;
  value: number;
  /** ISO zaman damgası */
  at: string;
}

export interface KpiRiskDefinition {
  unit?: string | null;
  target?: number | null;
  warnThreshold?: number | null;
  criticalThreshold?: number | null;
  /** Verilmezse eşiklerden çıkarılır; çıkarılamazsa yönlü kurallar `info` üretir. */
  direction?: KpiDirection | null;
}

export interface KpiObservationSeries {
  kpiId: string;
  label: string;
  datasetId: string;
  unit?: string | null;
  /** Kapsamı doğrulanmamış seri "inference" kanıtı sayılır. */
  scopeVerified?: boolean;
  points: KpiObservationPoint[];
  definition?: KpiRiskDefinition | null;
}

export interface RiskSignalParams {
  /** Trend penceresi (son N nokta). */
  trendWindow: number;
  /** Trend: pencere boyunca bağıl değişim eşiği (warning, critical). */
  trendWarnPct: number;
  trendCriticalPct: number;
  /** Anomali: taban çizgisi için asgari nokta ve z eşikleri. */
  anomalyMinBaseline: number;
  anomalyWarnZ: number;
  anomalyCriticalZ: number;
  maxAgeDays: number;
}

export const DEFAULT_RISK_PARAMS: RiskSignalParams = {
  trendWindow: 6,
  trendWarnPct: 10,
  trendCriticalPct: 25,
  anomalyMinBaseline: 5,
  anomalyWarnZ: 3,
  anomalyCriticalZ: 4,
  maxAgeDays: 45,
};

export interface RiskEvidenceRef {
  datasetId: string;
  kpiId: string;
  observationIds: string[];
}

export interface RiskSignal {
  id: string;
  kpiId: string;
  label: string;
  rule: RiskRule;
  ruleId: string;
  severity: RiskSeverity;
  title: string;
  /** Dil bağımsız başlık şablonu (src/lib/server-text-i18n.ts) ve parametreleri. */
  titleKey?: string;
  titleParams?: Record<string, string | number | boolean | null>;
  /** İnsan okunur kural/formül ve girdiler; yeniden türetilebilir. */
  formula: string;
  observed: Record<string, number | string | null>;
  direction: KpiDirection | null;
  evidence: RiskEvidenceRef;
  confidence: ConfidenceResult;
  limits: string[];
}

export interface SkippedSeries {
  kpiId: string;
  reason: "no_points" | "unit_mismatch" | "non_finite_values";
  detail: string;
}

export interface RiskSignalResult {
  engineVersion: string;
  params: RiskSignalParams;
  asOf: string;
  signals: RiskSignal[];
  skipped: SkippedSeries[];
}

const round = (v: number) => Math.round(v * 10000) / 10000;
/** Başlıkta okunur sayı: Türkçe ondalık, en fazla 1 hane (ham değer `observed` içinde kalır). */
const display = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
/** Eşik karşılaştırmasında değer kaybı olmadan (en fazla 4 hane) Türkçe sayı. */
const displayExact = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 4, useGrouping: false });
const RANK: Record<RiskSeverity, number> = { critical: 0, warning: 1, info: 2 };

type Outcome = "adverse" | "benign" | "neutral";
interface Candidate {
  rule: RiskRule;
  ruleId: string;
  severity: RiskSeverity;
  title: string;
  titleKey?: string;
  titleParams?: Record<string, string | number | boolean | null>;
  formula: string;
  observed: Record<string, number | string | null>;
  outcome: Outcome;
  observationIds: string[];
}

export function ols(values: number[]): { slope: number; mean: number } {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const xMean = (n - 1) / 2;
  let num = 0;
  let den = 0;
  values.forEach((v, i) => {
    num += (i - xMean) * (v - mean);
    den += (i - xMean) ** 2;
  });
  return { slope: den === 0 ? 0 : num / den, mean };
}

function thresholdRule(latest: KpiObservationPoint, def: KpiRiskDefinition, direction: KpiDirection | null): Candidate | null {
  const warn = def.warnThreshold ?? null;
  const crit = def.criticalThreshold ?? null;
  const target = def.target ?? null;
  if (direction === null) return null;
  const worse = (v: number, ref: number) => (direction === "lower_is_better" ? v >= ref : v <= ref);
  const op = direction === "lower_is_better" ? ">=" : "<=";
  const v = latest.value;
  let severity: RiskSeverity | null = null;
  let ref: number | null = null;
  let level = "";
  if (crit !== null && worse(v, crit)) { severity = "critical"; ref = crit; level = "kritik eşik"; }
  else if (warn !== null && worse(v, warn)) { severity = "warning"; ref = warn; level = "uyarı eşiği"; }
  else if (target !== null && (direction === "lower_is_better" ? v > target : v < target)) { severity = "info"; ref = target; level = "hedef"; }
  if (severity === null || ref === null) {
    return { rule: "threshold", ruleId: "threshold.latest_vs_limit", severity: "info", title: "", formula: "", observed: { latest: v }, outcome: "neutral", observationIds: [latest.id] };
  }
  return {
    rule: "threshold",
    ruleId: "threshold.latest_vs_limit",
    severity,
    title: `Son değer ${level} aşıldı (${displayExact(v)} ${op} ${displayExact(ref)})`,
    titleKey: "signal.threshold",
    titleParams: { level: severity === "critical" ? "critical" : severity === "warning" ? "warning" : "target", value: v, op, limit: ref },
    formula: `son_değer ${op} ${level} (${ref}); yön=${direction}`,
    observed: { latest: v, limit: ref, gap: round(v - ref) },
    outcome: "adverse",
    observationIds: [latest.id],
  };
}

/**
 * Bir seri kümesini değerlendirir. `asOf` ISO zaman damgasıdır (enjekte edilir).
 */
export function detectRiskSignals(
  series: KpiObservationSeries[],
  asOf: string,
  overrides: Partial<RiskSignalParams> = {}
): RiskSignalResult {
  const params = { ...DEFAULT_RISK_PARAMS, ...overrides };
  const asOfMs = Date.parse(asOf);
  const signals: RiskSignal[] = [];
  const skipped: SkippedSeries[] = [];

  for (const s of series) {
    if (s.points.length === 0) {
      skipped.push({ kpiId: s.kpiId, reason: "no_points", detail: "Gözlem yok." });
      continue;
    }
    const defUnit = s.definition?.unit?.trim().toLowerCase() || null;
    const serUnit = s.unit?.trim().toLowerCase() || null;
    if (defUnit && serUnit && defUnit !== serUnit) {
      skipped.push({ kpiId: s.kpiId, reason: "unit_mismatch", detail: `Seri birimi "${s.unit}" ile tanım birimi "${s.definition?.unit}" uyuşmuyor; kurallar çalıştırılmadı.` });
      continue;
    }
    if (s.points.some((p) => !Number.isFinite(p.value))) {
      skipped.push({ kpiId: s.kpiId, reason: "non_finite_values", detail: "Sayısal olmayan değer var." });
      continue;
    }
    const pts = s.points
      .map((p, i) => ({ p, i, t: Date.parse(p.at) }))
      .sort((a, b) => (a.t - b.t) || (a.i - b.i))
      .map((x) => x.p);
    const latest = pts[pts.length - 1];
    const def = s.definition ?? {};
    const direction: KpiDirection | null =
      def.direction ?? inferKpiDirection(def.warnThreshold ?? null, def.criticalThreshold ?? null, def.target ?? null);

    const candidates: Candidate[] = [];

    const th = thresholdRule(latest, def, direction);
    if (th) candidates.push(th);

    // Trend: son N noktada OLS eğimi; pencere boyunca bağıl değişim.
    const win = pts.slice(-params.trendWindow);
    if (win.length >= 3) {
      const { slope, mean } = ols(win.map((p) => p.value));
      if (slope !== 0 && mean !== 0) {
        const pct = (slope * (win.length - 1) / Math.abs(mean)) * 100;
        const abs = Math.abs(pct);
        const adverse = direction === null ? null : direction === "lower_is_better" ? slope > 0 : slope < 0;
        if (abs >= params.trendWarnPct) {
          const sev: RiskSeverity = adverse === true ? (abs >= params.trendCriticalPct ? "critical" : "warning") : "info";
          candidates.push({
            rule: "trend",
            ruleId: "trend.ols_slope_window",
            severity: sev,
            title: `Son ${win.length} gözlemde ${pct > 0 ? "yükselen" : "düşen"} eğilim (%${display(pct)})`,
            titleKey: "signal.trend",
            titleParams: { window: win.length, rising: pct > 0, pct: round(pct) },
            formula: `OLS eğimi × (n−1) / |ortalama| × 100; n=${win.length}; eşikler %${params.trendWarnPct}/%${params.trendCriticalPct}`,
            observed: { slope: round(slope), mean: round(mean), windowChangePct: round(pct), n: win.length },
            outcome: adverse === true ? "adverse" : adverse === false ? "benign" : "neutral",
            observationIds: win.map((p) => p.id),
          });
        }
      }
    }

    // Anomali: son değerin önceki noktalara göre z-skoru (örneklem std, n−1).
    const base = pts.slice(-1 - params.trendWindow * 4, -1);
    if (base.length >= params.anomalyMinBaseline) {
      const vals = base.map((p) => p.value);
      const m = vals.reduce((a, b) => a + b, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / (vals.length - 1));
      if (sd > 0) {
        const z = (latest.value - m) / sd;
        if (Math.abs(z) >= params.anomalyWarnZ) {
          const adverse = direction === null ? null : direction === "lower_is_better" ? z > 0 : z < 0;
          const sev: RiskSeverity = adverse === true ? (Math.abs(z) >= params.anomalyCriticalZ ? "critical" : "warning") : "info";
          candidates.push({
            rule: "anomaly",
            ruleId: "anomaly.zscore_latest",
            severity: sev,
            title: `Son değer olağan aralığın dışında (z=${display(z)})`,
            titleKey: "signal.anomalyZ",
            titleParams: { z: round(z) },
            formula: `z = (son − ortalama) / std; taban n=${base.length}; |z| ≥ ${params.anomalyWarnZ} uyarı, ≥ ${params.anomalyCriticalZ} kritik`,
            observed: { z: round(z), baselineMean: round(m), baselineStd: round(sd), latest: latest.value, baselineN: base.length },
            outcome: adverse === true ? "adverse" : adverse === false ? "benign" : "neutral",
            observationIds: [...base.map((p) => p.id), latest.id],
          });
        }
      }
    }

    const supports = candidates.filter((c) => c.outcome === "adverse" && c.title !== "").length;
    const contradicts = candidates.filter((c) => c.outcome === "benign").length;
    const ageDays = Number.isFinite(asOfMs) && Number.isFinite(Date.parse(latest.at)) ? (asOfMs - Date.parse(latest.at)) / 86_400_000 : null;
    const reliability = s.scopeVerified === false ? "inference" : "verified";
    const confidence = computeConfidence({
      evidence: pts.slice(-12).map(() => ({ reliability, scope: "organization" as const })),
      coverage: { requiredKpis: 1, presentKpis: 1 },
      dataAgeDays: ageDays,
      maxAgeDays: params.maxAgeDays,
      agreement: { supports, contradicts },
    });

    for (const c of candidates) {
      if (c.title === "") continue; // eşik yok/aşılmadı
      signals.push({
        id: `${s.kpiId}:${c.rule}`,
        kpiId: s.kpiId,
        label: s.label,
        rule: c.rule,
        ruleId: c.ruleId,
        severity: c.severity,
        title: c.title,
        titleKey: c.titleKey,
        titleParams: c.titleParams,
        formula: c.formula,
        observed: c.observed,
        direction,
        evidence: { datasetId: s.datasetId, kpiId: s.kpiId, observationIds: c.observationIds },
        confidence,
        limits: [
          "İstatistiksel/eşik gözlemidir; nedensellik veya tahmin doğruluğu iddia etmez.",
          ...(direction === null ? ["KPI yönü bilinmiyor; şiddet en çok 'info'."] : []),
          ...(s.points.length < 6 ? [`Yalnızca ${s.points.length} gözlem var; trend/anomali kısıtlı.`] : []),
        ],
      });
    }
  }

  signals.sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.id.localeCompare(b.id));
  return { engineVersion: RISK_SIGNAL_ENGINE_VERSION, params, asOf, signals, skipped };
}
