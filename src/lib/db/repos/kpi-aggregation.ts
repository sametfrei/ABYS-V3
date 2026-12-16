import { createHash } from "node:crypto";
import type { CanonicalRecord } from "@/lib/connectors/types";
import { resolveConfiguredStockContracts } from "./kpi-denominator-config";
import { listInvalidAggregates } from "./kpi-aggregate-freshness";
import { aggregateKpi, type AggregatedObservation } from "@/lib/aggregation/engine";
import { listPackAggregationContracts } from "@/lib/aggregation/kpi-contracts";
import {
  DEFAULT_AGGREGATION_GRANULARITY,
  DEFAULT_AGGREGATION_TIMEZONE,
  type PeriodGranularity,
} from "@/lib/aggregation/period";
import type { AggregationRecord, KpiAggregationContract } from "@/lib/aggregation/types";
import type { IndustryPack, KpiSpec } from "@/lib/industry/types";
import type { KpiDefinitionSnapshot } from "@/lib/kpi-definition-provenance";
import { getDb, migrate } from "../client";

/**
 * Konnektör kayıtlarından dönemsel KPI gözlemi üretimi (kalıcılık katmanı).
 *
 * Her senkronda, partideki varlıklar için o kaynağın (config) TÜM saklı
 * kayıtları + partinin kendisi okunur ve dönemler baştan hesaplanır. Böylece
 * geç gelen, güncellenen veya tekrar gönderilen kayıtlar aynı deterministik
 * sonucu verir; gözlem kimliği (org, kaynak, varlık, KPI, dönem) sabittir.
 *
 * - 'complete' → kpi_values (risk/anomali/tahmin/brifing tüketir) + köken.
 * - 'partial' / 'not_calculable' → yalnızca köken tablosu; daha önce yazılmış
 *   tam değer varsa geri çekilir (güvenilir olmayan değer seride kalmaz).
 * - Kaynak kayıtları değişip artık oluşmayan dönemler temizlenir.
 */

export const AGGREGATE_EXTERNAL_ID_PREFIX = "aggregate:";
const MAX_RECORDS_PER_ENTITY = 50_000;

interface Executor {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface KpiAggregationSummary {
  contractsEvaluated: number;
  complete: number;
  partial: number;
  notCalculable: number;
  retracted: number;
  /** `${entity}|${packId}:${kpiId}` — kayıt başına otomatik hesaplamayı bastırmak için. */
  coveredKeys: Set<string>;
  warnings: string[];
}

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("\u001f")).digest("hex").slice(0, 32);
}

export function aggregateSeriesExternalId(granularity: PeriodGranularity): string {
  return `${AGGREGATE_EXTERNAL_ID_PREFIX}${granularity}`;
}

function hasNumericFields(record: AggregationRecord, fields: string[]): boolean {
  return fields.every((field) => {
    const raw = record.fields[field];
    if (typeof raw === "number") return Number.isFinite(raw);
    return typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw));
  });
}

async function loadEntityRecords(
  db: Executor,
  orgId: string,
  configId: string,
  entity: string,
  observedAt: (fields: CanonicalRecord["fields"], sourceUpdatedAt: string | null) => string | null
): Promise<{ records: AggregationRecord[]; truncated: boolean }> {
  const rows = await db.query<{
    external_id: string;
    data: { fields?: CanonicalRecord["fields"] } | string;
    source_updated_at: string | Date | null;
  }>(
    `SELECT external_id, data, source_updated_at FROM connector_records
      WHERE org_id = $1 AND config_id = $2 AND entity = $3
      ORDER BY external_id
      LIMIT ${MAX_RECORDS_PER_ENTITY + 1}`,
    [orgId, configId, entity]
  );
  const truncated = rows.rows.length > MAX_RECORDS_PER_ENTITY;
  const records = rows.rows.slice(0, MAX_RECORDS_PER_ENTITY).map((row) => {
    const data = typeof row.data === "string" ? (JSON.parse(row.data) as { fields?: CanonicalRecord["fields"] }) : row.data;
    const fields = data.fields ?? {};
    const sourceUpdatedAt =
      row.source_updated_at instanceof Date ? row.source_updated_at.toISOString() : row.source_updated_at ?? null;
    return {
      recordKey: `${configId}|${entity}|${row.external_id}`,
      entity,
      externalId: row.external_id,
      sourceUpdatedAt,
      observedAt: observedAt(fields, sourceUpdatedAt),
      fields,
    };
  });
  return { records, truncated };
}

