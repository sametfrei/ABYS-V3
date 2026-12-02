import { ingestExternalContextAsSystem } from "@/lib/db/repos/external-context";
import { getOrgExposure } from "@/lib/db/repos/external-exposure";
import { getExternalSettings, claimDueExternalSources, finishRun, patchExternalState, startRun } from "@/lib/db/repos/external-settings";
import { purgeExpiredCache } from "@/lib/db/repos/external-runtime";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { createBinaryFetcher, createFetcher } from "./adapters/context";
import { getAdapter } from "./adapters/registry";
import type { AdapterContext, Counters } from "./adapters/types";
import { activationGate } from "./catalog";
import { configStatus, normalizeConfig } from "./config";
import { redactSecrets } from "./http";
import { getOrgExternalProfile } from "./relevance";
import { sectorsForOrgNace } from "./sectors";
import { ExternalApiError, type ExternalDraft, type ExternalProviderId } from "./types";
import { CATALOG_BY_ID } from "./catalog";

/**
 * Sağlayıcı senkronu. Hiçbir hata çağırana fırlatılmaz (ağ hataları ABYS'nin karar/tahmin motorlarını etkilemez);
 * sonuç ve neden `external_sync_runs`'a yazılır. Gözlemler OTOMATİK KABUL EDİLMEZ (aday olarak girer).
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
  /** Yeni sağlayıcılar için istek aralığı (test/teşhis). */
  minIntervalMs?: number;
  maxWaitMs?: number;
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

const emptyCounters = (): Counters => ({ apiCalls: 0, cacheHits: 0, fetched: 0, skipped: 0, rateLimited: false, errors: [], stop: false });
const safeMsg = (e: unknown, secrets: (string | undefined)[]) => redactSecrets(e instanceof ExternalApiError ? e.message : e instanceof Error ? e.message : "bilinmeyen hata", secrets);
const codeOf = (e: unknown) => (e instanceof ExternalApiError ? e.code : "network");
const providerSecrets = (provider: ExternalProviderId, env: Record<string, string | undefined>) => (CATALOG_BY_ID.get(provider)?.access.keyEnv ?? []).map((k) => env[k]);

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
  const gate = activationGate(params.provider, env, params.orgId);
  if (!gate.allowed) {
    const activation = CATALOG_BY_ID.get(params.provider)?.activation;
    const code = activation === "internal_only" ? "internal_use_required" : activation === "review_required" ? "license_review_required" : "source_blocked";
    await finishRun(params.orgId, runId, { status: "skipped", apiCalls: 0, cacheHits: 0, fetched: 0, ingested: 0, duplicates: 0, skipped: 0, rateLimited: false, errorCode: code, errorMessage: gate.reason });
    return { ...base, status: "skipped", errorCode: code, errorMessage: gate.reason ?? undefined };
  }
  const exposure = await getOrgExposure(params.orgId);
  const status = configStatus(params.provider, config, env, exposure);
  if (!status.configured) {
    const msg = `Yapılandırılmamış: ${status.missing.join("; ")}`;
    await finishRun(params.orgId, runId, { status: "skipped", apiCalls: 0, cacheHits: 0, fetched: 0, ingested: 0, duplicates: 0, skipped: 0, rateLimited: false, errorCode: "not_configured", errorMessage: msg });
    return { ...base, status: "skipped", errorCode: "not_configured", errorMessage: msg, notConfigured: status.missing };
  }

  const c = emptyCounters();
  let drafts: ExternalDraft[] = [];
  let newState: Record<string, unknown> = settings.state;
  const secrets = providerSecrets(params.provider, env);
  const adapter = getAdapter(params.provider);
  try {
    const profile = await getOrgExternalProfile(params.orgId);
    const ctx: AdapterContext<Record<string, unknown>> = {
      orgId: params.orgId, provider: params.provider, config, exposure,
      profile: { sections: profile.sections, naceCode: profile.naceCode, sectors: [...new Set([...sectorsForOrgNace(profile.naceCode, profile.sections), ...exposure.extraSectors])] },
      env, now, trigger: params.trigger, state: settings.state, counters: c,
      deps: { fetchImpl: deps.fetchImpl, sleep: deps.sleep, gdeltMinIntervalMs: deps.gdeltMinIntervalMs, gdeltMaxWaitMs: deps.gdeltMaxWaitMs, gdeltMaxCategories: deps.gdeltMaxCategories },
      fetch: createFetcher(params.provider, adapter.pacing, c, { fetchImpl: deps.fetchImpl, sleep: deps.sleep, now, minIntervalMs: deps.minIntervalMs, maxWaitMs: deps.maxWaitMs }),
      fetchBinary: createBinaryFetcher(params.provider, adapter.pacing, c, { fetchImpl: deps.fetchImpl, sleep: deps.sleep, now, minIntervalMs: deps.minIntervalMs, maxWaitMs: deps.maxWaitMs }),
    };
    const out = await adapter.collect(ctx);
    drafts = out.drafts;
    if (out.state) newState = out.state;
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
  const skippedTotal = skipped + c.skipped;

  const hadWork = drafts.length > 0 || c.cacheHits > 0 || c.apiCalls > 0;
  const finalStatus: SyncResult["status"] = c.errors.length === 0 ? "success" : ingested + duplicates > 0 || (hadWork && c.apiCalls + c.cacheHits > c.errors.length) ? "partial" : "failed";
  const first = c.errors[0];
  await finishRun(params.orgId, runId, { status: finalStatus, apiCalls: c.apiCalls, cacheHits: c.cacheHits, fetched: c.fetched, ingested, duplicates, skipped: skippedTotal, rateLimited: c.rateLimited, errorCode: first?.code ?? null, errorMessage: first?.message ?? null });
  const nextIn = finalStatus === "failed" ? Math.min(settings.intervalMinutes, 30) : settings.intervalMinutes;
  await patchExternalState(params.orgId, params.provider, newState, settings.enabled ? nextIn : null).catch(() => {});
  await purgeExpiredCache(0).catch(() => {});
  if (ingested > 0) {
    await recordAuditEvent({ orgId: params.orgId, actor: params.actor, type: "external_context_synced", summary: `Dış veri senkronu (${params.provider}): ${ingested} yeni aday gözlem`, detail: JSON.stringify({ provider: params.provider, runId, ingested, duplicates, apiCalls: c.apiCalls, cacheHits: c.cacheHits, trigger: params.trigger }) }).catch(() => {});
  }
  return { ...base, status: finalStatus, apiCalls: c.apiCalls, cacheHits: c.cacheHits, fetched: c.fetched, ingested, duplicates, skipped: skippedTotal, rateLimited: c.rateLimited, errorCode: first?.code, errorMessage: first?.message, errors: c.errors.map((e) => e.message) };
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
