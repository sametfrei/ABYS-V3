import { listProviderObservations } from "@/lib/db/repos/external-context";
import { getOrgExposure, type OrgExposure } from "@/lib/db/repos/external-exposure";
import { toIso2 } from "./geo";
import { EVIDENCE_DISCLAIMERS, getOrgExternalProfile } from "./relevance";
import { SECTOR_BY_ID, sectorsForOrgNace, type SectorImpact } from "./sectors";
import { freshness, toSignal, type ExternalSignal } from "./signal";
import { EXTERNAL_PROVIDERS, SOURCE_LICENSES, type ExternalEvidenceLevel, type ExternalProviderId } from "./types";

/**
 * Global Industry Intelligence: saklanan dış gözlemleri ortak sinyale çevirir, kurumun sektör/ülke/girdi/yazılım
 * maruziyetine göre AÇIKLANABİLİR kurallarla puanlar ve en önemli 3–5 gelişmeyi seçer. Dış API çağrısı YAPMAZ.
 * Kaynağın bildirdiği (headline/summary) ile ABYS çıkarımı (etki, ilgililik nedeni) ayrı alanlardır.
 * Hiçbir sonuç sayısal tahmine girmez; hiçbir gözlem otomatik kabul edilmez.
 */

export const PROVIDER_BY_SOURCE: Record<string, ExternalProviderId> = Object.fromEntries(EXTERNAL_PROVIDERS.map((id) => [SOURCE_LICENSES[id].provider, id]));

export const EVIDENCE_LABELS: Record<ExternalEvidenceLevel, string> = {
  unverified_headline: "Doğrulanmamış haber başlığı",
  forecast: "Tahmin",
  official_alert: "Resmî/sağlayıcı uyarısı",
  official_statistic: "Resmî istatistik (dönemsel)",
  official_record: "Resmî kayıt (katalog/mevzuat/ihale)",
  observation: "Ölçülmüş gözlem",
};

const EVIDENCE_WEIGHT: Record<ExternalEvidenceLevel, number> = {
  official_record: 1, official_alert: 1, official_statistic: 0.95, observation: 0.95, forecast: 0.8, unverified_headline: 0.6,
};

export interface OrgIntelContext {
  sectors: string[];
  sections: string[];
  exposure: OrgExposure;
  /** ISO-2: kurumun kendi ülkeleri. */
  ownCountries: Set<string>;
  /** ISO-2: tedarikçi/müşteri ülkeleri. */
  chainCountries: Set<string>;
}

export async function getOrgIntelContext(orgId: string): Promise<OrgIntelContext> {
  const [profile, exposure] = await Promise.all([getOrgExternalProfile(orgId), getOrgExposure(orgId)]);
  const iso = (list: string[]) => new Set(list.map((c) => toIso2(c)).filter((x): x is string => Boolean(x)));
  return {
    sectors: [...new Set([...sectorsForOrgNace(profile.naceCode, profile.sections), ...exposure.extraSectors])],
    sections: profile.sections,
    exposure,
    ownCountries: iso(exposure.countries),
    chainCountries: iso([...exposure.suppliers.map((s) => s.country), ...exposure.customers.map((c) => c.country)].filter(Boolean)),
  };
}

export interface ScoredSignal extends ExternalSignal {
  relevance: number;
  score: number;
  reasons: string[];
  /** Kurumla ilgili sektör etkileri (ABYS çıkarımı). */
  orgImpacts: SectorImpact[];
  freshnessStatus: ReturnType<typeof freshness>["status"];
  freshnessBasis: "event" | "published";
  ageHours: number;
  seriesKey: string;
}

const GLOBAL_CATEGORIES = new Set(["energy_price", "commodity_price", "cyber_vulnerability", "regulation", "trade_policy", "sanctions_embargo"]);

