import { createHash } from "node:crypto";
import { countriesInText, countryFromName, toIso2 } from "../geo";
import { guessEventGeography } from "../relevance";
import type { EventCategory } from "../sectors";
import { ExternalApiError, type ExternalDraft } from "../types";
import { noteError } from "./context";
import { isoOrNull, makeDraft } from "./draft";
import { isObj, numOf, strList, strOf, type ProviderAdapter } from "./types";

const h = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);
const bad = (provider: string, why: string) => new ExternalApiError("bad_content", `${provider} yanıtı beklenen yapıda değil (${why}).`);

// ---------------------------------------------------------------- USGS ----------------------------------------------------------------

export interface UsgsQuake {
  id: string;
  mag: number;
  place: string;
  time: string;
  updated: string | null;
  url: string;
  alert: string | null;
  tsunami: boolean;
  status: string;
  lon: number;
  lat: number;
  depthKm: number | null;
  countryIso2: string | null;
}

/** USGS GeoJSON FeatureCollection. Zorunlu alanları eksik/bozuk olan olaylar reddedilir (sayılır). */
export function parseUsgsFeed(json: unknown): { quakes: UsgsQuake[]; rejected: number; generatedAt: string | null } {
  if (!isObj(json) || json.type !== "FeatureCollection" || !Array.isArray(json.features)) throw bad("USGS", "FeatureCollection/features");
  const generatedAt = isObj(json.metadata) ? isoOrNull(numOf(json.metadata.generated)) : null;
  const quakes: UsgsQuake[] = [];
  let rejected = 0;
  for (const f of json.features as unknown[]) {
    if (!isObj(f) || !isObj(f.properties) || !isObj(f.geometry) || !Array.isArray(f.geometry.coordinates)) { rejected++; continue; }
    const p = f.properties;
    const [lon, lat, depth] = (f.geometry.coordinates as unknown[]).map(numOf);
    const mag = numOf(p.mag);
    const time = isoOrNull(numOf(p.time));
    const id = strOf(f.id);
    const url = strOf(p.url);
    if (!id || mag === null || !time || lon === null || lat === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !url.startsWith("https://")) { rejected++; continue; }
    const place = strOf(p.place).slice(0, 160);
    const tail = place.includes(",") ? place.split(",").pop()!.trim() : place.replace(/^.*\bof\s+/i, "").trim();
    quakes.push({
      id, mag, place, time, updated: isoOrNull(numOf(p.updated)), url, alert: strOf(p.alert) || null, tsunami: numOf(p.tsunami) === 1,
      status: strOf(p.status) || "automatic", lon, lat, depthKm: depth ?? null, countryIso2: countryFromName(tail) ?? countriesInText(place, 1)[0] ?? null,
    });
  }
  return { quakes, rejected, generatedAt };
}

export interface UsgsConfig { minMagnitude: number }

