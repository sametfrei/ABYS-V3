import { randomBytes } from "node:crypto";
import { getDb, migrate } from "@/lib/db/client";
import { recordAuditEventInTransaction } from "@/lib/db/repos/audit";

/**
 * Aksiyon engelleri: açık veya yürütülen bir aksiyonun ilerlemesini durduran engel
 * (neden + neye ihtiyaç var) ve çözümü. Aksiyon başına en fazla bir açık engel
 * (kısmi benzersiz indeks). Tüm sorgular org_id kapsamlı; her değişiklik denetlenir.
 */

export interface ActionBlocker {
  id: string;
  actionId: string;
  reason: string;
  needs: string | null;
  raisedBy: string;
  raisedAt: string;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

export type ActionBlockerErrorReason = "not_found" | "not_active" | "already_blocked" | "not_blocked";

export class ActionBlockerError extends Error {
  constructor(readonly reason: ActionBlockerErrorReason) {
    super(reason);
    this.name = "ActionBlockerError";
  }
}

interface Row {
  id: string;
  action_id: string;
  reason: string;
  needs: string | null;
  raised_by_name: string;
  raised_at: string | Date;
  resolution: string | null;
  resolved_by_name: string | null;
  resolved_at: string | Date | null;
}

const COLUMNS = "id, action_id, reason, needs, raised_by_name, raised_at, resolution, resolved_by_name, resolved_at";
const iso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);

function map(row: Row): ActionBlocker {
  return {
    id: row.id,
    actionId: row.action_id,
    reason: row.reason,
    needs: row.needs,
    raisedBy: row.raised_by_name,
    raisedAt: iso(row.raised_at)!,
    resolution: row.resolution,
    resolvedBy: row.resolved_by_name,
    resolvedAt: iso(row.resolved_at),
  };
}

/** Kurumun açık engelleri (aksiyon kimliğine göre). */
export async function listOpenBlockers(orgId: string): Promise<ActionBlocker[]> {
  await migrate();
  const r = await getDb().query<Row>(
    // Savunma: yalnız açık/yürütülen aksiyonların engelleri (kapalı aksiyon engelli görünmez).
    `SELECT ${COLUMNS.split(", ").map((c) => `b.${c}`).join(", ")}
       FROM action_blockers b
       JOIN actions a ON a.id = b.action_id AND a.org_id = b.org_id
      WHERE b.org_id = $1 AND b.resolved_at IS NULL AND a.status IN ('open', 'in_progress')
      ORDER BY b.raised_at ASC LIMIT 1000`,
    [orgId]
  );
  return r.rows.map(map);
}

/** Bir aksiyonun engel geçmişi (yeniden eskiye). Aksiyon kurumda yoksa boş. */
export async function listBlockerHistory(orgId: string, actionId: string): Promise<ActionBlocker[]> {
  await migrate();
  const r = await getDb().query<Row>(
    `SELECT ${COLUMNS} FROM action_blockers WHERE org_id = $1 AND action_id = $2 ORDER BY raised_at DESC, id DESC LIMIT 100`,
    [orgId, actionId]
  );
  return r.rows.map(map);
}

export async function raiseBlocker(params: {
  orgId: string;
  actionId: string;
  reason: string;
  needs: string | null;
  actorId: string;
  actorName: string;
}): Promise<ActionBlocker> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const action = (
      await tx.query<{ status: string; title: string }>(
        "SELECT status, title FROM actions WHERE id = $1 AND org_id = $2 FOR UPDATE",
        [params.actionId, params.orgId]
      )
    ).rows[0];
    if (!action) throw new ActionBlockerError("not_found");
    if (action.status !== "open" && action.status !== "in_progress") throw new ActionBlockerError("not_active");
    const open = await tx.query("SELECT 1 FROM action_blockers WHERE org_id = $1 AND action_id = $2 AND resolved_at IS NULL", [params.orgId, params.actionId]);
    if (open.rows.length > 0) throw new ActionBlockerError("already_blocked");
    const id = randomBytes(8).toString("hex");
    const row = (
      await tx.query<Row>(
        `INSERT INTO action_blockers (id, org_id, action_id, reason, needs, raised_by_id, raised_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
        [id, params.orgId, params.actionId, params.reason, params.needs, params.actorId, params.actorName]
      )
    ).rows[0];
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actorName,
      type: "action_blocked",
      summary: `Aksiyon engellendi: ${action.title}`,
      detail: JSON.stringify({ actorId: params.actorId, actionId: params.actionId, blockerId: id, reason: params.reason, needs: params.needs }),
    });
    return map(row);
  });
}

export async function resolveBlocker(params: {
  orgId: string;
  actionId: string;
  resolution: string;
  actorId: string;
  actorName: string;
}): Promise<ActionBlocker> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const action = (await tx.query<{ title: string }>("SELECT title FROM actions WHERE id = $1 AND org_id = $2", [params.actionId, params.orgId])).rows[0];
    if (!action) throw new ActionBlockerError("not_found");
    const open = (
      await tx.query<{ id: string; raised_at: string | Date }>(
        "SELECT id, raised_at FROM action_blockers WHERE org_id = $1 AND action_id = $2 AND resolved_at IS NULL FOR UPDATE",
        [params.orgId, params.actionId]
      )
    ).rows[0];
    if (!open) throw new ActionBlockerError("not_blocked");
    const row = (
      await tx.query<Row>(
        `UPDATE action_blockers SET resolution = $3, resolved_by_id = $4, resolved_by_name = $5, resolved_at = now()
          WHERE id = $1 AND org_id = $2 RETURNING ${COLUMNS}`,
        [open.id, params.orgId, params.resolution, params.actorId, params.actorName]
      )
    ).rows[0];
    const blockedMs = new Date(row.resolved_at!).getTime() - new Date(open.raised_at).getTime();
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actorName,
      type: "action_unblocked",
      summary: `Aksiyon engeli kaldırıldı: ${action.title}`,
      detail: JSON.stringify({ actorId: params.actorId, actionId: params.actionId, blockerId: open.id, resolution: params.resolution, blockedHours: Math.round(blockedMs / 3_600_000) }),
    });
    return map(row);
  });
}
