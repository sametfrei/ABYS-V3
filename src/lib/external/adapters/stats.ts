import { EUROSTAT_COMMERCIAL_GEOS, toIso2 } from "../geo";
import type { EventCategory, ImpactDirection } from "../sectors";
import { ExternalApiError, type ExternalDraft } from "../types";
import { noteError } from "./context";
import { isoOrNull, makeDraft } from "./draft";
import { isObj, numOf, strList, strOf, type ProviderAdapter } from "./types";

/**
 * Resmî istatistik sağlayıcıları (Eurostat, EIA, FAOSTAT, UN Comtrade, WTO). Değerler DÖNEMSELDİR: gözlem dönemi,
 * yayın/güncelleme tarihi ve alınma zamanı ayrı saklanır; eski dönem güncel olay gibi gösterilmez.
 * Hesaplanan değişim (yıllık/aylık) ABYS türevidir ve öyle işaretlenir; sayısal tahmine GİRMEZ.
 */

const bad = (provider: string, why: string) => new ExternalApiError("bad_content", `${provider} yanıtı beklenen yapıda değil (${why}).`);
const pct = (a: number, b: number) => (b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null);
const fmt = (n: number, d = 1) => n.toLocaleString("tr-TR", { maximumFractionDigits: d });

/** Dönem sonu (YYYY, YYYY-MM, YYYY-Qn, YYYY-MM-DD) → ISO. */
export function periodEnd(period: string): string | null {
  let m = /^(\d{4})$/.exec(period);
  if (m) return `${m[1]}-12-31T23:59:59.000Z`;
  m = /^(\d{4})-?M?(\d{2})$/.exec(period);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]), 0, 23, 59, 59)).toISOString();
  m = /^(\d{4})-?Q([1-4])$/.exec(period);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) * 3, 0, 23, 59, 59)).toISOString();
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(period);
  if (m) return `${period}T23:59:59.000Z`;
  return null;
}

// ---------------------------------------------------------------- Eurostat ----------------------------------------------------------------

interface EurostatSeries { id: string; label: string; dataset: string; params: Record<string, string>; category: EventCategory; sectors: string[]; kind: "index" | "rate"; unit: string; riskWhen: "up" | "down" }

export const EUROSTAT_SERIES: EurostatSeries[] = [
  { id: "industrial_production", label: "Sanayi üretim endeksi (imalat, mevsim ve takvim etkisinden arındırılmış)", dataset: "sts_inpr_m", params: { nace_r2: "C", unit: "I21", s_adj: "SCA" }, category: "industrial_production", sectors: ["manufacturing_general", "machinery", "automotive"], kind: "index", unit: "2021=100", riskWhen: "down" },
  { id: "producer_prices", label: "Yurt içi üretici fiyat endeksi (imalat)", dataset: "sts_inppd_m", params: { nace_r2: "C", unit: "I21", s_adj: "NSA" }, category: "producer_prices", sectors: ["manufacturing_general", "automotive", "food_beverage"], kind: "index", unit: "2021=100", riskWhen: "up" },
  { id: "construction_production", label: "İnşaat üretim endeksi", dataset: "sts_copr_m", params: { nace_r2: "F", unit: "I21", s_adj: "SCA" }, category: "industrial_production", sectors: ["construction_realestate"], kind: "index", unit: "2021=100", riskWhen: "down" },
  { id: "hicp", label: "Tüketici fiyatları (HICP, yıllık değişim %)", dataset: "prc_hicp_manr", params: { coicop: "CP00", unit: "RCH_A" }, category: "inflation", sectors: ["retail_consumer"], kind: "rate", unit: "%", riskWhen: "up" },
];

