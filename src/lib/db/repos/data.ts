import { randomBytes } from "crypto";
import { getDb, migrate } from "../client";
import type { RiskAssessment } from "@/lib/ai/provider";
import { recordAuditEventInTransaction } from "./audit";
import { listKpiDefinitionSnapshots } from "./kpi-definition-provenance";

/**
 * Veri katmanı repository'si: veri seti (ham içerik korunur — veri soyu),
 * KPI değerleri ve risk sinyalleri. Tüm sorgular org-farkındalıklı.
 */

export async function insertDataset(params: {
  orgId: string;
  sectorId: string;
  sourceLabel: string;
  rawContent: string;
  ingestedBy: string;
  kpis?: { label: string; value: string; period?: string | null }[];
}): Promise<string> {
  await migrate();
  const db = getDb();
  const id = randomBytes(8).toString("hex");
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, params.orgId, params.sectorId, params.sourceLabel, params.rawContent, params.ingestedBy]
  );
  const definitions = await listKpiDefinitionSnapshots(db, params.orgId);
  for (const k of params.kpis ?? []) {
    const definition = definitions.get(k.label);
    await db.query(
      `INSERT INTO kpi_values
         (id, org_id, dataset_id, label, value,
          definition_id, definition_hash, definition_version, period)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        randomBytes(8).toString("hex"),
        params.orgId,
        id,
        k.label,
        k.value,
        definition?.id ?? null,
        definition?.formulaHash ?? null,
        definition?.sourceRef ?? null,
        // Gözlem dönemi yalnızca açıkça verilirse yazılır; tanımın
        // update_frequency değeri raporlama sıklığıdır, dönem değildir.
        k.period ?? null,
      ]
    );
  }
  return id;
}

/** Risk değerlendirmelerini veri soyuyla (dataset_id) sinyal olarak kaydeder. */
export async function insertRiskSignals(
  orgId: string,
  sectorId: string,
  datasetId: string | null,
  assessments: RiskAssessment[]
): Promise<number> {
  await migrate();
  const db = getDb();
  let n = 0;
  for (const a of assessments) {
    await db.query(
      `INSERT INTO signals (id, org_id, sector_id, dataset_id, category_id, severity, title, payload)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        randomBytes(8).toString("hex"),
        orgId,
        sectorId,
        datasetId,
        a.categoryId,
        a.severity,
        a.categoryLabel,
        JSON.stringify(a),
      ]
    );
    n++;
  }
  return n;
}

export async function listSignals(orgId: string, sectorId?: string, limit = 200) {
  await migrate();
  // Üst sınır: sinyal tablosu zamanla büyür; sınırsız yükleme liste ekranında
  // ve dev sunucusunda belleği kontrolsüz tüketirdi.
  const boundedLimit = Math.min(1000, Math.max(1, Math.round(limit)));
  const r = await getDb().query<{
    id: string;
    sector_id: string;
    dataset_id: string | null;
    category_id: string;
    severity: string;
    title: string;
    status: string;
    payload: RiskAssessment;
    created_at: string;
  }>(
    `SELECT id, sector_id, dataset_id, category_id, severity, title, status, payload, created_at
     FROM signals WHERE org_id = $1 ${sectorId ? "AND sector_id = $2" : ""}
     ORDER BY created_at DESC
     LIMIT $${sectorId ? 3 : 2}`,
    sectorId ? [orgId, sectorId, boundedLimit] : [orgId, boundedLimit]
  );
  return r.rows;
}



export interface SignalAssignee {
  id: string;
  display_name: string;
}

export interface SignalTriagePlan {
  assigneeId: string;
  assigneeName: string;
  dueAt: string;
  updatedAt: string;
  updatedById: string;
}

export async function listSignalAssignees(orgId: string): Promise<SignalAssignee[]> {
  await migrate();
  const result = await getDb().query<SignalAssignee>(
    "SELECT id, display_name FROM users WHERE org_id = $1 AND status = 'active' ORDER BY display_name, id LIMIT 200",
    [orgId]
  );
  return result.rows;
}

