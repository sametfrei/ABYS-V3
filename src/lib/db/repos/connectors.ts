import { randomBytes } from "crypto";
import type { Transaction } from "@electric-sql/pglite";
import { getDb, migrate } from "../client";
import type { CanonicalRecord, ConnectorConfig, ObservedSourceField } from "@/lib/connectors/types";
import { CANONICAL_CONTRACT_VERSION, type MappingSuggestion } from "@/lib/connectors/contracts";
import {
  buildCanonicalEntityLink,
  type EntityMatchStrategy,
} from "@/lib/connectors/entity-resolution";
import { quarantineIssue } from "./data-quality";
import { recordAuditEventInTransaction } from "./audit";

/**
 * Konnektör konfigürasyonu, senkron çalıştırmaları ve kanonik kayıt deposu.
 * Tüm sorgular org_id kapsamlıdır. Kimlik bilgisi saklanmaz; konfigürasyon
 * yalnızca ortam değişkeni adını taşır.
 */

export interface ConnectorConfigRow {
  id: string;
  orgId: string;
  connectorId: string;
  name: string;
  config: ConnectorConfig;
  configVersion: number;
  enabled: boolean;
  scheduleIntervalMinutes: number | null;
  nextRunAt: string | null;
  lastScheduledAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface SyncRunRow {
  id: string;
  configId: string;
  status: string;
  trigger: ConnectorSyncTrigger;
  startedAt: string;
  finishedAt: string | null;
  pages: number;
  readCount: number;
  writtenCount: number;
  skippedCount: number;
  rejectedCount: number;
  checkpoint: string | null;
  error: string | null;
  warnings: string[];
  sourceSchema: ObservedSourceField[];
  mappingSuggestions: MappingSuggestion[];
  /** Senkron sonrası KPI zekâ hattı: null = henüz kaydedilmemiş / eski çalıştırma. */
  intelligenceStatus: SyncIntelligenceStatus | null;
  intelligenceDetail: Record<string, unknown> | null;
  intelligenceFinishedAt: string | null;
}

export type SyncIntelligenceStatus = "success" | "skipped" | "failed";

export interface ConnectorConfigVersionRow {
  id: string;
  configId: string;
  version: number;
  config: ConnectorConfig;
  changeSummary: string;
  sourceRunId: string | null;
  approvedSuggestions: MappingSuggestion[];
  createdBy: string;
  createdAt: string;
}

/** Aynı konnektör için eşzamanlı senkron başlatılmasını engelleyen hata. */
export class ConnectorSyncBusyError extends Error {
  readonly code = "CONNECTOR_SYNC_BUSY";

  constructor(public readonly runId: string) {
    super("Bu konnektör için zaten çalışan bir senkronizasyon var.");
    this.name = "ConnectorSyncBusyError";
  }
}

/** Eşleme onayı sırasında konfigürasyon başka bir oturumda değişmişse. */
export class ConnectorMappingConflictError extends Error {
  readonly code = "CONNECTOR_MAPPING_CONFLICT";

