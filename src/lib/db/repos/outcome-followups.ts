import { randomBytes } from "node:crypto";
import { getDb, migrate } from "../client";

export type FollowupStatus = "measured" | "skipped" | "failed";

/**
 * (başlangıç analizi, senkron çalıştırması) çifti için tek seferlik talep. İkinci talep false döner:
 * aynı senkron aynı karar için ikinci sonuç üretemez.
 */
export async function claimFollowup(params: { orgId: string; baselineRunId: string; syncRunId: string; decisionId: string | null }): Promise<string | null> {
  await migrate();
  const id = randomBytes(8).toString("hex");
  const r = await getDb().query<{ id: string }>(
    `INSERT INTO outcome_followups (id, org_id, baseline_run_id, sync_run_id, decision_id, status)
     VALUES ($1, $2, $3, $4, $5, 'running')
     ON CONFLICT (org_id, baseline_run_id, sync_run_id) DO NOTHING
     RETURNING id`,
    [id, params.orgId, params.baselineRunId, params.syncRunId, params.decisionId]
  );
  return r.rows[0]?.id ?? null;
}

export async function finishFollowup(params: { orgId: string; id: string; status: FollowupStatus; reason?: string | null; followUpRunId?: string | null; outcomeId?: string | null }): Promise<void> {
  await getDb().query(
    `UPDATE outcome_followups SET status = $3, reason = $4, followup_run_id = $5, outcome_id = $6, finished_at = now()
      WHERE org_id = $1 AND id = $2`,
    [params.orgId, params.id, params.status, (params.reason ?? null)?.slice(0, 500) ?? null, params.followUpRunId ?? null, params.outcomeId ?? null]
  );
}

/** Karar anından sonra, bu varlıklardan en az bir kayıt senkronlandı mı? (yalnızca bu kurum) */
export async function hasRecordsSyncedSince(orgId: string, entities: readonly string[], since: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query(
    `SELECT 1 FROM connector_records WHERE org_id = $1 AND entity = ANY($2) AND synced_at > $3 LIMIT 1`,
    [orgId, [...entities], since]
  );
  return r.rows.length > 0;
}

export interface FollowupSummaryRow {
  id: string;
  baselineRunId: string;
  syncRunId: string;
  status: string;
  reason: string | null;
  createdAt: string;
}

export async function listRecentFollowups(orgId: string, limit = 20): Promise<FollowupSummaryRow[]> {
  await migrate();
  const r = await getDb().query<{ id: string; baseline_run_id: string; sync_run_id: string; status: string; reason: string | null; created_at: string | Date }>(
    `SELECT id, baseline_run_id, sync_run_id, status, reason, created_at FROM outcome_followups WHERE org_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [orgId, Math.min(100, Math.max(1, limit))]
  );
  return r.rows.map((x) => ({ id: x.id, baselineRunId: x.baseline_run_id, syncRunId: x.sync_run_id, status: x.status, reason: x.reason, createdAt: new Date(x.created_at).toISOString() }));
}
