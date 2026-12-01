import { ingestExternalContextAsSystem } from "@/lib/db/repos/external-context";
import { getExternalSettings, claimDueExternalSources, finishRun, patchExternalState, startRun } from "@/lib/db/repos/external-settings";
import { acquireSlot, getCachedBody, getProviderRuntimeState, purgeExpiredCache, recordProviderSuccess, recordRateLimited, setCachedBody } from "@/lib/db/repos/external-runtime";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { configStatus, normalizeConfig, type GdeltConfig, type WeatherConfig, type WorldBankConfig } from "./config";
import { fetchGdeltCategory, gdeltDrafts, GDELT_CACHE_TTL_MS, GDELT_MIN_INTERVAL_MS, type GdeltArticle } from "./gdelt";
import { redactSecrets } from "./http";
import { getOrgExternalProfile, NEWS_CATEGORIES } from "./relevance";
import { ExternalApiError, type ExternalDraft, type ExternalProviderId } from "./types";
import { fetchWeatherSnapshot, WEATHER_CACHE_TTL_MS, weatherDrafts, WEATHER_ENV_KEY, type WeatherSnapshot } from "./weatherapi";
import { fetchWbIndicator, WB_CACHE_TTL_MS, WB_INDICATORS, wbDraft, type WbObservation } from "./worldbank";

/**
 * Sağlayıcı senkronu. Hiçbir hata çağırana fırlatılmaz (ağ hataları ABYS'nin karar/tahmin motorlarını etkilemez);
 * sonuç ve neden `external_sync_runs`'a yazılır. Gözlemler AUTOMATIK KABUL EDİLMEZ (aday olarak girer).
 */

export interface SyncDeps {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  env?: Record<string, string | undefined>;
  gdeltMinIntervalMs?: number;
  gdeltMaxWaitMs?: number;
  /** Tek çalıştırmada taranacak en fazla GDELT kategorisi (varsayılan: manuel 3, zamanlanmış 5). */
  gdeltMaxCategories?: number;
}

export interface SyncResult {
  provider: ExternalProviderId;
  runId: string | null;
  status: "success" | "partial" | "failed" | "skipped";
  apiCalls: number;
  cacheHits: number;
  fetched: number;
  ingested: number;
  duplicates: number;
  skipped: number;
  rateLimited: boolean;
  errorCode?: string;
  errorMessage?: string;
  notConfigured?: string[];
  errors: string[];
}

interface Counters { apiCalls: number; cacheHits: number; fetched: number; rateLimited: boolean; errors: { code: string; message: string }[]; stop: boolean }

const emptyCounters = (): Counters => ({ apiCalls: 0, cacheHits: 0, fetched: 0, rateLimited: false, errors: [], stop: false });
const safeMsg = (e: unknown, secrets: (string | undefined)[]) => redactSecrets(e instanceof ExternalApiError ? e.message : e instanceof Error ? e.message : "bilinmeyen hata", secrets);
const codeOf = (e: unknown) => (e instanceof ExternalApiError ? e.code : "network");