  constructor(public readonly currentVersion: number) {
    super("Konnektör konfigürasyonu bu sırada değişti. Güncel eşlemeyi yeniden yükleyin.");
    this.name = "ConnectorMappingConflictError";
  }
}

const STALE_SYNC_AFTER_MS = 2 * 60 * 60 * 1000;
export const MIN_CONNECTOR_SCHEDULE_MINUTES = 5;
export const MAX_CONNECTOR_SCHEDULE_MINUTES = 525_600;

export type ConnectorSyncTrigger = "manual" | "scheduled";

interface ConnectorConfigDbRow {
  id: string;
  org_id: string;
  connector_id: string;
  name: string;
  config: ConnectorConfig;
  config_version: number;
  enabled: boolean;
  schedule_interval_minutes: number | null;
  next_run_at: string | Date | null;
  last_scheduled_at: string | Date | null;
  created_by: string;
  created_at: string | Date;
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function optionalIso(value: string | Date | null): string | null {
  return value === null ? null : iso(value);
}

function mapConnectorConfig(row: ConnectorConfigDbRow): ConnectorConfigRow {
  return {
    id: row.id,
    orgId: row.org_id,
    connectorId: row.connector_id,
    name: row.name,
    config: row.config,
    configVersion: Number(row.config_version),
    enabled: row.enabled,
    scheduleIntervalMinutes:
      row.schedule_interval_minutes === null ? null : Number(row.schedule_interval_minutes),
    nextRunAt: optionalIso(row.next_run_at),
    lastScheduledAt: optionalIso(row.last_scheduled_at),
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
  };
}

function validateScheduleInterval(intervalMinutes: number): number {
  if (
    !Number.isInteger(intervalMinutes) ||
    intervalMinutes < MIN_CONNECTOR_SCHEDULE_MINUTES ||
    intervalMinutes > MAX_CONNECTOR_SCHEDULE_MINUTES
  ) {
    throw new Error(
      `Senkron aralığı ${MIN_CONNECTOR_SCHEDULE_MINUTES}–${MAX_CONNECTOR_SCHEDULE_MINUTES} dakika arasında bir tam sayı olmalı.`
    );
  }
  return intervalMinutes;
}

function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

function fieldFingerprint(fields: CanonicalRecord["fields"]): string {
  return JSON.stringify(
    Object.keys(fields)
      .sort()
      .map((key) => [key, fields[key]])
  );
}

function timestampFingerprint(value: string | Date | null): string | null {
  if (value === null) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

export async function createConnectorConfig(params: {
  orgId: string;
  connectorId: string;
  name: string;
  config: ConnectorConfig;
  createdBy: string;
  scheduleIntervalMinutes?: number | null;
}): Promise<string> {
  await migrate();
  const id = randomBytes(8).toString("hex");
  const interval =
    params.scheduleIntervalMinutes === undefined || params.scheduleIntervalMinutes === null
      ? null
      : validateScheduleInterval(params.scheduleIntervalMinutes);
  const nextRunAt = interval === null ? null : addMinutes(new Date(), interval).toISOString();
  await getDb().transaction(async (tx) => {
    await tx.query(
      `INSERT INTO connector_configs
         (id, org_id, connector_id, name, config, created_by, schedule_interval_minutes, next_run_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        params.orgId,
        params.connectorId,
        params.name,
        JSON.stringify(params.config),
        params.createdBy,
        interval,
        nextRunAt,
      ]
    );
    await tx.query(
      `INSERT INTO connector_config_versions
         (id, org_id, config_id, version, config, change_summary, created_by)
       VALUES ($1, $2, $3, 1, $4, $5, $6)`,
      [
        randomBytes(8).toString("hex"),
        params.orgId,
        id,
        JSON.stringify(params.config),
        "Başlangıç konfigürasyonu.",
        params.createdBy,
      ]
    );
  });
  return id;
}

export async function listConnectorConfigs(orgId: string): Promise<ConnectorConfigRow[]> {
  await migrate();
  const r = await getDb().query<ConnectorConfigDbRow>(
    `SELECT id, org_id, connector_id, name, config, config_version, enabled,
            schedule_interval_minutes, next_run_at, last_scheduled_at,
            created_by, created_at
       FROM connector_configs WHERE org_id = $1 ORDER BY created_at DESC`,
    [orgId]
  );
  return r.rows.map(mapConnectorConfig);
}

export async function getConnectorConfig(
  orgId: string,
  id: string
): Promise<ConnectorConfigRow | null> {
  await migrate();
  const r = await getDb().query<ConnectorConfigDbRow>(
    `SELECT id, org_id, connector_id, name, config, config_version, enabled,
            schedule_interval_minutes, next_run_at, last_scheduled_at,
            created_by, created_at
       FROM connector_configs WHERE org_id = $1 AND id = $2`,
    [orgId, id]
  );
  const row = r.rows[0];
  if (!row) return null;
  return mapConnectorConfig(row);
}

export async function listConnectorConfigVersions(
  orgId: string,
  configId: string,
  limit = 20
): Promise<ConnectorConfigVersionRow[]> {
  await migrate();
  const r = await getDb().query<{
    id: string;
    config_id: string;
    version: number;
    config: ConnectorConfig;
    change_summary: string;
    source_run_id: string | null;
    approved_suggestions: MappingSuggestion[] | null;
    created_by: string;
    created_at: string | Date;
  }>(
    `SELECT id, config_id, version, config, change_summary, source_run_id,
            approved_suggestions, created_by, created_at
       FROM connector_config_versions
      WHERE org_id = $1 AND config_id = $2
      ORDER BY version DESC LIMIT $3`,
    [orgId, configId, Math.max(1, Math.min(100, Math.trunc(limit)))]
  );
  return r.rows.map((row) => ({
    id: row.id,
    configId: row.config_id,
    version: Number(row.version),
    config: row.config,
    changeSummary: row.change_summary,
    sourceRunId: row.source_run_id,
    approvedSuggestions: Array.isArray(row.approved_suggestions) ? row.approved_suggestions : [],
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
  }));
}

/**
 * Onaylanmış eşlemeyi iyimser sürüm kilidiyle yazar. Eski sürümü görmüş bir
 * istemci başka bir değişikliğin üzerine yazamaz. Yeni sürüm ve mevcut
 * konfigürasyon aynı transaction içinde güncellenir.
 */
export interface ConnectorKpiMappingEvidenceInput {
  industryKpiKey: string;
  definitionName: string;
  sourceRef: string;
  packId: string;
  packVersion: number;
  requiredFields: string[];
  sourceFieldMap: Record<string, string>;
}

function mappingEvidenceSignature(
  rows: Array<{
    industry_kpi_key: string;
    pack_id: string;
    pack_version: number;
    required_fields: unknown;
    source_field_map: Record<string, string>;
  }>
): string {
  return rows
    .map((row) => JSON.stringify({
      industryKpiKey: row.industry_kpi_key,
      packId: row.pack_id,
      packVersion: row.pack_version,
      requiredFields: row.required_fields,
      sourceFieldMap: Object.fromEntries(Object.entries(row.source_field_map ?? {}).sort(([a], [b]) => a.localeCompare(b))),
    }))
    .sort()
    .join("\n");
}

export async function approveConnectorMapping(params: {
  orgId: string;
  configId: string;
  expectedVersion: number;
  config: ConnectorConfig;
  changeSummary: string;
  sourceRunId?: string | null;
  approvedSuggestions?: MappingSuggestion[];
  kpiMappings?: ConnectorKpiMappingEvidenceInput[];
  mappingHash?: string;
  approvedById?: string;
  actor: string;
  audit: {
    type: string;
    summary: string;
    detail: string;
  };
  auditWriter?: (
    tx: Transaction,
    event: { orgId: string; actor: string; type: string; summary: string; detail: string }
  ) => Promise<string>;
}): Promise<{ configVersion: number; config: ConnectorConfig; mappingVersionId: string; mappedKpiCount: number } | null> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const current = await tx.query<{ config_version: number }>(
      `SELECT config_version FROM connector_configs
        WHERE org_id = $1 AND id = $2 FOR UPDATE`,
      [params.orgId, params.configId]
    );
    const row = current.rows[0];
    if (!row) return null;
    const currentVersion = Number(row.config_version);
    if (currentVersion !== params.expectedVersion) {
      throw new ConnectorMappingConflictError(currentVersion);
    }

    const previousConnectorEvidence = await tx.query<{ definition_id: string }>(
      "SELECT definition_id FROM kpi_definition_mapping_evidence WHERE org_id = $1 AND connector_config_id = $2 AND connector_config_version = $3",
      [params.orgId, params.configId, currentVersion]
    );

    const resolvedMappings: Array<{ definitionId: string; mapping: ConnectorKpiMappingEvidenceInput }> = [];
    for (const mapping of params.kpiMappings ?? []) {
      const definition = await tx.query<{ id: string }>(
        "SELECT id FROM kpi_definitions WHERE org_id = $1 AND source = 'industry-pack' AND source_ref = $2 AND name = $3 FOR UPDATE",
        [params.orgId, mapping.sourceRef, mapping.definitionName]
      );
      if (definition.rows[0]) {
        resolvedMappings.push({ definitionId: definition.rows[0].id, mapping });
      }
    }

    const affectedDefinitionIds = [...new Set([
      ...previousConnectorEvidence.rows.map((row) => row.definition_id),
      ...resolvedMappings.map((row) => row.definitionId),
    ])];
    const beforeEvidence = new Map<string, Array<{
      industry_kpi_key: string;
      pack_id: string;
      pack_version: number;
      required_fields: unknown;
      source_field_map: Record<string, string>;
    }>>();
    for (const definitionId of affectedDefinitionIds) {
      const existing = await tx.query<{
        industry_kpi_key: string;
        pack_id: string;
        pack_version: number;
        required_fields: unknown;
        source_field_map: Record<string, string>;
      }>(
        "SELECT e.industry_kpi_key, e.pack_id, e.pack_version, e.required_fields, e.source_field_map " +
        "FROM kpi_definition_mapping_evidence e JOIN connector_configs c " +
        "ON c.org_id = e.org_id AND c.id = e.connector_config_id AND c.config_version = e.connector_config_version " +
        "WHERE e.org_id = $1 AND e.definition_id = $2",
        [params.orgId, definitionId]
      );
      beforeEvidence.set(definitionId, existing.rows);
    }

    const nextVersion = currentVersion + 1;
    const mappingVersionId = randomBytes(8).toString("hex");
    const updated = await tx.query(
      `UPDATE connector_configs
          SET config = $3, config_version = $4, updated_at = now()
        WHERE org_id = $1 AND id = $2 AND config_version = $5`,
      [params.orgId, params.configId, JSON.stringify(params.config), nextVersion, currentVersion]
    );
    if (updated.affectedRows !== 1) {
      throw new ConnectorMappingConflictError(currentVersion);
    }

    await tx.query(
      `INSERT INTO connector_config_versions
         (id, org_id, config_id, version, config, change_summary, source_run_id,
          approved_suggestions, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        mappingVersionId,
        params.orgId,
        params.configId,
        nextVersion,
        JSON.stringify(params.config),
        params.changeSummary,
        params.sourceRunId ?? null,
        JSON.stringify(params.approvedSuggestions ?? []),
        params.actor,
      ]
    );
    for (const item of resolvedMappings) {
      await tx.query(
        "INSERT INTO kpi_definition_mapping_evidence " +
        "(id, org_id, definition_id, connector_config_id, connector_config_version_id, " +
        "connector_config_version, industry_kpi_key, pack_id, pack_version, required_fields, " +
        "source_field_map, mapping_hash, source_run_id, approved_by_id) " +
        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14)",
        [
          randomBytes(8).toString("hex"),
          params.orgId,
          item.definitionId,
          params.configId,
          mappingVersionId,
          nextVersion,
          item.mapping.industryKpiKey,
          item.mapping.packId,
          item.mapping.packVersion,
          JSON.stringify(item.mapping.requiredFields),
          JSON.stringify(item.mapping.sourceFieldMap),
          params.mappingHash ?? "",
          params.sourceRunId ?? null,
          params.approvedById ?? params.actor,
        ]
      );
    }

    let mappedKpiCount = 0;
    for (const definitionId of affectedDefinitionIds) {
      const after = await tx.query<{
        industry_kpi_key: string;
        pack_id: string;
        pack_version: number;
        required_fields: unknown;
        source_field_map: Record<string, string>;
      }>(
        "SELECT e.industry_kpi_key, e.pack_id, e.pack_version, e.required_fields, e.source_field_map " +
        "FROM kpi_definition_mapping_evidence e JOIN connector_configs c " +
        "ON c.org_id = e.org_id AND c.id = e.connector_config_id AND c.config_version = e.connector_config_version " +
        "WHERE e.org_id = $1 AND e.definition_id = $2",
        [params.orgId, definitionId]
      );
      const oldSignature = mappingEvidenceSignature(beforeEvidence.get(definitionId) ?? []);
      const newSignature = mappingEvidenceSignature(after.rows);
      if (newSignature !== oldSignature) {
        const nextState = after.rows.length > 0 ? "mapped" : "discovered";
        await tx.query(
          "UPDATE kpi_definitions SET governance_state = $3, approved_revision = NULL WHERE org_id = $1 AND id = $2",
          [params.orgId, definitionId, nextState]
        );
      } else if (after.rows.length > 0) {
        await tx.query(
          "UPDATE kpi_definitions SET governance_state = 'mapped' WHERE org_id = $1 AND id = $2 AND governance_state IN ('discovered','calculable')",
          [params.orgId, definitionId]
        );
      }
      if (after.rows.length > 0) mappedKpiCount++;
    }

    const writeAudit = params.auditWriter ?? recordAuditEventInTransaction;
    await writeAudit(tx, {
      orgId: params.orgId,
      actor: params.actor,
      type: params.audit.type,
      summary: params.audit.summary,
      detail: params.audit.detail,
    });
    return { configVersion: nextVersion, config: params.config, mappingVersionId, mappedKpiCount };
  });
}

export async function setConnectorSchedule(params: {
  orgId: string;
  configId: string;
  intervalMinutes: number | null;
  now?: Date;
}): Promise<ConnectorConfigRow | null> {
  await migrate();
  const interval =
    params.intervalMinutes === null
      ? null
      : validateScheduleInterval(params.intervalMinutes);
  const now = params.now ?? new Date();
  const nextRunAt = interval === null ? null : addMinutes(now, interval).toISOString();
  const r = await getDb().query<ConnectorConfigDbRow>(
    `UPDATE connector_configs
        SET schedule_interval_minutes = $3,
            next_run_at = $4,
            updated_at = now()
      WHERE org_id = $1 AND id = $2
      RETURNING id, org_id, connector_id, name, config, config_version, enabled,
                schedule_interval_minutes, next_run_at, last_scheduled_at,
                created_by, created_at`,
    [params.orgId, params.configId, interval, nextRunAt]
  );
  return r.rows[0] ? mapConnectorConfig(r.rows[0]) : null;
}

export async function listDueConnectorConfigs(params: {
  now: Date;
  limit: number;
  orgId?: string;
}): Promise<ConnectorConfigRow[]> {
  await migrate();
  const limit = Math.max(1, Math.min(50, Math.trunc(params.limit)));
  const columns = `id, org_id, connector_id, name, config, config_version, enabled,
                   schedule_interval_minutes, next_run_at, last_scheduled_at,
                   created_by, created_at`;
  const r = params.orgId
    ? await getDb().query<ConnectorConfigDbRow>(
        `SELECT ${columns}
           FROM connector_configs
          WHERE org_id = $1 AND enabled = true
            AND schedule_interval_minutes IS NOT NULL
            AND next_run_at IS NOT NULL AND next_run_at <= $2
          ORDER BY next_run_at ASC LIMIT $3`,
        [params.orgId, params.now.toISOString(), limit]
      )
    : await getDb().query<ConnectorConfigDbRow>(
        `SELECT ${columns}
           FROM connector_configs
          WHERE enabled = true
            AND schedule_interval_minutes IS NOT NULL
            AND next_run_at IS NOT NULL AND next_run_at <= $1
          ORDER BY next_run_at ASC LIMIT $2`,
        [params.now.toISOString(), limit]
      );
  return r.rows.map(mapConnectorConfig);
}

async function reclaimOrRejectActiveRun(
  tx: Transaction,
  params: { orgId: string; configId: string; now: Date }
): Promise<{ busyRunId: string | null; staleRunId: string | null }> {
  const active = await tx.query<{ id: string; started_at: string | Date }>(
    `SELECT id, started_at FROM connector_sync_runs
      WHERE org_id = $1 AND config_id = $2 AND status = 'running'
      ORDER BY started_at DESC LIMIT 1
      FOR UPDATE`,
    [params.orgId, params.configId]
  );
  const running = active.rows[0];
  if (!running) return { busyRunId: null, staleRunId: null };
  const startedAt = new Date(running.started_at).getTime();
  const stale = Number.isFinite(startedAt) && params.now.getTime() - startedAt > STALE_SYNC_AFTER_MS;
  if (!stale) return { busyRunId: running.id, staleRunId: null };
  // Süreç çöktüğünde kalan kilidi sınırsız süre canlı tutmayız; ancak
  // iki saatten kısa süren aktif bir çalıştırmayı ikinci istek gasbetmez.
  await tx.query(
    `UPDATE connector_sync_runs
        SET status = 'failed', finished_at = now(),
            error = COALESCE(error, 'Stale running sync reclaimed before a new run.')
      WHERE id = $1 AND org_id = $2 AND status = 'running'`,
    [running.id, params.orgId]
  );
  return { busyRunId: null, staleRunId: running.id };
}

export async function startSyncRun(
  orgId: string,
  configId: string,
  options: { trigger?: ConnectorSyncTrigger } = {}
): Promise<string> {
  await migrate();
  const db = getDb();
  return db.transaction(async (tx) => {
    // Aynı konnektörün başlangıç kontrolü ile run kaydı arasında yarış olmamalı.
    // Konfigürasyon satırı, ikinci isteği birinci tamamlanana kadar sıraya alır.
    const owned = await tx.query<{ id: string }>(
      "SELECT id FROM connector_configs WHERE id = $1 AND org_id = $2 FOR UPDATE",
      [configId, orgId]
    );
    if (!owned.rows[0]) {
      throw new Error("Konnektör konfigürasyonu bu organizasyona ait değil.");
    }

    const active = await reclaimOrRejectActiveRun(tx, { orgId, configId, now: new Date() });
    if (active.busyRunId) throw new ConnectorSyncBusyError(active.busyRunId);

    const id = randomBytes(8).toString("hex");
    await tx.query(
      `INSERT INTO connector_sync_runs (id, org_id, config_id, status, trigger)
       VALUES ($1, $2, $3, 'running', $4)`,
      [id, orgId, configId, options.trigger ?? "manual"]
    );
    return id;
  });
}

export interface ScheduledSyncClaim {
  runId: string | null;
  skippedReason: "not_due" | "busy" | null;
  nextRunAt: string | null;
}

/**
 * Zamanlayıcı için due konnektörü atomik olarak sahiplenir. `next_run_at`
 * çalıştırma başlamadan ilerletilir; böylece çöken bir süreç aynı kaydı her
 * tetiklemede yeniden başlatmaz. Aktif bir manuel/zamanlanmış çalıştırma varsa
 * yeni run açılmaz ve bir sonraki pencereye geçilir.
 */
export async function claimScheduledSyncRun(params: {
  orgId: string;
  configId: string;
  now?: Date;
}): Promise<ScheduledSyncClaim> {
  await migrate();
  const now = params.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const config = await tx.query<{
      id: string;
      enabled: boolean;
      schedule_interval_minutes: number | null;
      next_run_at: string | Date | null;
    }>(
      `SELECT id, enabled, schedule_interval_minutes, next_run_at
         FROM connector_configs
        WHERE org_id = $1 AND id = $2
        FOR UPDATE`,
      [params.orgId, params.configId]
    );
    const row = config.rows[0];
    if (
      !row ||
      !row.enabled ||
      row.schedule_interval_minutes === null ||
      row.next_run_at === null ||
      new Date(row.next_run_at).getTime() > now.getTime()
    ) {
      return {
        runId: null,
        skippedReason: "not_due" as const,
        nextRunAt: row?.next_run_at ? iso(row.next_run_at) : null,
      };
    }

    const interval = Number(row.schedule_interval_minutes);
    const nextRunAt = addMinutes(now, interval).toISOString();
    const active = await reclaimOrRejectActiveRun(tx, {
      orgId: params.orgId,
      configId: params.configId,
      now,
    });
    if (active.busyRunId) {
      await tx.query(
        `UPDATE connector_configs
            SET next_run_at = $3, updated_at = now()
          WHERE org_id = $1 AND id = $2`,
        [params.orgId, params.configId, nextRunAt]
      );
      return { runId: null, skippedReason: "busy" as const, nextRunAt };
    }

    await tx.query(
      `UPDATE connector_configs
          SET next_run_at = $3, last_scheduled_at = $4, updated_at = now()
        WHERE org_id = $1 AND id = $2`,
      [params.orgId, params.configId, nextRunAt, now.toISOString()]
    );
    const runId = randomBytes(8).toString("hex");
    await tx.query(
      `INSERT INTO connector_sync_runs (id, org_id, config_id, status, trigger)
       VALUES ($1, $2, $3, 'running', 'scheduled')`,
      [runId, params.orgId, params.configId]
    );
    return { runId, skippedReason: null, nextRunAt };
  });
}

