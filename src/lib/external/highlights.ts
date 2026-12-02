import { EVIDENCE_LABELS, getScoredSignals, pickHighlights, signalView, type ScoredSignal } from "./intelligence";
import { EVIDENCE_DISCLAIMERS } from "./relevance";
import type { ExternalEvidenceLevel, ExternalProviderId } from "./types";

/**
 * 30 Seconds to Clarity: ham kayıt yığını değil, kararı etkileyebilecek EN FAZLA 3–5 dış gelişme.
 * Sıralama `intelligence.ts` içindeki açıklanabilir kurallarla yapılır; sayısal tahmine GİRMEZ.
 */

export interface ExternalHighlight {
  id: string;
  provider: ExternalProviderId;
  category: string;
  headline: string;
  summary: string;
  geography: string;
  geographyBasis: string | null;
  evidenceLevel: ExternalEvidenceLevel;
  evidenceLabel: string;
  disclaimer: string;
  confidence: number;
  relevance: number;
  score: number;
  publishedAt: string;
  observedAt: string;
  retrievedAt: string;
  validTo: string | null;
  reviewStatus: "candidate" | "accepted";
  source: { name: string; uri: string; observationUri: string; licenseId: string; licenseUrl: string | null; attributionText: string };
  whyRelevant: string;
  scenarioHint: string | null;
  /** Kaynak beyanı / ABYS çıkarımı ayrımıyla ayrıntılı görünüm. */
  detail: ReturnType<typeof signalView>;
  /** Sayısal tahmine girdi değildir. */
  usedInNumericForecast: false;
}

function toHighlight(s: ScoredSignal): ExternalHighlight {
  return {
    id: s.id, provider: s.provider as ExternalProviderId, category: s.category, headline: s.headline, summary: s.summary, geography: s.geography,
    geographyBasis: s.geographyBasis, evidenceLevel: s.evidenceLevel, evidenceLabel: EVIDENCE_LABELS[s.evidenceLevel], disclaimer: EVIDENCE_DISCLAIMERS[s.evidenceLevel],
    confidence: s.confidence, relevance: s.relevance, score: s.score, publishedAt: s.publishedAt, observedAt: s.observedAt, retrievedAt: s.retrievedAt, validTo: s.validTo,
    reviewStatus: s.reviewStatus === "accepted" ? "accepted" : "candidate",
    source: { name: s.sourceName, uri: s.sourceUrl, observationUri: s.originalRef.url, licenseId: s.license.id, licenseUrl: s.license.url, attributionText: s.license.attribution },
    whyRelevant: s.reasons.join("; ") || "Genel dış bağlam", scenarioHint: s.scenarioHint, detail: signalView(s), usedInNumericForecast: false,
  };
}

export async function getExternalHighlights(orgId: string, options: { limit?: number; now?: Date } = {}): Promise<{ items: ExternalHighlight[]; totalCandidates: number; generatedAt: string; note: string }> {
  const now = options.now ?? new Date();
  const limit = Math.max(1, Math.min(5, options.limit ?? 5));
  const { signals } = await getScoredSignals(orgId, { now, limit: 500 });
  return {
    items: pickHighlights(signals, limit).map(toHighlight),
    totalCandidates: signals.length,
    generatedAt: now.toISOString(),
    note: "Dış gelişmeler karar BAĞLAMIDIR: sayısal tahminlere girmez, otomatik kabul edilmez. Haberler doğrulanmamıştır; hava bir tahmindir; istatistikler dönemseldir. Etki ve ilgililik ABYS çıkarımıdır.",
  };
}

export interface ForecastExternalContext {
  /** Sabit false: dış veri sayısal tahmine girmez; deterministik motor tek başına temel tahmini üretir. */
  numericForecastAffected: false;
  role: "context_and_scenario_input";
  items: Pick<ExternalHighlight, "id" | "provider" | "category" | "headline" | "evidenceLevel" | "evidenceLabel" | "disclaimer" | "confidence" | "reviewStatus" | "publishedAt" | "whyRelevant" | "scenarioHint" | "source">[];
  note: string;
}

/** Tahmin yanıtına eklenen bağlam. Hata/kapalı durumda boş döner; asla fırlatmaz. */
export async function getForecastExternalContext(orgId: string): Promise<ForecastExternalContext> {
  const base = { numericForecastAffected: false as const, role: "context_and_scenario_input" as const };
  try {
    const h = await getExternalHighlights(orgId, { limit: 3 });
    return {
      ...base,
      items: h.items.map((i) => ({ id: i.id, provider: i.provider, category: i.category, headline: i.headline, evidenceLevel: i.evidenceLevel, evidenceLabel: i.evidenceLabel, disclaimer: i.disclaimer, confidence: i.confidence, reviewStatus: i.reviewStatus, publishedAt: i.publishedAt, whyRelevant: i.whyRelevant, scenarioHint: i.scenarioHint, source: i.source })),
      note: "Dış gelişmeler tahmin sayılarına dahil EDİLMEZ; yalnızca risk/senaryo bağlamıdır. Sayısal ağırlık, geriye dönük test edilmeden verilmez.",
    };
  } catch {
    return { ...base, items: [], note: "Dış bağlam okunamadı; tahmin yalnızca iç verilerle üretildi." };
  }
}
