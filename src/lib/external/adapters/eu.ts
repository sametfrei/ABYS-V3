import { ISO2_TO_ISO3, toIso2 } from "../geo";
import { sectorsForCpv, type EventCategory } from "../sectors";
import { ExternalApiError, type ExternalDraft } from "../types";
import { noteError } from "./context";
import { isoOrNull, makeDraft } from "./draft";
import { isObj, numOf, strList, strOf, type ProviderAdapter } from "./types";

const bad = (provider: string, why: string) => new ExternalApiError("bad_content", `${provider} yanıtı beklenen yapıda değil (${why}).`);

/** Metindeki emtia/girdi anahtar kelimeleri (İngilizce resmî başlıklar). */
export function commoditiesInText(text: string): string[] {
  const t = text.toLowerCase();
  const map: [RegExp, string][] = [
    [/\bsteel\b|\biron\b/, "steel"], [/alumin(i)?um/, "aluminium"], [/\bcopper\b/, "copper"], [/\bwheat\b|\bcereal/, "wheat"], [/\bmaize\b|\bcorn\b/, "maize"],
    [/\brice\b/, "rice"], [/\bsugar\b/, "sugar"], [/fertili[sz]er|\burea\b|ammonia/, "fertiliser"], [/\bcement\b/, "cement"], [/crude oil|petroleum|\boil\b/, "crude_oil"],
    [/natural gas|\blng\b|\bgas\b/, "natural_gas"], [/\bjet fuel|kerosene/, "jet_fuel"], [/\bdiesel\b|gas oil/, "diesel"], [/\bcoal\b/, "coal"], [/\bcotton\b/, "cotton"],
    [/solar (panel|module|cell)|photovoltaic/, "solar_pv"], [/batter(y|ies)|lithium/, "batteries"], [/semiconductor|\bchip/, "semiconductors"], [/electricity/, "electricity"],
    [/hydrogen/, "hydrogen"], [/textile|yarn|fabric/, "textiles"],
  ];
  return [...new Set(map.filter(([re]) => re.test(t)).map(([, c]) => c))];
}

// ---------------------------------------------------------------- TED ----------------------------------------------------------------

export interface TedNotice {
  publicationNumber: string;
  title: string;
  publicationDate: string;
  buyerCountries: string[];
  cpv: string[];
  deadline: string | null;
  noticeType: string;
  buyer: string;
}

const firstText = (v: unknown): string => {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return firstText(v[0]);
  if (isObj(v)) return firstText(v.eng ?? v.ENG ?? v.en ?? Object.values(v)[0]);
  return "";
};
const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(firstText).filter(Boolean) : typeof v === "string" ? [v] : []);

export function parseTed(json: unknown): { notices: TedNotice[]; rejected: number; total: number } {
  if (!isObj(json) || !Array.isArray(json.notices)) throw bad("TED", "notices");
  const notices: TedNotice[] = [];
  let rejected = 0;
  for (const n of json.notices as unknown[]) {
    if (!isObj(n)) { rejected++; continue; }
    const pn = strOf(n["publication-number"]);
    const date = isoOrNull(firstText(n["publication-date"]).replace(/([+-]\d{2}:\d{2})$/, "T00:00:00$1"));
    const title = firstText(n["notice-title"]).replace(/\s+/g, " ").trim().slice(0, 240);
    if (!/^\d{1,8}-\d{4}$/.test(pn) || !date || !title) { rejected++; continue; }
    notices.push({
      publicationNumber: pn, title, publicationDate: date,
      buyerCountries: asList(n["buyer-country"]).map((c) => toIso2(c)).filter((x): x is string => Boolean(x)),
      cpv: asList(n["classification-cpv"]).map((c) => c.replace(/\D/g, "").slice(0, 8)).filter((c) => c.length >= 2),
      deadline: isoOrNull(firstText(n["deadline-receipt-tender-date-lot"]).replace(/([+-]\d{2}:\d{2})$/, "")),
      noticeType: firstText(n["notice-type"]).slice(0, 40), buyer: firstText(n["buyer-name"]).slice(0, 120),
    });
  }
  return { notices, rejected, total: numOf(json.totalNoticeCount) ?? notices.length };
}

export interface TedConfig { cpvCodes: string[]; countries: string[]; daysBack: number }

