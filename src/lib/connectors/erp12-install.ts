import { getDb, migrate } from "@/lib/db/client";
import {
  ConnectorSyncBusyError,
  createConnectorConfig,
  getConnectorConfig,
  listConnectorConfigs,
  startSyncRun,
} from "@/lib/db/repos/connectors";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { executeConnectorSync } from "./sync-execution";
import { connectorConfigSecretErrors } from "./secret-policy";
import { getAdapter } from "./registry";
import {
  ERP12_CONNECTION_ENV,
  ERP12_SALES_BATCH_ROWS,
  ERP12_TEMPLATES,
  type Erp12ConnectorTemplate,
} from "./templates/erp12-sqlserver";
import type { SqlConnectorConfig } from "./types";

/**
 * Masaüstü ERP12 kurulumu: şablondaki üç salt okunur SQL Server bağlantısını tek kurumlu
 * masaüstü kurulumunun kök kurumunda oluşturur ve ilk aktarımı arka planda yürütür.
 * Kullanıcı rolüne bağlı değildir; yalnızca masaüstü ana sürecinin o açılışa özel
 * anahtarıyla çağrılır (bkz. /api/desktop/erp12).
 */

export const ERP12_ACTOR = "ABYS masaüstü (ERP12 kurulumu)";

export type Erp12InstallErrorCode = "no_org" | "multiple_orgs" | "invalid_template";

/** Kurulumun başlatılamama nedeni (makine kodu; masaüstü penceresi metne çevirir). */
export class Erp12InstallError extends Error {
  constructor(readonly code: Erp12InstallErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "Erp12InstallError";
  }
}
const MAX_SALES_ROUNDS = 400;

export type Erp12StepStatus = "pending" | "running" | "done" | "failed";

export interface Erp12InstallProgress {
  state: "idle" | "running" | "done" | "failed";
  orgId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  steps: Record<Erp12ConnectorTemplate["key"], { status: Erp12StepStatus; rounds: number; written: number; lastDate: string | null }>;
  error: string | null;
}

type Registry = { __abysErp12Progress?: Erp12InstallProgress };

function emptyProgress(): Erp12InstallProgress {
  const step = () => ({ status: "pending" as const, rounds: 0, written: 0, lastDate: null });
  return {
    state: "idle",
    orgId: null,
    startedAt: null,
    finishedAt: null,
    steps: { products: step(), inventory: step(), sales: step() },
    error: null,
  };
}

export function getErp12Progress(): Erp12InstallProgress {
  const registry = globalThis as Registry;
  return structuredClone(registry.__abysErp12Progress ?? emptyProgress());
}