function hasPresentFields(record: AggregationRecord, fields: string[]): boolean {
  return fields.every((field) => {
    const value = record.fields[field];
    return value !== null && value !== undefined && !(typeof value === "string" && value.trim() === "");
  });
}

/**
 * Sözleşme bu kaynağa uygulanır mı? Kaynak KPI'nın alanlarını hiç taşımıyorsa
 * (ör. enerji ölçmeyen fırın ERP'si) her dönem için "hesaplanamadı" gürültüsü
 * üretilmez. Daha önce köken yazılmış sözleşme ise her zaman yeniden
 * değerlendirilir: alan kaynaktan kalkarsa eski dönemler geri çekilebilmelidir.
 */
function applicable(
  contract: KpiAggregationContract,
  spec: KpiSpec,
  entity: string,
  records: AggregationRecord[],
  previouslyEvaluated: Set<string>
): boolean {
  if (previouslyEvaluated.has(contract.key)) return true;
  if (contract.entity === entity) {
    const fields = contract.sourceFields ?? [];
    return fields.length === 0 || records.some((record) => hasPresentFields(record, fields));
  }
  // Eski paketler: KPI'nın kendi alanlarını sayısal olarak taşıyan varlık.
  return contract.entity === "*" && records.some((record) => hasNumericFields(record, spec.requiredFields));
}

