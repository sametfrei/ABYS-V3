import {
  aggregateAreas,
  RISK_SCORE_ENGINE_VERSION,
  scoreKpis,
  type AreaRiskScore,
  type RiskScoreComponents,
  type RiskScoreKind,
  type RiskScoreSeverity,
  type RiskScoreSignalInput,
} from "./score";

/** Tahmin-aşımı sinyalinin UI'da gösterilen ayrıntısı (yalnızca forecast_breach). */
export interface RiskForecastDetail {
  predicted: number | null;
  p10: number | null;
  p90: number | null;
  model: string | null;
  backtestMae: number | null;
  backtestMape: number | null;
  backtestPoints: number | null;
  evidenceLevel: string | null;
}

/** /api/risk yanıt sözleşmesi (UI bu tipi tüketir). */
export interface RiskEvidenceLink {
  type: "signal" | "dataset" | "observation" | "decision_case";
  id: string;
}

export interface RiskApiSignal {
  signalId: string;
  kind: RiskScoreKind;
  categoryId: string;
  severity: RiskScoreSeverity;
  title: string;
  score: number;
  components: RiskScoreComponents;
  /** 0–100 */
  confidence: number;
  daysToBreach: number | null;
  horizonDays: number | null;
  datasetId: string | null;
  observationIds: string[];
  decisionCaseId: string | null;
  /** Yalnızca tahmin-aşımı sinyallerinde: tahmin, p10–p90 aralığı, model ve geriye dönük hata. */
  forecast: RiskForecastDetail | null;
}

export interface RiskApiItem {
  rank: number;
  kpiKey: string;
  kpiLabel: string;
  areaId: string;
  score: number;
  severity: RiskScoreSeverity;
  explanation: string;
  components: RiskScoreComponents;
  topSignalId: string;
  signals: RiskApiSignal[];
  linkedSignalIds: string[];
  /** İlk bağlı karar vakası (varsa). */
  decisionCaseId: string | null;
  evidenceLinks: RiskEvidenceLink[];
}

export interface RiskApiResponse {
  engineVersion: string;
  generatedFor: { orgId: string };
  items: RiskApiItem[];
  areas: AreaRiskScore[];
  total: number;
  empty: boolean;
  emptyReason: "no_open_risk_signals" | null;
  /** Yalnızca boş yanıtta: riske girmeyen bilgi düzeyi açık sinyal sayısı. */
  infoSignals?: number;
  limits: string[];
}

export interface RiskSignalViewInput extends RiskScoreSignalInput {
  forecast?: RiskForecastDetail | null;
  title: string;
  categoryId: string;
}

export const RISK_API_LIMITS = [
  "Skor önceliklendirme sırasıdır; olasılık veya tahmin doğruluğu değildir.",
  "Eşik, trend, anomali ve tahmin sinyalleri nedensellik kanıtı değildir.",
];

export function buildRiskResponse(orgId: string, views: RiskSignalViewInput[], limit = 20): RiskApiResponse {
  const byId = new Map(views.map((v) => [v.signalId, v]));
  const kpis = scoreKpis(views);
  const items: RiskApiItem[] = kpis.slice(0, Math.max(1, limit)).map((k, i) => {
    const signals: RiskApiSignal[] = k.signals.map((s) => {
      const v = byId.get(s.signalId)!;
      return {
        signalId: s.signalId,
        kind: s.kind,
        categoryId: v.categoryId,
        severity: s.severity,
        title: v.title,
        score: s.components.score,
        components: s.components,
        confidence: s.confidence,
        daysToBreach: s.daysToBreach ?? null,
        horizonDays: s.horizonDays ?? null,
        datasetId: s.datasetId ?? null,
        observationIds: s.observationIds ?? [],
        decisionCaseId: s.decisionCaseId ?? null,
        forecast: v.forecast ?? null,
      };
    });
    const links: RiskEvidenceLink[] = [];
    const seen = new Set<string>();
    const push = (type: RiskEvidenceLink["type"], id: string | null | undefined) => {
      if (!id || seen.has(`${type}:${id}`)) return;
      seen.add(`${type}:${id}`);
      links.push({ type, id });
    };
    for (const s of signals) {
      push("signal", s.signalId);
      push("dataset", s.datasetId);
      s.observationIds.forEach((o) => push("observation", o));
      push("decision_case", s.decisionCaseId);
    }
    const caseId = signals.find((s) => s.decisionCaseId)?.decisionCaseId ?? null;
    return {
      rank: i + 1,
      kpiKey: k.kpiKey,
      kpiLabel: k.kpiLabel,
      areaId: k.areaId,
      score: k.score,
      severity: k.severity,
      explanation: k.explanation,
      components: k.components,
      topSignalId: k.topSignalId,
      signals,
      linkedSignalIds: signals.map((s) => s.signalId),
      decisionCaseId: caseId,
      evidenceLinks: links,
    };
  });
  return {
    engineVersion: RISK_SCORE_ENGINE_VERSION,
    generatedFor: { orgId },
    items,
    areas: aggregateAreas(kpis),
    total: kpis.length,
    empty: kpis.length === 0,
    emptyReason: kpis.length === 0 ? "no_open_risk_signals" : null,
    limits: RISK_API_LIMITS,
  };
}
