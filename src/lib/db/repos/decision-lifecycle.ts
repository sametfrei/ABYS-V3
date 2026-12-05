import { randomBytes } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { getDb, migrate } from "../client";
import type { ExpectedEconomicImpact } from "@/lib/decision-economics";
import { hasPermission } from "@/lib/auth/permissions";
import { createActionInTransaction } from "./actions";
import { recordDecisionInTransaction } from "./decisions";
import { recordAuditEventInTransaction } from "./audit";
import { measurementScopeBlocked, resolveMeasurementScope, scopeSqlCondition } from "./kpi-series-scope";
import {
  kpiLabelForCasePayload,
  type MeasurementSeriesScope,
  measurementPlanFor,
  measurementPlanFromPayload,
  type MeasurementBaseline,
  type MeasurementKpiDefinition,
  type MeasurementPlan,
} from "@/lib/measurement-plan";

const NUMERIC_VALUE_REGEX = "^[+-]?[0-9]+(\\.[0-9]+)?$";

type Queryable = Pick<Transaction, "query">;

function numOrNull(value: string | number | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Onay anındaki baz gözlemi ve KPI tanımını okuyup ölçüm planını kurar.
 * Baz, kurumun aynı etiketli en son sayısal gözlemidir (≤ approvedAt) —
 * doğrulanmış sonuç ölçümüyle (kpi-outcomes) aynı seçim kuralı.
 */
async function buildMeasurementPlanInTransaction(
  db: Queryable,
  orgId: string,
  casePayload: unknown,
  approvedAt: Date
): Promise<MeasurementPlan> {
  const kpi = kpiLabelForCasePayload(casePayload);
  let baseline: MeasurementBaseline | null = null;
  let definition: MeasurementKpiDefinition | null = null;
  let seriesScope: MeasurementSeriesScope | null = null;
  if (kpi) {
    const def = await db.query<{
      id: string;
      warn_threshold: string | number | null;
      critical_threshold: string | number | null;
      target: string | number | null;
    }>(
      `SELECT id, warn_threshold, critical_threshold, target
         FROM kpi_definitions WHERE org_id = $1 AND name = $2 LIMIT 1`,
      [orgId, kpi.label]
    );
    const defRow = def.rows[0];
    if (defRow) {
      definition = {
        id: defRow.id,
        warn: numOrNull(defRow.warn_threshold),
        critical: numOrNull(defRow.critical_threshold),
        target: numOrNull(defRow.target),
      };
    }
    // Kaynak kapsamı: sinyalden doğan vakada sinyalin veri kümesi; değilse
    // etiketin kapsam durumu. Birden fazla kaynak varsa baz sessizce seçilmez.
    seriesScope = await resolveMeasurementScope(db, orgId, kpi.label, casePayload);
    const condition = seriesScope.scope ? scopeSqlCondition(seriesScope.scope, 5) : null;
    const obs = measurementScopeBlocked(seriesScope)
      ? { rows: [] as Array<{ id: string; value: string; created_at: string | Date; dataset_id: string }> }
      : await db.query<{
          id: string;
          value: string;
          created_at: string | Date;
          dataset_id: string;
        }>(
          `SELECT v.id, v.value, v.created_at, v.dataset_id
             FROM kpi_values v
             JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
            WHERE v.org_id = $1 AND v.label = $2 AND v.value ~ $3 AND v.created_at <= $4
              ${condition ? `AND ${condition.sql}` : ""}
            ORDER BY v.created_at DESC, v.id DESC
            LIMIT 1`,
          [orgId, kpi.label, NUMERIC_VALUE_REGEX, approvedAt.toISOString(), ...(condition?.params ?? [])]
        );
    const obsRow = obs.rows[0];
    const value = obsRow ? Number(obsRow.value) : Number.NaN;
    if (obsRow && Number.isFinite(value)) {
      baseline = {
        value,
        observedAt: new Date(obsRow.created_at).toISOString(),
        datasetId: obsRow.dataset_id,
        observationId: obsRow.id,
      };
    }
  }
  return measurementPlanFor({ casePayload, approvedAt, baseline, definition, seriesScope });
}

/**
 * İnsan kararı, köken aksiyon ve iki denetim kaydını tek transaction'da yazar.
 * Aksiyon oluşturma veya audit başarısız olursa karar da geri alınır; böylece
 * "karar verildi ama yürütme sahipsiz kaldı" durumu oluşmaz.
 */

/**
 * Karar alabilen vaka durumları. `decided` korunur: reddedilmiş bir vakaya sonradan
 * kabul verilebilir (mükerrer kabul ayrıca `already_decided` ile engellenir).
 */
export const DECIDABLE_CASE_STATUSES: ReadonlySet<string> = new Set(["open", "decided"]);

export class DecisionLifecycleError extends Error {
  readonly code = "DECISION_LIFECYCLE_REJECTED";

  constructor(
    message: string,
    public readonly reason:
      | "not_found"
      | "already_decided"
      | "unauthorized_approver"
      | "case_not_decidable"
  ) {
    super(message);
    this.name = "DecisionLifecycleError";
  }
}

type AuditWriter = (
  tx: Transaction,
  params: {
    orgId: string;
    actor: string;
    type: string;
    summary: string;
    detail?: string | null;
  }
) => Promise<string>;

export async function recordHumanDecision(params: {
  orgId: string;
  caseId: string;
  choice: "accepted" | "rejected" | "modified";
  reason?: string;
  chosenAction?: string;
  expectedImpact?: ExpectedEconomicImpact | null;
  actorId: string;
  actorName: string;
  /** Onay anındaki oturum rolü; yoksa users tablosundan okunur. */
  actorRole?: string;
  auditWriter?: AuditWriter;
}): Promise<{ recordId: string; actionId: string | null }> {
  await migrate();
  const writeAudit = params.auditWriter ?? recordAuditEventInTransaction;
  return getDb().transaction(async (tx) => {
    // Vaka satırı transaction sonuna kadar kilitlenir: aynı vakaya eşzamanlı ikinci
    // karar isteği burada bekler ve ilk işlem commit edildikten sonra güncel durumu
    // ve mevcut karar kaydını görür (PostgreSQL READ COMMITTED; PGlite zaten seri).
    const ownedCase = await tx.query<{ sector_id: string; payload: unknown; status: string }>(
      "SELECT sector_id, payload, status FROM decision_cases WHERE id = $1 AND org_id = $2 FOR UPDATE",
      [params.caseId, params.orgId]
    );
    const caseRow = ownedCase.rows[0];
    if (!caseRow) {
      throw new DecisionLifecycleError("Vaka bulunamadı.", "not_found");
    }
    // Yalnızca karar verilebilir durumdaki vakalar karar alır; arşivlenmiş (ör. P0.8
    // test kalıntısı) veya bilinmeyen durumdaki vaka için karar/aksiyon yazılmaz.
    if (!DECIDABLE_CASE_STATUSES.has(caseRow.status)) {
      throw new DecisionLifecycleError(
        `Bu vaka karar almaya uygun değil (durum: ${caseRow.status}).`,
        "case_not_decidable"
      );
    }

    // Aynı vaka için ikinci bir İNSAN kabul/değişiklik kaydı yeni bir aksiyon
    // ve denetim kaydı üretirdi; mükerrer onay 409 ile reddedilir. Demo
    // tohumunun "sistem" aktörlü kaydı öneri tabanıdır, insan onayını engellemez
    // (bkz. src/lib/demo/tais/decisions.ts).
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM decision_records WHERE org_id = $1 AND case_id = $2 AND choice IN ('accepted', 'modified') AND LOWER(decided_by) <> 'sistem' LIMIT 1",
      [params.orgId, params.caseId]
    );
    if (existing.rows[0]) {
      throw new DecisionLifecycleError(
        "Bu vaka için karar zaten kaydedilmiş.",
        "already_decided"
      );
    }

    let role = params.actorRole?.trim() || null;
    if (!role) {
      const user = await tx.query<{ role: string }>(
        "SELECT role FROM users WHERE id = $1 AND org_id = $2",
        [params.actorId, params.orgId]
      );
      role = user.rows[0]?.role ?? null;
    }
    if (role && !hasPermission(role, "record_decision")) {
      throw new DecisionLifecycleError(
        "Bu rol karar kaydetmeye yetkili değil.",
        "unauthorized_approver"
      );
    }

    const approvedAt = new Date();
    const accepted = params.choice === "accepted" || params.choice === "modified";
    // Ölçüm planı onay anında sabitlenir (KPI, baz gözlem, yön, ölçüm tarihi);
    // aynı transaction'da okunur, karar kaydının JSONB payload'ına yazılır.
    const measurementPlan = accepted
      ? await buildMeasurementPlanInTransaction(tx, params.orgId, caseRow.payload, approvedAt)
      : null;

    // Audit, karar satırından önce yazılır ki onay kaydı kendi audit
    // referansını taşıyabilsin. İkisi aynı transaction'dadır.
    const recordId = randomBytes(8).toString("hex");
    const approvalPermission = role ? "record_decision" : null;
    const auditId = await writeAudit(tx, {
      orgId: params.orgId,
      actor: params.actorName,
      type: "decision_made",
      summary: `Karar verildi: ${params.choice}`,
      detail: JSON.stringify({
        caseId: params.caseId,
        decisionId: recordId,
        actorId: params.actorId,
        role,
        permission: approvalPermission,
        source: "human",
      }),
    });
    await recordDecisionInTransaction(tx, {
      id: recordId,
      orgId: params.orgId,
      caseId: params.caseId,
      sectorId: caseRow.sector_id,
      choice: params.choice,
      decidedBy: params.actorName,
      payload: {
        reason: params.reason ?? "",
        chosenAction: params.chosenAction ?? "",
        ...(measurementPlan ? { measurementPlan } : {}),
      },
      expectedImpact: params.expectedImpact ?? null,
      decidedById: params.actorId,
      decidedRole: role,
      approvalPermission,
      approvalSource: "human",
      approvedAt: approvedAt.toISOString(),
      approvalAuditId: auditId,
    });

    let actionId: string | null = null;
    if (accepted && measurementPlan) {
      const title = params.chosenAction?.trim() || "Onaylanan kararın uygulanması";
      // Vakanın önerdiği hedef süre (çözüm aracı) aksiyonun vadesi olur;
      // yoksa varsayılan vade (DEFAULT_ACTION_DUE_DAYS) atanır. Vade, ölçüm
      // planının measureAfter tarihiyle aynıdır.
      const dueAt = measurementPlan.actionDueAt;
      actionId = await createActionInTransaction(tx, {
        orgId: params.orgId,
        decisionId: recordId,
        caseId: params.caseId,
        title,
        dueAt,
        owner: params.actorName,
        actorId: params.actorId,
        actorName: params.actorName,
      });
      await writeAudit(tx, {
        orgId: params.orgId,
        actor: params.actorName,
        type: "action_created",
        summary: `Aksiyon oluşturuldu: ${title}`,
        detail: JSON.stringify({ actionId, decisionId: recordId, actorId: params.actorId }),
      });
    }
    return { recordId, actionId };
  });
}