/** Masaüstü tek kurumludur: kök (üst kurumu olmayan) kurum tam olarak bir tane olmalı. */
export async function resolveDesktopOrgId(): Promise<string> {
  await migrate();
  const db = getDb();
  // parent_id Migration 18 ile gelir; onaylanmamış kurulumda tüm kurumlar köktür.
  const hierarchy = await db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_name = 'organizations' AND column_name = 'parent_id'`
  );
  const roots = await db.query<{ id: string }>(
    Number(hierarchy.rows[0]?.n ?? 0) > 0
      ? "SELECT id FROM organizations WHERE parent_id IS NULL ORDER BY created_at ASC LIMIT 2"
      : "SELECT id FROM organizations ORDER BY created_at ASC LIMIT 2"
  );
  if (roots.rows.length === 0) throw new Erp12InstallError("no_org");
  if (roots.rows.length > 1) throw new Erp12InstallError("multiple_orgs");
  return roots.rows[0].id;
}

/** Eksik bağlantıları oluşturur (adına göre; tekrar çağrılması güvenlidir). */
export async function ensureErp12Connectors(orgId: string): Promise<Record<Erp12ConnectorTemplate["key"], string>> {
  const existing = await listConnectorConfigs(orgId);
  const ids = {} as Record<Erp12ConnectorTemplate["key"], string>;
  for (const template of ERP12_TEMPLATES) {
    // Ada değil işleve göre eşleştirilir: elle/betikle (ASCII adla) kurulmuş bağlantılar
    // yeniden kullanılır, aynı veri ikinci bir bağlantıyla çift sayılmaz.
    const found = existing.find((c) => {
      const cfg = c.config as Partial<SqlConnectorConfig>;
      return (
        c.connectorId === "sqlserver" &&
        cfg.kind === "sql" &&
        cfg.entity === template.config.entity &&
        cfg.connectionStringEnvVar === ERP12_CONNECTION_ENV
      );
    });
    if (found) {
      ids[template.key] = found.id;
      continue;
    }
    const adapter = getAdapter("sqlserver");
    const errors = [
      ...(adapter ? adapter.validate(template.config) : ["SQL Server adaptörü yok."]),
      ...connectorConfigSecretErrors(template.config, orgId),
    ];
    if (errors.length) throw new Erp12InstallError("invalid_template", `${template.name}: ${errors.join(" ")}`);
    ids[template.key] = await createConnectorConfig({
      orgId,
      connectorId: "sqlserver",
      name: template.name,
      config: template.config,
      createdBy: ERP12_ACTOR,
      scheduleIntervalMinutes: template.scheduleIntervalMinutes,
    });
    await recordAuditEvent({
      orgId,
      actor: ERP12_ACTOR,
      type: "connector_config_created",
      summary: `Konnektör tanımlandı: Microsoft SQL Server / ${template.name}`,
      detail: ids[template.key],
    });
  }
  return ids;
}

const BUSY_RETRY_MS = 5_000;
const BUSY_MAX_WAIT_MS = 10 * 60_000;

async function syncOnce(orgId: string, configId: string) {
  const configRow = await getConnectorConfig(orgId, configId);
  if (!configRow) throw new Error("Bağlantı bulunamadı.");
  // Zamanlayıcı aynı bağlantıyı o anda senkronluyorsa bitmesi beklenir.
  const deadline = Date.now() + BUSY_MAX_WAIT_MS;
  for (;;) {
    try {
      const runId = await startSyncRun(orgId, configId, { trigger: "manual" });
      return executeConnectorSync({ configRow, runId, actor: ERP12_ACTOR, trigger: "manual" });
    } catch (error) {
      if (!(error instanceof ConnectorSyncBusyError) || Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS));
    }
  }
}

/**
 * Ürünler → stok → satışlar sırasıyla aktarır. Satışlar, kontrol noktasıyla en fazla
 * ERP12_SALES_BATCH_ROWS satırlık turlarla son 12 aya kadar tamamlanır.
 */
export async function runErp12InitialImport(
  orgId: string,
  ids: Record<Erp12ConnectorTemplate["key"], string>,
  progress: Erp12InstallProgress
): Promise<void> {
  for (const key of ["products", "inventory"] as const) {
    progress.steps[key].status = "running";
    const result = await syncOnce(orgId, ids[key]);
    progress.steps[key] = { status: "done", rounds: 1, written: result.writtenCount, lastDate: null };
  }
  const sales = progress.steps.sales;
  sales.status = "running";
  let previous: string | null = null;
  for (let round = 1; round <= MAX_SALES_ROUNDS; round++) {
    const result = await syncOnce(orgId, ids.sales);
    sales.rounds = round;
    sales.written += result.writtenCount;
    sales.lastDate = result.checkpoint;
    if (result.readCount < ERP12_SALES_BATCH_ROWS || result.checkpoint === previous) break;
    previous = result.checkpoint;
  }
  sales.status = "done";
}

/** Kurulumu başlatır; zaten çalışıyorsa mevcut durumu döner. Aktarım arka planda sürer. */
export async function startErp12Install(): Promise<Erp12InstallProgress> {
  const registry = globalThis as Registry;
  if (registry.__abysErp12Progress?.state === "running") return getErp12Progress();
  const orgId = await resolveDesktopOrgId();
  const ids = await ensureErp12Connectors(orgId);
  const progress = emptyProgress();
  progress.state = "running";
  progress.orgId = orgId;
  progress.startedAt = new Date().toISOString();
  registry.__abysErp12Progress = progress;
  void runErp12InitialImport(orgId, ids, progress)
    .then(() => {
      progress.state = "done";
    })
    .catch((error: unknown) => {
      progress.state = "failed";
      progress.error = error instanceof Error ? error.message.slice(0, 500) : "Aktarım başarısız.";
      for (const step of Object.values(progress.steps)) if (step.status === "running") step.status = "failed";
    })
    .finally(() => {
      progress.finishedAt = new Date().toISOString();
    });
  return getErp12Progress();
}