export async function updateSignalTriagePlan(params: {
  orgId: string;
  signalId: string;
  assigneeId: string | null;
  dueAt: string | null;
  actorId: string;
  actorName: string;
}): Promise<{ triage: SignalTriagePlan | null } | null> {
  await migrate();
  const clearPlan = params.assigneeId === null && params.dueAt === null;
  if (!clearPlan && (!params.assigneeId || !params.dueAt || !Number.isFinite(new Date(params.dueAt).getTime()))) {
    throw new Error("A signal owner and a valid SLA deadline must be selected together.");
  }

  return getDb().transaction(async (tx) => {
    const signal = await tx.query<{ id: string; payload: Record<string, unknown> }>(
      "SELECT id, payload FROM signals WHERE org_id = $1 AND id = $2 FOR UPDATE",
      [params.orgId, params.signalId]
    );
    const current = signal.rows[0];
    if (!current) return null;

    let assigneeName: string | null = null;
    if (!clearPlan) {
      const user = await tx.query<{ display_name: string }>(
        "SELECT display_name FROM users WHERE org_id = $1 AND id = $2 AND status = 'active'",
        [params.orgId, params.assigneeId]
      );
      if (!user.rows[0]) throw new Error("The selected signal owner is not an active user in this organization.");
      assigneeName = user.rows[0].display_name;
    }

    const now = new Date().toISOString();
    const triage = clearPlan ? null : {
      assigneeId: params.assigneeId!,
      assigneeName: assigneeName!,
      dueAt: new Date(params.dueAt!).toISOString(),
      updatedAt: now,
      updatedById: params.actorId,
    };
    const nextPayload = { ...(current.payload ?? {}) } as Record<string, unknown>;
    if (triage) nextPayload.abysTriage = triage;
    else delete nextPayload.abysTriage;

    await tx.query(
      "UPDATE signals SET payload = $3::jsonb WHERE org_id = $1 AND id = $2",
      [params.orgId, params.signalId, JSON.stringify(nextPayload)]
    );
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actorName,
      type: "signal_triage_plan_updated",
      summary: clearPlan ? "Signal owner and SLA deadline cleared" : "Signal owner and SLA deadline assigned",
      detail: JSON.stringify({
        signalId: params.signalId,
        previous: current.payload?.abysTriage ?? null,
        next: triage,
        actorId: params.actorId,
      }),
    });
    return { triage };
  });
}

export interface SignalSlaReminderSummary {
  startedAt: string;
  finishedAt: string;
  scope: "organization" | "all";
  scanned: number;
  sent: number;
}

export async function runDueSignalSlaReminders(params: {
  orgId?: string;
  now?: Date;
  limit?: number;
} = {}): Promise<SignalSlaReminderSummary> {
  await migrate();
  const startedAt = (params.now ?? new Date()).toISOString();
  const limit = Math.min(200, Math.max(1, Math.trunc(params.limit ?? 100)));
  const result = await getDb().transaction(async (tx) => {
    const due = await tx.query<{
      id: string;
      org_id: string;
      payload: Record<string, unknown>;
    }>(
      "SELECT id, org_id, payload FROM signals WHERE status IN ('open', 'snoozed', 'escalated') AND payload->'abysTriage'->>'dueAt' IS NOT NULL AND payload->'abysTriage'->>'remindedAt' IS NULL AND payload->'abysTriage'->>'dueAt' <= $1 AND ($2::text IS NULL OR org_id = $2) ORDER BY payload->'abysTriage'->>'dueAt', id LIMIT $3 FOR UPDATE SKIP LOCKED",
      [startedAt, params.orgId ?? null, limit]
    );
    let sent = 0;
    for (const row of due.rows) {
      const payload = { ...(row.payload ?? {}) } as Record<string, unknown>;
      const triage = payload.abysTriage as Record<string, unknown> | undefined;
      if (!triage || typeof triage.dueAt !== "string" || typeof triage.assigneeId !== "string" || typeof triage.assigneeName !== "string") continue;
      const dueAt = new Date(triage.dueAt);
      if (!Number.isFinite(dueAt.getTime()) || dueAt.toISOString() > startedAt) continue;

      const remindedAt = startedAt;
      payload.abysTriage = { ...triage, remindedAt };
      await tx.query("UPDATE signals SET payload = $3::jsonb WHERE org_id = $1 AND id = $2", [row.org_id, row.id, JSON.stringify(payload)]);
      const noteId = randomBytes(8).toString("hex");
      const note = "SLA deadline passed / SLA süresi doldu. Owner / Sorumlu: " + triage.assigneeName + ". Due / Son tarih: " + dueAt.toISOString() + ".";
      await tx.query(
        "INSERT INTO signal_notes (id,org_id,signal_id,author_id,author_name,note) VALUES ($1,$2,$3,$4,$5,$6)",
        [noteId, row.org_id, row.id, "system:scheduler", "ABYS SLA Scheduler", note]
      );
      await recordAuditEventInTransaction(tx, {
        orgId: row.org_id,
        actor: "system:scheduler",
        type: "signal_sla_reminder_emitted",
        summary: "Signal SLA reminder added to War Room",
        detail: JSON.stringify({ signalId: row.id, assigneeId: triage.assigneeId, dueAt: dueAt.toISOString(), remindedAt, noteId }),
      });
      sent++;
    }
    return { scanned: due.rows.length, sent };
  });
  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    scope: params.orgId ? "organization" : "all",
    scanned: result.scanned,
    sent: result.sent,
  };
}