/** Kuruma özgü ilgililik (0–1) ve nedenleri. Kural tabanlı; tahmin değildir. */
export function scoreSignal(s: ExternalSignal, ctx: OrgIntelContext, nowMs: number): ScoredSignal {
  const reasons: string[] = [];
  const signalSectors = new Set([...s.sectors, ...s.impacts.map((i) => i.sector)]);
  const orgImpacts = s.impacts.filter((i) => ctx.sectors.includes(i.sector));
  for (const sec of ctx.sectors) if (s.sectors.includes(sec) && !orgImpacts.some((i) => i.sector === sec)) orgImpacts.push({ sector: sec, channels: s.impactChannels, direction: s.impactDirection, note: s.impactNote });
  let sector = 0.2;
  if (ctx.sectors.length === 0) { sector = 0.5; reasons.push("Kurum sektörü tanımlı değil (nötr puan)"); }
  else if (orgImpacts.length) { sector = 1; reasons.push(`Sektörünüz: ${orgImpacts.map((i) => SECTOR_BY_ID.get(i.sector)?.labelTr ?? i.sector).join(", ")}`); }
  else if (ctx.sectors.some((o) => SECTOR_BY_ID.get(o)?.group === "manufacturing") && [...signalSectors].some((x) => SECTOR_BY_ID.get(x)?.group === "manufacturing")) { sector = 0.6; reasons.push("İmalat grubu ile kısmi eşleşme"); }

  const countries = new Set(s.countries.map((c) => (c === "EU" ? "EU" : toIso2(c) ?? c)));
  let geo = 0.3;
  const own = [...countries].filter((c) => ctx.ownCountries.has(c));
  const chain = [...countries].filter((c) => ctx.chainCountries.has(c));
  const geoText = `${s.geography} ${s.headline}`.toLocaleLowerCase("tr-TR");
  const region = ctx.exposure.regions.find((r) => r && geoText.includes(r.toLocaleLowerCase("tr-TR")));
  if (own.length) { geo = 1; reasons.push(`Faaliyet ülkeniz (${own.join(", ")})`); }
  else if (chain.length) { geo = 0.85; reasons.push(`Tedarikçi/müşteri ülkesi (${chain.join(", ")})`); }
  else if (region) { geo = 0.9; reasons.push(`İzlediğiniz bölge: ${region}`); }
  else if (countries.has("EU") && [...ctx.ownCountries, ...ctx.chainCountries].some((c) => EU_MEMBERS.has(c))) { geo = 0.8; reasons.push("AB mevzuatı — AB ile ilişkili faaliyet"); }
  else if (countries.size === 0 && GLOBAL_CATEGORIES.has(s.category)) { geo = 0.6; reasons.push("Küresel etki (ülke bağımsız)"); }
  else if (countries.size === 0) geo = 0.35;
  else if (ctx.ownCountries.size + ctx.chainCountries.size > 0) geo = 0.15;

  const inputs = new Set(ctx.exposure.inputs);
  const commodityHit = s.commodities.filter((c) => inputs.has(c));
  const commodity = commodityHit.length ? 1 : 0;
  if (commodityHit.length) reasons.push(`Kritik girdiniz: ${commodityHit.join(", ")}`);

  const vendorHit = (s.keywords ?? []).length > 0 && ctx.exposure.vendors.some((v) => (s.keywords ?? []).some((k) => k.toLowerCase().includes(v.toLowerCase()) || v.toLowerCase().includes(k.toLowerCase())));
  const componentHit = s.category === "cyber_vulnerability" && ctx.exposure.softwareComponents.some((c) => (s.keywords ?? []).includes(c.name));
  if (vendorHit || componentHit) reasons.push("Kurumunuzun yazılım/satıcı envanteriyle eşleşiyor");

  const fr = freshness(s, nowMs);
  const freshW = fr.status === "fresh" ? 1 : fr.status === "aging" ? 0.7 : fr.status === "stale" ? 0.35 : 0;
  if (fr.status === "stale") reasons.push("Veri eski (güncel değil)");
  if (!s.eventTimeKnown) reasons.push("Olay zamanı bilinmiyor (yayın zamanı esas alındı)");

  const relevance = Math.min(1, 0.35 * sector + 0.3 * geo + 0.15 * commodity + 0.2 * s.baseRelevance + (vendorHit || componentHit ? 0.25 : 0));
  const accepted = s.reviewStatus === "accepted";
  const score = relevance * freshW * EVIDENCE_WEIGHT[s.evidenceLevel] * (0.7 + 0.3 * s.confidence) + (accepted ? 0.05 : 0);
  if (accepted) reasons.push("İnsan incelemesiyle kabul edildi");
  const ref = s.originalRef.id;
  const seriesKey = s.metric ? `${s.provider}:${ref.replace(/\/?\d{4}(-\d{2}|-Q[1-4])?$/, "")}` : `${s.provider}:${s.id}`;
  return { ...s, relevance, score, reasons, orgImpacts, freshnessStatus: fr.status, freshnessBasis: fr.basis, ageHours: fr.ageHours, seriesKey };
}

const EU_MEMBERS = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"]);

export interface SignalFilter {
  country?: string | null;
  sector?: string | null;
  category?: string | null;
  provider?: string | null;
}