export async function finishSyncRun(params: {
  orgId: string;
  runId: string;
  status: "success" | "failed";
  pages: number;
  readCount: number;
  writtenCount: number;
  skippedCount: number;
  rejectedCount?: number;
  checkpoint: string | null;
  error?: string | null;
  warnings?: string[];
  sourceSchema?: ObservedSourceField[];
  mappingSuggestions?: MappingSuggestion[];
  tx?: Transaction;
}): Promise<void> {
  if (!params.tx) await migrate();
  const db = params.tx ?? getDb();
  await db.query(
    `UPDATE connector_sync_runs
        SET status = $3, finished_at = now(), pages = $4, read_count = $5,
            written_count = $6, skipped_count = $7, rejected_count = $8,
            checkpoint = $9, error = $10, warnings = $11,
            source_schema = $12, mapping_suggestions = $13
      WHERE id = $1 AND org_id = $2`,
    [
      params.runId,
      params.orgId,
      params.status,
      params.pages,
      params.readCount,
      params.writtenCount,
      params.skippedCount,
      params.rejectedCount ?? 0,
      params.checkpoint,
      params.error ?? null,
      JSON.stringify(params.warnings ?? []),
      params.sourceSchema ? JSON.stringify(params.sourceSchema) : null,
      params.mappingSuggestions ? JSON.stringify(params.mappingSuggestions) : null,
    ]
  );
}

