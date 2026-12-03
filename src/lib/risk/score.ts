/**
 * VERİ → RİSK → KARAR hattının birleşik risk skoru (saf, deterministik).
 *
 * Her sinyal için:
 *   skor = 100 × önem ağırlığı × güven(0–1) × yakınlık × iş etkisi
 *   önem ağırlığı: critical 1, warning 0.6, info 0.2
 *   yakınlık: mevcut ihlal → 1; tahmin → max(0.1, 1 − günEşiğe / ufuk)
 *   iş etkisi: [0,1] aralığına kırpılır; verilmezse 1
 * KPI skoru = o KPI'nın sinyal skorlarının en büyüğü (en yüksek skorlu sinyal
 * bileşen olarak açıklanır; eşitlikte sinyal kimliği küçük olan). Alan skoru
 * KPI skorlarının noisy-OR birleşimidir: 100 × (1 − Π(1 − s/100)).
 * Bu skor önceliklendirme sırasıdır; olasılık veya tahmin doğruluğu iddiası
 * değildir. Veritabanı/saat/rastgelelik yok.
 */

export const RISK_SCORE_ENGINE_VERSION = "risk-score-v1";

export type RiskScoreSeverity = "critical" | "warning" | "info";
export type RiskScoreKind =
  | "threshold"
  | "trend"
  | "anomaly"
  | "forecast_breach"
  | "kpi_anomaly";

export const SEVERITY_WEIGHT: Record<RiskScoreSeverity, number> = {
  critical: 1,
  warning: 0.6,
  info: 0.2,
};
export const IMMINENCE_FLOOR = 0.1;

export interface RiskScoreSignalInput {
  signalId: string;
  /** Aynı KPI serisinin sinyallerini bir araya getiren kararlı anahtar. */
  kpiKey: string;
  kpiLabel: string;
  areaId: string;
  kind: RiskScoreKind;
  severity: RiskScoreSeverity;
  /** 0–100 (computeConfidence skoru). */
  confidence: number;
  daysToBreach?: number | null;
  horizonDays?: number | null;
  /** [0,1]; verilmezse 1. */
  impactWeight?: number | null;
  datasetId?: string | null;
  observationIds?: string[];
  decisionCaseId?: string | null;
}

export interface RiskScoreComponents {
  severityWeight: number;
  confidence: number;
  imminence: number;
  impact: number;
  /** Çarpım (0–1). */
  product: number;
  score: number;
}

export interface ScoredSignal extends RiskScoreSignalInput {
  components: RiskScoreComponents;
}

export interface KpiRiskScore {
  kpiKey: string;
  kpiLabel: string;
  areaId: string;
  score: number;
  severity: RiskScoreSeverity;
  /** Skoru belirleyen sinyal. */
  topSignalId: string;
  components: RiskScoreComponents;
  explanation: string;
  signals: ScoredSignal[];
}

export interface AreaRiskScore {
  areaId: string;
  score: number;
  kpiCount: number;
  topKpiKey: string;
  explanation: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const SEV_RANK: Record<RiskScoreSeverity, number> = { critical: 0, warning: 1, info: 2 };

export function scoreSignal(input: RiskScoreSignalInput): ScoredSignal {
  const severityWeight = SEVERITY_WEIGHT[input.severity];
  const confidence = clamp(Number.isFinite(input.confidence) ? input.confidence : 0, 0, 100) / 100;
  let imminence = 1;
  if (input.kind === "forecast_breach") {
    const days = input.daysToBreach;
    const horizon = input.horizonDays;
    imminence =
      typeof days === "number" && typeof horizon === "number" && horizon > 0 && Number.isFinite(days)
        ? clamp(1 - days / horizon, IMMINENCE_FLOOR, 1)
        : IMMINENCE_FLOOR;
  }
  const impact = clamp(
    typeof input.impactWeight === "number" && Number.isFinite(input.impactWeight) ? input.impactWeight : 1,
    0,
    1
  );
  const product = severityWeight * confidence * imminence * impact;
  return {
    ...input,
    components: {
      severityWeight,
      confidence: round2(confidence),
      imminence: round2(imminence),
      impact,
      product: Math.round(product * 10000) / 10000,
      score: round2(product * 100),
    },
  };
}

export function scoreKpis(signals: RiskScoreSignalInput[]): KpiRiskScore[] {
  const groups = new Map<string, ScoredSignal[]>();
  for (const s of signals.map(scoreSignal)) {
    const list = groups.get(s.kpiKey) ?? [];
    list.push(s);
    groups.set(s.kpiKey, list);
  }
  const out: KpiRiskScore[] = [];
  for (const [kpiKey, list] of groups) {
    const sorted = [...list].sort(
      (a, b) => b.components.score - a.components.score || a.signalId.localeCompare(b.signalId)
    );
    const top = sorted[0];
    const severity = [...list].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity])[0].severity;
    const c = top.components;
    out.push({
      kpiKey,
      kpiLabel: top.kpiLabel,
      areaId: top.areaId,
      score: c.score,
      severity,
      topSignalId: top.signalId,
      components: c,
      explanation:
        `skor ${c.score} = 100 × önem ${c.severityWeight} × güven ${c.confidence} × ` +
        `yakınlık ${c.imminence} × etki ${c.impact} (${top.kind}); ${list.length} sinyalin en yükseği.`,
      signals: sorted,
    });
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      SEV_RANK[a.severity] - SEV_RANK[b.severity] ||
      a.kpiKey.localeCompare(b.kpiKey)
  );
}

export function aggregateAreas(kpis: KpiRiskScore[]): AreaRiskScore[] {
  const groups = new Map<string, KpiRiskScore[]>();
  for (const k of kpis) {
    const list = groups.get(k.areaId) ?? [];
    list.push(k);
    groups.set(k.areaId, list);
  }
  const out: AreaRiskScore[] = [];
  for (const [areaId, list] of groups) {
    const survival = list.reduce((p, k) => p * (1 - clamp(k.score, 0, 100) / 100), 1);
    const top = [...list].sort((a, b) => b.score - a.score || a.kpiKey.localeCompare(b.kpiKey))[0];
    out.push({
      areaId,
      score: round2((1 - survival) * 100),
      kpiCount: list.length,
      topKpiKey: top.kpiKey,
      explanation: `noisy-OR: 100 × (1 − Π(1 − skor/100)) ${list.length} KPI üzerinde; en yüksek: ${top.kpiLabel} (${top.score}).`,
    });
  }
  return out.sort((a, b) => b.score - a.score || a.areaId.localeCompare(b.areaId));
}
