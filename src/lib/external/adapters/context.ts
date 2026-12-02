import { acquireSlot, consumeQuota, getCachedBody, getProviderRuntimeState, recordProviderFailure, recordProviderSuccess, recordRateLimited, setCachedBody } from "@/lib/db/repos/external-runtime";
import { catalogEntry } from "../catalog";
import { fetchBinary, fetchJson } from "../http";
import { ExternalApiError, PROVIDER_LABELS, type ExternalProviderId } from "../types";
import type { Counters, FetchRequest } from "./types";

export interface FetcherDeps {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** Test/teşhis: tüm yeni sağlayıcılar için istek aralığını geçersiz kılar. */
  minIntervalMs?: number;
  maxWaitMs?: number;
}

/**
 * Sağlayıcı isteği: (1) paylaşılan önbellek, (2) geri çekilme süresindeyse istek YOK, (3) küresel seri istek aralığı,
 * (4) günlük/aylık kota (katalog), (5) güvenli HTTP. 429/403-hız → üstel geri çekilme; 5xx/zaman aşımı/ağ → üstel
 * geri çekilme. Başarı sayaçları sıfırlar. Hatalar çağırana `ExternalApiError` olarak döner (anahtar içermez).
 */
export function createFetcher(provider: ExternalProviderId, pacing: { minIntervalMs: number }, counters: Counters, deps: FetcherDeps) {
  const entry = catalogEntry(provider);
  const label = PROVIDER_LABELS[provider].split(" (")[0];
  return async (req: FetchRequest): Promise<unknown> => {
    const cached = await getCachedBody(provider, req.cacheKey);
    if (cached) {
      counters.cacheHits++;
      return cached.body;
    }
    const rt = await getProviderRuntimeState(provider);
    if (rt.backoffUntil && Date.parse(rt.backoffUntil) > (deps.now?.() ?? new Date()).getTime()) {
      counters.rateLimited = true;
      throw new ExternalApiError("rate_limited", `${label} geri çekilme süresinde (${rt.backoffUntil} sonrasına kadar); istek yapılmadı.`);
    }
    await acquireSlot(provider, { minIntervalMs: deps.minIntervalMs ?? pacing.minIntervalMs, maxWaitMs: deps.maxWaitMs ?? 60_000, sleep: deps.sleep });
    await consumeQuota(provider, { dailyLimit: entry.access.dailyLimit, monthlyLimit: entry.access.monthlyLimit });
    counters.apiCalls++;
    try {
      const body = await fetchJson(req.url, {
        provider: label, fetchImpl: deps.fetchImpl, timeoutMs: req.timeoutMs, maxBytes: req.maxBytes, secrets: req.secrets,
        classifyError: req.classifyError, method: req.method, body: req.body, headers: req.headers, accept: req.accept, rateLimitStatuses: req.rateLimitStatuses,
      });
      await recordProviderSuccess(provider);
      await setCachedBody(provider, req.cacheKey, body, req.ttlMs);
      return body;
    } catch (err) {
      if (err instanceof ExternalApiError) {
        if (err.code === "rate_limited") {
          counters.rateLimited = true;
          await recordRateLimited(provider, err.status ?? 429, err.retryAfterSec).catch(() => {});
        } else if (err.code === "timeout" || err.code === "network" || (err.code === "http_error" && (err.status ?? 0) >= 500)) {
          await recordProviderFailure(provider, err.status ?? 0).catch(() => {});
        }
      }
      throw err;
    }
  };
}

/** Bir öğe hatasını sayaçlara ekler; döngünün durması gerekiyorsa true döner (hız sınırı, kota, kimlik). */
export function noteError(counters: Counters, err: unknown, prefix: string, secrets: (string | undefined)[] = []): boolean {
  const code = err instanceof ExternalApiError ? err.code : "network";
  let message = err instanceof Error ? err.message : "bilinmeyen hata";
  for (const s of secrets) if (s && s.length >= 6) message = message.split(s).join("[gizli]");
  if (counters.errors.length < 8) counters.errors.push({ code, message: `${prefix}: ${message}`.slice(0, 300) });
  if (code === "rate_limited" || code === "quota") counters.rateLimited = true;
  const stop = code === "rate_limited" || code === "quota" || code === "auth";
  if (stop) counters.stop = true;
  return stop;
}


/** Aynı global kota ve geri çekilme kapılarıyla ikili dosya alır; req.cache=false kalıcı cache yazımını kapatır. */
export function createBinaryFetcher(provider: ExternalProviderId, pacing: { minIntervalMs: number }, counters: Counters, deps: FetcherDeps) {
  const entry = catalogEntry(provider);
  const label = PROVIDER_LABELS[provider].split(" (")[0];
  const marker = "__abysBinaryBase64";
  return async (req: FetchRequest): Promise<Uint8Array> => {
    const cached = req.cache === false ? null : await getCachedBody(provider, req.cacheKey);
    if (cached && typeof cached.body === "object" && cached.body !== null && typeof (cached.body as Record<string, unknown>)[marker] === "string") {
      counters.cacheHits++;
      return new Uint8Array(Buffer.from((cached.body as Record<string, string>)[marker], "base64"));
    }
    const rt = await getProviderRuntimeState(provider);
    if (rt.backoffUntil && Date.parse(rt.backoffUntil) > (deps.now?.() ?? new Date()).getTime()) {
      counters.rateLimited = true;
      throw new ExternalApiError("rate_limited", `${label} geri çekilme süresinde (${rt.backoffUntil} sonrasına kadar); istek yapılmadı.`);
    }
    await acquireSlot(provider, { minIntervalMs: deps.minIntervalMs ?? pacing.minIntervalMs, maxWaitMs: deps.maxWaitMs ?? 60_000, sleep: deps.sleep });
    await consumeQuota(provider, { dailyLimit: entry.access.dailyLimit, monthlyLimit: entry.access.monthlyLimit });
    counters.apiCalls++;
    try {
      const bytes = await fetchBinary(req.url, {
        provider: label, fetchImpl: deps.fetchImpl, timeoutMs: req.timeoutMs, maxBytes: req.maxBytes,
        headers: req.headers, accept: req.accept,
      });
      await recordProviderSuccess(provider);
      if (req.cache !== false) {
        await setCachedBody(provider, req.cacheKey, { [marker]: Buffer.from(bytes).toString("base64") }, req.ttlMs);
      }
      return bytes;
    } catch (err) {
      if (err instanceof ExternalApiError) {
        if (err.code === "rate_limited") {
          counters.rateLimited = true;
          await recordRateLimited(provider, err.status ?? 429, err.retryAfterSec).catch(() => {});
        } else if (err.code === "timeout" || err.code === "network" || (err.code === "http_error" && (err.status ?? 0) >= 500)) {
          await recordProviderFailure(provider, err.status ?? 0).catch(() => {});
        }
      }
      throw err;
    }
  };
}
