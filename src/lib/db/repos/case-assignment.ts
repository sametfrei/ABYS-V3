import { getDb, migrate } from "@/lib/db/client";
import { recordAuditEventInTransaction } from "@/lib/db/repos/audit";
import { hasPermission } from "@/lib/auth/permissions";
import { utcDay } from "@/lib/decision-review";

/**
 * Karar vakası sahipliği: açık bir vakanın kararından sorumlu kişi (karar yetkisi
 * olan, aktif, aynı kurumdan bir kullanıcı) ve isteğe bağlı karar son tarihi.
 * Tüm sorgular org_id kapsamlıdır; her değişiklik önce/sonra ile denetlenir.
 */

export interface CaseAssignment {
  assigneeId: string;
  assigneeName: string;
  decideBy: string | null;
  assignedBy: string | null;
  assignedAt: string | null;
}

export interface Assignee {
  id: string;
  name: string;
  role: string;
}

export type CaseAssignmentErrorReason = "not_found" | "not_open" | "invalid_assignee";

export class CaseAssignmentError extends Error {
  constructor(readonly reason: CaseAssignmentErrorReason) {
    super(reason);
    this.name = "CaseAssignmentError";
  }
}

interface Row {
  status: string;
  assignee_id: string | null;
  assignee_name: string | null;
  decide_by: string | Date | null;
  assigned_by: string | null;
  assigned_at: string | Date | null;
}

const SELECT = "SELECT status, assignee_id, assignee_name, decide_by, assigned_by, assigned_at FROM decision_cases WHERE id = $1 AND org_id = $2";

function mapAssignment(row: Row): CaseAssignment | null {
  if (!row.assignee_id || !row.assignee_name) return null;
  return {
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    decideBy: row.decide_by ? utcDay(new Date(row.decide_by)) : null,
    assignedBy: row.assigned_by,
    assignedAt: row.assigned_at ? new Date(row.assigned_at).toISOString() : null,
  };
}

export async function getCaseAssignment(
  orgId: string,
  caseId: string
): Promise<{ caseStatus: string; assignment: CaseAssignment | null } | null> {
  await migrate();
  const row = (await getDb().query<Row>(SELECT, [caseId, orgId])).rows[0];
  if (!row || row.status === "archived") return null;
  return { caseStatus: row.status, assignment: mapAssignment(row) };
}

/** Karar sahibi olabilecekler: kurumdaki aktif, `record_decision` yetkili kullanıcılar. */
export async function listAssignableUsers(orgId: string): Promise<Assignee[]> {
  await migrate();
  const rows = await getDb().query<{ id: string; display_name: string; role: string }>(
    "SELECT id, display_name, role FROM users WHERE org_id = $1 AND status = 'active' ORDER BY display_name, id",
    [orgId]
  );
  return rows.rows
    .filter((row) => hasPermission(row.role, "record_decision"))
    .map((row) => ({ id: row.id, name: row.display_name, role: row.role }));
}

export async function assignCase(params: {
  orgId: string;
  caseId: string;
  assigneeId: string | null;
  decideBy: string | null;
  actorId: string;
  actorName: string;
}): Promise<{ changed: boolean; assignment: CaseAssignment | null }> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const row = (await tx.query<Row>(`${SELECT} FOR UPDATE`, [params.caseId, params.orgId])).rows[0];
    if (!row || row.status === "archived") throw new CaseAssignmentError("not_found");
    if (row.status !== "open") throw new CaseAssignmentError("not_open");
    const before = mapAssignment(row);

    let assigneeName: string | null = null;
    if (params.assigneeId !== null) {
      const user = (
        await tx.query<{ display_name: string; role: string }>(
          "SELECT display_name, role FROM users WHERE id = $1 AND org_id = $2 AND status = 'active'",
          [params.assigneeId, params.orgId]
        )
      ).rows[0];
      if (!user || !hasPermission(user.role, "record_decision")) throw new CaseAssignmentError("invalid_assignee");
      assigneeName = user.display_name;
    }
    const decideBy = params.assigneeId === null ? null : params.decideBy;
    if ((before?.assigneeId ?? null) === params.assigneeId && (before?.decideBy ?? null) === decideBy) {
      return { changed: false, assignment: before };
    }

    await tx.query(
      `UPDATE decision_cases
          SET assignee_id = $3, assignee_name = $4, decide_by = $5::timestamptz,
              assigned_by = CASE WHEN $3::text IS NULL THEN NULL ELSE $6 END,
              assigned_at = CASE WHEN $3::text IS NULL THEN NULL ELSE now() END
        WHERE id = $1 AND org_id = $2`,
      [
        params.caseId,
        params.orgId,
        params.assigneeId,
        assigneeName,
        decideBy ? `${decideBy}T00:00:00.000Z` : null,
        params.actorName,
      ]
    );
    const after = mapAssignment((await tx.query<Row>(SELECT, [params.caseId, params.orgId])).rows[0]);
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actorName,
      type: after ? "decision_case_assigned" : "decision_case_unassigned",
      summary: after
        ? `Karar sahibi atandı: ${after.assigneeName}${after.decideBy ? `, son tarih ${after.decideBy}` : ""} (${params.caseId})`
        : `Karar sahibi kaldırıldı (${params.caseId})`,
      detail: JSON.stringify({
        actorId: params.actorId,
        caseId: params.caseId,
        before: before ? { assigneeId: before.assigneeId, decideBy: before.decideBy } : null,
        after: after ? { assigneeId: after.assigneeId, decideBy: after.decideBy } : null,
      }),
    });
    return { changed: true, assignment: after };
  });
}