/** JSON-stat 2.0: zaman dışındaki tüm boyutlar tek değerli olmalı (aksi halde reddedilir). Dönem → değer. */
export function parseJsonStat(json: unknown): { points: { period: string; value: number }[]; updated: string | null; label: string } {
  if (!isObj(json) || !Array.isArray(json.id) || !Array.isArray(json.size) || !isObj(json.dimension) || json.value === undefined) throw bad("Eurostat", "JSON-stat id/size/dimension/value");
  const ids = json.id as unknown[];
  const sizes = (json.size as unknown[]).map(numOf);
  if (ids.length !== sizes.length || sizes.some((s) => s === null || s < 1)) throw bad("Eurostat", "boyut uzunluğu");
  const tIdx = ids.indexOf("time");
  if (tIdx < 0) throw bad("Eurostat", "time boyutu");
  if (sizes.some((s, i) => i !== tIdx && s !== 1)) throw bad("Eurostat", "birden çok seri döndü");
  const timeDim = (json.dimension as Record<string, unknown>).time;
  const index = isObj(timeDim) && isObj(timeDim.category) && isObj(timeDim.category.index) ? (timeDim.category.index as Record<string, unknown>) : null;
  if (!index) throw bad("Eurostat", "time.category.index");
  const values = json.value as unknown;
  const points: { period: string; value: number }[] = [];
  for (const [period, pos] of Object.entries(index)) {
    const p = numOf(pos);
    if (p === null) continue;
    const raw = Array.isArray(values) ? values[p] : isObj(values) ? values[String(p)] : undefined;
    const v = numOf(raw);
    if (v !== null && periodEnd(period)) points.push({ period, value: v });
  }
  points.sort((a, b) => a.period.localeCompare(b.period));
  return { points, updated: isoOrNull(json.updated), label: strOf(json.label) };
}

export interface EurostatConfig { geos: string[]; series: string[] }

