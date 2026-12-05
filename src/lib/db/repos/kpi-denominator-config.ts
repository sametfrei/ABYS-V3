import { getDb, migrate } from "../client";
import { recordAuditEventInTransaction } from "./audit";
import { listKpiDefinitionSnapshots } from "./kpi-definition-provenance";
import { KPI_AGGREGATION_ENTRIES } from "@/lib/aggregation/kpi-contracts";
import { DEFAULT_AGGREGATION_GRANULARITY, type PeriodGranularity } from "@/lib/aggregation/period";
import {
  parseStockDenominatorConfig,
  resolveStockDenominatorContract,
  type StockConfigIssue,
  type StockDenominatorConfig,
} from "@/lib/aggregation/stock-denominator";
import { isAggregationContract, type KpiAggregationContract, type UnsupportedAggregation } from "@/lib/aggregation/types";
import { INDUSTRY_PACKS } from "@/lib/industry/packs";
import type { IndustryPack } from "@/lib/industry/types";
import type { KpiDefinitionSnapshot } from "@/lib/kpi-definition-provenance";

/**
 * Kesit paydalı KPI yapılandırmalarının deposu. Ayrı tablo AÇILMAZ (migration
 * yok): her onay/geri çekme, kurumun hash zincirli `audit_events` kaydına
 * `kpi_denominator_config` tipiyle yazılır. Geçerli yapılandırma, o KPI için
 * kurumun EN SON olayıdır (onay veya geri çekme). Kayıt değiştirilemez;
 * geçmiş denetim günlüğünde kalır. Yapılandırma KPI tanımının kimliğine ve
 * parmak izine bağlıdır; tanım değişirse yapılandırma bayatlar ve KPI yeniden
 * `requires_configuration` olur.
 */

export const KPI_DENOMINATOR_CONFIG_AUDIT_TYPE = "kpi_denominator_config";