export async function aggregateConnectorKpis(
  db: Executor,
  params: {
    orgId: string;
    configId: string;
    datasetId: string;
    pack: IndustryPack;
    batch: CanonicalRecord[];
    observedAt: (fields: CanonicalRecord["fields"], sourceUpdatedAt: string | null) => string | null;
    definitionSnapshots: Map<string, KpiDefinitionSnapshot>;
    /** Manuel tanımı olan etiketler otomatik hesaplanmaz. */
    skipLabels: Set<string>;
    asOf: string;
    runId?: string | null;
    timezone?: string;
    granularity?: PeriodGranularity;
  }
): Promise<KpiAggregationSummary> {
  const timezone = params.timezone ?? DEFAULT_AGGREGATION_TIMEZONE;
  const granularity = params.granularity ?? DEFAULT_AGGREGATION_GRANULARITY;
  const summary: KpiAggregationSummary = {
    contractsEvaluated: 0,
    complete: 0,
    partial: 0,
    notCalculable: 0,
    retracted: 0,
    coveredKeys: new Set(),
    warnings: [],
  };
  // Kesit paydalı KPI'lar yalnızca kurumun onayladığı, güncel tanıma bağlı
  // yapılandırmayla sözleşmeye dönüşür; aksi halde hesaplanmaz.
  const configured = await resolveConfiguredStockContracts(db, {
    orgId: params.orgId,
    pack: params.pack,
    definitionSnapshots: params.definitionSnapshots,
    granularity,
  });
  const contracts = [...listPackAggregationContracts(params.pack.id), ...configured.contracts];
  if (contracts.length === 0 || params.batch.length === 0) return summary;
  const specs = new Map(params.pack.kpis.map((kpi) => [kpi.id, kpi]));
  const entities = [...new Set(params.batch.map((record) => record.entity))].sort();

  for (const entity of entities) {
    const previous = await db.query<{ contract_key: string }>(
      `SELECT DISTINCT contract_key FROM kpi_aggregate_observations
        WHERE org_id = $1 AND config_id = $2 AND entity = $3`,
      [params.orgId, params.configId, entity]
    );
    const previouslyEvaluated = new Set(previous.rows.map((row) => row.contract_key));
    // Bu varlığa hiçbir sözleşme uymuyorsa ve daha önce hesaplanmış değer yoksa
    // saklı kayıtlar hiç okunmaz: ör. perakende KPI'ları günlük özetten gelir,
    // ürün-gün satış satırları (yılda 100 bin+) her senkronda boşuna yüklenip
    // kayıt sınırını aşınca yanıltıcı "kısmi" uyarısı üretiyordu. Yıldız
    // sözleşmesi saklı kayıtlarla uygulanabilir olsaydı daha önce hesaplanmış olurdu.
    const batchFields = params.batch
      .filter((record) => record.entity === entity)
      .map((record) => ({ fields: record.fields }) as AggregationRecord);
    const anyCandidate = contracts.some((contract) => {
      const spec = specs.get(contract.kpiId);
      if (!spec || params.skipLabels.has(spec.name)) return false;
      if (contract.entity === entity) return true;
      return contract.entity === "*" && batchFields.some((record) => hasNumericFields(record, spec.requiredFields));
    });
    if (!anyCandidate && previouslyEvaluated.size === 0) continue;

    const stored = await loadEntityRecords(db, params.orgId, params.configId, entity, params.observedAt);
    const batchRecords: AggregationRecord[] = params.batch
      .filter((record) => record.entity === entity)
      .map((record) => ({
        recordKey: `${params.configId}|${entity}|${record.externalId}`,
        entity,
        externalId: record.externalId,
        sourceUpdatedAt: record.sourceUpdatedAt,
        observedAt: params.observedAt(record.fields, record.sourceUpdatedAt),
        fields: record.fields,
      }));
    // Parti, saklı sürümün üzerine yazar (dedupe en güncel sürümü seçer).
    const records = [...stored.records, ...batchRecords];
    if (stored.truncated) {
      summary.warnings.push(
        `${entity}: kaynak kayıt sayısı ${MAX_RECORDS_PER_ENTITY} sınırını aştı; dönemsel KPI'lar kısmi işaretlendi.`
      );
    }

    for (const contract of contracts) {
      const spec = specs.get(contract.kpiId);
      if (!spec || params.skipLabels.has(spec.name)) continue;
      if (!applicable(contract, spec, entity, records, previouslyEvaluated)) continue;
      summary.contractsEvaluated++;
      summary.coveredKeys.add(`${entity}|${contract.key}`);

      const run = aggregateKpi(contract, spec, records, {
        asOf: params.asOf,
        timezone,
        granularity,
        coverageTruncated: stored.truncated,
      });
      if (run.unassigned.count > 0) {
        summary.warnings.push(
          `${entity}/${contract.key}: ${run.unassigned.count} kayıt zaman alanı (${contract.timeField}) olmadığı için hiçbir döneme atanmadı.`
        );
      }

      const definition = params.definitionSnapshots.get(spec.name);
      const keptPeriods: string[] = [];
      for (const observation of run.observations) {
        keptPeriods.push(observation.period.key);
        const id = stableId(
          "connector-aggregate-kpi",
          params.orgId,
          params.configId,
          entity,
          contract.key,
          granularity,
          timezone,
          observation.period.key
        );
        if (observation.status === "complete") {
          await writeKpiValue(db, { id, params, entity, spec, observation, definition, granularity });
          summary.complete++;
        } else {
          const removed = await db.query<{ id: string }>(
            "DELETE FROM kpi_values WHERE id = $1 AND org_id = $2 RETURNING id",
            [id, params.orgId]
          );
          summary.retracted += removed.rows.length;
          if (observation.status === "partial") summary.partial++;
          else summary.notCalculable++;
        }
        await writeObservation(db, {
          id,
          params,
          entity,
          spec,
          contract,
          observation,
          definition,
          granularity,
          timezone,
          duplicatesCollapsed: run.duplicatesCollapsed,
          coverageTruncated: stored.truncated,
        });
      }

      // Kayıtları başka döneme taşınan/artık oluşmayan dönemler temizlenir.
      const stale = await db.query<{ id: string }>(
        `DELETE FROM kpi_aggregate_observations
          WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND contract_key = $4
            AND granularity = $5 AND timezone = $6
            AND period_key NOT IN (SELECT jsonb_array_elements_text($7::jsonb))
          RETURNING id`,
        [params.orgId, params.configId, entity, contract.key, granularity, timezone, JSON.stringify(keptPeriods)]
      );
      for (const row of stale.rows) {
        const removed = await db.query<{ id: string }>(
          "DELETE FROM kpi_values WHERE id = $1 AND org_id = $2 RETURNING id",
          [row.id, params.orgId]
        );
        summary.retracted += removed.rows.length;
      }
    }

    // Yapılandırması geri çekilen, bayatlayan (KPI tanımı değişti) veya
    // geçersizleşen kesit paydalı KPI'nın dönemsel değerleri seride kalmaz.
    for (const status of configured.statuses) {
      if (status.issue === null || !previouslyEvaluated.has(status.contractKey)) continue;
      const retired = await db.query<{ id: string }>(
        `DELETE FROM kpi_aggregate_observations
          WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND contract_key = $4
          RETURNING id`,
        [params.orgId, params.configId, entity, status.contractKey]
      );
      for (const row of retired.rows) {
        const removed = await db.query<{ id: string }>(
          "DELETE FROM kpi_values WHERE id = $1 AND org_id = $2 RETURNING id",
          [row.id, params.orgId]
        );
        summary.retracted += removed.rows.length;
      }
      if (retired.rows.length > 0) {
        summary.warnings.push(`${entity}/${status.contractKey}: kesit payda yapılandırması geçerli değil (${status.issue}); dönemsel değerler geri çekildi.`);
      }
    }
  }
  return summary;
}