export type SignalTriageStatus = "open" | "handled" | "snoozed" | "escalated";
const SIGNAL_TRIAGE_STATUSES: SignalTriageStatus[] = ["open", "handled", "snoozed", "escalated"];

export async function updateSignalStatus(params: {
  orgId: string; signalId: string; status: SignalTriageStatus; actorId: string; actorName: string;
}): Promise<boolean> {
  await migrate();
  if (!SIGNAL_TRIAGE_STATUSES.includes(params.status)) throw new Error("Invalid signal triage status.");
  return getDb().transaction(async (tx) => {
    const current = await tx.query<{ status: string }>(
      "SELECT status FROM signals WHERE org_id=$1 AND id=$2 FOR UPDATE",
      [params.orgId, params.signalId]
    );
    if (!current.rows[0]) return false;
    const previous = current.rows[0].status;
    if (previous === params.status) return true;
    await tx.query("UPDATE signals SET status=$3 WHERE org_id=$1 AND id=$2", [params.orgId, params.signalId, params.status]);
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId, actor: params.actorName, type: "signal_triage_updated",
      summary: `Signal triage: ${previous} → ${params.status}`,
      detail: JSON.stringify({ signalId: params.signalId, from: previous, to: params.status, actorId: params.actorId }),
    });
    return true;
  });
}

export interface SignalNoteRow {
  id: string; signal_id: string; author_id: string; author_name: string; note: string; created_at: string | Date;
}

export async function listSignalNotes(orgId: string, signalId: string): Promise<SignalNoteRow[]> {
  await migrate();
  const result = await getDb().query<SignalNoteRow>(
    "SELECT id,signal_id,author_id,author_name,note,created_at FROM signal_notes WHERE org_id=$1 AND signal_id=$2 ORDER BY created_at ASC,id ASC LIMIT 200",
    [orgId, signalId]
  );
  return result.rows;
}

export async function addSignalNote(params: {
  orgId: string; signalId: string; authorId: string; authorName: string; note: string;
}): Promise<string | null> {
  await migrate();
  const note = params.note.trim();
  if (!note || note.length > 2000) throw new Error("Note must be between 1 and 2000 characters.");
  return getDb().transaction(async (tx) => {
    const signal = await tx.query<{ id: string }>("SELECT id FROM signals WHERE org_id=$1 AND id=$2", [params.orgId, params.signalId]);
    if (!signal.rows[0]) return null;
    const id = randomBytes(8).toString("hex");
    await tx.query(
      "INSERT INTO signal_notes (id,org_id,signal_id,author_id,author_name,note) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, params.orgId, params.signalId, params.authorId, params.authorName, note]
    );
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId, actor: params.authorName, type: "signal_war_room_note_added",
      summary: "Signal war-room note added",
      detail: JSON.stringify({ signalId: params.signalId, noteId: id, authorId: params.authorId }),
    });
    return id;
  });
}
