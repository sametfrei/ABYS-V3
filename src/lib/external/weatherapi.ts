import { createHash } from "node:crypto";
import { fetchJson } from "./http";
import { sectorOverlap } from "./relevance";
import { ExternalApiError, SOURCE_LICENSES, type ExternalDraft } from "./types";

/**
 * WeatherAPI.com (forecast.json). Şartlar (okundu 2026-12-01): ticari kullanım ve adla atıf; önbellek: anlık veri ≤60 dk,
 * tahmin ≤24 sa. Tek çağrı ikisini de içerdiğinden önbellek TTL'i EN SIKI sınır olan 60 dk'dır. Anahtar yalnızca
 * sunucu ortamında (`WEATHERAPI_API_KEY`); URL, hata mesajı, log veya yanıta ASLA yazılmaz.
 */

export const WEATHER_ENV_KEY = "WEATHERAPI_API_KEY";
export const WEATHER_CACHE_TTL_MS = 60 * 60 * 1000;
export const WEATHER_BASE = "https://api.weatherapi.com/v1/forecast.json";

/** Varsayılan risk eşikleri (yönetim kararıdır; kurum ayarlarında değiştirilebilir). */
export const DEFAULT_WEATHER_THRESHOLDS = { heatC: 35, frostC: 0, rainMm: 20, windKph: 50, snowCm: 10 } as const;
export type WeatherThresholds = { heatC: number; frostC: number; rainMm: number; windKph: number; snowCm: number };

export interface WeatherLocation {
  id: string;
  label: string;
  /** Şehir adı, posta kodu veya "enlem,boylam" (kurumun kendi tanımı; sabit koordinat yoktur). */
  query: string;
}

