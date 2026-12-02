import type { ExternalObservationWithPayload } from "@/lib/db/repos/external-context";
import { impactsFor, sectorsForSections, type EventCategory, type ImpactChannel, type ImpactDirection, type SectorImpact } from "./sectors";
import type { ExternalEvidenceLevel } from "./types";

/**
 * Ortak dış sinyal standardı. Her sağlayıcı gözlemini bu yapıya dönüştürür (`payload.signal`); eski hava/haber/makro
 * gözlemleri okunurken aynı yapıya türetilir. Zaman alanları AYRIDIR: yayın, olay, gözlem, alınma, geçerlilik.
 * Olay zamanı bilinmiyorsa `eventAt = null` ve `eventTimeKnown = false` — güncel varsayılmaz.
 */

export type SignalFrequency = "realtime" | "daily" | "weekly" | "monthly" | "quarterly" | "annual" | "irregular";

export interface SignalCore {
  category: EventCategory;
  /** Sağlayıcının veya kuralın belirttiği sektörler (ABYS sektör kimlikleri). */
  sectors: string[];
  /** ISO-3166 alpha-2/alpha-3 kodları (biliniyorsa). */
  countries: string[];
  geography: string;
  geographyBasis: "provider_field" | "coordinates" | "title_keyword" | "config" | "unknown";
  commodities: string[];
  eventAt: string | null;
  eventTimeKnown: boolean;
  frequency: SignalFrequency;
  evidenceLevel: ExternalEvidenceLevel;
  impactDirection: ImpactDirection;
  impactChannels: ImpactChannel[];
  impactNote: string;
  /** Orijinal kaydın kimliği ve bağlantısı (ör. CVE, USGS olay kimliği, CELEX). */
  originalRef: { id: string; url: string };
  /** Sayısal değerler (varsa): değer, birim, dönem, değişim. Sayısal tahmine GİRMEZ. */
  metric?: { value: number; unit: string; period: string; changePct?: number | null; baseline?: string | null } | null;
  /** Eşleştirme için anahtar sözcükler (ör. yazılım satıcısı/ürün). */
  keywords?: string[];
}

export interface ExternalSignal extends SignalCore {
  id: string;
  provider: string;
  sourceName: string;
  sourceUrl: string;
  license: { id: string; url: string | null; attribution: string };
  headline: string;
  summary: string;
  publishedAt: string;
  observedAt: string;
  retrievedAt: string;
  validFrom: string | null;
  validTo: string | null;
  confidence: number;
  /** Sağlayıcı düzeyinde temel ilgililik (kurumdan bağımsız). Kuruma özgü puan `relevance.ts` içinde hesaplanır. */
  baseRelevance: number;
  reviewStatus: "candidate" | "accepted" | "rejected";
  impacts: SectorImpact[];
  scenarioHint: string | null;
}

const NEWS_TO_EVENT: Record<string, EventCategory> = {
  armed_conflict: "armed_conflict", military_activity: "military_activity", ceasefire_peace: "ceasefire_peace", sanctions_embargo: "sanctions_embargo",
  border_closure: "border_closure", trade_route_disruption: "trade_route_disruption", energy_supply: "energy_supply", terror_security: "terror_security",
  cyber_attack: "cyber_attack", disaster_supply_chain: "disaster_supply_chain",
};
const MACRO_TO_EVENT: Record<string, EventCategory> = { inflation: "inflation", growth: "growth", labour: "labour_market", trade: "trade_flow" };
const WEATHER_TO_EVENT: Record<string, EventCategory> = { heat: "drought_heat", frost: "weather_risk", heavy_rain: "natural_disaster_flood", strong_wind: "natural_disaster_storm", heavy_snow: "weather_risk" };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Eski (Migration 55 öncesi biçimdeki) yükten sinyal çekirdeği türetir. */
function legacyCore(o: ExternalObservationWithPayload): SignalCore {
  const p = o.payload;
  const kind = str(p.kind);
  const level = (str(p.evidenceLevel) || "unverified_headline") as ExternalEvidenceLevel;
  if (kind === "news_headline") {
    return {
      category: NEWS_TO_EVENT[str(p.categoryId)] ?? "other", sectors: sectorsForSections(arr(p.sections)), countries: [], geography: o.geography,
      geographyBasis: str(p.geographyBasis) === "title_keyword" ? "title_keyword" : "unknown", commodities: [], eventAt: null, eventTimeKnown: false,
      frequency: "irregular", evidenceLevel: level, impactDirection: str(p.categoryId) === "ceasefire_peace" ? "opportunity" : "risk", impactChannels: [],
      impactNote: str(p.scenarioHint), originalRef: { id: o.externalId, url: o.sourceObservationUri },
    };
  }
  if (kind === "macro_indicator") {
    return {
      category: MACRO_TO_EVENT[str(p.group)] ?? "other", sectors: [], countries: [str(p.countryIso3), str(p.countryIso2)].filter(Boolean), geography: o.geography,
      geographyBasis: "provider_field", commodities: [], eventAt: o.observedAt, eventTimeKnown: true, frequency: "annual", evidenceLevel: "official_statistic",
      impactDirection: "unknown", impactChannels: ["financial"], impactNote: "Yıllık makro gösterge", originalRef: { id: o.externalId, url: o.sourceObservationUri },
      metric: typeof p.value === "number" ? { value: p.value, unit: str(p.unit), period: str(p.period) } : null,
    };
  }
  if (kind === "weather_forecast" || kind === "weather_alert") {
    return {
      category: kind === "weather_alert" ? "weather_risk" : WEATHER_TO_EVENT[str(p.riskKind)] ?? "weather_risk", sectors: sectorsForSections(arr(p.sections)), countries: [],
      geography: o.geography, geographyBasis: "config", commodities: [], eventAt: o.validFrom, eventTimeKnown: Boolean(o.validFrom), frequency: "daily",
      evidenceLevel: level, impactDirection: "risk", impactChannels: ["operations", "safety"], impactNote: "Lokasyon hava riski (tahmin)",
      originalRef: { id: o.externalId, url: o.sourceObservationUri },
    };
  }
  return {
    category: "other", sectors: [], countries: [], geography: o.geography, geographyBasis: "unknown", commodities: [], eventAt: null, eventTimeKnown: false,
    frequency: "irregular", evidenceLevel: level, impactDirection: "unknown", impactChannels: [], impactNote: "", originalRef: { id: o.externalId, url: o.sourceObservationUri },
  };
}

