import { acquireSlot, getCachedBody, getProviderRuntimeState, recordProviderSuccess, recordRateLimited, setCachedBody } from "@/lib/db/repos/external-runtime";
import { fetchGdeltCategory, gdeltDrafts, GDELT_CACHE_TTL_MS, GDELT_MIN_INTERVAL_MS, type GdeltArticle } from "../gdelt";
import { redactSecrets } from "../http";
import { legacyConfigStatus, normalizeLegacyConfig, type GdeltConfig, type WeatherConfig, type WorldBankConfig } from "../legacy-config";
import { NEWS_CATEGORIES } from "../relevance";
import { ExternalApiError, type ExternalDraft } from "../types";
import { fetchWeatherSnapshot, WEATHER_CACHE_TTL_MS, weatherDrafts, WEATHER_ENV_KEY, type WeatherSnapshot } from "../weatherapi";
import { fetchWbIndicator, WB_CACHE_TTL_MS, WB_INDICATORS, wbDraft, type WbObservation } from "../worldbank";
import type { AdapterContext, Counters, ProviderAdapter } from "./types";

/** Mevcut hava/haber/makro sağlayıcıları — davranış Migration 55 sürümüyle aynıdır; yalnızca adaptör arayüzüne taşındı. */

const safeMsg = (e: unknown, secrets: (string | undefined)[]) => redactSecrets(e instanceof Error ? e.message : "bilinmeyen hata", secrets);
const codeOf = (e: unknown) => (e instanceof ExternalApiError ? e.code : "network");

async function collectWeather(ctx: AdapterContext<WeatherConfig>): Promise<ExternalDraft[]> {
  const c: Counters = ctx.counters;
  const key = (ctx.env[WEATHER_ENV_KEY] ?? "").trim();
  const drafts: ExternalDraft[] = [];
  for (const loc of ctx.config.locations) {
    const cacheKey = `forecast:${loc.query.trim().toLowerCase()}`;
    try {
      let snapshot: WeatherSnapshot;
      const cached = await getCachedBody("weatherapi", cacheKey);
      if (cached) {
        snapshot = cached.body as WeatherSnapshot;
        c.cacheHits++;
      } else {
        snapshot = await fetchWeatherSnapshot(loc, { key, fetchImpl: ctx.deps.fetchImpl, now: ctx.now });
        await setCachedBody("weatherapi", cacheKey, snapshot, WEATHER_CACHE_TTL_MS);
        c.apiCalls++;
      }
      drafts.push(...weatherDrafts(snapshot, loc, ctx.profile.sections, ctx.config.thresholds));
    } catch (err) {
      c.errors.push({ code: codeOf(err), message: `${loc.label}: ${safeMsg(err, [key])}` });
      if (err instanceof ExternalApiError) {
        if (err.code === "rate_limited" || err.code === "quota") c.rateLimited = true;
        if (err.code === "auth" || err.code === "quota" || err.code === "rate_limited") break; // aynı hata tekrar tekrar denenmez
      }
    }
  }
  return drafts;
}

async function collectGdelt(ctx: AdapterContext<GdeltConfig>): Promise<{ drafts: ExternalDraft[]; state: Record<string, unknown> }> {
  const c = ctx.counters;
  const deps = ctx.deps;
  const state = ctx.state;
  const lastFetched = (typeof state.lastFetched === "object" && state.lastFetched !== null ? { ...(state.lastFetched as Record<string, string>) } : {}) as Record<string, string>;
  const ordered = NEWS_CATEGORIES.filter((cat) => ctx.config.categories.includes(cat.id)).sort((a, b) => (lastFetched[a.id] ?? "").localeCompare(lastFetched[b.id] ?? ""));
  const cap = deps.gdeltMaxCategories ?? (ctx.trigger === "manual" ? 3 : 5);
  const seen = new Set<string>();
  const drafts: ExternalDraft[] = [];
  let fetchedCategories = 0;
  const runtime = await getProviderRuntimeState("gdelt");
  for (const cat of ordered) {
    if (c.stop) break;
    let articles: GdeltArticle[] | null = null;
    const cacheKey = `cat:${cat.id}`;
    const cached = await getCachedBody("gdelt", cacheKey);
    if (cached) {
      articles = cached.body as GdeltArticle[];
      c.cacheHits++;
    } else {
      if (fetchedCategories >= cap) continue; // bu çalıştırmada kota doldu; sonraki çalıştırma en eski kategoriden devam eder
      if (runtime.backoffUntil && Date.parse(runtime.backoffUntil) > ctx.now().getTime()) {
        c.rateLimited = true;
        c.errors.push({ code: "rate_limited", message: `GDELT geri çekilme süresinde (${runtime.backoffUntil} sonrasına kadar); istek yapılmadı.` });
        c.stop = true;
        break;
      }
      try {
        await acquireSlot("gdelt", { minIntervalMs: deps.gdeltMinIntervalMs ?? GDELT_MIN_INTERVAL_MS, maxWaitMs: deps.gdeltMaxWaitMs ?? 90_000, sleep: deps.sleep });
        const r = await fetchGdeltCategory(cat, { fetchImpl: deps.fetchImpl });
        articles = r.articles;
        c.apiCalls++;
        fetchedCategories++;
        await recordProviderSuccess("gdelt");
        await setCachedBody("gdelt", cacheKey, articles, GDELT_CACHE_TTL_MS);
        lastFetched[cat.id] = ctx.now().toISOString();
      } catch (err) {
        c.apiCalls += err instanceof ExternalApiError && err.code !== "rate_limited" ? 1 : 0;
        c.errors.push({ code: codeOf(err), message: `${cat.labelTr}: ${safeMsg(err, [])}` });
        if (err instanceof ExternalApiError && err.code === "rate_limited") {
          c.rateLimited = true;
          if (err.status === 429) await recordRateLimited("gdelt", 429, err.retryAfterSec);
          c.stop = true; // 429/ertelenme: kalan kategorilere istek yapılmaz
        }
        continue;
      }
    }
    const out = gdeltDrafts(articles, cat.id, { orgSections: ctx.profile.sections, watchRegions: ctx.config.watchRegions, now: ctx.now() }, seen);
    drafts.push(...out.drafts);
  }
  return { drafts, state: { ...state, lastFetched } };
}

