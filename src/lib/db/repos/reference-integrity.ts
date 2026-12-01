import type { Transaction } from "@electric-sql/pglite";
import { CANONICAL_CONTRACTS } from "@/lib/connectors/contracts";
import type { CanonicalEntity, CanonicalRecord } from "@/lib/connectors/types";
import { quarantineIssue } from "./data-quality";

/**
 * Kanonik referans bütünlüğü (ör. invoice.customerId → customer,
 * payment.invoiceId → invoice). Referans, kurumun HERHANGİ bir konnektöründe
 * aynı dış kimlikle kayıtlı varlığa işaret etmelidir.
 *
 * - Sarkan referans veri kalitesi kaydı (DANGLING_REFERENCE) olarak açılır;
 *   kayıt KARANTİNAYA ALINMAZ: başvurulan varlık sonradan başka bir
 *   konnektörden gelebilir (ör. önce faturalar, sonra müşteri listesi).
 * - Her senkronda, başvurulan varlığı artık mevcut olan açık kayıtlar sistem
 *   tarafından otomatik kapatılır ("resolved", çözen: system:reference-check).
 * - Aynı (varlık, kayıt, alan) için ikinci açık kayıt açılmaz.
 * - Yalnızca oturumdaki kurum (org_id) taranır.
 */

export const DANGLING_REFERENCE = "DANGLING_REFERENCE";
const MAX_FLAGS_PER_SYNC = 500;
const MAX_RESOLVE_PER_SYNC = 2000;

interface RefPayload {
  code: typeof DANGLING_REFERENCE;
  field: string;
  referenceEntity: CanonicalEntity;
  value: string;
}

function referenceFields(entity: CanonicalEntity): { field: string; target: CanonicalEntity }[] {
  return Object.entries(CANONICAL_CONTRACTS[entity]?.fields ?? {})
    .filter(([, spec]) => spec.type === "reference" && spec.referenceEntity)
    .map(([field, spec]) => ({ field, target: spec.referenceEntity as CanonicalEntity }));
}

async function existingIds(tx: Transaction, orgId: string, entity: CanonicalEntity, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const r = await tx.query<{ external_id: string }>(
    `SELECT DISTINCT external_id FROM connector_records
      WHERE org_id = $1 AND entity = $2 AND external_id = ANY($3)`,
    [orgId, entity, ids]
  );
  return new Set(r.rows.map((row) => row.external_id));
}

export async function checkReferenceIntegrity(
  tx: Transaction,
  params: { orgId: string; configId: string; runId: string; records: CanonicalRecord[] }
): Promise<{ flagged: number; autoResolved: number; truncated: boolean }> {
  // 1) Önceki sarkan referanslardan artık çözülenleri kapat.
  const open = await tx.query<{ id: string; payload: RefPayload | null }>(
    `SELECT id, payload FROM data_quality_issues
      WHERE org_id = $1 AND status = 'pending' AND code = $2
      ORDER BY created_at LIMIT $3`,
    [params.orgId, DANGLING_REFERENCE, MAX_RESOLVE_PER_SYNC]
  );
  const byTarget = new Map<CanonicalEntity, { id: string; value: string }[]>();
  for (const row of open.rows) {
    const p = row.payload;
    if (!p?.referenceEntity || !p.value) continue;
    byTarget.set(p.referenceEntity, [...(byTarget.get(p.referenceEntity) ?? []), { id: row.id, value: p.value }]);
  }
  let autoResolved = 0;
  for (const [target, items] of byTarget) {
    const present = await existingIds(tx, params.orgId, target, [...new Set(items.map((i) => i.value))]);
    const ids = items.filter((i) => present.has(i.value)).map((i) => i.id);
    if (ids.length === 0) continue;
    const res = await tx.query(
      `UPDATE data_quality_issues SET status = 'resolved', resolved_at = now(), resolved_by = 'system:reference-check'
        WHERE org_id = $1 AND status = 'pending' AND id = ANY($2)`,
      [params.orgId, ids]
    );
    autoResolved += res.affectedRows ?? 0;
  }

  // 2) Bu senkronda yazılan kayıtların referanslarını denetle.
  const wanted = new Map<CanonicalEntity, Set<string>>();
  const refs: { record: CanonicalRecord; field: string; target: CanonicalEntity; value: string }[] = [];
  for (const record of params.records) {
    for (const { field, target } of referenceFields(record.entity)) {
      const raw = record.fields[field];
      const value = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
      if (!value) continue;
      refs.push({ record, field, target, value });
      wanted.set(target, (wanted.get(target) ?? new Set()).add(value));
    }
  }
  const present = new Map<CanonicalEntity, Set<string>>();
  for (const [target, values] of wanted) present.set(target, await existingIds(tx, params.orgId, target, [...values]));

  const dangling = refs.filter((r) => !present.get(r.target)?.has(r.value));
  let flagged = 0;
  for (const d of dangling.slice(0, MAX_FLAGS_PER_SYNC)) {
    const dup = await tx.query(
      `SELECT 1 FROM data_quality_issues
        WHERE org_id = $1 AND status = 'pending' AND code = $2 AND entity = $3 AND source_ref = $4
          AND payload->>'field' = $5
        LIMIT 1`,
      [params.orgId, DANGLING_REFERENCE, d.record.entity, d.record.externalId, d.field]
    );
    if (dup.rows.length > 0) continue;
    const payload: RefPayload = { code: DANGLING_REFERENCE, field: d.field, referenceEntity: d.target, value: d.value };
    await quarantineIssue({
      orgId: params.orgId,
      source: `connector:${params.configId}`,
      entity: d.record.entity,
      sourceRef: d.record.externalId,
      code: DANGLING_REFERENCE,
      connectorRunId: params.runId,
      reason: `'${d.field}' alanı '${d.value}' kimlikli ${d.target} kaydına işaret ediyor ancak bu kurumun hiçbir konnektöründe böyle bir ${d.target} yok. Kayıt yazıldı; ilgili ${d.target} senkronlandığında bu uyarı otomatik kapanır.`,
      payload,
      tx,
    });
    flagged++;
  }
  return { flagged, autoResolved, truncated: dangling.length > MAX_FLAGS_PER_SYNC };
}
