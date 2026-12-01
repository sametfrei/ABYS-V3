import { randomBytes } from "node:crypto";
import { getDb, migrate } from "../client";
import { DEFAULT_INTERVAL_MINUTES, EXTERNAL_PROVIDERS, type ExternalProviderId } from "@/lib/external/types";

export interface ExternalSettingsRow {
  provider: ExternalProviderId;
  enabled: boolean;
  config: Record<string, unknown>;
  intervalMinutes: number;
  state: Record<string, unknown>;
  nextRunAt: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

type Raw = { provider: ExternalProviderId; enabled: boolean; config: Record<string, unknown>; interval_minutes: number; state: Record<string, unknown>; next_run_at: string | Date | null; updated_by: string; updated_at: string | Date };

const map = (r: Raw): ExternalSettingsRow => ({
  provider: r.provider, enabled: r.enabled, config: r.config ?? {}, intervalMinutes: Number(r.interval_minutes), state: r.state ?? {},
  nextRunAt: r.next_run_at ? new Date(r.next_run_at).toISOString() : null, updatedBy: r.updated_by, updatedAt: new Date(r.updated_at).toISOString(),
});

/** Her sağlayıcı için satır döner; kayıt yoksa "kapalı, yapılandırılmamış" varsayılanı (veri uydurulmaz). */
export async function getExternalSettings(orgId: string): Promise<Record<ExternalProviderId, ExternalSettingsRow>> {
  await migrate();
  const r = await getDb().query<Raw>("SELECT provider, enabled, config, interval_minutes, state, next_run_at, updated_by, updated_at FROM external_source_settings WHERE org_id = $1", [orgId]);
  const byProvider = new Map(r.rows.map((x) => [x.provider, map(x)]));
  const out = {} as Record<ExternalProviderId, ExternalSettingsRow>;
  for (const p of EXTERNAL_PROVIDERS) {
    out[p] = byProvider.get(p) ?? { provider: p, enabled: false, config: {}, intervalMinutes: DEFAULT_INTERVAL_MINUTES[p], state: {}, nextRunAt: null, updatedBy: null, updatedAt: null };
  }
  return out;
}

export async function saveExternalSettings(params: { orgId: string; provider: ExternalProviderId; actor: string; enabled: boolean; config: Record<string, unknown>; intervalMinutes: number }): Promise<ExternalSettingsRow> {
  await migrate();
  const r = await getDb().query<Raw>(
    `INSERT INTO external_source_settings (org_id, provider, enabled, config, interval_minutes, next_run_at, updated_by)
     VALUES ($1, $2, $3, $4::jsonb, $5, CASE WHEN $3 THEN now() ELSE NULL END, $6)
     ON CONFLICT (org_id, provider) DO UPDATE SET enabled = EXCLUDED.enabled, config = EXCLUDED.config, interval_minutes = EXCLUDED.interval_minutes,
       next_run_at = CASE WHEN EXCLUDED.enabled THEN COALESCE(external_source_settings.next_run_at, now()) ELSE NULL END,
       updated_by = EXCLUDED.updated_by, updated_at = now()
     RETURNING provider, enabled, config, interval_minutes, state, next_run_at, updated_by, updated_at`,
    [params.orgId, params.provider, params.enabled, JSON.stringify(params.config), params.intervalMinutes, params.actor]
  );
  return map(r.rows[0]);
}

export async function patchExternalState(orgId: string, provider: ExternalProviderId, state: Record<string, unknown>, nextRunInMinutes: number | null): Promise<void> {
  await migrate();
  await getDb().query(
    `UPDATE external_source_settings SET state = $3::jsonb, next_run_at = CASE WHEN enabled AND $4::int IS NOT NULL THEN now() + ($4::int * interval '1 minute') ELSE next_run_at END
      WHERE org_id = $1 AND provider = $2`,
    [orgId, provider, JSON.stringify(state), nextRunInMinutes]
  );
}

/** Zamanı gelen etkin kaynakları ATOMİK talep eder (aynı iş iki örnekte çalışmaz). */
export async function claimDueExternalSources(params: { orgId?: string; limit: number }): Promise<{ orgId: string; provider: ExternalProviderId }[]> {
  await migrate();
  const r = await getDb().query<{ org_id: string; provider: ExternalProviderId }>(
    `UPDATE external_source_settings s SET next_run_at = now() + (s.interval_minutes * interval '1 minute')
      WHERE (s.org_id, s.provider) IN (
        SELECT org_id, provider FROM external_source_settings
         WHERE enabled AND next_run_at IS NOT NULL AND next_run_at <= now() AND ($1::text IS NULL OR org_id = $1)
         ORDER BY next_run_at LIMIT $2 FOR UPDATE SKIP LOCKED)
      RETURNING s.org_id, s.provider`,
    [params.orgId ?? null, params.limit]
  );
  return r.rows.map((x) => ({ orgId: x.org_id, provider: x.provider }));
}

export interface ExternalRunRow {
  id: string;
  provider: ExternalProviderId;
  trigger: "manual" | "scheduled";
  status: "running" | "success" | "partial" | "failed" | "skipped";
  startedAt: string;
  finishedAt: string | null;
  apiCalls: number;
  cacheHits: number;
  fetched: number;
  ingested: number;
  duplicates: number;
  skipped: number;
  rateLimited: boolean;
  errorCode: string | null;
  errorMessage: string | null;
}

export async function startRun(orgId: string, provider: ExternalProviderId, trigger: "manual" | "scheduled", actor: string): Promise<string> {
  await migrate();
  const id = randomBytes(10).toString("hex");
  await getDb().query("INSERT INTO external_sync_runs (id, org_id, provider, trigger, status, actor) VALUES ($1, $2, $3, $4, 'running', $5)", [id, orgId, provider, trigger, actor]);
  return id;
}

export async function finishRun(orgId: string, id: string, v: { status: ExternalRunRow["status"]; apiCalls: number; cacheHits: number; fetched: number; ingested: number; duplicates: number; skipped: number; rateLimited: boolean; errorCode?: string | null; errorMessage?: string | null }): Promise<void> {
  await getDb().query(
    `UPDATE external_sync_runs SET status = $3, finished_at = now(), api_calls = $4, cache_hits = $5, fetched = $6, ingested = $7, duplicates = $8, skipped = $9, rate_limited = $10, error_code = $11, error_message = $12
      WHERE org_id = $1 AND id = $2`,
    [orgId, id, v.status, v.apiCalls, v.cacheHits, v.fetched, v.ingested, v.duplicates, v.skipped, v.rateLimited, v.errorCode ?? null, (v.errorMessage ?? null)?.slice(0, 500) ?? null]
  );
}

type RunRaw = { id: string; provider: ExternalProviderId; trigger: "manual" | "scheduled"; status: ExternalRunRow["status"]; started_at: string | Date; finished_at: string | Date | null; api_calls: number; cache_hits: number; fetched: number; ingested: number; duplicates: number; skipped: number; rate_limited: boolean; error_code: string | null; error_message: string | null };
const mapRun = (r: RunRaw): ExternalRunRow => ({ id: r.id, provider: r.provider, trigger: r.trigger, status: r.status, startedAt: new Date(r.started_at).toISOString(), finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null, apiCalls: r.api_calls, cacheHits: r.cache_hits, fetched: r.fetched, ingested: r.ingested, duplicates: r.duplicates, skipped: r.skipped, rateLimited: r.rate_limited, errorCode: r.error_code, errorMessage: r.error_message });

export async function lastRuns(orgId: string, provider: ExternalProviderId): Promise<{ last: ExternalRunRow | null; lastSuccess: ExternalRunRow | null; monthCalls: number }> {
  await migrate();
  const db = getDb();
  const last = await db.query<RunRaw>("SELECT * FROM external_sync_runs WHERE org_id = $1 AND provider = $2 ORDER BY started_at DESC LIMIT 1", [orgId, provider]);
  const ok = await db.query<RunRaw>("SELECT * FROM external_sync_runs WHERE org_id = $1 AND provider = $2 AND status IN ('success','partial') ORDER BY started_at DESC LIMIT 1", [orgId, provider]);
  const calls = await db.query<{ n: number }>("SELECT COALESCE(sum(api_calls), 0)::int AS n FROM external_sync_runs WHERE org_id = $1 AND provider = $2 AND started_at >= date_trunc('month', now())", [orgId, provider]);
  return { last: last.rows[0] ? mapRun(last.rows[0]) : null, lastSuccess: ok.rows[0] ? mapRun(ok.rows[0]) : null, monthCalls: Number(calls.rows[0]?.n ?? 0) };
}

export async function listRuns(orgId: string, limit = 20): Promise<ExternalRunRow[]> {
  await migrate();
  const r = await getDb().query<RunRaw>("SELECT * FROM external_sync_runs WHERE org_id = $1 ORDER BY started_at DESC LIMIT $2", [orgId, Math.max(1, Math.min(100, limit))]);
  return r.rows.map(mapRun);
}