/** Idempotent kanonik kayıt yazımı: aynı (config, entity, external_id) güncellenir. */
/**
 * Kaynak sürüm politikası (connector_records):
 * - Geçerli `sourceUpdatedAt` olan kayıt yalnızca saklı sürümden **daha
 *   yeniyse** yazılır. Eski sürüm reddedilir (STALE_SOURCE_VERSION).
 * - Aynı zaman damgası + aynı içerik: değişiklik yok (idempotent tekrar).
 * - Aynı zaman damgası + farklı içerik: içerik özeti (jsonb md5) büyük olan
 *   kazanır. Sonuç geliş sırasından bağımsızdır; kaybeden sürüm
 *   SOURCE_VERSION_CONFLICT olarak izlenir.
 * - Zaman damgası olmayan kayıt, sürümlü saklı kaydı ezemez
 *   (UNVERSIONED_SOURCE_UPDATE). Kaynak hiç sürüm vermiyorsa (saklı kayıt da
 *   sürümsüz) son yazan kazanır: sıralamayı kanıtlayacak bilgi yoktur.
 * - Ayrıştırılamayan zaman damgası kaydı yazdırmaz (INVALID_SOURCE_TIMESTAMP).
 * Karşılaştırma tek bir `INSERT … ON CONFLICT DO UPDATE … WHERE` içinde
 * yapılır. PostgreSQL çakışan satırı kilitleyip koşulu en son işlenmiş
 * sürüme göre değerlendirir, bu yüzden eşzamanlı senkronlar eski sürümü
 * yazamaz.
 */
export type SourceVersionRejectionCode =
  | "STALE_SOURCE_VERSION"
  | "SOURCE_VERSION_CONFLICT"
  | "UNVERSIONED_SOURCE_UPDATE"
  | "INVALID_SOURCE_TIMESTAMP";

export interface SourceVersionRejection {
  entity: CanonicalRecord["entity"];
  externalId: string;
  code: SourceVersionRejectionCode;
  incomingSourceUpdatedAt: string | null;
  storedSourceUpdatedAt: string | null;
}

export interface CanonicalUpsertResult {
  /** Saklı güncel sürümle eşleşen kayıtlar (yazılan + değişmeyen tekrar). */
  written: number;
  /** Değişmeden yeniden gelen kayıt sayısı (written içinde). */
  unchanged: number;
  /**
   * Sonraki aşamalara (KPI, bütünlük) geçecek kayıtlar: yazıldığı anda güncel
   * olan her sürüm, geliş sırasıyla (aynı kaydın tarihli sürümleri geçerli
   * gözlemlerdir). Reddedilen eski/çelişen sürümler buraya girmez.
   */
  accepted: CanonicalRecord[];
  rejected: SourceVersionRejection[];
}

