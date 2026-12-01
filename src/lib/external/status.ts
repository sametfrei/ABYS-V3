import { getExternalSettings, lastRuns, type ExternalRunRow } from "@/lib/db/repos/external-settings";
import { getProviderRuntimeState } from "@/lib/db/repos/external-runtime";
import { getDb, migrate } from "@/lib/db/client";
import { configStatus, normalizeConfig } from "./config";
import { EXTERNAL_PROVIDERS, LICENSE_NOTES, PROVIDER_LABELS, SOURCE_LICENSES, type ExternalProviderId } from "./types";

export interface ExternalProviderStatus {
  id: ExternalProviderId;
  label: string;
  /** Yönetici görünümü: yapılandırılmamış / pasif / çalışıyor / hata / sınırlı (rate limit). */
  state: "not_configured" | "disabled" | "ok" | "error" | "rate_limited" | "never_run";
  configured: boolean;
  missing: string[];
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  config: Record<string, unknown>;
  lastRun: ExternalRunRow | null;
  lastSuccessAt: string | null;
  lastObservedAt: string | null;
  lastRetrievedAt: string | null;
  observationCounts: { total: number; candidate: number; accepted: number; rejected: number };
  quota: { monthCalls: number; monthlyLimit: number | null; backoffUntil: string | null; lastStatus: number | null };
  license: { licenseId: string; licenseUrl: string; attributionText: string; note: string };
  /** Yapılandırma ortam değişkeni adı (değer ASLA gösterilmez). */
  requiredEnv: string | null;
  keyPresent: boolean | null;
}

export async function getExternalStatus(orgId: string, env: Record<string, string | undefined> = process.env): Promise<ExternalProviderStatus[]> {
  await migrate();
  const settings = await getExternalSettings(orgId);
  const out: ExternalProviderStatus[] = [];
  for (const id of EXTERNAL_PROVIDERS) {
    const s = settings[id];
    const parsed = normalizeConfig(id, s.config);
    const config = parsed.ok ? parsed.config : (normalizeConfig(id, {}) as { ok: true; config: never }).config;
    const cs = configStatus(id, config, env);
    const runs = await lastRuns(orgId, id);
    const rt = await getProviderRuntimeState(id);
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
    const row = counts.rows[0];
    let state: ExternalProviderStatus["state"];
    if (!cs.configured) state = "not_configured";
    else if (!s.enabled) state = "disabled";
    else if (!runs.last) state = "never_run";
    else if (rt.backoffUntil || runs.last.rateLimited) state = "rate_limited";
    else if (runs.last.status === "failed") state = "error";
    else state = "ok";
    const limit = id === "weatherapi" ? Number(env.WEATHERAPI_MONTHLY_QUOTA ?? 100000) || 100000 : null;
    out.push({
      id, label: PROVIDER_LABELS[id], state, configured: cs.configured, missing: cs.missing, enabled: s.enabled, intervalMinutes: s.intervalMinutes, nextRunAt: s.nextRunAt,
      config: config as unknown as Record<string, unknown>, lastRun: runs.last, lastSuccessAt: runs.lastSuccess?.finishedAt ?? null,
      lastObservedAt: row?.last_observed ? new Date(row.last_observed).toISOString() : null, lastRetrievedAt: row?.last_retrieved ? new Date(row.last_retrieved).toISOString() : null,
      observationCounts: { total: Number(row?.total ?? 0), candidate: Number(row?.candidate ?? 0), accepted: Number(row?.accepted ?? 0), rejected: Number(row?.rejected ?? 0) },
      quota: { monthCalls: runs.monthCalls, monthlyLimit: limit, backoffUntil: rt.backoffUntil, lastStatus: rt.lastStatus },
      license: { licenseId: lic.licenseId, licenseUrl: lic.licenseUrl, attributionText: lic.attributionText, note: LICENSE_NOTES[id] },
      requiredEnv: id === "weatherapi" ? "WEATHERAPI_API_KEY" : null,
      keyPresent: id === "weatherapi" ? Boolean(env.WEATHERAPI_API_KEY?.trim()) : null,
    });
  }
  return out;
}