export const eurostatAdapter: ProviderAdapter<EurostatConfig> = {
  id: "eurostat",
  pacing: { minIntervalMs: 1000, cacheTtlMs: 24 * 60 * 60_000 },
  configFields: [
    { key: "geos", label: "Ülkeler (yalnızca AB/EFTA/aday; ISO-2, Yunanistan = EL)", kind: "list" },
    { key: "series", label: "Göstergeler", kind: "checklist", options: EUROSTAT_SERIES.map((s) => ({ value: s.id, label: s.label })) },
  ],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const geos = strList(r.geos, 10, 12).map((g) => (g.toUpperCase() === "GR" ? "EL" : g.toUpperCase()));
    const outside = geos.filter((g) => !EUROSTAT_COMMERCIAL_GEOS.has(g));
    const all = EUROSTAT_SERIES.map((s) => s.id);
    const series = Array.isArray(r.series) ? strList(r.series, 10) : all;
    const errors = [
      ...(outside.length ? [`Eurostat ticari yeniden kullanım yalnızca AB/EFTA/aday ülkeleri kapsar; reddedilen: ${outside.join(", ")}`] : []),
      ...(series.some((s) => !all.includes(s)) ? ["Bilinmeyen Eurostat göstergesi."] : []),
    ];
    return errors.length ? { ok: false, errors } : { ok: true, config: { geos, series: series.length ? series : all } };
  },
  configStatus: (c) => (c.geos.length ? { configured: true, missing: [] } : { configured: false, missing: ["En az bir AB/EFTA/aday ülke kodu"] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const since = new Date(Date.UTC(ctx.now().getUTCFullYear() - 2, ctx.now().getUTCMonth(), 1)).toISOString().slice(0, 7);
    for (const geo of ctx.config.geos) {
      for (const s of EUROSTAT_SERIES.filter((x) => ctx.config.series.includes(x.id))) {
        if (ctx.counters.stop) return { drafts };
        const qs = new URLSearchParams({ format: "JSON", lang: "EN", geo, ...s.params, sinceTimePeriod: since });
        try {
          const parsed = parseJsonStat(await ctx.fetch({ cacheKey: `${s.dataset}:${geo}:${JSON.stringify(s.params)}:${since}`, url: `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${s.dataset}?${qs}`, ttlMs: eurostatAdapter.pacing.cacheTtlMs }));
          const last = parsed.points[parsed.points.length - 1];
          if (!last) continue;
          const yearAgo = parsed.points.find((p) => p.period === `${Number(last.period.slice(0, 4)) - 1}${last.period.slice(4)}`);
          const change = s.kind === "rate" ? last.value : yearAgo ? pct(last.value, yearAgo.value) : null;
          const end = periodEnd(last.period)!;
          const notable = change !== null && Math.abs(change) >= (s.kind === "rate" ? 3 : 2);
          const direction: ImpactDirection = change === null ? "unknown" : (s.riskWhen === "up" ? change > 0 : change < 0) ? "risk" : "opportunity";
          const iso2 = geo === "EL" ? "GR" : toIso2(geo) ?? geo;
          drafts.push(makeDraft("eurostat", {
            externalId: `eurostat:${s.dataset}:${geo}:${last.period}:${last.value}`,
            topic: `${s.label} — ${geo} (${last.period})`,
            geography: geo,
            summary: `Eurostat ${s.dataset}: ${geo} için ${last.period} değeri ${fmt(last.value)} ${s.unit}.${change !== null ? ` ${s.kind === "rate" ? "Yıllık değişim" : "Yıllık değişim (ABYS hesabı)"}: %${fmt(change)}.` : " Bir yıl önceki dönem verisi yok; değişim hesaplanmadı."} AYLIK istatistik; yayın gecikmesi vardır.`,
            publishedAt: parsed.updated ?? end,
            observedAt: end,
            validFrom: null,
            validTo: null,
            relevance: notable ? 0.6 : 0.35,
            confidence: 0.9,
            sourceUri: `https://ec.europa.eu/eurostat/databrowser/view/${s.dataset}/default/table?lang=en`,
            core: {
              category: s.category, sectors: s.sectors, countries: [iso2], geography: geo, geographyBasis: "provider_field", commodities: [], eventAt: end, eventTimeKnown: true,
              frequency: "monthly", evidenceLevel: "official_statistic", impactDirection: direction, impactChannels: s.category === "producer_prices" || s.category === "inflation" ? ["cost", "demand"] : ["demand"],
              impactNote: change === null ? "Değişim hesaplanamadı" : `${s.label}: yıllık %${fmt(change)}`, originalRef: { id: `${s.dataset}/${geo}/${last.period}`, url: `https://ec.europa.eu/eurostat/databrowser/view/${s.dataset}/default/table?lang=en` },
              metric: { value: last.value, unit: s.unit, period: last.period, changePct: change, baseline: s.kind === "rate" ? null : yearAgo?.period ?? null },
            },
            extra: { derivedChange: s.kind !== "rate", seriesId: s.id },
          }));
        } catch (err) {
          if (noteError(ctx.counters, err, `Eurostat ${s.dataset}/${geo}`)) return { drafts };
        }
      }
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- EIA ----------------------------------------------------------------

interface EiaSeries { id: string; route: string; series: string; label: string; commodity: string; sectors: string[] }

export const EIA_SERIES: EiaSeries[] = [
  { id: "brent", route: "petroleum/pri/spt", series: "RBRTE", label: "Brent ham petrol spot fiyatı", commodity: "crude_oil", sectors: ["oil_gas", "logistics", "chemicals"] },
  { id: "wti", route: "petroleum/pri/spt", series: "RWTC", label: "WTI ham petrol spot fiyatı", commodity: "crude_oil", sectors: ["oil_gas"] },
  { id: "jet_fuel", route: "petroleum/pri/spt", series: "EER_EPJK_PF4_RGC_DPG", label: "Jet yakıtı spot fiyatı (ABD Körfezi)", commodity: "jet_fuel", sectors: ["aviation"] },
  { id: "diesel", route: "petroleum/pri/spt", series: "EER_EPD2DXL0_PF4_RGC_DPG", label: "Ultra düşük kükürtlü dizel spot fiyatı (ABD Körfezi)", commodity: "diesel", sectors: ["logistics", "agriculture"] },
  { id: "henry_hub", route: "natural-gas/pri/fut", series: "RNGWHHD", label: "Henry Hub doğal gaz spot fiyatı", commodity: "natural_gas", sectors: ["energy", "chemicals"] },
];

export function parseEia(json: unknown): { points: { period: string; value: number; units: string }[] } {
  const r = isObj(json) && isObj(json.response) ? json.response : null;
  if (!r || !Array.isArray(r.data)) throw bad("EIA", "response.data");
  const points: { period: string; value: number; units: string }[] = [];
  for (const d of r.data as unknown[]) {
    if (!isObj(d)) continue;
    const period = strOf(d.period);
    const value = numOf(d.value);
    if (!periodEnd(period) || value === null || value < 0) continue;
    points.push({ period, value, units: strOf(d.units) });
  }
  points.sort((a, b) => a.period.localeCompare(b.period));
  return { points };
}

function classifyEia(status: number, body: unknown): ExternalApiError | null {
  const code = isObj(body) && isObj(body.error) ? strOf(body.error.code) : isObj(body) ? strOf(body.code) : "";
  if (code === "OVER_RATE_LIMIT" || status === 429) return new ExternalApiError("rate_limited", "EIA istek sınırı aşıldı.", 429);
  if (code === "API_KEY_INVALID" || code === "API_KEY_MISSING") return new ExternalApiError("auth", "EIA API anahtarı eksik veya geçersiz.", status);
  return null;
}

export interface EiaConfig { series: string[] }

export const eiaAdapter: ProviderAdapter<EiaConfig> = {
  id: "eia",
  pacing: { minIntervalMs: 500, cacheTtlMs: 12 * 60 * 60_000 },
  configFields: [{ key: "series", label: "Enerji fiyat serileri", kind: "checklist", options: EIA_SERIES.map((s) => ({ value: s.id, label: s.label })) }],
  normalizeConfig(raw) {
    const all = EIA_SERIES.map((s) => s.id);
    const series = isObj(raw) && Array.isArray(raw.series) ? strList(raw.series, 10) : all;
    if (series.some((s) => !all.includes(s))) return { ok: false, errors: ["Bilinmeyen EIA serisi."] };
    return { ok: true, config: { series: series.length ? series : all } };
  },
  configStatus: (_c, env) => (env.EIA_API_KEY?.trim() ? { configured: true, missing: [] } : { configured: false, missing: ["EIA_API_KEY (sunucu ortam değişkeni; ücretsiz kayıt)"] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const key = (ctx.env.EIA_API_KEY ?? "").trim();
    for (const s of EIA_SERIES.filter((x) => ctx.config.series.includes(x.id))) {
      if (ctx.counters.stop) break;
      try {
        const url = `https://api.eia.gov/v2/${s.route}/data/?api_key=${encodeURIComponent(key)}&frequency=daily&data[0]=value&facets[series][]=${s.series}&sort[0][column]=period&sort[0][direction]=desc&length=60`;
        const { points } = parseEia(await ctx.fetch({ cacheKey: `${s.series}:${ctx.now().toISOString().slice(0, 10)}`, url, ttlMs: eiaAdapter.pacing.cacheTtlMs, secrets: [key], classifyError: classifyEia }));
        const last = points[points.length - 1];
        if (!last) continue;
        const monthAgo = [...points].reverse().find((p) => Date.parse(p.period) <= Date.parse(last.period) - 28 * 86_400_000);
        const change = monthAgo ? pct(last.value, monthAgo.value) : null;
        const end = periodEnd(last.period)!;
        drafts.push(makeDraft("eia", {
          externalId: `eia:${s.series}:${last.period}`,
          topic: `${s.label}: ${fmt(last.value, 2)} ${last.units} (${last.period})`,
          geography: "Küresel referans fiyat",
          summary: `EIA ${s.series}: ${last.period} günü ${fmt(last.value, 2)} ${last.units}.${change !== null ? ` ~30 günlük değişim (ABYS hesabı, ${monthAgo!.period} bazlı): %${fmt(change)}.` : " Karşılaştırma için yeterli geçmiş yok."} Günlük spot fiyat; gecikmeli yayımlanabilir.`,
          publishedAt: end,
          observedAt: end,
          relevance: change !== null && Math.abs(change) >= 10 ? 0.7 : 0.4,
          confidence: 0.9,
          sourceUri: `https://www.eia.gov/opendata/browser/${s.route}`,
          core: {
            category: "energy_price", sectors: s.sectors, countries: [], geography: "Küresel", geographyBasis: "unknown", commodities: [s.commodity], eventAt: end, eventTimeKnown: true,
            frequency: "daily", evidenceLevel: "official_statistic", impactDirection: change === null ? "unknown" : change > 0 ? "risk" : "opportunity", impactChannels: ["cost"],
            impactNote: change === null ? `${s.label}` : `${s.label} ~30 günde %${fmt(change)}`, originalRef: { id: s.series, url: `https://www.eia.gov/opendata/browser/${s.route}` },
            metric: { value: last.value, unit: last.units, period: last.period, changePct: change, baseline: monthAgo?.period ?? null },
          },
          extra: { derivedChange: true, seriesId: s.id },
        }));
      } catch (err) {
        if (noteError(ctx.counters, err, `EIA ${s.series}`, [key])) break;
      }
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- FAOSTAT ----------------------------------------------------------------

export const FAO_ITEMS: { code: string; label: string; commodity: string }[] = [
  { code: "15", label: "Buğday", commodity: "wheat" }, { code: "56", label: "Mısır", commodity: "maize" }, { code: "27", label: "Pirinç", commodity: "rice" },
  { code: "44", label: "Arpa", commodity: "barley" }, { code: "236", label: "Soya fasulyesi", commodity: "soybeans" }, { code: "267", label: "Ayçiçeği tohumu", commodity: "sunflower" },
  { code: "156", label: "Şeker kamışı", commodity: "sugar" }, { code: "157", label: "Şeker pancarı", commodity: "sugar" }, { code: "328", label: "Pamuk (çiğit)", commodity: "cotton" },
];

export function parseFaostat(json: unknown): { rows: { area: string; areaCode: string; itemCode: string; year: number; value: number; unit: string; flag: string }[] } {
  if (!isObj(json) || !Array.isArray(json.data)) throw bad("FAOSTAT", "data");
  const pick = (o: Record<string, unknown>, ...keys: string[]) => { for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]; return undefined; };
  const rows: { area: string; areaCode: string; itemCode: string; year: number; value: number; unit: string; flag: string }[] = [];
  for (const d of json.data as unknown[]) {
    if (!isObj(d)) continue;
    const year = numOf(pick(d, "Year", "year"));
    const value = numOf(pick(d, "Value", "value"));
    const itemCode = String(pick(d, "Item Code", "item_code", "itemCode") ?? "");
    const areaCode = String(pick(d, "Area Code", "area_code", "areaCode") ?? "");
    if (year === null || year < 1961 || year > 2100 || value === null || value < 0 || !itemCode || !areaCode) continue;
    rows.push({ area: strOf(pick(d, "Area", "area")).slice(0, 80), areaCode, itemCode, year, value, unit: strOf(pick(d, "Unit", "unit")).slice(0, 20), flag: strOf(pick(d, "Flag", "flag")).slice(0, 4) });
  }
  return { rows };
}

export interface FaostatConfig { areas: string[]; items: string[] }

export const faostatAdapter: ProviderAdapter<FaostatConfig> = {
  id: "faostat",
  pacing: { minIntervalMs: 600, cacheTtlMs: 7 * 24 * 60 * 60_000 },
  configFields: [
    { key: "areas", label: "FAO ülke kodları (sayısal; ör. Türkiye 223)", kind: "list" },
    { key: "items", label: "Ürünler", kind: "checklist", options: FAO_ITEMS.map((i) => ({ value: i.code, label: i.label })) },
  ],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const areas = strList(r.areas, 10, 5);
    const all = FAO_ITEMS.map((i) => i.code);
    const items = Array.isArray(r.items) ? strList(r.items, 10, 5) : ["15", "56", "27", "44"];
    const errors = [...(areas.some((a) => !/^\d{1,4}$/.test(a)) ? ["FAO ülke kodları sayısal olmalı."] : []), ...(items.some((i) => !all.includes(i)) ? ["Bilinmeyen FAO ürün kodu."] : [])];
    return errors.length ? { ok: false, errors } : { ok: true, config: { areas, items } };
  },
  configStatus: (c, env) => {
    const missing = [...(env.FAOSTAT_ACCESS_TOKEN?.trim() ? [] : ["FAOSTAT_ACCESS_TOKEN (ücretsiz FAOSTAT hesabıyla alınan jeton)"]), ...(c.areas.length ? [] : ["En az bir FAO ülke kodu"])];
    return { configured: missing.length === 0, missing };
  },
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const token = (ctx.env.FAOSTAT_ACCESS_TOKEN ?? "").trim();
    const y = ctx.now().getUTCFullYear();
    const years = Array.from({ length: 6 }, (_, i) => y - 1 - i).join(",");
    const url = `https://faostatservices.fao.org/api/v1/en/data/QCL?area=${ctx.config.areas.join(",")}&element=2510&item=${ctx.config.items.join(",")}&year=${years}&show_codes=true&output_type=objects`;
    let rows: ReturnType<typeof parseFaostat>["rows"];
    try {
      rows = parseFaostat(await ctx.fetch({ cacheKey: `qcl:${ctx.config.areas.join(",")}:${ctx.config.items.join(",")}:${years}`, url, ttlMs: faostatAdapter.pacing.cacheTtlMs, headers: { authorization: `Bearer ${token}` }, secrets: [token], timeoutMs: 45_000 })).rows;
    } catch (err) {
      noteError(ctx.counters, err, "FAOSTAT", [token]);
      return { drafts };
    }
    const groups = new Map<string, typeof rows>();
    for (const r of rows) groups.set(`${r.areaCode}:${r.itemCode}`, [...(groups.get(`${r.areaCode}:${r.itemCode}`) ?? []), r]);
    for (const list of groups.values()) {
      list.sort((a, b) => a.year - b.year);
      const last = list[list.length - 1];
      const prev = list.find((r) => r.year === last.year - 1);
      const item = FAO_ITEMS.find((i) => i.code === last.itemCode);
      if (!item) continue;
      const change = prev ? pct(last.value, prev.value) : null;
      const end = periodEnd(String(last.year))!;
      drafts.push(makeDraft("faostat", {
        externalId: `faostat:QCL:${last.areaCode}:${last.itemCode}:${last.year}:${last.value}`,
        topic: `Tarım üretimi: ${item.label} — ${last.area} (${last.year})`,
        geography: last.area || `FAO ${last.areaCode}`,
        summary: `FAOSTAT QCL: ${last.area} ${item.label} üretimi ${last.year} yılında ${fmt(last.value, 0)} ${last.unit}${last.flag ? ` (bayrak ${last.flag})` : ""}.${change !== null ? ` Önceki yıla göre değişim (ABYS hesabı): %${fmt(change)}.` : ""} YILLIK istatistik; en güncel yıl birkaç yıl gecikmeli olabilir.`,
        publishedAt: end,
        observedAt: end,
        relevance: change !== null && Math.abs(change) >= 10 ? 0.6 : 0.35,
        confidence: 0.85,
        sourceUri: "https://www.fao.org/faostat/en/#data/QCL",
        core: {
          category: "agri_production", sectors: ["agriculture", "food_beverage"], countries: [], geography: last.area, geographyBasis: "provider_field", commodities: [item.commodity],
          eventAt: end, eventTimeKnown: true, frequency: "annual", evidenceLevel: "official_statistic", impactDirection: change === null ? "unknown" : change < 0 ? "risk" : "opportunity",
          impactChannels: ["supply", "cost"], impactNote: change === null ? `${item.label} üretimi` : `${item.label} üretimi yıllık %${fmt(change)}`,
          originalRef: { id: `QCL/${last.areaCode}/${last.itemCode}/${last.year}`, url: "https://www.fao.org/faostat/en/#data/QCL" },
          metric: { value: last.value, unit: last.unit, period: String(last.year), changePct: change, baseline: prev ? String(prev.year) : null },
        },
        extra: { faoArea: last.areaCode, faoItem: last.itemCode, derivedChange: true },
      }));
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- UN Comtrade (review_required) ----------------------------------------------------------------

export function parseComtrade(json: unknown): { rows: { reporter: string; reporterCode: string; period: string; flow: "M" | "X"; value: number }[] } {
  if (!isObj(json) || !Array.isArray(json.data)) throw bad("UN Comtrade", "data");
  const rows: { reporter: string; reporterCode: string; period: string; flow: "M" | "X"; value: number }[] = [];
  for (const d of json.data as unknown[]) {
    if (!isObj(d)) continue;
    const flow = strOf(d.flowCode);
    const value = numOf(d.primaryValue);
    const period = String(d.period ?? d.refYear ?? "");
    if ((flow !== "M" && flow !== "X") || value === null || value < 0 || !/^\d{4}$/.test(period)) continue;
    rows.push({ reporter: strOf(d.reporterDesc).slice(0, 80), reporterCode: String(d.reporterCode ?? ""), period, flow, value });
  }
  return { rows };
}

export interface ComtradeConfig { reporters: string[] }

export const comtradeAdapter: ProviderAdapter<ComtradeConfig> = {
  id: "comtrade",
  pacing: { minIntervalMs: 1100, cacheTtlMs: 7 * 24 * 60 * 60_000 },
  configFields: [{ key: "reporters", label: "Raporlayan ülke kodları (UN M49 sayısal; ör. Türkiye 792)", kind: "list" }],
  normalizeConfig(raw) {
    const reporters = isObj(raw) ? strList(raw.reporters, 10, 4) : [];
    if (reporters.some((r) => !/^\d{1,3}$/.test(r))) return { ok: false, errors: ["M49 kodları sayısal olmalı."] };
    return { ok: true, config: { reporters } };
  },
  configStatus: (c, env) => {
    const missing = [...(env.COMTRADE_API_KEY?.trim() ? [] : ["COMTRADE_API_KEY (sunucu ortam değişkeni)"]), ...(c.reporters.length ? [] : ["En az bir raporlayan ülke (M49)"])];
    return { configured: missing.length === 0, missing };
  },
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const key = (ctx.env.COMTRADE_API_KEY ?? "").trim();
    const y = ctx.now().getUTCFullYear();
    for (const rep of ctx.config.reporters) {
      if (ctx.counters.stop) break;
      try {
        const url = `https://comtradeapi.un.org/data/v1/get/C/A/HS?reporterCode=${rep}&period=${y - 1},${y - 2},${y - 3}&cmdCode=TOTAL&flowCode=M,X&partnerCode=0`;
        const { rows } = parseComtrade(await ctx.fetch({ cacheKey: `tot:${rep}:${y}`, url, ttlMs: comtradeAdapter.pacing.cacheTtlMs, headers: { "Ocp-Apim-Subscription-Key": key }, secrets: [key] }));
        for (const flow of ["M", "X"] as const) {
          const list = rows.filter((r) => r.flow === flow).sort((a, b) => a.period.localeCompare(b.period));
          const last = list[list.length - 1];
          if (!last) continue;
          const prev = list.find((r) => Number(r.period) === Number(last.period) - 1);
          const change = prev ? pct(last.value, prev.value) : null;
          const end = periodEnd(last.period)!;
          const label = flow === "M" ? "ithalat" : "ihracat";
          drafts.push(makeDraft("comtrade", {
            externalId: `comtrade:${rep}:${flow}:${last.period}:${last.value}`,
            topic: `Toplam ${label} — ${last.reporter || rep} (${last.period})`,
            geography: last.reporter || `M49 ${rep}`,
            summary: `UN Comtrade: ${last.reporter || rep} toplam mal ${label}ı ${last.period} yılında ${fmt(last.value / 1e9, 1)} milyar ABD doları.${change !== null ? ` Yıllık değişim (ABYS hesabı): %${fmt(change)}.` : ""} YILLIK veri.`,
            publishedAt: end,
            observedAt: end,
            relevance: 0.4,
            confidence: 0.85,
            sourceUri: "https://comtradeplus.un.org/",
            core: {
              category: "trade_flow", sectors: ["logistics"], countries: [], geography: last.reporter, geographyBasis: "provider_field", commodities: [], eventAt: end, eventTimeKnown: true,
              frequency: "annual", evidenceLevel: "official_statistic", impactDirection: "unknown", impactChannels: ["demand"], impactNote: `Toplam ${label} eğilimi`,
              originalRef: { id: `${rep}/${flow}/${last.period}`, url: "https://comtradeplus.un.org/" }, metric: { value: last.value, unit: "USD", period: last.period, changePct: change, baseline: prev?.period ?? null },
            },
            extra: { derivedChange: true },
          }));
        }
      } catch (err) {
        if (noteError(ctx.counters, err, `Comtrade ${rep}`, [key])) break;
      }
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- WTO (review_required) ----------------------------------------------------------------

export function parseWto(json: unknown): { rows: { indicator: string; indicatorCode: string; economy: string; economyCode: string; year: number; value: number; unit: string }[] } {
  if (!isObj(json) || !Array.isArray(json.Dataset)) throw bad("WTO", "Dataset");
  const rows: { indicator: string; indicatorCode: string; economy: string; economyCode: string; year: number; value: number; unit: string }[] = [];
  for (const d of json.Dataset as unknown[]) {
    if (!isObj(d)) continue;
    const year = numOf(d.Year);
    const value = numOf(d.Value);
    if (year === null || value === null || !strOf(d.IndicatorCode)) continue;
    rows.push({ indicator: strOf(d.Indicator).slice(0, 120), indicatorCode: strOf(d.IndicatorCode), economy: strOf(d.ReportingEconomy).slice(0, 80), economyCode: String(d.ReportingEconomyCode ?? ""), year, value, unit: strOf(d.Unit).slice(0, 40) });
  }
  return { rows };
}

export interface WtoConfig { economies: string[] }

export const wtoAdapter: ProviderAdapter<WtoConfig> = {
  id: "wto",
  pacing: { minIntervalMs: 1100, cacheTtlMs: 7 * 24 * 60 * 60_000 },
  configFields: [{ key: "economies", label: "Raporlayan ekonomi kodları (WTO/M49 sayısal; ör. Türkiye 792)", kind: "list" }],
  normalizeConfig(raw) {
    const economies = isObj(raw) ? strList(raw.economies, 10, 4) : [];
    if (economies.some((r) => !/^\d{1,3}$/.test(r))) return { ok: false, errors: ["Ekonomi kodları sayısal olmalı."] };
    return { ok: true, config: { economies } };
  },
  configStatus: (c, env) => {
    const missing = [...(env.WTO_API_KEY?.trim() ? [] : ["WTO_API_KEY (sunucu ortam değişkeni)"]), ...(c.economies.length ? [] : ["En az bir ekonomi kodu"])];
    return { configured: missing.length === 0, missing };
  },
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const key = (ctx.env.WTO_API_KEY ?? "").trim();
    const y = ctx.now().getUTCFullYear();
    try {
      const url = `https://api.wto.org/timeseries/v1/data?i=ITS_MTV_AX,ITS_MTV_AM&r=${ctx.config.economies.join(",")}&ps=${y - 5}-${y}&fmt=json&mode=full&max=500`;
      const { rows } = parseWto(await ctx.fetch({ cacheKey: `mtv:${ctx.config.economies.join(",")}:${y}`, url, ttlMs: wtoAdapter.pacing.cacheTtlMs, headers: { "Ocp-Apim-Subscription-Key": key }, secrets: [key] }));
      const groups = new Map<string, typeof rows>();
      for (const r of rows) groups.set(`${r.economyCode}:${r.indicatorCode}`, [...(groups.get(`${r.economyCode}:${r.indicatorCode}`) ?? []), r]);
      for (const list of groups.values()) {
        list.sort((a, b) => a.year - b.year);
        const last = list[list.length - 1];
        const prev = list.find((r) => r.year === last.year - 1);
        const change = prev ? pct(last.value, prev.value) : null;
        const end = periodEnd(String(last.year))!;
        drafts.push(makeDraft("wto", {
          externalId: `wto:${last.indicatorCode}:${last.economyCode}:${last.year}:${last.value}`,
          topic: `${last.indicator || last.indicatorCode} — ${last.economy} (${last.year})`,
          geography: last.economy,
          summary: `WTO Stats: ${last.economy}, ${last.indicator} ${last.year}: ${fmt(last.value, 0)} ${last.unit}.${change !== null ? ` Yıllık değişim (ABYS hesabı): %${fmt(change)}.` : ""}`,
          publishedAt: end,
          observedAt: end,
          relevance: 0.4,
          confidence: 0.85,
          sourceUri: "https://stats.wto.org/",
          core: {
            category: "trade_flow", sectors: ["logistics"], countries: [], geography: last.economy, geographyBasis: "provider_field", commodities: [], eventAt: end, eventTimeKnown: true,
            frequency: "annual", evidenceLevel: "official_statistic", impactDirection: "unknown", impactChannels: ["demand"], impactNote: last.indicator,
            originalRef: { id: `${last.indicatorCode}/${last.economyCode}/${last.year}`, url: "https://stats.wto.org/" }, metric: { value: last.value, unit: last.unit, period: String(last.year), changePct: change, baseline: prev ? String(prev.year) : null },
          },
          extra: { derivedChange: true },
        }));
      }
    } catch (err) {
      noteError(ctx.counters, err, "WTO", [key]);
    }
    return { drafts };
  },
};
