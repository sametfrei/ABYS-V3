import type { SignalCore } from "../signal";
import { signalPayload } from "../signal";
import { SOURCE_LICENSES, type ExternalDraft } from "../types";

type LicensedProvider = keyof typeof SOURCE_LICENSES;

export interface DraftInput {
  externalId: string;
  topic: string;
  geography: string;
  summary: string;
  publishedAt: string;
  observedAt: string;
  validFrom?: string | null;
  validTo?: string | null;
  /** Kurumdan BAĞIMSIZ temel ilgililik (kuruma özgü puan okuma anında hesaplanır; mükerrer kontrolü kararlı kalır). */
  relevance: number;
  confidence: number;
  sourceUri: string;
  core: SignalCore;
  extra?: Record<string, unknown>;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const httpsOr = (u: string, fallback: string) => {
  try { return new URL(u).protocol === "https:" ? u : fallback; } catch { return fallback; }
};

/** Ortak sinyal standardında dış bağlam taslağı (aday gözlem). Lisans/atıf her zaman kaynak kaydından gelir. */
export function makeDraft(provider: LicensedProvider, d: DraftInput): ExternalDraft {
  const lic = SOURCE_LICENSES[provider];
  return {
    source: { provider: lic.provider, category: lic.category, name: lic.name, sourceUri: lic.sourceUri, licenseId: lic.licenseId, licenseUrl: lic.licenseUrl, termsUrl: lic.termsUrl, attributionText: lic.attributionText, accessMode: "api" },
    observation: {
      externalId: d.externalId.slice(0, 240),
      topic: d.topic.replace(/\s+/g, " ").trim().slice(0, 160) || "(başlıksız)",
      geography: (d.geography || "Belirsiz").slice(0, 160),
      summary: d.summary.replace(/\s+/g, " ").trim().slice(0, 1500) || d.topic.slice(0, 160),
      publishedAt: d.publishedAt,
      observedAt: d.observedAt,
      validFrom: d.validFrom ?? null,
      validTo: d.validTo ?? null,
      relevanceScore: clamp01(d.relevance),
      confidence: clamp01(d.confidence),
      sourceUri: httpsOr(d.sourceUri, lic.sourceUri),
      payload: signalPayload({ ...d.core, originalRef: { id: d.core.originalRef.id.slice(0, 120), url: httpsOr(d.core.originalRef.url, lic.sourceUri) } }, d.extra ?? {}),
    },
  };
}

export const isoOrNull = (v: unknown): string | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
