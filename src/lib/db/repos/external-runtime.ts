import { getDb, migrate } from "../client";
import { ExternalApiError } from "@/lib/external/types";

/** Kamuya açık sağlayıcı yanıt önbelleği (kurum verisi içermez). */
export async function getCachedBody(provider: string, key: string): Promise<{ body: unknown; fetchedAt: number } | null> {
  await migrate();
  const r = await getDb().query<{ body: unknown; fetched_at: string | Date }>(
    "SELECT body, fetched_at FROM external_api_cache WHERE provider = $1 AND cache_key = $2 AND expires_at > now()",
    [provider, key]
  );
  return r.rows[0] ? { body: r.rows[0].body, fetchedAt: new Date(r.rows[0].fetched_at).getTime() } : null;
}

/** Süresi geçmiş olsa bile son kayıt (yalnızca "eski veri" göstermek için; analizde kullanılmaz). */
export async function getStaleBody(provider: string, key: string): Promise<{ body: unknown; fetchedAt: number; expiresAt: number } | null> {
  await migrate();
  const r = await getDb().query<{ body: unknown; fetched_at: string | Date; expires_at: string | Date }>(
    "SELECT body, fetched_at, expires_at FROM external_api_cache WHERE provider = $1 AND cache_key = $2",
    [provider, key]
  );
  const row = r.rows[0];
  return row ? { body: row.body, fetchedAt: new Date(row.fetched_at).getTime(), expiresAt: new Date(row.expires_at).getTime() } : null;
}

export async function setCachedBody(provider: string, key: string, body: unknown, ttlMs: number): Promise<void> {
  await migrate();
  await getDb().query(
    `INSERT INTO external_api_cache (provider, cache_key, body, fetched_at, expires_at)
     VALUES ($1, $2, $3::jsonb, now(), now() + ($4::int * interval '1 millisecond'))
     ON CONFLICT (provider, cache_key) DO UPDATE SET body = EXCLUDED.body, fetched_at = now(), expires_at = EXCLUDED.expires_at`,
    [provider, key, JSON.stringify(body), Math.max(1000, Math.round(ttlMs))]
  );
}

/** Süresi dolmuş önbelleği siler (sağlayıcı şartlarındaki saklama sınırlarına uyum). */
export async function purgeExpiredCache(graceMs = 0): Promise<number> {
  await migrate();
  const r = await getDb().query("DELETE FROM external_api_cache WHERE expires_at < now() - ($1::int * interval '1 millisecond')", [Math.max(0, graceMs)]);
  return r.affectedRows ?? 0;
}