export interface WeatherSnapshot {
  locationId: string;
  query: string;
  location: { name: string; region: string; country: string; lat: number; lon: number; tz: string };
  current: { lastUpdated: string; lastUpdatedEpoch: number; tempC: number; feelsLikeC: number | null; precipMm: number; windKph: number; gustKph: number | null; humidity: number; condition: string };
  days: { date: string; maxTempC: number; minTempC: number; avgTempC: number; totalPrecipMm: number; totalSnowCm: number; maxWindKph: number; avgHumidity: number; chanceOfRain: number | null; condition: string }[];
  hours: { time: string; epoch: number; tempC: number; precipMm: number; windKph: number; humidity: number; chanceOfRain: number | null }[];
  alerts: { headline: string; event: string; severity: string; urgency: string; areas: string; effective: string | null; expires: string | null; desc: string }[];
  retrievedAt: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const numOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strOf = (v: unknown): string => (typeof v === "string" ? v : "");
function need(v: unknown, what: string): number {
  const n = numOf(v);
  if (n === null) throw new ExternalApiError("bad_content", `WeatherAPI yanıtı beklenen alanı içermiyor: ${what}.`);
  return n;
}

export function buildWeatherUrl(key: string, query: string): string {
  return `${WEATHER_BASE}?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query)}&days=3&alerts=yes&aqi=no`;
}

/** WeatherAPI hata gövdesi: {"error":{"code":2007,"message":"..."}} */
export function classifyWeatherError(status: number, body: unknown): ExternalApiError | null {
  const err = isObj(body) && isObj(body.error) ? body.error : null;
  const code = err ? numOf(err.code) : null;
  if (code === 2007) return new ExternalApiError("quota", "WeatherAPI aylık istek kotası aşıldı.", status);
  if (code === 1002 || code === 2006 || code === 2008 || code === 2009) return new ExternalApiError("auth", "WeatherAPI anahtarı eksik, geçersiz veya devre dışı.", status);
  if (code === 1006) return new ExternalApiError("http_error", "WeatherAPI lokasyonu bulamadı (ayarlardaki lokasyon sorgusunu kontrol edin).", status);
  if (err) return new ExternalApiError("http_error", `WeatherAPI hata kodu ${code ?? "?"} döndürdü.`, status);
  return null;
}

export function parseWeatherResponse(json: unknown, loc: WeatherLocation, retrievedAt: string): WeatherSnapshot {
  if (!isObj(json) || !isObj(json.location) || !isObj(json.current) || !isObj(json.forecast) || !Array.isArray(json.forecast.forecastday)) {
    throw new ExternalApiError("bad_content", "WeatherAPI yanıtı beklenen yapıda değil.");
  }
  const l = json.location;
  const c = json.current;
  const epoch = need(c.last_updated_epoch, "current.last_updated_epoch");
  const condition = (v: unknown) => (isObj(v) ? strOf(v.text) : "");
  const days = json.forecast.forecastday.map((d: unknown) => {
    if (!isObj(d) || !isObj(d.day) || typeof d.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) throw new ExternalApiError("bad_content", "WeatherAPI forecastday kaydı geçersiz.");
    const day = d.day;
    return {
      date: d.date,
      maxTempC: need(day.maxtemp_c, "maxtemp_c"),
      minTempC: need(day.mintemp_c, "mintemp_c"),
      avgTempC: numOf(day.avgtemp_c) ?? (need(day.maxtemp_c, "maxtemp_c") + need(day.mintemp_c, "mintemp_c")) / 2,
      totalPrecipMm: numOf(day.totalprecip_mm) ?? 0,
      totalSnowCm: numOf(day.totalsnow_cm) ?? 0,
      maxWindKph: numOf(day.maxwind_kph) ?? 0,
      avgHumidity: numOf(day.avghumidity) ?? 0,
      chanceOfRain: numOf(day.daily_chance_of_rain),
      condition: condition(day.condition),
    };
  });
  const hours: WeatherSnapshot["hours"] = [];
  for (const d of json.forecast.forecastday as unknown[]) {
    if (!isObj(d) || !Array.isArray(d.hour)) continue;
    for (const h of d.hour as unknown[]) {
      if (!isObj(h)) continue;
      const he = numOf(h.time_epoch);
      if (he === null || he * 1000 < Date.parse(retrievedAt) - 3_600_000) continue; // geçmiş saatler alınmaz
      hours.push({ time: strOf(h.time), epoch: he, tempC: numOf(h.temp_c) ?? 0, precipMm: numOf(h.precip_mm) ?? 0, windKph: numOf(h.wind_kph) ?? 0, humidity: numOf(h.humidity) ?? 0, chanceOfRain: numOf(h.chance_of_rain) });
    }
  }
  const alertList = isObj(json.alerts) && Array.isArray(json.alerts.alert) ? (json.alerts.alert as unknown[]) : [];
  const alerts = alertList.filter(isObj).map((a) => ({
    headline: strOf(a.headline).slice(0, 300),
    event: strOf(a.event).slice(0, 120),
    severity: strOf(a.severity).slice(0, 60),
    urgency: strOf(a.urgency).slice(0, 60),
    areas: strOf(a.areas).slice(0, 300),
    effective: strOf(a.effective) || null,
    expires: strOf(a.expires) || null,
    desc: strOf(a.desc).slice(0, 600),
  })).filter((a) => a.headline || a.event);
  return {
    locationId: loc.id,
    query: loc.query,
    location: { name: strOf(l.name), region: strOf(l.region), country: strOf(l.country), lat: need(l.lat, "location.lat"), lon: need(l.lon, "location.lon"), tz: strOf(l.tz_id) },
    current: {
      lastUpdated: strOf(c.last_updated),
      lastUpdatedEpoch: epoch,
      tempC: need(c.temp_c, "current.temp_c"),
      feelsLikeC: numOf(c.feelslike_c),
      precipMm: numOf(c.precip_mm) ?? 0,
      windKph: need(c.wind_kph, "current.wind_kph"),
      gustKph: numOf(c.gust_kph),
      humidity: need(c.humidity, "current.humidity"),
      condition: condition(c.condition),
    },
    days,
    hours: hours.slice(0, 24),
    alerts,
    retrievedAt,
  };
}

export interface WeatherFetchDeps {
  key: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
}

export async function fetchWeatherSnapshot(loc: WeatherLocation, deps: WeatherFetchDeps): Promise<WeatherSnapshot> {
  const json = await fetchJson(buildWeatherUrl(deps.key, loc.query), { provider: "WeatherAPI", fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs, secrets: [deps.key], classifyError: classifyWeatherError });
  return parseWeatherResponse(json, loc, (deps.now?.() ?? new Date()).toISOString());
}

const KINDS = {
  heat: { labelTr: "Aşırı sıcak riski", base: 0.7, sections: ["A", "D", "F", "I", "Q", "H"] },
  frost: { labelTr: "Don riski", base: 0.8, sections: ["A", "F", "H", "D"] },
  heavy_rain: { labelTr: "Yoğun yağış riski", base: 0.75, sections: ["A", "F", "H", "G", "I", "D"] },
  strong_wind: { labelTr: "Kuvvetli rüzgâr riski", base: 0.7, sections: ["H", "F", "A", "I", "D"] },
  heavy_snow: { labelTr: "Yoğun kar riski", base: 0.75, sections: ["H", "F", "A", "G", "D"] },
} as const;
type KindId = keyof typeof KINDS;

const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
const dayStart = (d: string) => `${d}T00:00:00.000Z`;
const dayEnd = (d: string) => `${d}T23:59:59.000Z`;
const hash8 = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 10);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Eşik tabanlı hava riski ve sağlayıcı uyarıları → dış bağlam gözlemleri (aday; insan incelemesi gerekir). */
export function weatherDrafts(snapshot: WeatherSnapshot, loc: WeatherLocation, orgSections: string[], thresholds: WeatherThresholds = DEFAULT_WEATHER_THRESHOLDS): ExternalDraft[] {
  const lic = SOURCE_LICENSES.weatherapi;
  const source = { provider: lic.provider, category: lic.category, name: lic.name, sourceUri: lic.sourceUri, licenseId: lic.licenseId, licenseUrl: lic.licenseUrl, termsUrl: lic.termsUrl, attributionText: lic.attributionText, accessMode: "api" as const };
  const geography = `${loc.label} (${snapshot.location.name}${snapshot.location.country ? `, ${snapshot.location.country}` : ""})`;
  const issuedIso = snapshot.current.lastUpdatedEpoch ? new Date(snapshot.current.lastUpdatedEpoch * 1000).toISOString() : snapshot.retrievedAt;
  const issuedDay = snapshot.retrievedAt.slice(0, 10);
  const drafts: ExternalDraft[] = [];
  const lead = [1, 0.95, 0.9];
  const conf = [0.7, 0.62, 0.55];

  snapshot.days.slice(0, 3).forEach((d, i) => {
    const hits: { kind: KindId; text: string; metrics: Record<string, number> }[] = [];
    if (d.maxTempC >= thresholds.heatC) hits.push({ kind: "heat", text: `en yüksek sıcaklık ${fmt(d.maxTempC)} °C (eşik ${fmt(thresholds.heatC)} °C)`, metrics: { maxTempC: d.maxTempC } });
    if (d.minTempC <= thresholds.frostC) hits.push({ kind: "frost", text: `en düşük sıcaklık ${fmt(d.minTempC)} °C (eşik ${fmt(thresholds.frostC)} °C)`, metrics: { minTempC: d.minTempC } });
    if (d.totalPrecipMm >= thresholds.rainMm) hits.push({ kind: "heavy_rain", text: `günlük yağış ${fmt(d.totalPrecipMm)} mm (eşik ${fmt(thresholds.rainMm)} mm)`, metrics: { totalPrecipMm: d.totalPrecipMm } });
    if (d.maxWindKph >= thresholds.windKph) hits.push({ kind: "strong_wind", text: `azami rüzgâr ${fmt(d.maxWindKph)} km/sa (eşik ${fmt(thresholds.windKph)} km/sa)`, metrics: { maxWindKph: d.maxWindKph } });
    if (d.totalSnowCm >= thresholds.snowCm) hits.push({ kind: "heavy_snow", text: `günlük kar ${fmt(d.totalSnowCm)} cm (eşik ${fmt(thresholds.snowCm)} cm)`, metrics: { totalSnowCm: d.totalSnowCm } });
    for (const h of hits) {
      const k = KINDS[h.kind];
      drafts.push({
        source,
        observation: {
          externalId: `weather:${loc.id}:${h.kind}:${d.date}:issued:${issuedDay}`,
          topic: `Hava: ${k.labelTr} — ${loc.label} (${d.date})`,
          geography,
          summary: `${loc.label}: ${d.date} için ${h.text}. Bu bir TAHMİNDİR (ölçüm değil); sağlayıcı tahmini zamanla değişebilir.`,
          publishedAt: issuedIso,
          observedAt: snapshot.retrievedAt,
          validFrom: dayStart(d.date),
          validTo: dayEnd(d.date),
          relevanceScore: clamp01(k.base * sectorOverlap([...k.sections], orgSections) * lead[i]),
          confidence: conf[i],
          sourceUri: lic.sourceUri,
          payload: {
            kind: "weather_forecast", riskKind: h.kind, evidenceLevel: "forecast", locationId: loc.id, locationQuery: loc.query,
            forecastDate: d.date, leadDays: i, timezone: snapshot.location.tz, metrics: h.metrics, thresholds,
            forecastIssuedAt: issuedIso, retrievedAt: snapshot.retrievedAt, sections: [...k.sections],
            provider: "WeatherAPI.com", note: "Tahmin; güvenlik açısından tek başına karar kaynağı değildir.",
          },
        },
      });
    }
  });

  for (const a of snapshot.alerts) {
    const key = `${a.event}|${a.headline}|${a.effective ?? ""}`;
    drafts.push({
      source,
      observation: {
        externalId: `weather:${loc.id}:alert:${hash8(key)}`,
        topic: `Hava uyarısı: ${a.event || a.headline} — ${loc.label}`,
        geography,
        summary: `${loc.label}: ${a.headline || a.event}${a.areas ? ` (bölge: ${a.areas})` : ""}${a.severity ? ` — şiddet: ${a.severity}` : ""}. Sağlayıcı uyarısıdır; resmî makam uyarılarıyla karşılaştırın.`.slice(0, 1000),
        publishedAt: a.effective && Number.isFinite(Date.parse(a.effective)) ? new Date(a.effective).toISOString() : issuedIso,
        observedAt: snapshot.retrievedAt,
        validFrom: a.effective && Number.isFinite(Date.parse(a.effective)) ? new Date(a.effective).toISOString() : null,
        validTo: a.expires && Number.isFinite(Date.parse(a.expires)) ? new Date(a.expires).toISOString() : null,
        relevanceScore: clamp01(0.85 * sectorOverlap(["A", "F", "H", "I", "D", "G"], orgSections)),
        confidence: 0.85,
        sourceUri: lic.sourceUri,
        payload: { kind: "weather_alert", evidenceLevel: "official_alert", locationId: loc.id, alert: a, retrievedAt: snapshot.retrievedAt, provider: "WeatherAPI.com", sections: ["A", "F", "H", "I", "D", "G"] },
      },
    });
  }
  return drafts;
}