async function writeKpiValue(
  db: Executor,
  input: {
    id: string;
    params: { orgId: string; datasetId: string };
    entity: string;
    spec: KpiSpec;
    observation: AggregatedObservation;
    definition: KpiDefinitionSnapshot | undefined;
    granularity: PeriodGranularity;
  }
): Promise<void> {
  const { id, params, entity, spec, observation, definition, granularity } = input;
  await db.query(
    `INSERT INTO kpi_values
       (id, org_id, dataset_id, label, value, created_at,
        definition_id, definition_hash, definition_version,
        entity, external_id, period)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NULL)
     ON CONFLICT (id) DO UPDATE
       SET dataset_id = EXCLUDED.dataset_id,
           label = EXCLUDED.label,
           value = EXCLUDED.value,
           created_at = EXCLUDED.created_at,
           definition_id = EXCLUDED.definition_id,
           definition_hash = EXCLUDED.definition_hash,
           definition_version = EXCLUDED.definition_version,
           entity = EXCLUDED.entity,
           external_id = EXCLUDED.external_id,
           period = EXCLUDED.period`,
    [
      id,
      params.orgId,
      params.datasetId,
      spec.name,
      String(observation.value),
      // Seri zamanı dönem başlangıcıdır; dönem anahtarı ve saat dilimi kökendedir.
      // `period` sütunu seri kimliğinin parçası olduğundan dönem başına ayrı
      // seri oluşmasın diye boş bırakılır; seri kapsamı external_id'dedir.
      observation.period.start,
      definition?.id ?? null,
      definition?.formulaHash ?? null,
      definition?.sourceRef ?? null,
      entity,
      aggregateSeriesExternalId(granularity),
    ]
  );
}

async function writeObservation(
  db: Executor,
  input: {
    id: string;
    params: { orgId: string; configId: string; datasetId: string; pack: IndustryPack; asOf: string; runId?: string | null };
    entity: string;
    spec: KpiSpec;
    contract: KpiAggregationContract;
    observation: AggregatedObservation;
    definition: KpiDefinitionSnapshot | undefined;
    granularity: PeriodGranularity;
    timezone: string;
    duplicatesCollapsed: number;
    coverageTruncated: boolean;
  }
): Promise<void> {
  const { id, params, entity, spec, contract, observation, definition } = input;
  const detail = {
    measures: observation.measures,
    sums: observation.sums,
    exclusions: observation.exclusions,
    groups: observation.groups,
    recordsSuperseded: observation.recordsSuperseded,
    sourceRecordCount: observation.sourceRecordCount,
    sourceRecordIds: observation.sourceRecordIds,
    sourceRecordsHash: observation.sourceRecordsHash,
    duplicatesCollapsed: input.duplicatesCollapsed,
    coverageTruncated: input.coverageTruncated,
    calculation: observation.calculation,
    stock: observation.stock ?? null,
    contract: {
      timeField: contract.timeField,
      periodEndField: contract.periodEndField ?? null,
      mode: contract.mode,
      numerator: contract.numerator,
      denominator: contract.denominator,
      groupBy: contract.groupBy,
      unitRule: contract.unitRule,
      qualityConditions: contract.qualityConditions,
      definitionParams: contract.definitionParams ?? null,
    },
    definition: definition
      ? { id: definition.id, formulaHash: definition.formulaHash, sourceRef: definition.sourceRef }
      : null,
  };
  await db.query(
    `INSERT INTO kpi_aggregate_observations
       (id, org_id, config_id, dataset_id, entity, contract_key, label, pack_id, pack_version,
        granularity, timezone, period_key, period_start, period_end, status, value, kpi_value_id,
        method, formula, function_name, unit, currency, records_used, records_excluded,
        records_outside_population, reasons, detail, run_id, computed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26::jsonb,$27::jsonb,$28,$29)
     ON CONFLICT (id) DO UPDATE
       SET dataset_id = EXCLUDED.dataset_id,
           label = EXCLUDED.label,
           pack_id = EXCLUDED.pack_id,
           pack_version = EXCLUDED.pack_version,
           period_start = EXCLUDED.period_start,
           period_end = EXCLUDED.period_end,
           status = EXCLUDED.status,
           value = EXCLUDED.value,
           kpi_value_id = EXCLUDED.kpi_value_id,
           method = EXCLUDED.method,
           formula = EXCLUDED.formula,
           function_name = EXCLUDED.function_name,
           unit = EXCLUDED.unit,
           currency = EXCLUDED.currency,
           records_used = EXCLUDED.records_used,
           records_excluded = EXCLUDED.records_excluded,
           records_outside_population = EXCLUDED.records_outside_population,
           reasons = EXCLUDED.reasons,
           detail = EXCLUDED.detail,
           run_id = EXCLUDED.run_id,
           computed_at = EXCLUDED.computed_at`,
    [
      id,
      params.orgId,
      params.configId,
      params.datasetId,
      entity,
      contract.key,
      spec.name,
      params.pack.id,
      params.pack.version,
      input.granularity,
      input.timezone,
      observation.period.key,
      observation.period.start,
      observation.period.end,
      observation.status,
      observation.value === null ? null : String(observation.value),
      observation.status === "complete" ? id : null,
      contract.method,
      spec.formula,
      spec.functionName,
      spec.unit,
      observation.currency,
      observation.recordsUsed,
      observation.recordsExcluded,
      observation.recordsOutsidePopulation,
      JSON.stringify(observation.reasons),
      JSON.stringify(detail),
      params.runId ?? null,
      params.asOf,
    ]
  );
}

