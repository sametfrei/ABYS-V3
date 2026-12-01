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
    `INSERT INTO external_api_state (provider, failures, last_status, backoff_until) VALUES ($1, 0, 200, NULL)
     ON CONFLICT (provider) DO UPDATE SET failures = 0, last_status = 200, backoff_until = NULL, updated_at = now()`,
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
