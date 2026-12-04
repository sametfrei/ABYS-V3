import { randomBytes } from "node:crypto";
import { getDb, migrate } from "../client";

/**
 * KPI seri birleştirme sözleşmesi.
 *
 * Aynı kurumda iki farklı konnektör aynı KPI etiketini üretebilir (ör. iki
 * fabrikanın ERP'si). Bu kaynaklar varsayılan olarak **ayrı seridir**. Tek bir
 * tahmin serisinde birleştirilmeleri yalnızca bu sözleşmeyle ve açıkça tanımlı
 * bir yöntemle mümkündür:
 *
 * - `pooled_measures`: kaynakların aynı dönemdeki **tam** toplulaştırma
 *   gözlemlerinin ham pay/payda toplamları birleştirilip KPI yeniden
 *   hesaplanır (Σpay/Σpayda). Dönemde kaynaklardan biri eksik, kısmi veya
 *   farklı sözleşme/birim/para birimindeyse o dönem için değer üretilmez.
 * - `union`: kaynakların gözlemleri zaman sırasıyla tek seride listelenir.
 *   Yalnızca her gözlemin bağımsız bir ölçüm olduğu kayıt düzeyi seriler
 *   içindir; aynı döneme iki kaynaktan gelen toplulaştırılmış değerler bu
 *   yöntemde birleştirilmez (o dönem dışlanır).
 */

export type KpiSeriesMergeMethod = "pooled_measures" | "union";

export const KPI_SERIES_MERGE_METHODS: readonly KpiSeriesMergeMethod[] = ["pooled_measures", "union"];

export interface KpiSeriesMergeContract {
  id: string;
  orgId: string;
  label: string;
  method: KpiSeriesMergeMethod;
  configIds: string[];
  rationale: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export class KpiSeriesMergeError extends Error {
  constructor(
    public readonly code: "TOO_FEW_SOURCES" | "UNKNOWN_CONFIG" | "INVALID_METHOD" | "INVALID_LABEL",
    message: string
  ) {
    super(message);
  }
}

interface Row {
  id: string;
  org_id: string;
  label: string;
  method: KpiSeriesMergeMethod;
  config_ids: string[] | string;
  rationale: string;
  created_by: string;
  created_at: string | Date;
  updated_at: string | Date;
}

const iso = (value: string | Date) => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());

function toContract(row: Row): KpiSeriesMergeContract {
  const configIds = typeof row.config_ids === "string" ? (JSON.parse(row.config_ids) as string[]) : row.config_ids;
  return {
    id: row.id,
    orgId: row.org_id,
    label: row.label,
    method: row.method,
    configIds: [...configIds].sort(),
    rationale: row.rationale,
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

const COLUMNS = "id, org_id, label, method, config_ids, rationale, created_by, created_at, updated_at";

export async function getKpiSeriesMergeContract(
  orgId: string,
  label: string,
  db?: { query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }
): Promise<KpiSeriesMergeContract | null> {
  if (!db) await migrate();
  const r = await (db ?? getDb()).query<Row>(
    `SELECT ${COLUMNS} FROM kpi_series_merge_contracts WHERE org_id = $1 AND label = $2`,
    [orgId, label]
  );
  return r.rows[0] ? toContract(r.rows[0]) : null;
}

export async function listKpiSeriesMergeContracts(orgId: string): Promise<KpiSeriesMergeContract[]> {
  await migrate();
  const r = await getDb().query<Row>(
    `SELECT ${COLUMNS} FROM kpi_series_merge_contracts WHERE org_id = $1 ORDER BY label`,
    [orgId]
  );
  return r.rows.map(toContract);
}

/** Org'un sözleşmeleri etiket → sözleşme haritası olarak (tek sorgu). */
export async function mergeContractsByLabel(orgId: string): Promise<Map<string, KpiSeriesMergeContract>> {
  return new Map((await listKpiSeriesMergeContracts(orgId)).map((contract) => [contract.label, contract]));
}

export async function upsertKpiSeriesMergeContract(params: {
  orgId: string;
  label: string;
  method: KpiSeriesMergeMethod;
  configIds: string[];
  rationale: string;
  actor: string;
}): Promise<KpiSeriesMergeContract> {
  await migrate();
  const label = params.label.trim();
  if (!label || label.length > 120) throw new KpiSeriesMergeError("INVALID_LABEL", "Geçersiz KPI etiketi.");
  if (!KPI_SERIES_MERGE_METHODS.includes(params.method)) {
    throw new KpiSeriesMergeError("INVALID_METHOD", "Bilinmeyen birleştirme yöntemi.");
  }
  const configIds = [...new Set(params.configIds.map((id) => id.trim()).filter(Boolean))].sort();
  if (configIds.length < 2) {
    throw new KpiSeriesMergeError("TOO_FEW_SOURCES", "Birleştirme için en az iki farklı konnektör gerekir.");
  }
  const owned = await getDb().query<{ id: string }>(
    "SELECT id FROM connector_configs WHERE org_id = $1 AND id IN (SELECT jsonb_array_elements_text($2::jsonb))",
    [params.orgId, JSON.stringify(configIds)]
  );
  if (owned.rows.length !== configIds.length) {
    // Başka kuruma ait veya olmayan konnektör: hangisi olduğu sızdırılmaz.
    throw new KpiSeriesMergeError("UNKNOWN_CONFIG", "Konnektörlerden en az biri bu kuruma ait değil.");
  }
  const r = await getDb().query<Row>(
    `INSERT INTO kpi_series_merge_contracts (id, org_id, label, method, config_ids, rationale, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (org_id, label) DO UPDATE
       SET method = EXCLUDED.method,
           config_ids = EXCLUDED.config_ids,
           rationale = EXCLUDED.rationale,
           created_by = EXCLUDED.created_by,
           updated_at = now()
     RETURNING ${COLUMNS}`,
    [
      randomBytes(8).toString("hex"),
      params.orgId,
      label,
      params.method,
      JSON.stringify(configIds),
      params.rationale.trim().slice(0, 1000),
      params.actor,
    ]
  );
  return toContract(r.rows[0]);
}

export async function deleteKpiSeriesMergeContract(orgId: string, label: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query<{ id: string }>(
    "DELETE FROM kpi_series_merge_contracts WHERE org_id = $1 AND label = $2 RETURNING id",
    [orgId, label]
  );
  return r.rows.length > 0;
}