interface Executor {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

interface StoredEvent {
  orgId: string;
  contractKey: string;
  action: "approve" | "revoke";
  config: StockDenominatorConfig | null;
  actorId: string;
  actorName: string;
  actorRole: string;
}

export interface StockConfigRecord {
  contractKey: string;
  storedOrgId: string | null;
  config: StockDenominatorConfig | null;
  action: "approve" | "revoke" | "invalid";
  auditEventId: string;
  actorName: string | null;
  actorRole: string | null;
  recordedAt: string;
}

export interface ConfigurableKpiStatus {
  contractKey: string;
  packId: string;
  kpiId: string;
  label: string;
  labelEn: string;
  flowFields: string[];
  stockField: string;
  stockUnit: string;
  meaning: string;
  meaningEn: string;
  allowedDenominatorModes: ("period_end_snapshot" | "period_average")[];
  currency: boolean;
  definitionId: string | null;
  definitionHash: string | null;
  /** Yapılandırmanın uyması gereken toplulaştırma dönemi (form bunu POST'ta kullanır). */
  granularity: PeriodGranularity;
  /** null = yapılandırma geçerli ve sözleşme etkin. */
  issue: StockConfigIssue | null;
  config: StockDenominatorConfig | null;
  approvedBy: string | null;
  approvedAt: string | null;
}

export class StockConfigError extends Error {
  constructor(
    public readonly code: StockConfigIssue | "unknown_kpi" | "profile_mismatch",
    message: string
  ) {
    super(message);
    this.name = "StockConfigError";
  }
}

function configurableEntries(packId: string): UnsupportedAggregation[] {
  return KPI_AGGREGATION_ENTRIES.filter(
    (entry): entry is UnsupportedAggregation => !isAggregationContract(entry) && entry.packId === packId && Boolean(entry.configurable)
  );
}

function specFor(entry: UnsupportedAggregation) {
  return INDUSTRY_PACKS.find((pack) => pack.id === entry.packId)?.kpis.find((kpi) => kpi.id === entry.kpiId) ?? null;
}

/**
 * Bir kesit paydalı KPI'nın bu kurumdaki TÜM dönemsel çıktılarını (her
 * config_id) geri çeker: gözlemlere `kpi_value_id` ile birebir bağlı
 * toplulaştırma değerleri ve gözlemler silinir. Elle girilmiş veya kayıt
 * başına `kpi_values` satırlarına dokunulmaz.
 */
export async function retractStockContractOutputs(
  db: Executor,
  orgId: string,
  contractKey: string
): Promise<{ values: number; observations: number }> {
  const values = await db.query<{ id: string }>(
    `DELETE FROM kpi_values
      WHERE org_id = $1
        AND external_id LIKE 'aggregate:%'
        AND id IN (SELECT kpi_value_id FROM kpi_aggregate_observations
                    WHERE org_id = $1 AND contract_key = $2 AND kpi_value_id IS NOT NULL)
      RETURNING id`,
    [orgId, contractKey]
  );
  const observations = await db.query<{ id: string }>(
    "DELETE FROM kpi_aggregate_observations WHERE org_id = $1 AND contract_key = $2 RETURNING id",
    [orgId, contractKey]
  );
  return { values: values.rows.length, observations: observations.rows.length };
}

async function writeConfigEvent(orgId: string, actorName: string, summary: string, stored: StoredEvent) {
  return getDb().transaction(async (tx) => {
    const auditEventId = await recordAuditEventInTransaction(tx, {
      orgId,
      actor: actorName,
      type: KPI_DENOMINATOR_CONFIG_AUDIT_TYPE,
      summary,
      detail: JSON.stringify(stored),
    });
    // Önceki konfigürasyonla üretilmiş değerler yeni/geri çekilmiş konfigürasyonla
    // güncel gibi görünmesin: aynı transaction'da hemen geri çekilir.
    const retracted = await retractStockContractOutputs(tx, orgId, stored.contractKey);
    return { auditEventId, retracted };
  });
}

/** Kurumun her KPI için en son yapılandırma olayı (yalnızca kendi kurumu). */
export async function listStockConfigRecords(db: Executor, orgId: string): Promise<Map<string, StockConfigRecord>> {
  const r = await db.query<{ id: string; org_id: string; detail: string | null; actor: string; created_at: string | Date }>(
    `SELECT id, org_id, detail, actor, created_at FROM audit_events
      WHERE org_id = $1 AND type = $2
      ORDER BY created_at DESC, id DESC
      LIMIT 500`,
    [orgId, KPI_DENOMINATOR_CONFIG_AUDIT_TYPE]
  );
  const latest = new Map<string, StockConfigRecord>();
  for (const row of r.rows) {
    let stored: StoredEvent | null = null;
    try {
      stored = row.detail ? (JSON.parse(row.detail) as StoredEvent) : null;
    } catch {
      stored = null;
    }
    const contractKey = typeof stored?.contractKey === "string" ? stored.contractKey : null;
    if (!contractKey || latest.has(contractKey)) continue;
    const config = stored?.action === "approve" ? parseStockDenominatorConfig(stored.config) : null;
    latest.set(contractKey, {
      contractKey,
      storedOrgId: typeof stored?.orgId === "string" ? stored.orgId : null,
      config,
      action: stored?.action === "revoke" ? "revoke" : config ? "approve" : "invalid",
      auditEventId: row.id,
      actorName: typeof stored?.actorName === "string" ? stored.actorName : null,
      actorRole: typeof stored?.actorRole === "string" ? stored.actorRole : null,
      recordedAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    });
  }
  return latest;
}

/**
 * Toplulaştırmada kullanılacak, kurum yapılandırmasıyla etkinleşen
 * sözleşmeler. Geçersiz/bayat/eksik yapılandırma sözleşme üretmez.
 */
export async function resolveConfiguredStockContracts(
  db: Executor,
  params: {
    orgId: string;
    pack: IndustryPack;
    definitionSnapshots: Map<string, KpiDefinitionSnapshot>;
    granularity: PeriodGranularity;
  }
): Promise<{ contracts: KpiAggregationContract[]; statuses: { contractKey: string; issue: StockConfigIssue | null }[] }> {
  const entries = configurableEntries(params.pack.id);
  if (entries.length === 0) return { contracts: [], statuses: [] };
  const records = await listStockConfigRecords(db, params.orgId);
  const contracts: KpiAggregationContract[] = [];
  const statuses: { contractKey: string; issue: StockConfigIssue | null }[] = [];
  for (const entry of entries) {
    const spec = specFor(entry);
    const record = records.get(entry.key);
    const resolution = resolveStockDenominatorContract({
      entry,
      orgId: params.orgId,
      storedOrgId: record?.storedOrgId ?? null,
      config: record?.action === "approve" ? record.config : null,
      definition: spec ? params.definitionSnapshots.get(spec.name) : undefined,
      granularity: params.granularity,
    });
    if (resolution.ok) contracts.push(resolution.contract);
    statuses.push({ contractKey: entry.key, issue: resolution.ok ? null : resolution.issue });
  }
  return { contracts, statuses };
}

/** Kurumun onaylı paketi için yapılandırılabilir KPI'ların durumu (ekran ve API için). */
export async function listConfigurableKpiStatuses(orgId: string, packId: string | null): Promise<ConfigurableKpiStatus[]> {
  await migrate();
  if (!packId) return [];
  const db = getDb();
  const definitions = await listKpiDefinitionSnapshots(db, orgId);
  const records = await listStockConfigRecords(db, orgId);
  const out: ConfigurableKpiStatus[] = [];
  for (const entry of configurableEntries(packId)) {
    const spec = specFor(entry);
    if (!spec || !entry.configurable) continue;
    const definition = definitions.get(spec.name);
    const record = records.get(entry.key);
    const resolution = resolveStockDenominatorContract({
      entry,
      orgId,
      storedOrgId: record?.storedOrgId ?? null,
      config: record?.action === "approve" ? record.config : null,
      definition,
      granularity: DEFAULT_AGGREGATION_GRANULARITY,
    });
    out.push({
      contractKey: entry.key,
      packId: entry.packId,
      kpiId: entry.kpiId,
      label: spec.name,
      labelEn: spec.nameEn ?? spec.name,
      flowFields: entry.configurable.flowFields,
      stockField: entry.configurable.stockField,
      stockUnit: entry.configurable.stockUnit,
      meaning: entry.configurable.meaning,
      meaningEn: entry.configurable.meaningEn,
      allowedDenominatorModes: entry.configurable.allowedDenominatorModes,
      currency: entry.configurable.currency,
      definitionId: definition?.id ?? null,
      definitionHash: definition?.formulaHash ?? null,
      granularity: DEFAULT_AGGREGATION_GRANULARITY,
      issue: resolution.ok ? null : resolution.issue,
      config: record?.action === "approve" ? record.config : null,
      approvedBy: record?.action === "approve" ? record.actorName : null,
      approvedAt: record?.action === "approve" ? record.recordedAt : null,
    });
  }
  return out;
}

/**
 * Yapılandırmayı doğrulayıp onaylar. Yalnızca kurumun onaylı paketindeki
 * yapılandırılabilir KPI'lar için ve güncel KPI tanımına bağlıyken kabul
 * edilir; geçersiz yapılandırma saklanmaz. Yetki kontrolü çağıran rotadadır.
 */
export async function approveStockDenominatorConfig(params: {
  orgId: string;
  activePackId: string | null;
  actor: { id: string; name: string; role: string };
  raw: unknown;
}): Promise<{ auditEventId: string; config: StockDenominatorConfig; retracted: { values: number; observations: number } }> {
  await migrate();
  const config = parseStockDenominatorConfig(params.raw);
  if (!config) throw new StockConfigError("invalid_schema", "Yapılandırma şemaya uymuyor.");
  const entry = KPI_AGGREGATION_ENTRIES.find((item) => item.key === config.contractKey);
  if (!entry || isAggregationContract(entry) || !entry.configurable) {
    throw new StockConfigError("unknown_kpi", "Bu KPI kesit payda yapılandırması almaz.");
  }
  if (entry.packId !== params.activePackId) {
    throw new StockConfigError("profile_mismatch", "KPI, kurumun onaylı sektör paketine ait değil.");
  }
  const spec = specFor(entry);
  const definitions = await listKpiDefinitionSnapshots(getDb(), params.orgId);
  const resolution = resolveStockDenominatorContract({
    entry,
    orgId: params.orgId,
    storedOrgId: params.orgId,
    config,
    definition: spec ? definitions.get(spec.name) : undefined,
    granularity: DEFAULT_AGGREGATION_GRANULARITY,
  });
  if (!resolution.ok) throw new StockConfigError(resolution.issue, `Yapılandırma geçersiz: ${resolution.issue}`);
  const stored: StoredEvent = {
    orgId: params.orgId,
    contractKey: config.contractKey,
    action: "approve",
    config,
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
  };
  const { auditEventId, retracted } = await writeConfigEvent(
    params.orgId,
    params.actor.name,
    `KPI kesit payda yapılandırması onaylandı: ${config.contractKey} (${config.denominatorMode}${config.averaging !== "none" ? `/${config.averaging}` : ""}${config.snapshotMaxAgeDays !== null ? `, tolerans ${config.snapshotMaxAgeDays} gün` : ""}, tanım ${config.definitionHash.slice(0, 8)})`,
    stored
  );
  return { auditEventId, config, retracted };
}

/** Yapılandırmayı geri çeker; KPI yeniden `requires_configuration` olur. */
export async function revokeStockDenominatorConfig(params: {
  orgId: string;
  actor: { id: string; name: string; role: string };
  contractKey: string;
}): Promise<{ auditEventId: string; retracted: { values: number; observations: number } }> {
  await migrate();
  const entry = KPI_AGGREGATION_ENTRIES.find((item) => item.key === params.contractKey);
  if (!entry || isAggregationContract(entry) || !entry.configurable) {
    throw new StockConfigError("unknown_kpi", "Bu KPI kesit payda yapılandırması almaz.");
  }
  const stored: StoredEvent = {
    orgId: params.orgId,
    contractKey: params.contractKey,
    action: "revoke",
    config: null,
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
  };
  return writeConfigEvent(params.orgId, params.actor.name, `KPI kesit payda yapılandırması geri çekildi: ${params.contractKey}`, stored);
}
