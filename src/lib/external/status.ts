import { getExternalSettings, lastRuns, type ExternalRunRow } from "@/lib/db/repos/external-settings";
import { getProviderUsage } from "@/lib/db/repos/external-runtime";
import { getOrgExposure } from "@/lib/db/repos/external-exposure";
import { getDb, migrate } from "@/lib/db/client";
import { getAdapter } from "./adapters/registry";
import type { ConfigField } from "./adapters/types";
import { activationGate, catalogEntry, type SourceCatalogEntry } from "./catalog";
import { configStatus, normalizeConfig } from "./config";
import { EXTERNAL_PROVIDERS, LICENSE_NOTES, PROVIDER_LABELS, SOURCE_LICENSES, type ExternalProviderId } from "./types";

export interface ExternalProviderStatus {
  id: ExternalProviderId;
  label: string;
  domain: SourceCatalogEntry["domain"];
  /** Yönetici görünümü. */
  state: "not_configured" | "disabled" | "ok" | "error" | "rate_limited" | "never_run" | "license_review" | "internal_only" | "blocked";
  /** Sağlık: son çalışmalardan (yalnızca bu kurum) ve sağlayıcı geri çekilme durumundan. */
  health: "healthy" | "degraded" | "down" | "unknown";
  activation: SourceCatalogEntry["activation"];
  activationAllowed: boolean;
  activationReason: string | null;
  configured: boolean;
  missing: string[];
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  config: Record<string, unknown>;
  configFields: ConfigField[];
  lastRun: ExternalRunRow | null;
  lastSuccessAt: string | null;
  lastObservedAt: string | null;
  lastRetrievedAt: string | null;
  observationCounts: { total: number; candidate: number; accepted: number; rejected: number };
  quota: { monthCalls: number; monthlyLimit: number | null; dailyLimit: number | null; providerCallsToday: number; providerCallsMonth: number; backoffUntil: string | null; lastStatus: number | null };
  access: SourceCatalogEntry["access"];
  catalogLicense: SourceCatalogEntry["license"];
  updateFrequency: string;
  coverage: SourceCatalogEntry["coverage"];
  license: { licenseId: string; licenseUrl: string; attributionText: string; note: string };
  /** Gerekli ortam değişkenlerinin ADLARI (değerleri ASLA gösterilmez) ve var/yok bilgisi. */
  requiredEnv: string | null;
  keyPresent: boolean | null;
  envKeys: { name: string; present: boolean }[];
}

export async function getExternalStatus(orgId: string, env: Record<string, string | undefined> = process.env): Promise<ExternalProviderStatus[]> {
  await migrate();
  const settings = await getExternalSettings(orgId);
  const exposure = await getOrgExposure(orgId);
  const out: ExternalProviderStatus[] = [];
  for (const id of EXTERNAL_PROVIDERS) {
    const s = settings[id];
    const adapter = getAdapter(id);
    const entry = catalogEntry(id);
    const parsed = normalizeConfig(id, s.config);
    const fallback = normalizeConfig(id, {});
    const config = parsed.ok ? parsed.config : fallback.ok ? fallback.config : {};
    const cs = configStatus(id, config, env, exposure);
    const gate = activationGate(id, env, orgId);
    const runs = await lastRuns(orgId, id);
    const usage = await getProviderUsage(id);
    const lic = SOURCE_LICENSES[id];
    const counts = await getDb().query<{ total: number; candidate: number; accepted: number; rejected: number; last_observed: string | Date | null; last_retrieved: string | Date | null }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE COALESCE(l.decision,'candidate') = 'candidate')::int AS candidate,
              count(*) FILTER (WHERE l.decision = 'accepted')::int AS accepted,
              count(*) FILTER (WHERE l.decision = 'rejected')::int AS rejected,
              max(o.observed_at) AS last_observed, max(o.retrieved_at) AS last_retrieved
         FROM external_context_observations o
         JOIN external_context_sources s ON s.id = o.source_id AND s.org_id = o.org_id
         LEFT JOIN LATERAL (SELECT r.decision FROM external_context_reviews r WHERE r.org_id = o.org_id AND r.observation_id = o.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1) l ON true
        WHERE o.org_id = $1 AND s.provider = $2`,
      [orgId, lic.provider]
    );
    const recent = await getDb().query<{ status: string }>("SELECT status FROM external_sync_runs WHERE org_id = $1 AND provider = $2 AND status <> 'skipped' ORDER BY started_at DESC LIMIT 5", [orgId, id]);
    const row = counts.rows[0];
    let state: ExternalProviderStatus["state"];
    if (entry.activation === "blocked") state = "blocked";
    else if (entry.activation === "internal_only" && !gate.allowed) state = "internal_only";
    else if (!gate.allowed) state = "license_review";
    else if (!cs.configured) state = "not_configured";
    else if (!s.enabled) state = "disabled";
    else if (!runs.last) state = "never_run";
    else if (usage.backoffUntil || runs.last.rateLimited) state = "rate_limited";
    else if (runs.last.status === "failed") state = "error";
    else state = "ok";
    const statuses = recent.rows.map((r) => r.status);
    const failed = statuses.filter((x) => x === "failed").length;
    const health: ExternalProviderStatus["health"] = statuses.length === 0 ? "unknown" : failed === statuses.length ? "down" : failed > 0 || usage.backoffUntil ? "degraded" : "healthy";
    const envKeys = entry.access.keyEnv.map((name) => ({ name, present: Boolean(env[name]?.trim()) }));
    out.push({
      id, label: PROVIDER_LABELS[id], domain: entry.domain, state, health, activation: entry.activation, activationAllowed: gate.allowed, activationReason: gate.reason,
      configured: cs.configured, missing: cs.missing, enabled: s.enabled, intervalMinutes: s.intervalMinutes, nextRunAt: s.nextRunAt,
      config, configFields: adapter.configFields, lastRun: runs.last, lastSuccessAt: runs.lastSuccess?.finishedAt ?? null,
      lastObservedAt: row?.last_observed ? new Date(row.last_observed).toISOString() : null, lastRetrievedAt: row?.last_retrieved ? new Date(row.last_retrieved).toISOString() : null,
      observationCounts: { total: Number(row?.total ?? 0), candidate: Number(row?.candidate ?? 0), accepted: Number(row?.accepted ?? 0), rejected: Number(row?.rejected ?? 0) },
      quota: {
        monthCalls: runs.monthCalls,
        monthlyLimit: id === "weatherapi" ? Number(env.WEATHERAPI_MONTHLY_QUOTA ?? entry.access.monthlyLimit ?? 100000) || 100000 : entry.access.monthlyLimit,
        dailyLimit: entry.access.dailyLimit, providerCallsToday: usage.callsToday, providerCallsMonth: usage.callsMonth, backoffUntil: usage.backoffUntil, lastStatus: usage.lastStatus,
      },
      access: entry.access, catalogLicense: entry.license, updateFrequency: entry.updateFrequency, coverage: entry.coverage,
      license: { licenseId: lic.licenseId, licenseUrl: lic.licenseUrl, attributionText: lic.attributionText, note: LICENSE_NOTES[id] },
      requiredEnv: entry.access.keyEnv[0] ?? null,
      keyPresent: envKeys.length ? envKeys.every((k) => k.present) : null,
      envKeys,
    });
  }
  return out;
}