export interface SlotOptions {
  minIntervalMs: number;
  /** Beklenebilecek en uzun süre; aşılırsa istek ertelenir (rate_limited). */
  maxWaitMs: number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * KÜRESEL, SERİ istek aralığı: sağlayıcı için ardışık iki istek arasında en az `minIntervalMs`. Durum veritabanında
 * (atomik UPDATE) tutulur; birden çok sunucu örneği aynı aralığı paylaşır. Geri çekilme (backoff) süresi içinde istek yapılmaz.
 */
export async function acquireSlot(provider: string, options: SlotOptions): Promise<void> {
  await migrate();
  const sleep = options.sleep ?? realSleep;
  const started = Date.now();
  for (;;) {
    const r = await getDb().query(
      `INSERT INTO external_api_state (provider, next_allowed_at) VALUES ($1, now() + ($2::int * interval '1 millisecond'))
       ON CONFLICT (provider) DO UPDATE SET next_allowed_at = now() + ($2::int * interval '1 millisecond'), updated_at = now()
         WHERE external_api_state.next_allowed_at <= now() AND (external_api_state.backoff_until IS NULL OR external_api_state.backoff_until <= now())
       RETURNING provider`,
      [provider, options.minIntervalMs]
    );
    if (r.rows.length > 0) return;
    const s = await getDb().query<{ wait_ms: number }>(
      `SELECT GREATEST(EXTRACT(EPOCH FROM (GREATEST(next_allowed_at, COALESCE(backoff_until, next_allowed_at)) - now())) * 1000, 0)::int AS wait_ms
         FROM external_api_state WHERE provider = $1`,
      [provider]
    );
    const wait = s.rows[0]?.wait_ms ?? 0;
    if (Date.now() - started + wait > options.maxWaitMs) {
      throw new ExternalApiError("rate_limited", `${provider} için istek aralığı/geri çekilme süresi dolmadı; sonra tekrar denenecek.`);
    }
    await sleep(Math.min(Math.max(wait, 10), 5000));
  }
}

/** 429 sonrası üstel geri çekilme (30 sn × 2^n, en fazla 15 dk); başarıyla sıfırlanır. */
export async function recordRateLimited(provider: string, status: number, retryAfterSec?: number): Promise<number> {
  await migrate();
  const r = await getDb().query<{ failures: number }>(
    `INSERT INTO external_api_state (provider, failures, last_status, backoff_until) VALUES ($1, 1, $2, now() + ($3::int * interval '1 second'))
     ON CONFLICT (provider) DO UPDATE SET failures = external_api_state.failures + 1, last_status = $2,
       backoff_until = now() + (LEAST(900, GREATEST($4::int, 30 * power(2, LEAST(external_api_state.failures, 5))::int)) * interval '1 second'), updated_at = now()
     RETURNING failures`,
    [provider, status, Math.max(30, retryAfterSec ?? 30), retryAfterSec ?? 0]
  );
  return Number(r.rows[0]?.failures ?? 1);
}

export async function recordProviderSuccess(provider: string): Promise<void> {
  await migrate();
  await getDb().query(
    `INSERT INTO external_api_state (provider, failures, last_status, backoff_until, last_success_at) VALUES ($1, 0, 200, NULL, now())
     ON CONFLICT (provider) DO UPDATE SET failures = 0, last_status = 200, backoff_until = NULL, last_success_at = now(), updated_at = now()`,
    [provider]
  );
}

export interface ProviderRuntimeState {
  backoffUntil: string | null;
  failures: number;
  lastStatus: number | null;
}

export async function getProviderRuntimeState(provider: string): Promise<ProviderRuntimeState> {
  await migrate();
  const r = await getDb().query<{ backoff_until: string | Date | null; failures: number; last_status: number | null }>(
    "SELECT backoff_until, failures, last_status FROM external_api_state WHERE provider = $1",
    [provider]
  );
  const row = r.rows[0];
  const until = row?.backoff_until ? new Date(row.backoff_until) : null;
  return { backoffUntil: until && until.getTime() > Date.now() ? until.toISOString() : null, failures: Number(row?.failures ?? 0), lastStatus: row?.last_status ?? null };
}

export interface QuotaLimits {
  dailyLimit?: number | null;
  monthlyLimit?: number | null;
}

/**
 * Sağlayıcı kotası (KÜRESEL; aynı anahtar tüm kurumlarca paylaşılır). Atomik: sayaç ancak sınır altındaysa artar.
 * Sınır doluysa `quota` hatası; istek yapılmaz. Gün/ay UTC'dir.
 */
export async function consumeQuota(provider: string, limits: QuotaLimits): Promise<void> {
  await migrate();
  const day = Number.isFinite(limits.dailyLimit ?? NaN) ? Number(limits.dailyLimit) : 2_147_000_000;
  const month = Number.isFinite(limits.monthlyLimit ?? NaN) ? Number(limits.monthlyLimit) : 2_147_000_000;
  const r = await getDb().query(
    `INSERT INTO external_api_state (provider, quota_day, calls_day, quota_month, calls_month)
       VALUES ($1, (now() AT TIME ZONE 'UTC')::date, 1, to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'), 1)
     ON CONFLICT (provider) DO UPDATE SET
       calls_day = CASE WHEN external_api_state.quota_day = (now() AT TIME ZONE 'UTC')::date THEN external_api_state.calls_day + 1 ELSE 1 END,
       quota_day = (now() AT TIME ZONE 'UTC')::date,
       calls_month = CASE WHEN external_api_state.quota_month = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM') THEN external_api_state.calls_month + 1 ELSE 1 END,
       quota_month = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'),
       updated_at = now()
     WHERE (CASE WHEN external_api_state.quota_day = (now() AT TIME ZONE 'UTC')::date THEN external_api_state.calls_day ELSE 0 END) < $2
       AND (CASE WHEN external_api_state.quota_month = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM') THEN external_api_state.calls_month ELSE 0 END) < $3
     RETURNING provider`,
    [provider, day, month]
  );
  if (r.rows.length === 0) throw new ExternalApiError("quota", `${provider} için günlük/aylık ücretsiz kota doldu; kota yenilenene kadar istek yapılmaz.`);
}

/** 5xx / zaman aşımı / ağ hatası: üstel geri çekilme (429 ile aynı tavan). */
export async function recordProviderFailure(provider: string, status: number): Promise<void> {
  await recordRateLimited(provider, status);
  await getDb().query("UPDATE external_api_state SET last_error_at = now() WHERE provider = $1", [provider]);
}

export interface ProviderUsage {
  callsToday: number;
  callsMonth: number;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  backoffUntil: string | null;
  failures: number;
  lastStatus: number | null;
}

export async function getProviderUsage(provider: string): Promise<ProviderUsage> {
  await migrate();
  const r = await getDb().query<{ calls_day: number; quota_day: string | Date | null; calls_month: number; quota_month: string | null; last_success_at: string | Date | null; last_error_at: string | Date | null; backoff_until: string | Date | null; failures: number; last_status: number | null }>(
    // DATE metin olarak okunur: pg sürücüsü DATE'i yerel gece yarısı Date'ine çevirir ve
    // UTC+3'te toISOString bir önceki günü verir (sayaç 0 görünürdü). Metin her iki arka uçta aynıdır.
    `SELECT calls_day, quota_day::text AS quota_day, calls_month, quota_month, last_success_at, last_error_at, backoff_until, failures, last_status FROM external_api_state WHERE provider = $1`,
    [provider]
  );
  const row = r.rows[0];
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const qd = row?.quota_day ? String(row.quota_day).slice(0, 10) : null;
  const until = row?.backoff_until ? new Date(row.backoff_until) : null;
  return {
    callsToday: qd === today ? Number(row?.calls_day ?? 0) : 0,
    callsMonth: row?.quota_month === month ? Number(row?.calls_month ?? 0) : 0,
    lastSuccessAt: row?.last_success_at ? new Date(row.last_success_at).toISOString() : null,
    lastErrorAt: row?.last_error_at ? new Date(row.last_error_at).toISOString() : null,
    backoffUntil: until && until.getTime() > now.getTime() ? until.toISOString() : null,
    failures: Number(row?.failures ?? 0),
    lastStatus: row?.last_status ?? null,
  };
}