async function collectWorldBank(ctx: AdapterContext<WorldBankConfig>): Promise<ExternalDraft[]> {
  const c = ctx.counters;
  const deps = ctx.deps;
  const drafts: ExternalDraft[] = [];
  const retrievedAt = ctx.now().toISOString();
  const indicators = WB_INDICATORS.filter((i) => ctx.config.indicators.includes(i.code));
  for (const country of ctx.config.countries) {
    for (const ind of indicators) {
      const cacheKey = `${country}:${ind.code}`;
      try {
        let obs: WbObservation | null;
        const cached = await getCachedBody("worldbank", cacheKey);
        if (cached) {
          obs = Object.prototype.hasOwnProperty.call(cached.body as object, "none") ? null : (cached.body as WbObservation);
          c.cacheHits++;
        } else {
          await acquireSlot("worldbank", { minIntervalMs: deps.gdeltMinIntervalMs !== undefined ? Math.min(deps.gdeltMinIntervalMs, 250) : 250, maxWaitMs: 60_000, sleep: deps.sleep });
          obs = await fetchWbIndicator(country, ind, { fetchImpl: deps.fetchImpl, now: ctx.now });
          c.apiCalls++;
          await setCachedBody("worldbank", cacheKey, obs ?? { none: true }, WB_CACHE_TTL_MS);
        }
        if (obs) drafts.push(wbDraft(obs, ind, retrievedAt));
      } catch (err) {
        c.errors.push({ code: codeOf(err), message: `${country}/${ind.code}: ${safeMsg(err, [])}` });
        if (err instanceof ExternalApiError && err.code === "rate_limited") { c.rateLimited = true; return drafts; }
      }
    }
  }
  return drafts;
}

export const weatherAdapter: ProviderAdapter<WeatherConfig> = {
  id: "weatherapi",
  pacing: { minIntervalMs: 0, cacheTtlMs: WEATHER_CACHE_TTL_MS },
  configFields: [{ key: "locations", label: "Lokasyonlar (satır başına: Etiket | şehir veya enlem,boylam)", kind: "locations" }],
  normalizeConfig: (raw) => normalizeLegacyConfig("weatherapi", raw) as { ok: true; config: WeatherConfig } | { ok: false; errors: string[] },
  configStatus: (config, env) => legacyConfigStatus("weatherapi", config, env),
  collect: async (ctx) => ({ drafts: await collectWeather(ctx) }),
};

export const gdeltAdapter: ProviderAdapter<GdeltConfig> = {
  id: "gdelt",
  pacing: { minIntervalMs: GDELT_MIN_INTERVAL_MS, cacheTtlMs: GDELT_CACHE_TTL_MS },
  configFields: [
    { key: "categories", label: "Haber kategorileri", kind: "checklist", options: NEWS_CATEGORIES.map((c) => ({ value: c.id, label: c.labelTr })) },
    { key: "watchRegions", label: "İzlenen bölgeler", kind: "list" },
  ],
  normalizeConfig: (raw) => normalizeLegacyConfig("gdelt", raw) as { ok: true; config: GdeltConfig } | { ok: false; errors: string[] },
  configStatus: (config, env) => legacyConfigStatus("gdelt", config, env),
  collect: (ctx) => collectGdelt(ctx),
};

export const worldBankAdapter: ProviderAdapter<WorldBankConfig> = {
  id: "worldbank",
  pacing: { minIntervalMs: 250, cacheTtlMs: WB_CACHE_TTL_MS },
  configFields: [{ key: "countries", label: "Ülkeler (ISO kodu)", kind: "list" }],
  normalizeConfig: (raw) => normalizeLegacyConfig("worldbank", raw) as { ok: true; config: WorldBankConfig } | { ok: false; errors: string[] },
  configStatus: (config, env) => legacyConfigStatus("worldbank", config, env),
  collect: async (ctx) => ({ drafts: await collectWorldBank(ctx) }),
};
