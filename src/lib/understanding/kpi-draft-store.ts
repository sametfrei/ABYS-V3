import { createHash } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { getDb, migrate } from "@/lib/db/client";
import { recordAuditEventInTransaction } from "@/lib/db/repos/audit";
import { hasKpiCalculator } from "@/lib/industry/kpi-calculators";
import type { IndustryPack } from "@/lib/industry/types";
import {
  isPendingDraftState,
  KPI_DRAFT_DEFINITION_SOURCE,
  KPI_DRAFTS_AUDIT_TYPE,
  kpiDraftSourceRef,
  parseKpiDraftAuditDetail,
  PENDING_DRAFT_STATES,
  type KpiDraftAuditDetail,
  type KpiDraftProvenance,
  type KpiDraftSpec,
} from "./kpi-drafts";

/**
 * KPI taslaklarının kalıcı katmanı. Kurallar:
 * - Org kapsamlı: her sorgu org_id ile sınırlıdır.
 * - İdempotent: aynı org içinde aynı ad (veya aynı kararlı kimlik) varsa
 *   hiçbir şey yazılmaz; ikinci onay/aktivasyon çoğaltma üretmez.
 * - Ezmez: elle yazılmış, düzenlenmiş, doğrulanmış veya onaylı tanım korunur.
 * - Onaylamaz: taslak yönetişim varsayılanı (`calculable`) ile doğar ve
 *   kpi-registry doğrulama + `approve_kpi_definition` onayını bekler.
 * - Denetlenir: yeni taslak oluştuğunda aynı transaction'da denetim olayı
 *   yazılır; köken (profil/paket sürümü) bu olayın detayında saklanır.
 */

export interface PersistedKpiDraft {
  id: string;
  name: string;
  sourceRef: string;
  created: boolean;
  conceptId: string;
}

export interface KpiDraftPersistResult {
  createdCount: number;
  preservedCount: number;
  definitions: PersistedKpiDraft[];
  auditEventId: string | null;
}

function stableDraftId(orgId: string, pack: IndustryPack, kpiId: string): string {
  // business-context'in önceki aktivasyon kimliğiyle aynı tohum: geriye uyum.
  return createHash("sha256")
    .update(["industry-kpi", orgId, pack.id, String(pack.version), kpiId].join("\u001f"))
    .digest("hex")
    .slice(0, 32);
}

export async function persistKpiDraftsInTransaction(
  tx: Transaction,
  params: {
    orgId: string;
    pack: IndustryPack;
    specs: KpiDraftSpec[];
    provenance: KpiDraftProvenance;
    actor: string;
  }
): Promise<KpiDraftPersistResult> {
  const { orgId, pack, specs, provenance } = params;
  const sourceRef = kpiDraftSourceRef(pack);
  await tx.query(
    "SELECT set_config('abys.actor_id',$1,true), set_config('abys.actor_name',$2,true)",
    [`kpi-drafts:${provenance.source}`, params.actor]
  );

  const definitions: PersistedKpiDraft[] = [];
  const created: KpiDraftAuditDetail["drafts"] = [];
  const preservedLabels: string[] = [];

  for (const spec of specs) {
    if (!hasKpiCalculator(spec.functionName)) {
      throw new Error(`Paket KPI '${spec.kpiId}' için hesaplayıcı yok (${spec.functionName}).`);
    }
    const id = stableDraftId(orgId, pack, spec.kpiId);
    // Ad (org_id, name) veya kimlik çakışmasında hiçbir şey yazılmaz: mevcut
    // tanım (elle, düzenlenmiş, onaylı) asla ezilmez.
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO kpi_definitions
         (id, org_id, name, description, unit, formula_text, owner, department,
          warn_threshold, critical_threshold, update_frequency, source, source_ref, governance_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'on-demand', $11, $12, 'discovered')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        id,
        orgId,
        spec.label,
        `${pack.label} sektör paketi v${pack.version}; ${spec.formula}`,
        spec.unit,
        spec.formula,
        "Sektör zekâ paketi",
        spec.category,
        spec.suggestedThresholds?.warn ?? null,
        spec.suggestedThresholds?.critical ?? null,
        KPI_DRAFT_DEFINITION_SOURCE,
        sourceRef,
      ]
    );
    if (inserted.rows[0]) {
      definitions.push({ id: inserted.rows[0].id, name: spec.label, sourceRef, created: true, conceptId: spec.conceptId });
      created.push({
        definitionId: inserted.rows[0].id,
        conceptId: spec.conceptId,
        label: spec.label,
        direction: spec.direction,
        suggestedThresholds: spec.suggestedThresholds,
      });
      continue;
    }
    preservedLabels.push(spec.label);
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM kpi_definitions WHERE org_id = $1 AND name = $2",
      [orgId, spec.label]
    );
    if (existing.rows[0]) {
      definitions.push({ id: existing.rows[0].id, name: spec.label, sourceRef, created: false, conceptId: spec.conceptId });
    }
  }

  let auditEventId: string | null = null;
  if (created.length > 0) {
    const detail: KpiDraftAuditDetail = { provenance, drafts: created, preservedLabels };
    auditEventId = await recordAuditEventInTransaction(tx, {
      orgId,
      actor: params.actor,
      type: KPI_DRAFTS_AUDIT_TYPE,
      summary:
        `${created.length} KPI taslağı oluşturuldu (${sourceRef}` +
        `${provenance.profileVersion !== null ? `, profil v${provenance.profileVersion}` : ""}); insan onayı bekliyor`,
      detail: JSON.stringify(detail),
    });
  }

  return {
    createdCount: created.length,
    preservedCount: preservedLabels.length,
    definitions,
    auditEventId,
  };
}

