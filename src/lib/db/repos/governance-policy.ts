import type { Transaction } from "@electric-sql/pglite";
import { getDb, migrate } from "@/lib/db/client";
import { recordAuditEventInTransaction } from "@/lib/db/repos/audit";

/**
 * Kurum onay yönetişimi politikası (dört göz).
 *
 * - `fourEyesExecution`: yürütme hazırlığını hazırlayan kişi aynı hazırlığı onaylayamaz.
 * - `fourEyesKpiApproval`: KPI tanımının onaylanacak revizyonunu yazan kişi onu onaylayamaz.
 *
 * Varsayılan kapalıdır (mevcut tek kişi onayı); açmak/kapatmak kurum yöneticisinin
 * açık seçimidir ve her değişiklik önceki/sonraki değerle denetim kaydına yazılır.
 * Kural sunucuda, onay transaction'ı içinde uygulanır; arayüz yalnızca bilgilendirir.
 */
export interface GovernancePolicy {
  fourEyesExecution: boolean;
  fourEyesKpiApproval: boolean;
  updatedByName: string | null;
  updatedAt: string | null;
}

export const DEFAULT_GOVERNANCE_POLICY: GovernancePolicy = {
  fourEyesExecution: false,
  fourEyesKpiApproval: false,
  updatedByName: null,
  updatedAt: null,
};

interface PolicyRow {
  four_eyes_execution: boolean;
  four_eyes_kpi_approval: boolean;
  updated_by_name: string | null;
  updated_at: string | Date | null;
}

function mapPolicy(row: PolicyRow | undefined): GovernancePolicy {
  if (!row) return { ...DEFAULT_GOVERNANCE_POLICY };
  return {
    fourEyesExecution: row.four_eyes_execution === true,
    fourEyesKpiApproval: row.four_eyes_kpi_approval === true,
    updatedByName: row.updated_by_name,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

const SELECT_POLICY =
  "SELECT four_eyes_execution, four_eyes_kpi_approval, updated_by_name, updated_at FROM governance_policies WHERE org_id = $1";

export async function getGovernancePolicy(orgId: string): Promise<GovernancePolicy> {
  await migrate();
  const result = await getDb().query<PolicyRow>(SELECT_POLICY, [orgId]);
  return mapPolicy(result.rows[0]);
}

/** Onay transaction'ı içinde okunur (aynı anlık görüntü; politika değişikliği yarışına karşı). */
export async function getGovernancePolicyInTransaction(tx: Transaction, orgId: string): Promise<GovernancePolicy> {
  const result = await tx.query<PolicyRow>(SELECT_POLICY, [orgId]);
  return mapPolicy(result.rows[0]);
}

export async function saveGovernancePolicy(params: {
  orgId: string;
  actorId: string;
  actorName: string;
  fourEyesExecution: boolean;
  fourEyesKpiApproval: boolean;
}): Promise<{ policy: GovernancePolicy; changed: boolean }> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const before = mapPolicy(
      (await tx.query<PolicyRow>(`${SELECT_POLICY} FOR UPDATE`, [params.orgId])).rows[0]
    );
    const changed =
      before.fourEyesExecution !== params.fourEyesExecution ||
      before.fourEyesKpiApproval !== params.fourEyesKpiApproval;
    if (!changed) return { policy: before, changed: false };

    const saved = await tx.query<PolicyRow>(
      `INSERT INTO governance_policies (org_id, four_eyes_execution, four_eyes_kpi_approval, updated_by_id, updated_by_name, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (org_id) DO UPDATE
         SET four_eyes_execution = EXCLUDED.four_eyes_execution,
             four_eyes_kpi_approval = EXCLUDED.four_eyes_kpi_approval,
             updated_by_id = EXCLUDED.updated_by_id,
             updated_by_name = EXCLUDED.updated_by_name,
             updated_at = now()
       RETURNING four_eyes_execution, four_eyes_kpi_approval, updated_by_name, updated_at`,
      [params.orgId, params.fourEyesExecution, params.fourEyesKpiApproval, params.actorId, params.actorName]
    );
    const after = mapPolicy(saved.rows[0]);
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actorName,
      type: "governance_policy_updated",
      summary: `Onay yönetişimi güncellendi: yürütme dört göz ${after.fourEyesExecution ? "açık" : "kapalı"}, KPI onayı dört göz ${after.fourEyesKpiApproval ? "açık" : "kapalı"}`,
      detail: JSON.stringify({
        actorId: params.actorId,
        before: { fourEyesExecution: before.fourEyesExecution, fourEyesKpiApproval: before.fourEyesKpiApproval },
        after: { fourEyesExecution: after.fourEyesExecution, fourEyesKpiApproval: after.fourEyesKpiApproval },
      }),
    });
    return { policy: after, changed: true };
  });
}