export interface DueMeasurementPlan {
  decisionId: string;
  caseId: string;
  sectorId: string;
  choice: "accepted" | "modified";
  actionId: string | null;
  actionStatus: string | null;
  plan: MeasurementPlan;
}

/**
 * Ölçüm zamanı gelmiş planlar (post-ingest işi için). Yalnızca verilen
 * kurumun kabul/değiştirilerek onaylanmış, `planned` durumdaki, measureAfter
 * tarihi `now` veya öncesinde olan ve henüz doğrulanmış KPI ölçümü
 * (decision_kpi_measurements) yazılmamış kararları döndürür. measureAfter
 * sırasıyla, en fazla `limit` kayıt.
 */
export async function getDueMeasurementPlans(
  orgId: string,
  now: Date = new Date(),
  limit = 200
): Promise<DueMeasurementPlan[]> {
  await migrate();
  const boundedLimit = Math.min(1000, Math.max(1, Math.round(limit)));
  const r = await getDb().query<{
    id: string;
    case_id: string;
    sector_id: string;
    choice: string;
    payload: unknown;
    action_id: string | null;
    action_status: string | null;
  }>(
    `SELECT r.id, r.case_id, r.sector_id, r.choice, r.payload,
            a.id AS action_id, a.status AS action_status
       FROM decision_records r
       LEFT JOIN LATERAL (
         SELECT id, status FROM actions
          WHERE actions.org_id = r.org_id AND actions.decision_id = r.id
          ORDER BY created_at ASC, id ASC LIMIT 1
       ) a ON true
      WHERE r.org_id = $1
        AND r.choice IN ('accepted', 'modified')
        AND r.payload->'measurementPlan'->>'status' = 'planned'
        AND (r.payload->'measurementPlan'->>'measureAfter')::timestamptz <= $2
        AND NOT EXISTS (
          SELECT 1 FROM decision_kpi_measurements m
           WHERE m.org_id = r.org_id AND m.decision_id = r.id
        )
      ORDER BY (r.payload->'measurementPlan'->>'measureAfter')::timestamptz ASC, r.id ASC
      LIMIT $3`,
    [orgId, now.toISOString(), boundedLimit]
  );
  const out: DueMeasurementPlan[] = [];
  for (const row of r.rows) {
    const plan = measurementPlanFromPayload(row.payload);
    if (!plan || plan.status !== "planned") continue;
    out.push({
      decisionId: row.id,
      caseId: row.case_id,
      sectorId: row.sector_id,
      choice: row.choice === "modified" ? "modified" : "accepted",
      actionId: row.action_id,
      actionStatus: row.action_status,
      plan,
    });
  }
  return out;
}