export interface KpiAggregateObservationView {
  id: string;
  configId: string;
  entity: string;
  contractKey: string;
  label: string;
  packId: string;
  packVersion: number;
  granularity: PeriodGranularity;
  timezone: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  status: "complete" | "partial" | "not_calculable";
  value: number | null;
  kpiValueId: string | null;
  method: string;
  formula: string;
  unit: string;
  currency: string | null;
  recordsUsed: number;
  recordsExcluded: number;
  recordsOutsidePopulation: number;
  reasons: string[];
  detail: Record<string, unknown>;
  computedAt: string;
}

const iso = (value: string | Date) => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());

/** Org kapsamlı köken listesi (en yeni dönem önce). */
export async function listKpiAggregateObservations(
  orgId: string,
  options: { label?: string; limit?: number } = {}
): Promise<KpiAggregateObservationView[]> {
  await migrate();
  const limit = Math.min(500, Math.max(1, Math.round(options.limit ?? 100)));
  // Tanımı değişmiş/doğrulanamayan gözlem güncel gibi sunulmaz.
  const invalid = await listInvalidAggregates(getDb(), orgId);
  const params: unknown[] = [orgId, JSON.stringify(invalid.observationIds)];
  let where = "org_id = $1 AND id NOT IN (SELECT jsonb_array_elements_text($2::jsonb))";
  if (options.label) {
    params.push(options.label);
    where += ` AND label = $${params.length}`;
  }
  const rows = await getDb().query<{
    id: string;
    config_id: string;
    entity: string;
    contract_key: string;
    label: string;
    pack_id: string;
    pack_version: number;
    granularity: PeriodGranularity;
    timezone: string;
    period_key: string;
    period_start: string | Date;
    period_end: string | Date;
    status: KpiAggregateObservationView["status"];
    value: string | null;
    kpi_value_id: string | null;
    method: string;
    formula: string;
    unit: string;
    currency: string | null;
    records_used: number;
    records_excluded: number;
    records_outside_population: number;
    reasons: string[] | string;
    detail: Record<string, unknown> | string;
    computed_at: string | Date;
  }>(
    `SELECT id, config_id, entity, contract_key, label, pack_id, pack_version, granularity, timezone,
            period_key, period_start, period_end, status, value, kpi_value_id, method, formula, unit,
            currency, records_used, records_excluded, records_outside_population, reasons, detail, computed_at
       FROM kpi_aggregate_observations
      WHERE ${where}
      ORDER BY period_start DESC, label ASC, id ASC
      LIMIT ${limit}`,
    params
  );
  return rows.rows.map((row) => ({
    id: row.id,
    configId: row.config_id,
    entity: row.entity,
    contractKey: row.contract_key,
    label: row.label,
    packId: row.pack_id,
    packVersion: Number(row.pack_version),
    granularity: row.granularity,
    timezone: row.timezone,
    periodKey: row.period_key,
    periodStart: iso(row.period_start),
    periodEnd: iso(row.period_end),
    status: row.status,
    value: row.value === null ? null : Number(row.value),
    kpiValueId: row.kpi_value_id,
    method: row.method,
    formula: row.formula,
    unit: row.unit,
    currency: row.currency,
    recordsUsed: Number(row.records_used),
    recordsExcluded: Number(row.records_excluded),
    recordsOutsidePopulation: Number(row.records_outside_population),
    reasons: typeof row.reasons === "string" ? (JSON.parse(row.reasons) as string[]) : row.reasons,
    detail: typeof row.detail === "string" ? (JSON.parse(row.detail) as Record<string, unknown>) : row.detail,
    computedAt: iso(row.computed_at),
  }));
}
