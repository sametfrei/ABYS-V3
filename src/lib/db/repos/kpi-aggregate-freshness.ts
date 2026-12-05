import { listKpiDefinitionSnapshots } from "./kpi-definition-provenance";

/**
 * Okuma yolu koruması: dönemsel toplulaştırma değeri, yazıldığı andaki KPI
 * tanımına (kimlik + parmak izi) bağlıdır. Tanım sonradan değiştiyse (ör.
 * formül güncellendi, kesit payda konfigürasyonu bu yüzden bayatladı) değer
 * bir sonraki senkrona kadar güncel gibi gösterilmez.
 *
 * - `current`: yalnızca kayıtlı tanım kimliği ve boş olmayan parmak izi güncel
 *   tanımla birebir aynıysa.
 * - `stale`: kayıtlı parmak izi var ama kimlik eksik/farklı, güncel tanım yok
 *   veya güncel parmak izi boş/farklı.
 * - `legacy_unverified`: gözlemde tanım/parmak izi kaydı yok (güncel tanım
 *   olsun olmasın doğrulanamaz; güncel varsayılmaz).
 * Eşleşme yalnızca `kpi_value_id` bağıyla ve kurum kapsamında yapılır.
 */

interface Executor {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export type AggregateDefinitionState = "current" | "stale" | "legacy_unverified";

export function aggregateDefinitionState(
  recorded: { id?: unknown; formulaHash?: unknown } | null | undefined,
  current: { id: string; formulaHash: string | null } | undefined
): AggregateDefinitionState {
  // Fail-closed: yalnızca kimlik + boş olmayan parmak izi birebir eşleşirse güncel.
  const recordedHash = typeof recorded?.formulaHash === "string" && recorded.formulaHash !== "" ? recorded.formulaHash : null;
  if (!recordedHash) return "legacy_unverified";
  const recordedId = typeof recorded?.id === "string" && recorded.id !== "" ? recorded.id : null;
  if (!recordedId || !current || !current.id || !current.formulaHash) return "stale";
  return recordedId === current.id && recordedHash === current.formulaHash ? "current" : "stale";
}

/** Gösterilmemesi gereken toplulaştırma gözlemleri ve bağlı `kpi_values` kimlikleri. */
export async function listInvalidAggregates(
  db: Executor,
  orgId: string
): Promise<{ valueIds: string[]; observationIds: string[]; states: Map<string, AggregateDefinitionState> }> {
  const rows = await db.query<{ id: string; label: string; kpi_value_id: string | null; definition: unknown }>(
    `SELECT id, label, kpi_value_id, detail->'definition' AS definition
       FROM kpi_aggregate_observations
      WHERE org_id = $1`,
    [orgId]
  );
  const states = new Map<string, AggregateDefinitionState>();
  if (rows.rows.length === 0) return { valueIds: [], observationIds: [], states };
  const definitions = await listKpiDefinitionSnapshots(db, orgId);
  const valueIds: string[] = [];
  const observationIds: string[] = [];
  for (const row of rows.rows) {
    const recorded = (typeof row.definition === "string" ? JSON.parse(row.definition) : row.definition) as
      | { id?: unknown; formulaHash?: unknown }
      | null;
    const state = aggregateDefinitionState(recorded, definitions.get(row.label));
    states.set(row.id, state);
    if (state === "current") continue;
    observationIds.push(row.id);
    if (row.kpi_value_id) valueIds.push(row.kpi_value_id);
  }
  return { valueIds, observationIds, states };
}

/** `kpi_values` takma adı için SQL koşulu; `$n` parametresi JSON kimlik dizisidir. */
export function excludeValueIdsSql(alias: string, paramIndex: number): string {
  return `NOT (${alias}.id IN (SELECT jsonb_array_elements_text($${paramIndex}::jsonb)))`;
}