export async function syncExternalProvider(params: { orgId: string; provider: ExternalProviderId; trigger: "manual" | "scheduled"; actor: string; deps?: SyncDeps }): Promise<SyncResult> {
  const deps = params.deps ?? {};
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const base: SyncResult = { provider: params.provider, runId: null, status: "skipped", apiCalls: 0, cacheHits: 0, fetched: 0, ingested: 0, duplicates: 0, skipped: 0, rateLimited: false, errors: [] };
  const settings = (await getExternalSettings(params.orgId))[params.provider];

  const parsed = normalizeConfig(params.provider, settings.config);
  const runId = await startRun(params.orgId, params.provider, params.trigger, params.actor);
  base.runId = runId;
  if (!parsed.ok) {
    const msg = `Geçersiz yapılandırma: ${parsed.errors.join("; ")}`;
    await finishRun(params.orgId, runId, { status: "skipped", apiCalls: 0, cacheHits: 0, fetched: 0, ingested: 0, duplicates: 0, skipped: 0, rateLimited: false, errorCode: "invalid_config", errorMessage: msg });
    return { ...base, status: "skipped", errorCode: "invalid_config", errorMessage: msg, notConfigured: parsed.errors };
  }
  const config = parsed.config;
  const status = configStatus(params.provider, config, env);
  if (!status.configured) {
    const msg = `Yapılandırılmamış: ${status.missing.join("; ")}`;
    await finishRun(params.orgId, runId, { status: "skipped", apiCalls: 0, cacheHits: 0, fetched: 0, ingested: 0, duplicates: 0, skipped: 0, rateLimited: false, errorCode: "not_configured", errorMessage: msg });
    return { ...base, status: "skipped", errorCode: "not_configured", errorMessage: msg, notConfigured: status.missing };
  }

  const c = emptyCounters();
  let drafts: ExternalDraft[] = [];
  let newState: Record<string, unknown> = settings.state;
  const secrets = [env[WEATHER_ENV_KEY]];
  try {
    const profile = await getOrgExternalProfile(params.orgId);
    if (params.provider === "weatherapi") {
      drafts = await collectWeather(config as WeatherConfig, profile.sections, c, deps, env, now);
    } else if (params.provider === "gdelt") {
      const out = await collectGdelt(config as GdeltConfig, profile.sections, c, deps, now, settings.state, params.trigger);
      drafts = out.drafts;
      newState = out.state;
    } else {
      drafts = await collectWorldBank(config as WorldBankConfig, c, deps, now);
    }
  } catch (err) {
    c.errors.push({ code: codeOf(err), message: safeMsg(err, secrets) });
  }

  let ingested = 0;
  let duplicates = 0;
  let skipped = 0;
  for (const d of drafts) {
    try {
      const r = await ingestExternalContextAsSystem({ orgId: params.orgId, input: { source: d.source, observation: d.observation } });
      if (r.duplicate) duplicates++;
      else ingested++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      // Aynı dış kimlik farklı içerikle: ilk görülen korunur (değiştirilemez kayıt); mükerrer sayılır.
      if (/already exists with different content/i.test(msg)) duplicates++;
      else { skipped++; if (c.errors.length < 5) c.errors.push({ code: "ingest_rejected", message: redactSecrets(msg, secrets).slice(0, 200) }); }
    }
  }
  c.fetched = drafts.length;

  const hadWork = drafts.length > 0 || c.cacheHits > 0 || c.apiCalls > 0;
  const finalStatus: SyncResult["status"] = c.errors.length === 0 ? "success" : ingested + duplicates > 0 || (hadWork && c.apiCalls + c.cacheHits > c.errors.length) ? "partial" : "failed";
  const first = c.errors[0];
  await finishRun(params.orgId, runId, { status: finalStatus, apiCalls: c.apiCalls, cacheHits: c.cacheHits, fetched: c.fetched, ingested, duplicates, skipped, rateLimited: c.rateLimited, errorCode: first?.code ?? null, errorMessage: first?.message ?? null });
  const nextIn = finalStatus === "failed" ? Math.min(settings.intervalMinutes, 30) : settings.intervalMinutes;
  await patchExternalState(params.orgId, params.provider, newState, settings.enabled ? nextIn : null).catch(() => {});
  await purgeExpiredCache(0).catch(() => {});
  if (ingested > 0) {
    await recordAuditEvent({ orgId: params.orgId, actor: params.actor, type: "external_context_synced", summary: `Dış veri senkronu (${params.provider}): ${ingested} yeni aday gözlem`, detail: JSON.stringify({ provider: params.provider, runId, ingested, duplicates, apiCalls: c.apiCalls, cacheHits: c.cacheHits, trigger: params.trigger }) }).catch(() => {});
  }
  return { ...base, status: finalStatus, apiCalls: c.apiCalls, cacheHits: c.cacheHits, fetched: c.fetched, ingested, duplicates, skipped, rateLimited: c.rateLimited, errorCode: first?.code, errorMessage: first?.message, errors: c.errors.map((e) => e.message) };
}

