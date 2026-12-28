import { getDb, migrate } from "@/lib/db/client";
import { hasPermission } from "@/lib/auth/permissions";
import { loadBusinessPulse } from "@/lib/db/repos/business-pulse";
import { findingSentence } from "@/lib/intelligence/business-pulse";
import { kpiTitleParts } from "@/lib/signal-title";
import { daysBetween, utcDay } from "@/lib/decision-review";
import { listDecisionReviews } from "@/lib/db/repos/decision-reviews";
import { getGovernancePolicy } from "@/lib/db/repos/governance-policy";
import {
  PRIORITY_METHOD,
  rankPriorities,
  scoreAction,
  scoreCase,
  scoreExecutionApproval,
  scoreFinding,
  scoreKpiApproval,
  scoreReview,
  scoreSignal,
  type PriorityItem,
  type PriorityKind,
} from "@/lib/priorities";
import { shownConfidenceSql } from "./decisions";

export interface PriorityQueue {
  method: typeof PRIORITY_METHOD;
  generatedAt: string;
  items: PriorityItem[];
  /** Kesilmeden önceki toplam ve tür başına sayılar. */
  total: number;
  counts: Partial<Record<PriorityKind, number>>;
  /** Puanlanmayan bilgi düzeyi açık sinyal sayısı; boş liste "hiç sinyal yok" sanılmasın. */
  infoSignals: number;
}

const d = (value: string | Date) => new Date(value);

/** Açık ama kritik/uyarı sayılmayan (ör. eşiği tanımsız KPI sapması) sinyaller. */
export async function countInfoSignals(orgId: string): Promise<number> {
  const r = await getDb().query<{ n: number }>(
    "SELECT count(*)::int AS n FROM signals WHERE org_id = $1 AND status = 'open' AND severity NOT IN ('critical', 'warning')",
    [orgId]
  );
  return Number(r.rows[0]?.n ?? 0);
}

/**
 * Oturum sahibinin kurumu için öncelik kuyruğu. Tüm sorgular org_id kapsamlıdır.
 * Onay kalemleri yalnızca ilgili izne sahip role eklenir; dört göz kuralı açıkken
 * kullanıcının kendi hazırladığı/yazdığı kalemler onay kuyruğuna girmez.
 */
