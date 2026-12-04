import { CONNECTOR_DATASET_INGESTED_BY } from "./connector-dataset";
import {
  ORG_SERIES_SCOPE,
  loadKpiSources,
  type KpiQueryExecutor,
  type KpiSeriesSource,
} from "./forecast";
import { getKpiSeriesMergeContract, type KpiSeriesMergeContract } from "./kpi-series-merge";
import { kpiOriginDatasetId, type MeasurementSeriesScope } from "@/lib/measurement-plan";

/**
 * Ortak KPI seri kimliği: org + etiket + kaynak kapsamı.
 *
 * Kapsam:
 * - `org`: elle girilen değerler, dosya/analiz yüklemeleri (konnektör dışı veri kümeleri)
 * - `connector:<datasetId>`: her konnektör yapılandırmasının veri kümesi
 *   (org + config ile kararlı kimlik)
 *
 * Etiketin kapsam durumu:
 * - `single`: en fazla bir konnektör kapsamı (+ isteğe bağlı `org`). Mevcut,
 *   tek kaynaklı davranış korunur.
 * - `merged`: birden fazla konnektör + açık birleştirme sözleşmesi
 * - `ambiguous`: birden fazla konnektör, sözleşme yok. Hiçbir tüketici bu
 *   kaynakları sessizce tek değer gibi sunamaz.
 * - `empty`: veri yok
 *
 * Tahmin (forecast.ts), dijital ikiz, karar ölçüm planı, sonuç ölçümü, brifing
 * ve Ask ABYS bu modülü kullanır.
 */

export type LabelScopeResolution = "single" | "merged" | "ambiguous" | "empty";

export interface LabelScope {
  label: string;
  resolution: LabelScopeResolution;
  sources: KpiSeriesSource[];
  mergeContract: KpiSeriesMergeContract | null;
  /**
   * Tek kapsam varsa o kapsam. Tek kaynaklı ama `org` + bir konnektör
   * birlikteyse null: mevcut etiket bazlı davranış korunur.
   */
  soleScope: string | null;
}

export function connectorCount(sources: KpiSeriesSource[]): number {
  return sources.filter((source) => source.kind === "connector").length;
}

export function classifyLabelScope(
  label: string,
  sources: KpiSeriesSource[],
  mergeContract: KpiSeriesMergeContract | null
): LabelScope {
  const connectors = connectorCount(sources);
  // forecast.ts varsayılan seri çözümüyle birebir aynı kural.
  const resolution: LabelScopeResolution =
    sources.length === 0 && !mergeContract
      ? "empty"
      : mergeContract
        ? "merged"
        : connectors >= 2
          ? "ambiguous"
          : "single";
  return {
    label,
    resolution,
    sources,
    mergeContract,
    soleScope: sources.length === 1 ? sources[0].scope : null,
  };
}

export async function resolveLabelScope(
  orgId: string,
  label: string,
  db?: KpiQueryExecutor
): Promise<LabelScope> {
  const [sources, contract] = await Promise.all([
    loadKpiSources(orgId, label, db),
    getKpiSeriesMergeContract(orgId, label, db),
  ]);
  return classifyLabelScope(label, sources.get(label) ?? [], contract);
}

/** Bir veri kümesinin seri kapsamı ve görünen kaynak adı (org kapsamlı). */
export async function scopeOfDataset(
  db: KpiQueryExecutor,
  orgId: string,
  datasetId: string
): Promise<{ scope: string; sourceLabel: string } | null> {
  const r = await db.query<{ ingested_by: string; source_label: string }>(
    "SELECT ingested_by, source_label FROM datasets WHERE id = $1 AND org_id = $2",
    [datasetId, orgId]
  );
  const row = r.rows[0];
  if (!row) return null;
  return row.ingested_by === CONNECTOR_DATASET_INGESTED_BY
    ? { scope: `connector:${datasetId}`, sourceLabel: row.source_label }
    : { scope: ORG_SERIES_SCOPE, sourceLabel: row.source_label };
}

const ORG_SOURCE_LABEL = "Kurum (elle giriş / dosya)";

/**
 * Karar ölçümünün kaynak kapsamı. Hem onaydaki baz seçimi (decision-lifecycle)
 * hem sonuç ölçümü (kpi-outcomes) bu tek kuralı kullanır:
 * 1. Vakayı doğuran KPI sinyalinin veri kümesi bu kuruma aitse o kapsam.
 * 2. Değilse etiketin kapsam durumu: tek kaynak → o kapsam; sözleşmesiz
 *    birden fazla konnektör → `ambiguous_sources`; birleştirme sözleşmesi →
 *    `merge_contract` (birleşik değer ham gözlem değildir; ölçüm engellenir).
 */
export async function resolveMeasurementScope(
  db: KpiQueryExecutor,
  orgId: string,
  label: string,
  casePayload: unknown
): Promise<MeasurementSeriesScope> {
  const originDataset = kpiOriginDatasetId(casePayload);
  const pinned = originDataset ? await scopeOfDataset(db, orgId, originDataset) : null;
  if (pinned) return { scope: pinned.scope, basis: "signal_dataset", sourceLabel: pinned.sourceLabel };
  const labelScope = await resolveLabelScope(orgId, label, db);
  if (labelScope.resolution === "ambiguous") return { scope: null, basis: "ambiguous_sources", sourceLabel: null };
  if (labelScope.resolution === "merged") return { scope: null, basis: "merge_contract", sourceLabel: null };
  const only = labelScope.sources.length === 1 ? labelScope.sources[0] : null;
  return {
    scope: labelScope.soleScope,
    basis: "single_source",
    sourceLabel: only ? (only.kind === "org" ? ORG_SOURCE_LABEL : only.sourceLabel) : null,
  };
}

/** Ölçüm bu kapsamla yapılamıyorsa true (kaynak belirsiz veya birleşik seri). */
export function measurementScopeBlocked(scope: MeasurementSeriesScope | null | undefined): boolean {
  return scope?.basis === "ambiguous_sources" || scope?.basis === "merge_contract";
}

/**
 * Bir kapsamı SQL koşuluna çevirir. `v` = kpi_values, `d` = datasets takma
 * adları. `paramIndex` bir sonraki serbest parametre numarasıdır.
 */
export function scopeSqlCondition(
  scope: string,
  paramIndex: number,
  aliases: { value: string; dataset: string } = { value: "v", dataset: "d" }
): { sql: string; params: unknown[] } {
  if (scope.startsWith("connector:")) {
    return { sql: `${aliases.value}.dataset_id = $${paramIndex}`, params: [scope.slice("connector:".length)] };
  }
  return { sql: `${aliases.dataset}.ingested_by <> $${paramIndex}`, params: [CONNECTOR_DATASET_INGESTED_BY] };
}

/** İnsan tarafından okunur kapsam açıklaması (kanıt metinleri için). */
export function describeSources(scope: LabelScope): string {
  return scope.sources
    .map((source) => `${source.kind === "org" ? ORG_SOURCE_LABEL : source.sourceLabel} [${source.scope}]`)
    .join("; ");
}