export const tedAdapter: ProviderAdapter<TedConfig> = {
  id: "ted",
  pacing: { minIntervalMs: 1500, cacheTtlMs: 6 * 60 * 60_000 },
  configFields: [
    { key: "cpvCodes", label: "CPV kodları (8 hane; ör. 45000000 inşaat, 34000000 taşıt)", kind: "list" },
    { key: "countries", label: "Alıcı ülkeler (ISO; boş = tümü)", kind: "list" },
    { key: "daysBack", label: "Son kaç gün", kind: "number" },
  ],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const cpvCodes = strList(r.cpvCodes, 10, 10).map((c) => c.replace(/\D/g, ""));
    const countries = strList(r.countries, 15, 3).map((c) => c.toUpperCase());
    const daysBack = numOf(r.daysBack) ?? 7;
    const errors = [
      ...(cpvCodes.some((c) => c.length !== 8) ? ["CPV kodları 8 haneli olmalı."] : []),
      ...(countries.some((c) => !toIso2(c)) ? ["Ülke kodları ISO-2/ISO-3 olmalı."] : []),
      ...(daysBack < 1 || daysBack > 31 ? ["Gün 1–31 aralığında olmalı."] : []),
    ];
    return errors.length ? { ok: false, errors } : { ok: true, config: { cpvCodes, countries, daysBack: Math.round(daysBack) } };
  },
  configStatus: (c) => (c.cpvCodes.length ? { configured: true, missing: [] } : { configured: false, missing: ["En az bir CPV kodu (faaliyet alanınızdaki ihaleler)"] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const since = new Date(ctx.now().getTime() - ctx.config.daysBack * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
    const iso3 = ctx.config.countries.map((c) => ISO2_TO_ISO3.get(toIso2(c) ?? "") ?? c.toUpperCase());
    const parts = [`publication-date>=${since}`, `classification-cpv IN (${ctx.config.cpvCodes.join(" ")})`];
    if (iso3.length) parts.push(`buyer-country IN (${iso3.join(" ")})`);
    const body = JSON.stringify({ query: parts.join(" AND "), fields: ["publication-number", "notice-title", "publication-date", "buyer-country", "classification-cpv", "deadline-receipt-tender-date-lot", "notice-type", "buyer-name"], limit: 50, page: 1, paginationMode: "PAGE_NUMBER" });
    let parsed: ReturnType<typeof parseTed>;
    try {
      parsed = parseTed(await ctx.fetch({ cacheKey: `q:${body}`.slice(0, 400), url: "https://api.ted.europa.eu/v3/notices/search", method: "POST", body, headers: { "content-type": "application/json" }, ttlMs: tedAdapter.pacing.cacheTtlMs, timeoutMs: 30_000 }));
    } catch (err) {
      noteError(ctx.counters, err, "TED");
      return { drafts };
    }
    for (const n of parsed.notices) {
      const sectors = [...new Set(n.cpv.flatMap(sectorsForCpv))];
      const url = `https://ted.europa.eu/en/notice/-/detail/${n.publicationNumber}`;
      drafts.push(makeDraft("ted", {
        externalId: `ted:${n.publicationNumber}`,
        topic: `Kamu ihalesi: ${n.title}`,
        geography: n.buyerCountries.join(", ") || "Belirsiz",
        summary: `TED ilanı ${n.publicationNumber} (${n.noticeType || "tür belirtilmemiş"}), yayım ${n.publicationDate.slice(0, 10)}${n.buyer ? `, alıcı: ${n.buyer}` : ""}. CPV: ${n.cpv.slice(0, 5).join(", ")}.${n.deadline ? ` Teklif son tarihi: ${n.deadline.slice(0, 10)}.` : ""} Fırsat sinyali; uygunluk ve şartname kontrolü gerekir.`,
        publishedAt: n.publicationDate,
        observedAt: n.publicationDate,
        validFrom: n.publicationDate,
        validTo: n.deadline && n.deadline >= n.publicationDate ? n.deadline : null,
        relevance: 0.6,
        confidence: 0.9,
        sourceUri: url,
        core: {
          category: "public_procurement", sectors, countries: n.buyerCountries, geography: n.buyerCountries.join(", "), geographyBasis: n.buyerCountries.length ? "provider_field" : "unknown",
          commodities: [], eventAt: n.publicationDate, eventTimeKnown: true, frequency: "daily", evidenceLevel: "official_record", impactDirection: "opportunity", impactChannels: ["demand"],
          impactNote: "Faaliyet alanınızla eşleşen kamu ihalesi", originalRef: { id: n.publicationNumber, url },
        },
        extra: { cpv: n.cpv, deadline: n.deadline },
      }));
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- EUR-Lex / CELLAR ----------------------------------------------------------------

export const EURLEX_TOPICS: { id: string; label: string; re: RegExp; category: EventCategory; sectors: string[] }[] = [
  { id: "sanctions", label: "Yaptırımlar (kısıtlayıcı tedbirler)", re: /restrictive measures|sanction/i, category: "sanctions_embargo", sectors: ["finance_insurance", "logistics"] },
  { id: "trade_defence", label: "Ticaret savunması (anti-damping, telafi edici, korunma)", re: /anti-dumping|countervailing|safeguard measure/i, category: "trade_policy", sectors: [] },
  { id: "customs_tariff", label: "Gümrük tarifesi ve kotalar", re: /combined nomenclature|common customs tariff|tariff quota|customs dut/i, category: "trade_policy", sectors: ["logistics"] },
  { id: "cbam_climate", label: "SKDM (CBAM) ve emisyon", re: /carbon border adjustment|emission allowance|greenhouse gas emission/i, category: "regulation", sectors: ["mining_metals", "chemicals", "energy", "construction_realestate"] },
  { id: "energy", label: "Enerji mevzuatı", re: /\benergy\b|electricity|natural gas|renewable/i, category: "regulation", sectors: ["energy", "oil_gas"] },
  { id: "dual_use", label: "Çift kullanımlı ürün / ihracat kontrolü", re: /dual-use|export control/i, category: "trade_policy", sectors: ["machinery", "defense", "tech_telecom"] },
  { id: "chemicals", label: "Kimyasallar (REACH, CLP)", re: /\breach\b|chemical|classification, labelling|persistent organic/i, category: "regulation", sectors: ["chemicals"] },
  { id: "agri_food", label: "Tarım ve gıda", re: /agricultur|plant protection|maximum residue|foodstuff|veterinary|animal health/i, category: "regulation", sectors: ["agriculture", "food_beverage"] },
  { id: "automotive", label: "Motorlu taşıtlar", re: /motor vehicle|type-approval|type approval/i, category: "regulation", sectors: ["automotive"] },
  { id: "aviation", label: "Havacılık", re: /aviation|air traffic|airspace|aircraft/i, category: "regulation", sectors: ["aviation"] },
  { id: "cyber_digital", label: "Siber güvenlik ve dijital", re: /cybersecurity|cyber resilience|network and information|artificial intelligence|data act/i, category: "regulation", sectors: ["tech_telecom"] },
  { id: "health", label: "İlaç ve tıbbi cihaz", re: /medicinal product|medical device|pharmaceutical/i, category: "regulation", sectors: ["health_pharma"] },
  { id: "financial", label: "Finansal hizmetler", re: /credit institution|investment firm|insurance|payment services|anti-money laundering/i, category: "regulation", sectors: ["finance_insurance"] },
];

export interface CellarAct { celex: string; date: string; title: string; type: string }

export function parseSparql(json: unknown): { acts: CellarAct[]; rejected: number } {
  if (!isObj(json) || !isObj(json.results) || !Array.isArray(json.results.bindings)) throw bad("CELLAR", "results.bindings");
  const acts: CellarAct[] = [];
  let rejected = 0;
  const v = (b: Record<string, unknown>, k: string) => (isObj(b[k]) ? strOf((b[k] as Record<string, unknown>).value) : "");
  for (const b of json.results.bindings as unknown[]) {
    if (!isObj(b)) { rejected++; continue; }
    const celex = v(b, "celex");
    const date = isoOrNull(v(b, "date"));
    const title = v(b, "title").replace(/\s+/g, " ").trim();
    if (!/^[0-9A-Z]{5,20}(\(\d+\))?$/.test(celex) || !date || !title) { rejected++; continue; }
    acts.push({ celex, date, title: title.slice(0, 600), type: v(b, "type").split("/").pop() ?? "" });
  }
  return { acts, rejected };
}

export function buildCellarQuery(sinceDate: string, limit = 150): string {
  return `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT DISTINCT ?celex ?date ?title ?type WHERE {
  ?work cdm:resource_legal_id_celex ?celex ; cdm:work_date_document ?date ; cdm:work_has_resource-type ?type .
  FILTER(?type IN (<http://publications.europa.eu/resource/authority/resource-type/REG>, <http://publications.europa.eu/resource/authority/resource-type/REG_IMPL>, <http://publications.europa.eu/resource/authority/resource-type/REG_DEL>, <http://publications.europa.eu/resource/authority/resource-type/DIR>, <http://publications.europa.eu/resource/authority/resource-type/DEC>, <http://publications.europa.eu/resource/authority/resource-type/DEC_IMPL>))
  FILTER(?date >= "${sinceDate}"^^xsd:date)
  ?expr cdm:expression_belongs_to_work ?work ; cdm:expression_uses_language <http://publications.europa.eu/resource/authority/language/ENG> ; cdm:expression_title ?title .
} ORDER BY DESC(?date) LIMIT ${limit}`;
}

export interface EurlexConfig { topics: string[]; daysBack: number }

export const eurlexAdapter: ProviderAdapter<EurlexConfig> = {
  id: "eurlex",
  pacing: { minIntervalMs: 2000, cacheTtlMs: 6 * 60 * 60_000 },
  configFields: [
    { key: "topics", label: "Mevzuat konuları", kind: "checklist", options: EURLEX_TOPICS.map((t) => ({ value: t.id, label: t.label })) },
    { key: "daysBack", label: "Son kaç gün", kind: "number" },
  ],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const all = EURLEX_TOPICS.map((t) => t.id);
    const topics = Array.isArray(r.topics) ? strList(r.topics, 20) : all;
    const daysBack = numOf(r.daysBack) ?? 7;
    const errors = [...(topics.some((t) => !all.includes(t)) ? ["Bilinmeyen mevzuat konusu."] : []), ...(daysBack < 1 || daysBack > 60 ? ["Gün 1–60 aralığında olmalı."] : [])];
    return errors.length ? { ok: false, errors } : { ok: true, config: { topics: topics.length ? topics : all, daysBack: Math.round(daysBack) } };
  },
  configStatus: () => ({ configured: true, missing: [] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const since = new Date(ctx.now().getTime() - ctx.config.daysBack * 86_400_000).toISOString().slice(0, 10);
    const body = new URLSearchParams({ query: buildCellarQuery(since), format: "application/sparql-results+json" }).toString();
    let acts: CellarAct[];
    try {
      acts = parseSparql(await ctx.fetch({ cacheKey: `acts:${since}`, url: "https://publications.europa.eu/webapi/rdf/sparql", method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" }, accept: "application/sparql-results+json", ttlMs: eurlexAdapter.pacing.cacheTtlMs, timeoutMs: 45_000 })).acts;
    } catch (err) {
      noteError(ctx.counters, err, "EUR-Lex");
      return { drafts };
    }
    const topics = EURLEX_TOPICS.filter((t) => ctx.config.topics.includes(t.id));
    const seen = new Set<string>();
    for (const a of acts) {
      if (seen.has(a.celex)) continue;
      const topic = topics.find((t) => t.re.test(a.title));
      if (!topic) continue; // konu dışı mevzuat sinyal üretmez
      seen.add(a.celex);
      const commodities = commoditiesInText(a.title);
      const url = `https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:${encodeURIComponent(a.celex)}`;
      drafts.push(makeDraft("eurlex", {
        externalId: `eurlex:${a.celex}`,
        topic: `AB mevzuatı (${topic.label}): ${a.title}`,
        geography: "Avrupa Birliği",
        summary: `CELEX ${a.celex} (${a.type || "tür belirtilmemiş"}), belge tarihi ${a.date.slice(0, 10)}. Başlık: ${a.title.slice(0, 400)} Konu eşleşmesi başlık anahtar kelimeleriyle yapıldı (ABYS çıkarımı); yürürlük ve kapsam metinden doğrulanmalıdır.`,
        publishedAt: a.date,
        observedAt: a.date,
        relevance: 0.55,
        confidence: 0.8,
        sourceUri: url,
        core: {
          category: topic.category, sectors: topic.sectors, countries: ["EU"], geography: "Avrupa Birliği", geographyBasis: "provider_field", commodities, eventAt: a.date, eventTimeKnown: true,
          frequency: "daily", evidenceLevel: "official_record", impactDirection: topic.category === "sanctions_embargo" || topic.category === "trade_policy" ? "risk" : "mixed",
          impactChannels: ["regulatory"], impactNote: `${topic.label}: uyum ve ticaret koşullarını etkileyebilir`, originalRef: { id: a.celex, url },
        },
        extra: { topicId: topic.id, actType: a.type },
      }));
    }
    return { drafts };
  },
};