/** Tüm sinyaller (bu kurum), puanlanmış ve filtrelenmiş. Süresi dolanlar ve eski dönem istatistikleri elenir. */
export async function getScoredSignals(orgId: string, options: { now?: Date; filter?: SignalFilter; limit?: number } = {}): Promise<{ signals: ScoredSignal[]; ctx: OrgIntelContext }> {
  const now = options.now ?? new Date();
  const ctx = await getOrgIntelContext(orgId);
  const rows = await listProviderObservations(orgId, Object.keys(PROVIDER_BY_SOURCE), 500);
  const scored: ScoredSignal[] = [];
  for (const r of rows) {
    const id = PROVIDER_BY_SOURCE[r.provider];
    if (!id) continue;
    const base = toSignal(r);
    let sig = scoreSignal({ ...base, provider: id }, ctx, now.getTime());
    if (r.payload.kind === "macro_indicator") sig = { ...sig, seriesKey: `worldbank:${String(r.payload.countryIso3 ?? r.geography)}:${String(r.payload.indicatorCode)}` };
    if (sig.freshnessStatus === "expired") continue;
    if (sig.evidenceLevel === "unverified_headline" && sig.ageHours > 72) continue;
    scored.push(sig);
  }
  // Dönemsel seriler: yalnızca en güncel dönem.
  const latest = new Map<string, ScoredSignal>();
  const rest: ScoredSignal[] = [];
  for (const s of scored) {
    if (!s.metric) { rest.push(s); continue; }
    const cur = latest.get(s.seriesKey);
    if (!cur || s.metric.period > (cur.metric?.period ?? "")) latest.set(s.seriesKey, s);
  }
  let out = [...rest, ...latest.values()];
  const f = options.filter ?? {};
  if (f.provider) out = out.filter((s) => s.provider === f.provider);
  if (f.category) out = out.filter((s) => s.category === f.category);
  if (f.sector) out = out.filter((s) => s.sectors.includes(f.sector!) || s.impacts.some((i) => i.sector === f.sector));
  if (f.country) {
    const c = toIso2(f.country) ?? f.country.toUpperCase();
    out = out.filter((s) => s.countries.some((x) => (toIso2(x) ?? x) === c));
  }
  out.sort((a, b) => b.score - a.score || b.publishedAt.localeCompare(a.publishedAt));
  return { signals: out.slice(0, Math.max(1, Math.min(500, options.limit ?? 200))), ctx };
}

/** "30 Seconds to Clarity": en fazla 5 madde; aynı sağlayıcı+kategoriden en fazla 2; çok düşük puanlılar elenir. */
export function pickHighlights(signals: ScoredSignal[], limit = 5): ScoredSignal[] {
  const per = new Map<string, number>();
  const items: ScoredSignal[] = [];
  for (const s of signals) {
    if (s.score < 0.05) continue;
    const g = `${s.provider}:${s.category}`;
    if ((per.get(g) ?? 0) >= 2) continue;
    per.set(g, (per.get(g) ?? 0) + 1);
    items.push(s);
    if (items.length >= limit) break;
  }
  return items;
}

/** Yönetici kartı için kaynak beyanı ile ABYS çıkarımını ayıran görünüm. */
export function signalView(s: ScoredSignal) {
  return {
    id: s.id,
    provider: s.provider,
    category: s.category,
    what: { headline: s.headline, sourceStatement: s.summary, evidenceLevel: s.evidenceLevel, evidenceLabel: EVIDENCE_LABELS[s.evidenceLevel], disclaimer: EVIDENCE_DISCLAIMERS[s.evidenceLevel] },
    when: { eventAt: s.eventAt, eventTimeKnown: s.eventTimeKnown, publishedAt: s.publishedAt, retrievedAt: s.retrievedAt, validTo: s.validTo, frequency: s.frequency, freshness: s.freshnessStatus, freshnessBasis: s.freshnessBasis },
    where: { geography: s.geography, countries: s.countries, basis: s.geographyBasis },
    abysInference: {
      direction: s.impactDirection,
      channels: [...new Set([...s.impactChannels, ...s.orgImpacts.flatMap((i) => i.channels)])],
      sectors: s.impacts.map((i) => ({ sector: i.sector, label: SECTOR_BY_ID.get(i.sector)?.labelTr ?? i.sector, direction: i.direction, channels: i.channels, note: i.note, affectsOrg: s.orgImpacts.some((o) => o.sector === i.sector) })),
      whyItMatters: s.reasons,
      impactNote: s.impactNote,
      relevance: Math.round(s.relevance * 100) / 100,
      note: "Etki yönü, kanalı ve ilgililik ABYS'nin kural tabanlı çıkarımıdır; kaynağın beyanı değildir.",
    },
    confidence: s.confidence,
    score: Math.round(s.score * 1000) / 1000,
    metric: s.metric ?? null,
    commodities: s.commodities,
    reviewStatus: s.reviewStatus,
    source: { name: s.sourceName, url: s.originalRef.url, licenseId: s.license.id, licenseUrl: s.license.url, attribution: s.license.attribution },
    usedInNumericForecast: false as const,
  };
}