export async function buildPriorityQueue(params: {
  orgId: string;
  userId: string;
  role: string;
  now?: Date;
}): Promise<PriorityQueue> {
  await migrate();
  const now = params.now ?? new Date();
  const db = getDb();
  const org = params.orgId;
  const canDecide = hasPermission(params.role, "record_decision");
  const canApproveKpi = hasPermission(params.role, "approve_kpi_definition");

  const [cases, signals, actions, reviews, policy] = await Promise.all([
    db.query<{ id: string; title: string; severity: string; confidence: number | null; created_at: string | Date; assignee_id: string | null; assignee_name: string | null; decide_by: string | Date | null }>(
      `SELECT id, title, severity, ${shownConfidenceSql("decision_cases")} AS confidence, created_at, assignee_id, assignee_name, decide_by FROM decision_cases
        WHERE org_id = $1 AND status = 'open' ORDER BY created_at ASC LIMIT 300`,
      [org]
    ),
    db.query<{ id: string; title: string; severity: string; created_at: string | Date; payload: Record<string, unknown> | null }>(
      `SELECT s.id, s.title, s.severity, s.created_at, s.payload FROM signals s
        WHERE s.org_id = $1 AND s.status = 'open' AND s.severity IN ('critical', 'warning')
          AND NOT EXISTS (SELECT 1 FROM decision_case_signals l WHERE l.org_id = s.org_id AND l.signal_id = s.id)
        ORDER BY s.created_at ASC LIMIT 300`,
      [org]
    ),
    db.query<{ id: string; title: string; owner: string; due_at: string | Date | null; created_at: string | Date; blocked_since: string | Date | null }>(
      `SELECT a.id, a.title, a.owner, a.due_at, a.created_at, b.raised_at AS blocked_since
         FROM actions a
         LEFT JOIN action_blockers b ON b.org_id = a.org_id AND b.action_id = a.id AND b.resolved_at IS NULL
        WHERE a.org_id = $1 AND a.status IN ('open', 'in_progress')
          AND ((a.due_at IS NOT NULL AND a.due_at < $2::timestamptz + interval '4 days') OR b.id IS NOT NULL)
        ORDER BY a.due_at ASC NULLS LAST LIMIT 300`,
      [org, now.toISOString()]
    ),
    listDecisionReviews(org, now),
    getGovernancePolicy(org),
  ]);

  const items: PriorityItem[] = [];
  for (const row of cases.rows) {
    const decideBy = row.decide_by ? utcDay(d(row.decide_by)) : null;
    const ownership = row.assignee_id && row.assignee_name
      ? { assigneeName: row.assignee_name, assignedToViewer: row.assignee_id === params.userId, decideBy, decideByDays: decideBy ? daysBetween(utcDay(now), decideBy) : null }
      : null;
    items.push(scoreCase({ id: row.id, title: row.title, severity: row.severity, confidence: row.confidence, createdAt: d(row.created_at), ownership }, now));
  }
  for (const row of signals.rows) {
    const item = scoreSignal({ id: row.id, title: row.title, severity: row.severity, createdAt: d(row.created_at), kpi: kpiTitleParts(row.payload) }, now);
    if (item) items.push(item);
  }
  for (const row of actions.rows) {
    const item = scoreAction(
      { id: row.id, title: row.title, owner: row.owner, dueAt: row.due_at ? d(row.due_at) : null, createdAt: d(row.created_at), blockedSince: row.blocked_since ? d(row.blocked_since) : null },
      now
    );
    if (item) items.push(item);
  }
  for (const review of reviews.reviews) {
    const item = scoreReview(review);
    if (item) items.push(item);
  }

  // Satış özeti okunamazsa kuyruğun geri kalanı yine gösterilir.
  const loaded = await loadBusinessPulse(org, now).catch(() => {
    console.warn("[priorities] Kâr özeti okunamadı; kuyruk bu kalemler olmadan gösteriliyor.");
    return null;
  });
  const pulse = loaded?.pulse;
  if (pulse) for (const f of pulse.headlines.slice(0, 3)) items.push(scoreFinding(f, findingSentence(f), pulse.month.revenue, pulse.asOf));
  const infoSignals = await countInfoSignals(org);

  if (canDecide) {
    const intents = await db.query<{ id: string; summary: string; title: string; created_at: string | Date; prepared_by_id: string }>(
      `SELECT i.id, i.summary, a.title, i.created_at, i.prepared_by_id
         FROM action_execution_intents i
         JOIN actions a ON a.id = i.action_id AND a.org_id = i.org_id
        WHERE i.org_id = $1 AND i.status = 'prepared'
        ORDER BY i.created_at ASC LIMIT 200`,
      [org]
    );
    for (const row of intents.rows) {
      if (policy.fourEyesExecution && row.prepared_by_id === params.userId) continue;
      items.push(scoreExecutionApproval({ id: row.id, title: `${row.title} — ${row.summary}`, createdAt: d(row.created_at) }, now));
    }
  }

  if (canApproveKpi) {
    const definitions = await db.query<{ id: string; name: string; actor_id: string | null; revised_at: string | Date | null; created_at: string | Date }>(
      `SELECT k.id, k.name, latest.actor_id, latest.created_at AS revised_at, k.created_at
         FROM kpi_definitions k
         LEFT JOIN LATERAL (
           SELECT r.actor_id, r.created_at FROM kpi_definition_revisions r
            WHERE r.org_id = k.org_id AND r.definition_id = k.id
            ORDER BY r.revision DESC LIMIT 1
         ) latest ON true
        WHERE k.org_id = $1 AND k.governance_state = 'validated'
        ORDER BY k.name LIMIT 200`,
      [org]
    );
    for (const row of definitions.rows) {
      if (policy.fourEyesKpiApproval && row.actor_id === params.userId) continue;
      items.push(scoreKpiApproval({ id: row.id, title: row.name, waitingSince: d(row.revised_at ?? row.created_at) }, now));
    }
  }

  const counts: Partial<Record<PriorityKind, number>> = {};
  for (const item of items) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  return { method: PRIORITY_METHOD, generatedAt: now.toISOString(), items: rankPriorities(items), total: items.length, counts, infoSignals };
}