async function collectWeather(config: WeatherConfig, sections: string[], c: Counters, deps: SyncDeps, env: Record<string, string | undefined>, now: () => Date): Promise<ExternalDraft[]> {
  const key = (env[WEATHER_ENV_KEY] ?? "").trim();
  const drafts: ExternalDraft[] = [];
  for (const loc of config.locations) {
    const cacheKey = `forecast:${loc.query.trim().toLowerCase()}`;
    try {
      let snapshot: WeatherSnapshot;
      const cached = await getCachedBody("weatherapi", cacheKey);
      if (cached) {
        snapshot = cached.body as WeatherSnapshot;
        c.cacheHits++;
      } else {
        snapshot = await fetchWeatherSnapshot(loc, { key, fetchImpl: deps.fetchImpl, now });
        await setCachedBody("weatherapi", cacheKey, snapshot, WEATHER_CACHE_TTL_MS);
        c.apiCalls++;
      }
      drafts.push(...weatherDrafts(snapshot, loc, sections, config.thresholds));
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

async function collectGdelt(config: GdeltConfig, sections: string[], c: Counters, deps: SyncDeps, now: () => Date, state: Record<string, unknown>, trigger: "manual" | "scheduled"): Promise<{ drafts: ExternalDraft[]; state: Record<string, unknown> }> {
  const lastFetched = (typeof state.lastFetched === "object" && state.lastFetched !== null ? { ...(state.lastFetched as Record<string, string>) } : {}) as Record<string, string>;
  const ordered = NEWS_CATEGORIES.filter((cat) => config.categories.includes(cat.id)).sort((a, b) => (lastFetched[a.id] ?? "").localeCompare(lastFetched[b.id] ?? ""));
  const cap = deps.gdeltMaxCategories ?? (trigger === "manual" ? 3 : 5);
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
      if (runtime.backoffUntil && Date.parse(runtime.backoffUntil) > now().getTime()) {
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
        lastFetched[cat.id] = now().toISOString();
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
    const out = gdeltDrafts(articles, cat.id, { orgSections: sections, watchRegions: config.watchRegions, now: now() }, seen);
    drafts.push(...out.drafts);
  }
  return { drafts, state: { ...state, lastFetched } };
}

async function collectWorldBank(config: WorldBankConfig, c: Counters, deps: SyncDeps, now: () => Date): Promise<ExternalDraft[]> {
  const drafts: ExternalDraft[] = [];
  const retrievedAt = now().toISOString();
  const indicators = WB_INDICATORS.filter((i) => config.indicators.includes(i.code));
  for (const country of config.countries) {
    for (const ind of indicators) {
      const cacheKey = `${country}:${ind.code}`;
      try {
        let obs: WbObservation | null;
        const cached = await getCachedBody("worldbank", cacheKey);
        if (cached) {
          obs = (cached.body as { none?: boolean } | WbObservation).hasOwnProperty("none") ? null : (cached.body as WbObservation);
          c.cacheHits++;
        } else {
          await acquireSlot("worldbank", { minIntervalMs: deps.gdeltMinIntervalMs !== undefined ? Math.min(deps.gdeltMinIntervalMs, 250) : 250, maxWaitMs: 60_000, sleep: deps.sleep });
          obs = await fetchWbIndicator(country, ind, { fetchImpl: deps.fetchImpl, now });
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

export interface ExternalSchedulerSummary {
  claimed: number;
  results: { orgId: string; provider: ExternalProviderId; status: string; ingested: number; errorCode?: string }[];
}

/** Mevcut zamanlayıcıya takılır: zamanı gelen etkin kaynaklar atomik talep edilir ve sırayla çalıştırılır (sayfa açılışında dış çağrı yoktur). */
export async function runDueExternalSyncs(params: { orgId?: string; limit?: number; actor: string; deps?: SyncDeps }): Promise<ExternalSchedulerSummary> {
  const due = await claimDueExternalSources({ orgId: params.orgId, limit: Math.max(1, Math.min(20, params.limit ?? 5)) });
  const results: ExternalSchedulerSummary["results"] = [];
  for (const item of due) {
    try {
      const r = await syncExternalProvider({ orgId: item.orgId, provider: item.provider, trigger: "scheduled", actor: params.actor, deps: params.deps });
      results.push({ orgId: item.orgId, provider: item.provider, status: r.status, ingested: r.ingested, errorCode: r.errorCode });
    } catch (err) {
      results.push({ orgId: item.orgId, provider: item.provider, status: "failed", ingested: 0, errorCode: err instanceof Error ? err.message.slice(0, 60) : "unknown" });
    }
  }
  return { claimed: due.length, results };
}
