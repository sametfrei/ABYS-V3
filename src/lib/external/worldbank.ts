import { fetchJson } from "./http";
import { ExternalApiError, SOURCE_LICENSES, type ExternalDraft } from "./types";

/**
 * World Bank Indicators API v2 (anahtarsız). Göstergeler YILLIKTIR (dönemsel): günlük/gerçek zamanlı değildir.
 * Her gözlemin ait olduğu yıl (dönem), kaynağın son güncelleme tarihi ve alınma zamanı saklanır.
 */

export const WB_BASE = "https://api.worldbank.org/v2";
export const WB_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface WbIndicator {
  code: string;
  labelTr: string;
  unit: string;
  group: "inflation" | "growth" | "labour" | "trade";
}

export const WB_INDICATORS: WbIndicator[] = [
  { code: "FP.CPI.TOTL.ZG", labelTr: "Tüketici enflasyonu (yıllık %)", unit: "%", group: "inflation" },
  { code: "NY.GDP.MKTP.KD.ZG", labelTr: "GSYH büyümesi (yıllık %)", unit: "%", group: "growth" },
  { code: "SL.UEM.TOTL.ZS", labelTr: "İşsizlik oranı (işgücünün %'si)", unit: "%", group: "labour" },
  { code: "NE.EXP.GNFS.ZS", labelTr: "Mal ve hizmet ihracatı (GSYH %)", unit: "% GSYH", group: "trade" },
  { code: "NE.IMP.GNFS.ZS", labelTr: "Mal ve hizmet ithalatı (GSYH %)", unit: "% GSYH", group: "trade" },
  { code: "NE.TRD.GNFS.ZS", labelTr: "Toplam ticaret (GSYH %)", unit: "% GSYH", group: "trade" },
];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function isValidCountryCode(code: string): boolean {
  return /^[A-Za-z]{2,3}$/.test(code.trim());
}

export function buildWbUrl(country: string, indicator: string, currentYear: number): string {
  return `${WB_BASE}/country/${encodeURIComponent(country.trim().toUpperCase())}/indicator/${encodeURIComponent(indicator)}?format=json&per_page=10&date=${currentYear - 9}:${currentYear}`;
}

export interface WbObservation {
  indicatorCode: string;
  countryName: string;
  countryIso2: string;
  countryIso3: string;
  /** Gözlemin ait olduğu yıl (dönem). */
  year: number;
  value: number;
  /** Kaynağın son güncelleme tarihi (YYYY-MM-DD). */
  lastUpdated: string;
}

/** Yanıt: [meta, [kayıtlar]] veya hata biçimi [{message:[...]}]. En son boş olmayan yıl seçilir. */
export function parseWbResponse(json: unknown, indicatorCode: string): WbObservation | null {
  if (!Array.isArray(json) || json.length === 0) throw new ExternalApiError("bad_content", "World Bank yanıtı beklenen yapıda değil.");
  const meta = json[0];
  if (isObj(meta) && Array.isArray(meta.message)) {
    const first = isObj(meta.message[0]) ? meta.message[0] : null;
    throw new ExternalApiError("http_error", `World Bank hata bildirdi${first && typeof first.value === "string" ? `: ${first.value.slice(0, 120)}` : ""}.`);
  }
  if (!isObj(meta) || typeof meta.lastupdated !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(meta.lastupdated)) {
    throw new ExternalApiError("bad_content", "World Bank üst bilgisi (lastupdated) geçersiz.");
  }
  const rows = json[1];
  if (rows === null || rows === undefined) return null;
  if (!Array.isArray(rows)) throw new ExternalApiError("bad_content", "World Bank veri alanı dizi değil.");
  let best: WbObservation | null = null;
  for (const r of rows as unknown[]) {
    if (!isObj(r) || typeof r.value !== "number" || !Number.isFinite(r.value)) continue;
    const year = Number(r.date);
    if (!Number.isInteger(year) || year < 1960 || year > 2100) continue;
    const country = isObj(r.country) ? r.country : {};
    if (best && year <= best.year) continue;
    best = {
      indicatorCode,
      countryName: typeof country.value === "string" ? country.value.slice(0, 80) : "",
      countryIso2: typeof country.id === "string" ? country.id : "",
      countryIso3: typeof r.countryiso3code === "string" ? r.countryiso3code : "",
      year,
      value: r.value,
      lastUpdated: meta.lastupdated,
    };
  }
  return best;
}

export interface WbFetchDeps {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
}

export async function fetchWbIndicator(country: string, indicator: WbIndicator, deps: WbFetchDeps = {}): Promise<WbObservation | null> {
  const year = (deps.now?.() ?? new Date()).getUTCFullYear();
  const json = await fetchJson(buildWbUrl(country, indicator.code, year), { provider: "World Bank", fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs });
  return parseWbResponse(json, indicator.code);
}

const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 1 });

export function wbDraft(obs: WbObservation, indicator: WbIndicator, retrievedAt: string): ExternalDraft {
  const lic = SOURCE_LICENSES.worldbank;
  const country = obs.countryName || obs.countryIso2 || obs.countryIso3;
  return {
    source: { provider: lic.provider, category: lic.category, name: lic.name, sourceUri: lic.sourceUri, licenseId: lic.licenseId, licenseUrl: lic.licenseUrl, termsUrl: lic.termsUrl, attributionText: lic.attributionText, accessMode: "api" },
    observation: {
      // Veri revizyonu (lastupdated) yeni bir gözlem olur; aynı revizyon mükerrer sayılır.
      externalId: `wb:${obs.countryIso3 || obs.countryIso2}:${obs.indicatorCode}:${obs.year}:${obs.lastUpdated}`,
      topic: `Makro: ${indicator.labelTr} — ${country} (${obs.year})`.slice(0, 160),
      geography: country,
      summary: `${country}, ${indicator.labelTr}: ${obs.year} yılı için ${fmt(obs.value)} ${indicator.unit}. YILLIK (dönemsel) gösterge; günlük veya gerçek zamanlı veri değildir. Kaynak güncelleme tarihi: ${obs.lastUpdated}.`,
      publishedAt: `${obs.lastUpdated}T00:00:00.000Z`,
      observedAt: `${obs.year}-12-31T00:00:00.000Z`,
      validFrom: `${obs.year}-01-01T00:00:00.000Z`,
      validTo: `${obs.year}-12-31T23:59:59.000Z`,
      relevanceScore: 0.5,
      confidence: 0.9,
      sourceUri: `https://data.worldbank.org/indicator/${obs.indicatorCode}?locations=${obs.countryIso2 || obs.countryIso3}`,
      payload: {
        kind: "macro_indicator", evidenceLevel: "official_statistic", indicatorCode: obs.indicatorCode, indicatorLabel: indicator.labelTr, group: indicator.group,
        value: obs.value, unit: indicator.unit, period: String(obs.year), frequency: "annual", countryIso2: obs.countryIso2, countryIso3: obs.countryIso3,
        sourceLastUpdated: obs.lastUpdated, retrievedAt,
        note: "Yıllık gösterge; gözlem dönemi geçmiştir ve yayın gecikmesi vardır.",
      },
    },
  };
}