function normalizeSourceTimestamp(value: string | null): { ok: true; iso: string | null } | { ok: false } {
  if (value === null || value === undefined || String(value).trim() === "") return { ok: true, iso: null };
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? { ok: false } : { ok: true, iso: parsed.toISOString() };
}

const REJECTION_REASON: Record<SourceVersionRejectionCode, string> = {
  STALE_SOURCE_VERSION: "Gelen kayıt sürümü saklı sürümden eski; güncel kayıt korunarak reddedildi.",
  SOURCE_VERSION_CONFLICT:
    "Aynı kaynak zaman damgasında farklı içerik geldi; deterministik içerik özeti kuralıyla saklı sürüm korundu.",
  UNVERSIONED_SOURCE_UPDATE: "Zaman damgası olmayan kayıt sürümlü saklı kaydı güncelleyemez.",
  INVALID_SOURCE_TIMESTAMP: "Kaynak güncelleme zamanı ayrıştırılamadı; kayıt yazılmadı.",
};

export async function upsertCanonicalRecords(
  orgId: string,
  configId: string,
  records: CanonicalRecord[],
  tx?: Transaction,
  options: { runId?: string } = {}
): Promise<number> {
  return (await upsertCanonicalRecordsVersioned(orgId, configId, records, tx, options)).written;
}

const BULK_CHUNK = 2_000;

