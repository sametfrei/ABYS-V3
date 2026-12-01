import { listProviderObservations } from "@/lib/db/repos/external-context";
import { EVIDENCE_DISCLAIMERS, getOrgExternalProfile, recencyFactor } from "./relevance";
import { SOURCE_LICENSES, type ExternalEvidenceLevel } from "./types";

/**
 * 30 Seconds to Clarity: ham haber yığını değil, kararı etkileyebilecek EN FAZLA 3–5 dış gelişme.
 * Sıralama kural tabanlı ve açıklanabilirdir; sayısal tahmine GİRMEZ (bağlam/risk göstergesi/senaryo girdisi).
 */

export interface ExternalHighlight {
  id: string;
  provider: "weatherapi" | "gdelt" | "worldbank";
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
  /** Sayısal tahmine girdi değildir. */
  usedInNumericForecast: false;
}

const PROVIDER_BY_SOURCE: Record<string, ExternalHighlight["provider"]> = {
  [SOURCE_LICENSES.weatherapi.provider]: "weatherapi",
  [SOURCE_LICENSES.gdelt.provider]: "gdelt",
  [SOURCE_LICENSES.worldbank.provider]: "worldbank",
};

const EVIDENCE_LABELS: Record<ExternalEvidenceLevel, string> = {
  unverified_headline: "Doğrulanmamış haber başlığı",
  forecast: "Tahmin",
  official_alert: "Sağlayıcı hava uyarısı",
  official_statistic: "Resmî yıllık istatistik",
};

const SECTION_NAMES: Record<string, string> = { A: "tarım", B: "madencilik", C: "imalat", D: "enerji", F: "inşaat", G: "ticaret", H: "ulaştırma/lojistik", I: "turizm", J: "bilgi iletişim", K: "finans", Q: "sağlık", N: "idari hizmetler" };

export async function getExternalHighlights(orgId: string, options: { limit?: number; now?: Date } = {}): Promise<{ items: ExternalHighlight[]; totalCandidates: number; generatedAt: string; note: string }> {
  const now = options.now ?? new Date();
  const limit = Math.max(1, Math.min(5, options.limit ?? 5));
  const profile = await getOrgExternalProfile(orgId);
  const rows = await listProviderObservations(orgId, Object.keys(PROVIDER_BY_SOURCE), 400);
  const nowMs = now.getTime();
  const latestMacro = new Map<string, number>();
  for (const r of rows) {
    if (r.payload.kind === "macro_indicator") {
      const k = `${r.payload.countryIso3 ?? r.geography}:${r.payload.indicatorCode}`;
      latestMacro.set(k, Math.max(latestMacro.get(k) ?? 0, Number(r.payload.period) || 0));
    }
  }
  const candidates: ExternalHighlight[] = [];
  for (const r of rows) {
    const provider = PROVIDER_BY_SOURCE[r.provider];
    if (!provider) continue;
    const kind = String(r.payload.kind ?? "");
    const level = (r.payload.evidenceLevel as ExternalEvidenceLevel | undefined) ?? "unverified_headline";
    const observedMs = Date.parse(r.observedAt);
    // Güncellik penceresi: haber 72 sa, hava geçerlilik süresi içinde, makro yalnızca en güncel dönem.
    if (kind === "news_headline" && nowMs - Date.parse(r.publishedAt) > 72 * 3_600_000) continue;
    if ((kind === "weather_forecast" || kind === "weather_alert") && r.validTo && Date.parse(r.validTo) < nowMs) continue;
    if (kind === "macro_indicator" && Number(r.payload.period) < (latestMacro.get(`${r.payload.countryIso3 ?? r.geography}:${r.payload.indicatorCode}`) ?? 0)) continue;
    const recency = kind === "macro_indicator" ? 0.6 : recencyFactor(Date.parse(r.publishedAt) || observedMs, nowMs, kind === "news_headline" ? 72 : 72);
    const accepted = r.reviewStatus === "accepted";
    const score = r.relevanceScore * 0.5 + r.confidence * 0.2 + recency * 0.2 + (accepted ? 0.1 : 0);
    const sections = Array.isArray(r.payload.sections) ? (r.payload.sections as string[]) : [];
    const overlap = sections.filter((s) => profile.sections.includes(s));
    const why: string[] = [];
    if (overlap.length > 0) why.push(`Sektörünüzle (${overlap.map((s) => SECTION_NAMES[s] ?? s).join(", ")}) ilgili`);
    else if (profile.sections.length === 0) why.push("Sektörünüz tanımlı değil; genel ilgi puanı");
    if (r.payload.matchedWatchRegion === true) why.push("izlediğiniz bölgeyle eşleşiyor");
    if (kind === "weather_forecast" || kind === "weather_alert") why.push("tanımladığınız lokasyon için");
    if (kind === "macro_indicator") why.push("izlediğiniz ülke göstergesi");
    if (accepted) why.push("insan incelemesiyle kabul edildi");
    candidates.push({
      id: r.id, provider, category: String(r.payload.categoryLabel ?? r.payload.riskKind ?? r.payload.group ?? r.topic), headline: r.topic, summary: r.summary, geography: r.geography,
      geographyBasis: typeof r.payload.geographyBasis === "string" ? r.payload.geographyBasis : null,
      evidenceLevel: level, evidenceLabel: EVIDENCE_LABELS[level], disclaimer: EVIDENCE_DISCLAIMERS[level], confidence: r.confidence, relevance: r.relevanceScore, score,
      publishedAt: r.publishedAt, observedAt: r.observedAt, retrievedAt: r.retrievedAt, validTo: r.validTo, reviewStatus: accepted ? "accepted" : "candidate",
      source: { name: r.sourceName, uri: r.sourceUri, observationUri: r.sourceObservationUri, licenseId: r.licenseId, licenseUrl: r.licenseUrl, attributionText: r.attributionText },
      whyRelevant: why.join("; ") || "Genel dış bağlam",
      scenarioHint: typeof r.payload.scenarioHint === "string" ? r.payload.scenarioHint : null,
      usedInNumericForecast: false,
    });
  }
  candidates.sort((a, b) => b.score - a.score || b.publishedAt.localeCompare(a.publishedAt));
  // Çeşitlilik: aynı kategori/gösterge grubundan en fazla 2 madde.
  const perGroup = new Map<string, number>();
  const items: ExternalHighlight[] = [];
  for (const c of candidates) {
    const g = `${c.provider}:${c.category}`;
    if ((perGroup.get(g) ?? 0) >= 2) continue;
    perGroup.set(g, (perGroup.get(g) ?? 0) + 1);
    items.push(c);
    if (items.length >= limit) break;
  }
  return {
    items,
    totalCandidates: candidates.length,
    generatedAt: now.toISOString(),
    note: "Dış gelişmeler karar BAĞLAMIDIR: sayısal tahminlere girmez, otomatik kabul edilmez. Haberler doğrulanmamıştır; hava bir tahmindir; makro göstergeler yıllıktır.",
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
