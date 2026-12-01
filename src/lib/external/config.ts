import { createHash } from "node:crypto";
import { DEFAULT_WEATHER_THRESHOLDS, type WeatherLocation, type WeatherThresholds } from "./weatherapi";
import { NEWS_CATEGORIES } from "./relevance";
import { isValidCountryCode, WB_INDICATORS } from "./worldbank";
import type { ExternalProviderId } from "./types";

/** Kurum bazlı sağlayıcı yapılandırması (doğrulanmış). Sabit lokasyon/ülke YOKTUR; tanımsızsa "yapılandırılmamış". */

export interface WeatherConfig { locations: WeatherLocation[]; thresholds: WeatherThresholds }
export interface GdeltConfig { categories: string[]; watchRegions: string[] }
export interface WorldBankConfig { countries: string[]; indicators: string[] }
export type ProviderConfig = WeatherConfig | GdeltConfig | WorldBankConfig;

const slug = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "loc";
const LOCATION_QUERY = /^(-?\d{1,3}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?|[\p{L}\p{N}][\p{L}\p{N} .,'’()\-]{1,78})$/u;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function locationId(label: string, query: string): string {
  return `${slug(label)}-${createHash("sha1").update(query.trim().toLowerCase()).digest("hex").slice(0, 6)}`;
}

export function normalizeConfig(provider: ExternalProviderId, raw: unknown): { ok: true; config: ProviderConfig } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const input = isObj(raw) ? raw : {};
  if (provider === "weatherapi") {
    const rawLocs = Array.isArray(input.locations) ? input.locations : [];
    if (rawLocs.length > 5) errors.push("En fazla 5 lokasyon tanımlanabilir.");
    const locations: WeatherLocation[] = [];
    for (const l of rawLocs.slice(0, 5)) {
      if (!isObj(l) || typeof l.query !== "string") { errors.push("Her lokasyon bir 'query' (şehir adı veya enlem,boylam) içermeli."); continue; }
      const query = l.query.trim();
      const label = (typeof l.label === "string" && l.label.trim() ? l.label.trim() : query).slice(0, 60);
      if (!LOCATION_QUERY.test(query)) { errors.push(`Geçersiz lokasyon sorgusu: ${query.slice(0, 40)}`); continue; }
      const coords = /^(-?\d+(\.\d+)?)\s*,\s*(-?\d+(\.\d+)?)$/.exec(query);
      if (coords && (Math.abs(Number(coords[1])) > 90 || Math.abs(Number(coords[3])) > 180)) { errors.push("Enlem ±90, boylam ±180 aralığında olmalı."); continue; }
      locations.push({ id: locationId(label, query), label, query });
    }
    const t = isObj(input.thresholds) ? input.thresholds : {};
    const pick = (k: keyof WeatherThresholds, min: number, max: number) => {
      const v = t[k];
      if (v === undefined) return DEFAULT_WEATHER_THRESHOLDS[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) { errors.push(`Eşik ${k} ${min}–${max} aralığında sayı olmalı.`); return DEFAULT_WEATHER_THRESHOLDS[k]; }
      return v;
    };
    const thresholds: WeatherThresholds = { heatC: pick("heatC", 20, 60), frostC: pick("frostC", -30, 10), rainMm: pick("rainMm", 5, 500), windKph: pick("windKph", 20, 200), snowCm: pick("snowCm", 1, 200) };
    return errors.length ? { ok: false, errors } : { ok: true, config: { locations, thresholds } };
  }
  if (provider === "gdelt") {
    const all = NEWS_CATEGORIES.map((c) => c.id);
    const cats = Array.isArray(input.categories) ? input.categories.filter((c): c is string => typeof c === "string") : all;
    const unknown = cats.filter((c) => !all.includes(c));
    if (unknown.length) errors.push(`Bilinmeyen kategori: ${unknown.join(", ")}`);
    const regions = Array.isArray(input.watchRegions) ? input.watchRegions.filter((r): r is string => typeof r === "string").map((r) => r.trim()).filter(Boolean) : [];
    if (regions.length > 10 || regions.some((r) => r.length > 60)) errors.push("En fazla 10 izlenen bölge (her biri ≤60 karakter).");
    return errors.length ? { ok: false, errors } : { ok: true, config: { categories: cats.length ? cats : all, watchRegions: regions.slice(0, 10) } };
  }
  const countries = Array.isArray(input.countries) ? input.countries.filter((c): c is string => typeof c === "string").map((c) => c.trim().toUpperCase()) : [];
  if (countries.length > 10) errors.push("En fazla 10 ülke tanımlanabilir.");
  if (countries.some((c) => !isValidCountryCode(c))) errors.push("Ülke kodları ISO-2 veya ISO-3 (harf) olmalı.");
  const allInd = WB_INDICATORS.map((i) => i.code);
  const ind = Array.isArray(input.indicators) ? input.indicators.filter((c): c is string => typeof c === "string") : allInd;
  if (ind.some((c) => !allInd.includes(c))) errors.push("Bilinmeyen gösterge kodu.");
  return errors.length ? { ok: false, errors } : { ok: true, config: { countries: [...new Set(countries)].slice(0, 10), indicators: ind.length ? ind : allInd } };
}

/** Yapılandırma durumu: eksik olanlar açıkça listelenir (veri uydurulmaz). */
export function configStatus(provider: ExternalProviderId, config: ProviderConfig | Record<string, never>, env: Record<string, string | undefined> = process.env): { configured: boolean; missing: string[] } {
  const missing: string[] = [];
  if (provider === "weatherapi") {
    if (!env.WEATHERAPI_API_KEY?.trim()) missing.push("WEATHERAPI_API_KEY (sunucu ortam değişkeni)");
    if (((config as Partial<WeatherConfig>).locations?.length ?? 0) === 0) missing.push("En az bir kurum lokasyonu (faaliyet bölgesi)");
  } else if (provider === "worldbank") {
    if (((config as Partial<WorldBankConfig>).countries?.length ?? 0) === 0) missing.push("En az bir ülke (ISO kodu)");
  }
  return { configured: missing.length === 0, missing };
}