export async function upsertCanonicalRecordsVersioned(
  orgId: string,
  configId: string,
  records: CanonicalRecord[],
  tx?: Transaction,
  /** forceSequential: yalnızca testte; toplu yolun sıralı yolla eşdeğerliğini doğrular. */
  options: { runId?: string; forceSequential?: boolean; skipUnchanged?: boolean } = {}
): Promise<CanonicalUpsertResult> {
  const result: CanonicalUpsertResult = { written: 0, unchanged: 0, accepted: [], rejected: [] };
  if (records.length === 0) return result;
  if (!tx) await migrate();
  const write = async (executor: Transaction) => {
    const owned = await executor.query<{ id: string }>(
      "SELECT id FROM connector_configs WHERE id = $1 AND org_id = $2",
      [configId, orgId]
    );
    if (!owned.rows[0]) {
      throw new Error("Konnektör konfigürasyonu bu organizasyona ait değil.");
    }
    const reject = async (
      record: CanonicalRecord,
      code: SourceVersionRejectionCode,
      incoming: string | null,
      stored: string | null
    ) => {
      result.rejected.push({
        entity: record.entity,
        externalId: record.externalId,
        code,
        incomingSourceUpdatedAt: incoming,
        storedSourceUpdatedAt: stored,
      });
      // Aynı reddin tekrar işlenmesi yeni inceleme kaydı açmaz.
      const pending = await executor.query<{ id: string }>(
        `SELECT id FROM data_quality_issues
          WHERE org_id = $1 AND source = $2 AND code = $3 AND source_ref = $4 AND status = 'pending'
            AND entity = $5 AND payload->>'incomingSourceUpdatedAt' IS NOT DISTINCT FROM $6
          LIMIT 1`,
        [orgId, `connector:${configId}`, code, record.externalId, record.entity, incoming]
      );
      if (pending.rows[0]) return;
      await quarantineIssue({
        orgId,
        source: `connector:${configId}`,
        entity: record.entity,
        sourceRef: record.externalId,
        code,
        connectorRunId: options.runId ?? null,
        reason: REJECTION_REASON[code],
        payload: { incomingSourceUpdatedAt: incoming, storedSourceUpdatedAt: stored },
        tx: executor,
      });
    };

    /** Koşullu upsert'in atladığı satırı sıralı yoldakiyle aynı biçimde sınıflandırır. */
    const classifySkipped = async (record: CanonicalRecord, recordData: unknown): Promise<"unchanged" | "rejected"> => {
      const stored = await executor.query<{
        data: { fields?: CanonicalRecord["fields"] } | string;
        source_updated_at: string | Date | null;
      }>(
        `SELECT data, source_updated_at FROM connector_records
          WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND external_id = $4`,
        [orgId, configId, record.entity, record.externalId]
      );
      const row = stored.rows[0];
      const storedData = typeof row?.data === "string" ? JSON.parse(row.data) : row?.data;
      const storedAt = timestampFingerprint(row?.source_updated_at ?? null);
      if (storedAt === record.sourceUpdatedAt && fieldFingerprint(storedData?.fields ?? {}) === fieldFingerprint(record.fields)) {
        return "unchanged";
      }
      if (record.sourceUpdatedAt !== null) {
        const replay = await executor.query<{ found: number }>(
          `SELECT 1 AS found FROM connector_record_history
            WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND external_id = $4
              AND source_updated_at = $5 AND data = $6::jsonb
            LIMIT 1`,
          [orgId, configId, record.entity, record.externalId, record.sourceUpdatedAt, JSON.stringify(recordData)]
        );
        if (replay.rows[0]) return "unchanged";
      }
      const code: SourceVersionRejectionCode =
        record.sourceUpdatedAt === null
          ? "UNVERSIONED_SOURCE_UPDATE"
          : storedAt === record.sourceUpdatedAt
            ? "SOURCE_VERSION_CONFLICT"
            : "STALE_SOURCE_VERSION";
      await reject(record, code, record.sourceUpdatedAt, storedAt);
      return "rejected";
    };

    const writeBulk = async (ex: Transaction, records: CanonicalRecord[]) => {
      const key = (entity: string, externalId: string) => `${entity}\u001f${externalId}`;
      const valid: { index: number; record: CanonicalRecord; recordData: unknown }[] = [];
      const invalid = new Map<number, CanonicalRecord>();
      records.forEach((inputRecord, index) => {
        const normalized = normalizeSourceTimestamp(inputRecord.sourceUpdatedAt);
        if (!normalized.ok) {
          invalid.set(index, inputRecord);
          return;
        }
        const record: CanonicalRecord = { ...inputRecord, sourceUpdatedAt: normalized.iso };
        valid.push({ index, record, recordData: { contractVersion: CANONICAL_CONTRACT_VERSION, fields: record.fields } });
      });
      const entities = valid.map((v) => v.record.entity);
      const externalIds = valid.map((v) => v.record.externalId);

      const previousRows = valid.length
        ? await ex.query<{
            entity: string;
            external_id: string;
            data: { fields?: CanonicalRecord["fields"] };
            source_updated_at: string | Date | null;
          }>(
            `SELECT r.entity, r.external_id, r.data, r.source_updated_at
               FROM connector_records r
               JOIN unnest($3::text[], $4::text[]) AS k(entity, external_id)
                 ON r.entity = k.entity AND r.external_id = k.external_id
              WHERE r.org_id = $1 AND r.config_id = $2
              FOR UPDATE OF r`,
            [orgId, configId, entities, externalIds]
          )
        : { rows: [] };
      const previousByKey = new Map(previousRows.rows.map((r) => [key(r.entity, r.external_id), r]));

      // İçerik aynıysa ve gelen sürüm eski değilse satıra hiç dokunulmaz (bkz. SqlConnectorConfig.skipUnchanged).
      const same = new Set<string>();
      if (options.skipUnchanged) {
        for (const { record } of valid) {
          const k = key(record.entity, record.externalId);
          const previous = previousByKey.get(k);
          if (!previous || fieldFingerprint(previous.data?.fields ?? {}) !== fieldFingerprint(record.fields)) continue;
          const stored = timestampFingerprint(previous.source_updated_at);
          if (stored === null ? record.sourceUpdatedAt === null : record.sourceUpdatedAt !== null && record.sourceUpdatedAt >= stored) same.add(k);
        }
      }
      const toWrite = valid.filter((v) => !same.has(key(v.record.entity, v.record.externalId)));

      const upserted = toWrite.length
        ? await ex.query<{ entity: string; external_id: string }>(
            `INSERT INTO connector_records
               (id, org_id, config_id, entity, external_id, data, source_updated_at)
             SELECT k.id, $1, $2, k.entity, k.external_id, k.data::jsonb, k.source_updated_at::timestamptz
               FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
                    AS k(id, entity, external_id, data, source_updated_at)
             ON CONFLICT (org_id, config_id, entity, external_id)
             DO UPDATE SET data = EXCLUDED.data, source_updated_at = EXCLUDED.source_updated_at, synced_at = now()
              WHERE connector_records.source_updated_at IS NULL
                 OR EXCLUDED.source_updated_at > connector_records.source_updated_at
                 OR (EXCLUDED.source_updated_at = connector_records.source_updated_at
                     AND md5(EXCLUDED.data::text) > md5(connector_records.data::text))
             RETURNING entity, external_id`,
            [
              orgId,
              configId,
              toWrite.map(() => randomBytes(8).toString("hex")),
              toWrite.map((v) => v.record.entity),
              toWrite.map((v) => v.record.externalId),
              toWrite.map((v) => JSON.stringify(v.recordData)),
              toWrite.map((v) => v.record.sourceUpdatedAt),
            ]
          )
        : { rows: [] };
      const written = new Set(upserted.rows.map((r) => key(r.entity, r.external_id)));

      const linkRows = written.size
        ? await ex.query<{
            entity: string;
            source_external_id: string;
            canonical_entity_id: string;
            match_strategy: EntityMatchStrategy;
            match_confidence: number;
          }>(
            `SELECT l.entity, l.source_external_id, l.canonical_entity_id, l.match_strategy, l.match_confidence
               FROM canonical_entity_links l
               JOIN unnest($3::text[], $4::text[]) AS k(entity, external_id)
                 ON l.entity = k.entity AND l.source_external_id = k.external_id
              WHERE l.org_id = $1 AND l.source_config_id = $2`,
            [orgId, configId, entities, externalIds]
          )
        : { rows: [] };
      const linkByKey = new Map(linkRows.rows.map((r) => [key(r.entity, r.source_external_id), r]));

      const validByIndex = new Map(valid.map((v) => [v.index, v]));
      const links: ReturnType<typeof buildCanonicalEntityLink>[] = [];
      const history: { record: CanonicalRecord; canonicalEntityId: string; data: string }[] = [];
      for (let index = 0; index < records.length; index++) {
        const bad = invalid.get(index);
        if (bad) {
          await reject(bad, "INVALID_SOURCE_TIMESTAMP", String(bad.sourceUpdatedAt), null);
          continue;
        }
        const { record, recordData } = validByIndex.get(index)!;
        const k = key(record.entity, record.externalId);
        if (same.has(k)) {
          result.unchanged++;
          result.written++;
          result.accepted.push(record);
          continue;
        }
        if (!written.has(k)) {
          if ((await classifySkipped(record, recordData)) === "unchanged") {
            result.unchanged++;
            result.written++;
            result.accepted.push(record);
          }
          continue;
        }
        result.accepted.push(record);
        const proposedLink = buildCanonicalEntityLink(orgId, configId, record);
        const current = linkByKey.get(k);
        let link = proposedLink;
        if (current) {
          const currentStrong = current.match_strategy === "email" || current.match_strategy === "sku";
          const proposedStrong = proposedLink.matchStrategy === "email" || proposedLink.matchStrategy === "sku";
          const identityChanged = current.canonical_entity_id !== proposedLink.canonicalEntityId;
          if (currentStrong && (!proposedStrong || identityChanged)) {
            if (proposedStrong && identityChanged) {
              const existingIssue = await ex.query<{ id: string }>(
                `SELECT id FROM data_quality_issues
                  WHERE org_id = $1 AND source = $2 AND code = 'IDENTITY_LINK_CONFLICT'
                    AND source_ref = $3 AND status = 'pending'
                  LIMIT 1`,
                [orgId, `connector:${configId}`, record.externalId]
              );
              if (!existingIssue.rows[0]) {
                await quarantineIssue({
                  orgId,
                  source: `connector:${configId}`,
                  entity: record.entity,
                  sourceRef: record.externalId,
                  code: "IDENTITY_LINK_CONFLICT",
                  connectorRunId: options.runId ?? null,
                  reason:
                    "Kaynak kaydın güçlü kimliği önceki bağlantıdan farklı. Otomatik kimlik değişimi durduruldu; inceleme gerekiyor.",
                  payload: {
                    previousCanonicalEntityId: current.canonical_entity_id,
                    proposedCanonicalEntityId: proposedLink.canonicalEntityId,
                    previousStrategy: current.match_strategy,
                    proposedStrategy: proposedLink.matchStrategy,
                  },
                  tx: ex,
                });
              }
            }
            link = {
              ...link,
              canonicalEntityId: current.canonical_entity_id,
              matchStrategy: current.match_strategy,
              matchConfidence: Number(current.match_confidence),
            };
          }
        }
        links.push(link);
        const previous = previousByKey.get(k);
        const recordChanged =
          !previous ||
          fieldFingerprint(previous.data?.fields ?? {}) !== fieldFingerprint(record.fields) ||
          timestampFingerprint(previous.source_updated_at) !== timestampFingerprint(record.sourceUpdatedAt) ||
          current?.canonical_entity_id !== link.canonicalEntityId;
        if (recordChanged) {
          history.push({ record, canonicalEntityId: link.canonicalEntityId, data: JSON.stringify(recordData) });
        }
        result.written++;
      }

      if (links.length) {
        await ex.query(
          `INSERT INTO canonical_entity_links
             (id, org_id, canonical_entity_id, entity, source_config_id,
              source_external_id, match_strategy, match_confidence)
           SELECT k.id, $1, k.canonical_entity_id, k.entity, k.source_config_id,
                  k.source_external_id, k.match_strategy, k.match_confidence
             FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::float8[])
                  AS k(id, canonical_entity_id, entity, source_config_id, source_external_id, match_strategy, match_confidence)
           ON CONFLICT (org_id, source_config_id, entity, source_external_id)
           DO UPDATE SET canonical_entity_id = EXCLUDED.canonical_entity_id,
                         match_strategy = EXCLUDED.match_strategy,
                         match_confidence = EXCLUDED.match_confidence,
                         resolved_at = now()`,
          [
            orgId,
            links.map((l) => l.id),
            links.map((l) => l.canonicalEntityId),
            links.map((l) => l.entity),
            links.map((l) => l.sourceConfigId),
            links.map((l) => l.sourceExternalId),
            links.map((l) => l.matchStrategy),
            links.map((l) => l.matchConfidence),
          ]
        );
      }
      if (history.length) {
        await ex.query(
          `INSERT INTO connector_record_history
             (id, org_id, config_id, entity, external_id, canonical_entity_id, data, source_updated_at)
           SELECT k.id, $1, $2, k.entity, k.external_id, k.canonical_entity_id, k.data::jsonb, k.source_updated_at::timestamptz
             FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
                  AS k(id, entity, external_id, canonical_entity_id, data, source_updated_at)`,
          [
            orgId,
            configId,
            history.map(() => randomBytes(8).toString("hex")),
            history.map((h) => h.record.entity),
            history.map((h) => h.record.externalId),
            history.map((h) => h.canonicalEntityId),
            history.map((h) => h.data),
            history.map((h) => h.record.sourceUpdatedAt),
          ]
        );
      }
    };

    // Hızlı yol: aynı turda tekrar eden kimlik yoksa okuma ve yazmalar toplu
    // yapılır (kayıt başına 5 sorgu yerine tur başına ~5 sorgu). Karar mantığı
    // aynıdır; koşulu tutmayan nadir satırlar aşağıdaki sıralı yolla aynı
    // biçimde sınıflandırılır. Tekrar eden kimlikte sıralı yol kullanılır.
    const keys = new Set(records.map((r) => `${r.entity}\u001f${r.externalId}`));
    if (!options.forceSequential && keys.size === records.length && records.length > 1) {
      // Parça parça: büyük katalogda tek sorgu gömülü veritabanını uzun süre kilitlemesin.
      for (let i = 0; i < records.length; i += BULK_CHUNK) await writeBulk(executor, records.slice(i, i + BULK_CHUNK));
      return;
    }

    for (const inputRecord of records) {
      const normalized = normalizeSourceTimestamp(inputRecord.sourceUpdatedAt);
      if (!normalized.ok) {
        await reject(inputRecord, "INVALID_SOURCE_TIMESTAMP", String(inputRecord.sourceUpdatedAt), null);
        continue;
      }
      const record: CanonicalRecord = { ...inputRecord, sourceUpdatedAt: normalized.iso };
      const existingRecord = await executor.query<{
        data: { fields?: CanonicalRecord["fields"] };
        source_updated_at: string | Date | null;
      }>(
        `SELECT data, source_updated_at FROM connector_records
          WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND external_id = $4
          FOR UPDATE`,
        [orgId, configId, record.entity, record.externalId]
      );
      const recordData = { contractVersion: CANONICAL_CONTRACT_VERSION, fields: record.fields };
      const upserted = await executor.query<{ id: string }>(
        `INSERT INTO connector_records
           (id, org_id, config_id, entity, external_id, data, source_updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (org_id, config_id, entity, external_id)
         DO UPDATE SET data = EXCLUDED.data, source_updated_at = EXCLUDED.source_updated_at, synced_at = now()
          WHERE connector_records.source_updated_at IS NULL
             OR EXCLUDED.source_updated_at > connector_records.source_updated_at
             OR (EXCLUDED.source_updated_at = connector_records.source_updated_at
                 AND md5(EXCLUDED.data::text) > md5(connector_records.data::text))
         RETURNING id`,
        [
          randomBytes(8).toString("hex"),
          orgId,
          configId,
          record.entity,
          record.externalId,
          JSON.stringify(recordData),
          record.sourceUpdatedAt,
        ]
      );
      if (!upserted.rows[0]) {
        // Koşul sağlanmadı: saklı sürüm korunur. Nedeni kilitli güncel satırdan.
        const stored = await executor.query<{
          data: { fields?: CanonicalRecord["fields"] } | string;
          source_updated_at: string | Date | null;
        }>(
          `SELECT data, source_updated_at FROM connector_records
            WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND external_id = $4`,
          [orgId, configId, record.entity, record.externalId]
        );
        const row = stored.rows[0];
        const storedData = typeof row?.data === "string" ? JSON.parse(row.data) : row?.data;
        const storedAt = timestampFingerprint(row?.source_updated_at ?? null);
        if (storedAt === record.sourceUpdatedAt && fieldFingerprint(storedData?.fields ?? {}) === fieldFingerprint(record.fields)) {
          // Aynı sürümün tekrar işlenmesi: değişiklik yok, kayıt günceldir.
          result.unchanged++;
          result.written++;
          result.accepted.push(record);
          continue;
        }
        if (record.sourceUpdatedAt !== null) {
          // Daha önce kabul edilmiş tarihli bir sürümün yeniden işlenmesi (ör. aynı
          // dosyanın tekrar yüklenmesi) eski veri gelişi değildir: geçmişte aynı
          // zaman damgası ve içerikle kayıtlıysa değişiklik yok sayılır.
          const replay = await executor.query<{ found: number }>(
            `SELECT 1 AS found FROM connector_record_history
              WHERE org_id = $1 AND config_id = $2 AND entity = $3 AND external_id = $4
                AND source_updated_at = $5 AND data = $6::jsonb
              LIMIT 1`,
            [orgId, configId, record.entity, record.externalId, record.sourceUpdatedAt, JSON.stringify(recordData)]
          );
          if (replay.rows[0]) {
            result.unchanged++;
            result.written++;
            result.accepted.push(record);
            continue;
          }
        }
        const code: SourceVersionRejectionCode =
          record.sourceUpdatedAt === null
            ? "UNVERSIONED_SOURCE_UPDATE"
            : storedAt === record.sourceUpdatedAt
              ? "SOURCE_VERSION_CONFLICT"
              : "STALE_SOURCE_VERSION";
        await reject(record, code, record.sourceUpdatedAt, storedAt);
        continue;
      }
      result.accepted.push(record);

      const proposedLink = buildCanonicalEntityLink(orgId, configId, record);
      const currentLink = await executor.query<{
        canonical_entity_id: string;
        match_strategy: EntityMatchStrategy;
        match_confidence: number;
      }>(
        `SELECT canonical_entity_id, match_strategy, match_confidence
           FROM canonical_entity_links
          WHERE org_id = $1 AND source_config_id = $2 AND entity = $3 AND source_external_id = $4`,
        [orgId, configId, record.entity, record.externalId]
      );
      const current = currentLink.rows[0];
      let link = proposedLink;

      if (current) {
        const currentStrong = current.match_strategy === "email" || current.match_strategy === "sku";
        const proposedStrong =
          proposedLink.matchStrategy === "email" || proposedLink.matchStrategy === "sku";
        const identityChanged = current.canonical_entity_id !== proposedLink.canonicalEntityId;

        // Güçlü kimlik, sonraki bir kaynak kaydında e-posta/SKU kaybolduğunda
        // kaynak-kapsamlı kimliğe gerilemez. Aynı kaynak kaydının güçlü kimliği
        // değişirse otomatik yeniden bağlama yapılmaz; inceleme kaydı açılır.
        if (currentStrong && (!proposedStrong || identityChanged)) {
          if (proposedStrong && identityChanged) {
            const existingIssue = await executor.query<{ id: string }>(
              `SELECT id FROM data_quality_issues
                WHERE org_id = $1 AND source = $2 AND code = 'IDENTITY_LINK_CONFLICT'
                  AND source_ref = $3 AND status = 'pending'
                LIMIT 1`,
              [orgId, `connector:${configId}`, record.externalId]
            );
            if (!existingIssue.rows[0]) {
              await quarantineIssue({
                orgId,
                source: `connector:${configId}`,
                entity: record.entity,
                sourceRef: record.externalId,
                code: "IDENTITY_LINK_CONFLICT",
                connectorRunId: options.runId ?? null,
                reason:
                  "Kaynak kaydın güçlü kimliği önceki bağlantıdan farklı. Otomatik kimlik değişimi durduruldu; inceleme gerekiyor.",
                payload: {
                  previousCanonicalEntityId: current.canonical_entity_id,
                  proposedCanonicalEntityId: proposedLink.canonicalEntityId,
                  previousStrategy: current.match_strategy,
                  proposedStrategy: proposedLink.matchStrategy,
                },
                tx: executor,
              });
            }
          }
          link = {
            ...link,
            canonicalEntityId: current.canonical_entity_id,
            matchStrategy: current.match_strategy,
            matchConfidence: Number(current.match_confidence),
          };
        }
      }

      await executor.query(
        `INSERT INTO canonical_entity_links
           (id, org_id, canonical_entity_id, entity, source_config_id,
            source_external_id, match_strategy, match_confidence)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (org_id, source_config_id, entity, source_external_id)
         DO UPDATE SET canonical_entity_id = EXCLUDED.canonical_entity_id,
                       match_strategy = EXCLUDED.match_strategy,
                       match_confidence = EXCLUDED.match_confidence,
                       resolved_at = now()`,
        [
          link.id,
          orgId,
          link.canonicalEntityId,
          link.entity,
          link.sourceConfigId,
          link.sourceExternalId,
          link.matchStrategy,
          link.matchConfidence,
        ]
      );
      const previous = existingRecord.rows[0];
      const recordChanged =
        !previous ||
        fieldFingerprint(previous.data?.fields ?? {}) !== fieldFingerprint(record.fields) ||
        timestampFingerprint(previous.source_updated_at) !==
          timestampFingerprint(record.sourceUpdatedAt) ||
        current?.canonical_entity_id !== link.canonicalEntityId;
      if (recordChanged) {
        await executor.query(
          `INSERT INTO connector_record_history
             (id, org_id, config_id, entity, external_id, canonical_entity_id,
              data, source_updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            randomBytes(8).toString("hex"),
            orgId,
            configId,
            record.entity,
            record.externalId,
            link.canonicalEntityId,
            JSON.stringify(recordData),
            record.sourceUpdatedAt,
          ]
        );
      }
      result.written++;
    }
  };
  if (tx) {
    await write(tx);
  } else {
    await getDb().transaction(write);
  }
  return result;
}

export async function getLastCheckpoint(orgId: string, configId: string): Promise<string | null> {
  await migrate();
  const r = await getDb().query<{ checkpoint: string | null }>(
    `SELECT checkpoint FROM connector_sync_runs
      WHERE org_id = $1 AND config_id = $2 AND status = 'success'
      ORDER BY finished_at DESC NULLS LAST LIMIT 1`,
    [orgId, configId]
  );
  return r.rows[0]?.checkpoint ?? null;
}

export async function listSyncRuns(
  orgId: string,
  configId: string,
  limit = 20
): Promise<SyncRunRow[]> {
  await migrate();
  const r = await getDb().query<{
    id: string;
    config_id: string;
    status: string;
    trigger: ConnectorSyncTrigger;
    started_at: string | Date;
    finished_at: string | Date | null;
    pages: number;
    read_count: number;
    written_count: number;
    skipped_count: number;
    rejected_count: number;
    checkpoint: string | null;
    error: string | null;
    warnings: string[] | null;
    source_schema: ObservedSourceField[] | null;
    mapping_suggestions: MappingSuggestion[] | null;
    intelligence_status: string | null;
    intelligence_detail: Record<string, unknown> | null;
    intelligence_finished_at: string | Date | null;
  }>(
    `SELECT id, config_id, status, trigger, started_at, finished_at, pages, read_count,
            written_count, skipped_count, rejected_count, checkpoint, error, warnings,
            source_schema, mapping_suggestions, intelligence_status, intelligence_detail,
            intelligence_finished_at
       FROM connector_sync_runs WHERE org_id = $1 AND config_id = $2
      ORDER BY started_at DESC LIMIT $3`,
    [orgId, configId, limit]
  );
  return r.rows.map((row) => ({
    id: row.id,
    configId: row.config_id,
    status: row.status,
    trigger: row.trigger === "scheduled" ? "scheduled" : "manual",
    startedAt: iso(row.started_at),
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
    pages: Number(row.pages),
    readCount: Number(row.read_count),
    writtenCount: Number(row.written_count),
    skippedCount: Number(row.skipped_count),
    rejectedCount: Number(row.rejected_count),
    checkpoint: row.checkpoint,
    error: row.error,
    warnings: Array.isArray(row.warnings) ? row.warnings : [],
    sourceSchema: Array.isArray(row.source_schema) ? row.source_schema : [],
    mappingSuggestions: Array.isArray(row.mapping_suggestions) ? row.mapping_suggestions : [],
    intelligenceStatus:
      row.intelligence_status === "success" ||
      row.intelligence_status === "skipped" ||
      row.intelligence_status === "failed"
        ? row.intelligence_status
        : null,
    intelligenceDetail: row.intelligence_detail ?? null,
    intelligenceFinishedAt: row.intelligence_finished_at ? iso(row.intelligence_finished_at) : null,
  }));
}

/**
 * Senkron commit edildikten sonra çalışan zekâ hattının sonucunu çalıştırma
 * kaydına yazar. Yalnızca başarılı (commit edilmiş) çalıştırmaya yazılır;
 * kaynak verisi/checkpoint değişmez.
 */
export async function recordSyncIntelligence(params: {
  orgId: string;
  runId: string;
  status: SyncIntelligenceStatus;
  detail: Record<string, unknown>;
}): Promise<void> {
  await migrate();
  await getDb().query(
    `UPDATE connector_sync_runs
        SET intelligence_status = $3, intelligence_detail = $4::jsonb, intelligence_finished_at = now()
      WHERE id = $1 AND org_id = $2 AND status = 'success'`,
    [params.runId, params.orgId, params.status, JSON.stringify(params.detail)]
  );
}

export async function countRecordsByEntity(
  orgId: string,
  configId: string
): Promise<{ entity: string; count: number }[]> {
  await migrate();
  const r = await getDb().query<{ entity: string; count: number }>(
    `SELECT entity, count(*)::int AS count FROM connector_records
      WHERE org_id = $1 AND config_id = $2 GROUP BY entity ORDER BY entity`,
    [orgId, configId]
  );
  return r.rows.map((row) => ({ entity: row.entity, count: Number(row.count) }));
}