function isCore(v: unknown): v is SignalCore {
  return typeof v === "object" && v !== null && typeof (v as SignalCore).category === "string" && Array.isArray((v as SignalCore).sectors);
}

/** Saklanan gözlem → ortak sinyal. */
export function toSignal(o: ExternalObservationWithPayload): ExternalSignal {
  const core = isCore(o.payload.signal) ? (o.payload.signal as SignalCore) : legacyCore(o);
  return {
    ...core,
    id: o.id, provider: o.provider, sourceName: o.sourceName, sourceUrl: o.sourceUri,
    license: { id: o.licenseId, url: o.licenseUrl, attribution: o.attributionText },
    headline: o.topic, summary: o.summary, publishedAt: o.publishedAt, observedAt: o.observedAt, retrievedAt: o.retrievedAt,
    validFrom: o.validFrom, validTo: o.validTo, confidence: o.confidence, baseRelevance: o.relevanceScore,
    reviewStatus: o.reviewStatus as ExternalSignal["reviewStatus"],
    impacts: impactsFor(core.category, core.sectors, core.impactDirection),
    scenarioHint: str(o.payload.scenarioHint) || null,
  };
}

/** Sağlayıcıların gözlem yüküne koyacağı sinyal (doğrulanmış alanlarla). */
export function signalPayload(core: SignalCore, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { kind: "signal", evidenceLevel: core.evidenceLevel, signal: core, ...extra };
}

/**
 * Tazelik: sinyalin yaşı ve geçerliliği. Olay zamanı bilinmiyorsa yalnızca yayın zamanına göre değerlendirilir ve
 * "olay zamanı bilinmiyor" işaretlenir. Yıllık/aylık istatistik "güncel olay" sayılmaz.
 */
export function freshness(s: Pick<ExternalSignal, "eventAt" | "eventTimeKnown" | "publishedAt" | "validTo" | "frequency">, nowMs: number): { status: "fresh" | "aging" | "stale" | "expired"; ageHours: number; basis: "event" | "published" } {
  if (s.validTo && Date.parse(s.validTo) < nowMs && s.frequency !== "annual" && s.frequency !== "monthly" && s.frequency !== "quarterly") {
    return { status: "expired", ageHours: Math.max(0, (nowMs - Date.parse(s.validTo)) / 3_600_000), basis: "event" };
  }
  const basis = s.eventTimeKnown && s.eventAt ? "event" : "published";
  const ref = Date.parse(basis === "event" ? s.eventAt! : s.publishedAt);
  const ageHours = Number.isFinite(ref) ? Math.max(0, (nowMs - ref) / 3_600_000) : Number.POSITIVE_INFINITY;
  const windows: Record<SignalFrequency, [number, number]> = {
    realtime: [24, 72], daily: [48, 168], weekly: [24 * 14, 24 * 30], monthly: [24 * 45, 24 * 100], quarterly: [24 * 120, 24 * 200],
    annual: [24 * 550, 24 * 900], irregular: [72, 24 * 14],
  };
  const [fresh, aging] = windows[s.frequency] ?? windows.irregular;
  return { status: ageHours <= fresh ? "fresh" : ageHours <= aging ? "aging" : "stale", ageHours, basis };
}