export const usgsAdapter: ProviderAdapter<UsgsConfig> = {
  id: "usgs",
  pacing: { minIntervalMs: 1000, cacheTtlMs: 15 * 60_000 },
  configFields: [{ key: "minMagnitude", label: "En düşük büyüklük (M)", kind: "number", help: "Varsayılan 5,5. Küresel akış M4.5+ olayları içerir." }],
  normalizeConfig(raw) {
    const m = isObj(raw) ? numOf(raw.minMagnitude) : null;
    if (m !== null && (m < 4.5 || m > 9)) return { ok: false, errors: ["En düşük büyüklük 4,5–9 aralığında olmalı."] };
    return { ok: true, config: { minMagnitude: m ?? 5.5 } };
  },
  configStatus: () => ({ configured: true, missing: [] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    let json: unknown;
    try {
      json = await ctx.fetch({ cacheKey: "feed:4.5_day", url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson", ttlMs: usgsAdapter.pacing.cacheTtlMs, accept: "application/geo+json, application/json" });
    } catch (err) {
      noteError(ctx.counters, err, "USGS");
      return { drafts };
    }
    const { quakes } = parseUsgsFeed(json);
    const retrievedAt = ctx.now().toISOString();
    for (const q of quakes) {
      if (q.mag < ctx.config.minMagnitude && !q.tsunami && !(q.alert && q.alert !== "green")) continue;
      const severe = q.mag >= 7 || q.alert === "red" || q.alert === "orange";
      drafts.push(makeDraft("usgs", {
        externalId: `usgs:${q.id}:${q.updated ?? q.time}`,
        topic: `Deprem M${q.mag.toFixed(1)} — ${q.place || "konum belirtilmemiş"}`,
        geography: q.place || `${q.lat.toFixed(2)}, ${q.lon.toFixed(2)}`,
        summary: `USGS ölçümü: M${q.mag.toFixed(1)}, ${q.place}. Olay zamanı ${q.time}${q.depthKm !== null ? `, derinlik ${q.depthKm.toFixed(0)} km` : ""}${q.tsunami ? ", tsunami bayrağı var" : ""}${q.alert ? `, PAGER uyarı düzeyi: ${q.alert}` : ""}. Durum: ${q.status === "reviewed" ? "incelenmiş" : "otomatik (revize edilebilir)"}.`,
        publishedAt: q.updated ?? q.time,
        observedAt: q.time,
        validFrom: q.time,
        validTo: null,
        relevance: severe ? 0.75 : 0.5,
        confidence: q.status === "reviewed" ? 0.9 : 0.75,
        sourceUri: q.url,
        core: {
          category: "natural_disaster_earthquake", sectors: [], countries: q.countryIso2 ? [q.countryIso2] : [], geography: q.place,
          geographyBasis: q.countryIso2 ? "provider_field" : "coordinates", commodities: [], eventAt: q.time, eventTimeKnown: true, frequency: "realtime",
          evidenceLevel: "observation", impactDirection: "risk", impactChannels: ["operations", "supply", "safety"],
          impactNote: severe ? "Büyük deprem: bölgedeki tesis, tedarikçi ve lojistik kesintisi olasılığı" : "Orta büyüklükte deprem: bölgede tesis/tedarikçi varsa kontrol edin",
          originalRef: { id: q.id, url: q.url }, metric: { value: q.mag, unit: "Mw", period: q.time.slice(0, 10) },
        },
        extra: { lat: q.lat, lon: q.lon, alert: q.alert, tsunami: q.tsunami, reviewStatusAtSource: q.status, retrievedAt },
      }));
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- EONET ----------------------------------------------------------------

const EONET_CATEGORIES: Record<string, { cat: EventCategory; label: string }> = {
  wildfires: { cat: "wildfire", label: "Orman yangını" },
  severeStorms: { cat: "natural_disaster_storm", label: "Şiddetli fırtına" },
  volcanoes: { cat: "volcano", label: "Volkan" },
  floods: { cat: "natural_disaster_flood", label: "Sel" },
  drought: { cat: "drought_heat", label: "Kuraklık" },
  tempExtremes: { cat: "drought_heat", label: "Aşırı sıcaklık" },
  earthquakes: { cat: "natural_disaster_earthquake", label: "Deprem" },
  landslides: { cat: "natural_disaster_flood", label: "Heyelan" },
  dustHaze: { cat: "weather_risk", label: "Toz/pus" },
  snow: { cat: "weather_risk", label: "Kar" },
};

export interface EonetEvent {
  id: string;
  title: string;
  categoryId: string;
  link: string;
  sources: { id: string; url: string }[];
  lastDate: string;
  firstDate: string;
  lon: number | null;
  lat: number | null;
  magnitude: { value: number; unit: string } | null;
  closed: string | null;
}

export function parseEonetEvents(json: unknown): { events: EonetEvent[]; rejected: number } {
  if (!isObj(json) || !Array.isArray(json.events)) throw bad("EONET", "events");
  const events: EonetEvent[] = [];
  let rejected = 0;
  for (const e of json.events as unknown[]) {
    if (!isObj(e) || !Array.isArray(e.categories) || !Array.isArray(e.geometry)) { rejected++; continue; }
    const cat = isObj(e.categories[0]) ? strOf(e.categories[0].id) : "";
    const geoms = (e.geometry as unknown[]).filter(isObj).map((g) => ({ date: isoOrNull(g.date), coords: Array.isArray(g.coordinates) ? g.coordinates : [], type: strOf(g.type), mag: numOf(g.magnitudeValue), unit: strOf(g.magnitudeUnit) })).filter((g) => g.date);
    const id = strOf(e.id);
    const title = strOf(e.title).replace(/\s+/g, " ").trim().slice(0, 200);
    if (!id || !title || !cat || geoms.length === 0) { rejected++; continue; }
    geoms.sort((a, b) => a.date!.localeCompare(b.date!));
    const last = geoms[geoms.length - 1];
    const point = last.type === "Point" ? last.coords.map(numOf) : [];
    events.push({
      id, title, categoryId: cat, link: strOf(e.link),
      sources: (Array.isArray(e.sources) ? e.sources : []).filter(isObj).map((s) => ({ id: strOf(s.id), url: strOf(s.url) })).filter((s) => s.url.startsWith("https://")).slice(0, 5),
      lastDate: last.date!, firstDate: geoms[0].date!, lon: point[0] ?? null, lat: point[1] ?? null,
      magnitude: last.mag !== null ? { value: last.mag, unit: last.unit } : null, closed: isoOrNull(e.closed),
    });
  }
  return { events, rejected };
}

export interface EonetConfig { categories: string[]; days: number }

export const eonetAdapter: ProviderAdapter<EonetConfig> = {
  id: "eonet",
  pacing: { minIntervalMs: 1000, cacheTtlMs: 2 * 60 * 60_000 },
  configFields: [
    { key: "categories", label: "Olay kategorileri", kind: "checklist", options: Object.entries(EONET_CATEGORIES).map(([value, v]) => ({ value, label: v.label })) },
    { key: "days", label: "Geriye dönük gün", kind: "number" },
  ],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const all = Object.keys(EONET_CATEGORIES);
    const cats = Array.isArray(r.categories) ? strList(r.categories, 20) : all.filter((c) => c !== "dustHaze" && c !== "snow");
    const unknown = cats.filter((c) => !all.includes(c));
    const days = numOf(r.days) ?? 10;
    const errors = [...(unknown.length ? [`Bilinmeyen EONET kategorisi: ${unknown.join(", ")}`] : []), ...(days < 1 || days > 60 ? ["Gün 1–60 aralığında olmalı."] : [])];
    return errors.length ? { ok: false, errors } : { ok: true, config: { categories: cats.length ? cats : all, days: Math.round(days) } };
  },
  configStatus: () => ({ configured: true, missing: [] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    let json: unknown;
    try {
      json = await ctx.fetch({ cacheKey: `open:${ctx.config.days}`, url: `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=${ctx.config.days}&limit=200`, ttlMs: eonetAdapter.pacing.cacheTtlMs });
    } catch (err) {
      noteError(ctx.counters, err, "EONET");
      return { drafts };
    }
    const { events } = parseEonetEvents(json);
    for (const e of events) {
      const meta = EONET_CATEGORIES[e.categoryId];
      if (!meta || !ctx.config.categories.includes(e.categoryId)) continue;
      const countries = countriesInText(e.title, 3);
      const places = guessEventGeography(e.title).places;
      const geo = countries.length || places.length ? [...places, ...countries].join(", ") : e.lat !== null && e.lon !== null ? `${e.lat.toFixed(2)}, ${e.lon.toFixed(2)} (koordinat)` : "Belirsiz";
      const link = e.sources[0]?.url ?? (e.link.startsWith("https://") ? e.link : `https://eonet.gsfc.nasa.gov/api/v3/events/${encodeURIComponent(e.id)}`);
      drafts.push(makeDraft("eonet", {
        externalId: `eonet:${e.id}:${e.lastDate}`,
        topic: `${meta.label}: ${e.title}`,
        geography: geo,
        summary: `NASA EONET açık olay kaydı (${meta.label}): ${e.title}. İlk kayıt ${e.firstDate.slice(0, 10)}, son konum güncellemesi ${e.lastDate}.${e.magnitude ? ` Büyüklük: ${e.magnitude.value} ${e.magnitude.unit}.` : ""} Kaynak: ${e.sources.map((s) => s.id).join(", ") || "belirtilmemiş"}. Ülke bilgisi sağlayıcıda yoktur; ${countries.length ? "başlıktan çıkarıldı" : "koordinat verildi"}.`,
        publishedAt: e.lastDate,
        observedAt: e.lastDate,
        validFrom: e.firstDate,
        validTo: e.closed,
        relevance: 0.5,
        confidence: 0.7,
        sourceUri: link,
        core: {
          category: meta.cat, sectors: [], countries, geography: geo, geographyBasis: countries.length ? "title_keyword" : e.lat !== null ? "coordinates" : "unknown",
          commodities: [], eventAt: e.lastDate, eventTimeKnown: true, frequency: "daily", evidenceLevel: "observation", impactDirection: "risk",
          impactChannels: ["operations", "supply", "safety"], impactNote: `${meta.label} olayı; bölgede tesis, tedarikçi veya rota varsa kontrol edin`,
          originalRef: { id: e.id, url: link }, metric: e.magnitude ? { value: e.magnitude.value, unit: e.magnitude.unit, period: e.lastDate.slice(0, 10) } : null,
        },
        extra: { lat: e.lat, lon: e.lon, eonetCategory: e.categoryId, eventSources: e.sources },
      }));
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- GDACS ----------------------------------------------------------------

const GDACS_TYPES: Record<string, { cat: EventCategory; label: string }> = {
  EQ: { cat: "natural_disaster_earthquake", label: "Deprem" },
  TC: { cat: "natural_disaster_storm", label: "Tropik siklon" },
  FL: { cat: "natural_disaster_flood", label: "Sel" },
  VO: { cat: "volcano", label: "Volkan" },
  DR: { cat: "drought_heat", label: "Kuraklık" },
  WF: { cat: "wildfire", label: "Orman yangını" },
};

export interface GdacsEvent {
  type: string;
  eventId: string;
  episodeId: string;
  name: string;
  alertLevel: "Green" | "Orange" | "Red";
  countries: string[];
  countryText: string;
  from: string;
  to: string | null;
  modified: string | null;
  severity: string;
  reportUrl: string;
}

export function parseGdacsEvents(json: unknown): { events: GdacsEvent[]; rejected: number } {
  if (!isObj(json) || !Array.isArray(json.features)) throw bad("GDACS", "features");
  const events: GdacsEvent[] = [];
  let rejected = 0;
  for (const f of json.features as unknown[]) {
    const p = isObj(f) && isObj(f.properties) ? f.properties : null;
    if (!p) { rejected++; continue; }
    const type = strOf(p.eventtype);
    const level = strOf(p.alertlevel);
    const from = isoOrNull(p.fromdate);
    const eventId = String(p.eventid ?? "");
    if (!GDACS_TYPES[type] || !["Green", "Orange", "Red"].includes(level) || !from || !eventId) { rejected++; continue; }
    const affected = Array.isArray(p.affectedcountries) ? (p.affectedcountries as unknown[]).filter(isObj).map((c) => toIso2(strOf(c.iso3))).filter((x): x is string => Boolean(x)) : [];
    const iso = toIso2(strOf(p.iso3));
    const url = isObj(p.url) ? strOf(p.url.report) : "";
    events.push({
      type, eventId, episodeId: String(p.episodeid ?? ""), name: strOf(p.name).slice(0, 160) || strOf(p.eventname).slice(0, 160), alertLevel: level as GdacsEvent["alertLevel"],
      countries: [...new Set([...(iso ? [iso] : []), ...affected])].slice(0, 8), countryText: strOf(p.country).slice(0, 120), from, to: isoOrNull(p.todate), modified: isoOrNull(p.datemodified),
      severity: isObj(p.severitydata) ? strOf(p.severitydata.severitytext).slice(0, 200) : "",
      reportUrl: url.startsWith("https://") ? url : `https://www.gdacs.org/report.aspx?eventtype=${type}&eventid=${encodeURIComponent(eventId)}`,
    });
  }
  return { events, rejected };
}

export interface GdacsConfig { minAlert: "Orange" | "Red"; days: number }

export const gdacsAdapter: ProviderAdapter<GdacsConfig> = {
  id: "gdacs",
  pacing: { minIntervalMs: 2000, cacheTtlMs: 30 * 60_000 },
  configFields: [{ key: "minAlert", label: "En düşük uyarı düzeyi (Orange/Red)", kind: "text" }, { key: "days", label: "Geriye dönük gün", kind: "number" }],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const minAlert = strOf(r.minAlert) || "Orange";
    const days = numOf(r.days) ?? 7;
    if (minAlert !== "Orange" && minAlert !== "Red") return { ok: false, errors: ["Uyarı düzeyi Orange veya Red olmalı."] };
    if (days < 1 || days > 30) return { ok: false, errors: ["Gün 1–30 aralığında olmalı."] };
    return { ok: true, config: { minAlert, days: Math.round(days) } };
  },
  configStatus: () => ({ configured: true, missing: [] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const to = ctx.now().toISOString().slice(0, 10);
    const from = new Date(ctx.now().getTime() - ctx.config.days * 86_400_000).toISOString().slice(0, 10);
    const levels = ctx.config.minAlert === "Red" ? "Red" : "Orange;Red";
    let json: unknown;
    try {
      json = await ctx.fetch({ cacheKey: `list:${levels}:${from}`, url: `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ;TC;FL;VO;DR;WF&alertlevel=${levels}&fromdate=${from}&todate=${to}`, ttlMs: gdacsAdapter.pacing.cacheTtlMs });
    } catch (err) {
      noteError(ctx.counters, err, "GDACS");
      return { drafts };
    }
    for (const e of parseGdacsEvents(json).events) {
      const meta = GDACS_TYPES[e.type];
      drafts.push(makeDraft("gdacs", {
        externalId: `gdacs:${e.type}:${e.eventId}:${e.episodeId}:${e.alertLevel}`,
        topic: `GDACS ${e.alertLevel} uyarısı — ${meta.label}: ${e.name || e.countryText}`,
        geography: e.countryText || e.countries.join(", ") || "Belirsiz",
        summary: `GDACS ${e.alertLevel} düzey ${meta.label} uyarısı${e.countryText ? ` (${e.countryText})` : ""}. Başlangıç ${e.from.slice(0, 10)}${e.to ? `, son ${e.to.slice(0, 10)}` : ""}. ${e.severity} GDACS bilgisi göstergeseldir; karar öncesi resmî makamlarla doğrulayın.`,
        publishedAt: e.modified ?? e.from,
        observedAt: e.from,
        validFrom: e.from,
        validTo: e.to,
        relevance: e.alertLevel === "Red" ? 0.8 : 0.6,
        confidence: 0.7,
        sourceUri: e.reportUrl,
        core: {
          category: meta.cat, sectors: [], countries: e.countries, geography: e.countryText, geographyBasis: e.countries.length ? "provider_field" : "unknown",
          commodities: [], eventAt: e.from, eventTimeKnown: true, frequency: "realtime", evidenceLevel: "official_alert", impactDirection: "risk",
          impactChannels: ["operations", "supply", "safety"], impactNote: `${meta.label} — GDACS ${e.alertLevel}: insani etki ve altyapı kesintisi olası`,
          originalRef: { id: `${e.type}-${e.eventId}`, url: e.reportUrl },
        },
        extra: { alertLevel: e.alertLevel, gdacsType: e.type, idHash: h(e.eventId) },
      }));
    }
    return { drafts };
  },
};