export interface PendingKpiDraft {
  id: string;
  name: string;
  unit: string | null;
  sourceRef: string | null;
  governanceState: string;
  warnThreshold: number | null;
  criticalThreshold: number | null;
  conceptId: string | null;
  direction: KpiDraftSpec["direction"];
  /** Denetim izinden okunur; taslak bu özellikten önce oluşturulduysa null. */
  provenance: KpiDraftProvenance | null;
}

function toNumberOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/**
 * Onay bekleyen paket kaynaklı KPI taslaklarını köken bilgisiyle listeler.
 * Doğrulanmış/onaylı veya elle sahiplenilmiş (source=manual) tanımlar dahil
 * edilmez.
 */
export async function listPendingKpiDrafts(orgId: string): Promise<PendingKpiDraft[]> {
  await migrate();
  const db = getDb();
  const [definitions, audits] = await Promise.all([
    db.query<{
      id: string;
      name: string;
      unit: string | null;
      source_ref: string | null;
      governance_state: string;
      warn_threshold: string | number | null;
      critical_threshold: string | number | null;
    }>(
      `SELECT id, name, unit, source_ref, governance_state, warn_threshold, critical_threshold
         FROM kpi_definitions
        WHERE org_id = $1 AND source = $2
          AND governance_state IN (${PENDING_DRAFT_STATES.map((state) => `'${state}'`).join(",")})
        ORDER BY name`,
      [orgId, KPI_DRAFT_DEFINITION_SOURCE]
    ),
    db.query<{ detail: string | null }>(
      `SELECT detail FROM audit_events
        WHERE org_id = $1 AND type = $2
        ORDER BY created_at ASC, id ASC`,
      [orgId, KPI_DRAFTS_AUDIT_TYPE]
    ),
  ]);

  const byDefinition = new Map<
    string,
    { provenance: KpiDraftProvenance; draft: KpiDraftAuditDetail["drafts"][number] }
  >();
  for (const row of audits.rows) {
    const detail = parseKpiDraftAuditDetail(row.detail);
    if (!detail) continue;
    for (const draft of detail.drafts) {
      // İlk (oluşturan) olay kökendir; sonraki olaylar aynı kimliği ezmez.
      if (!byDefinition.has(draft.definitionId)) {
        byDefinition.set(draft.definitionId, { provenance: detail.provenance, draft });
      }
    }
  }

  return definitions.rows
    .filter((row) => isPendingDraftState(row.governance_state))
    .map((row) => {
      const trace = byDefinition.get(row.id);
      return {
        id: row.id,
        name: row.name,
        unit: row.unit,
        sourceRef: row.source_ref,
        governanceState: row.governance_state,
        warnThreshold: toNumberOrNull(row.warn_threshold),
        criticalThreshold: toNumberOrNull(row.critical_threshold),
        conceptId: trace?.draft.conceptId ?? null,
        direction: trace?.draft.direction ?? null,
        provenance: trace?.provenance ?? null,
      };
    });
}
