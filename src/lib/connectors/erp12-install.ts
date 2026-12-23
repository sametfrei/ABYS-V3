import { createHash } from "node:crypto";
import { getDb, migrate } from "@/lib/db/client";
import {
  approveConnectorMapping,
  ConnectorSyncBusyError,
  createConnectorConfig,
  getConnectorConfig,
  listConnectorConfigs,
  startSyncRun,
  type ConnectorConfigRow,
} from "@/lib/db/repos/connectors";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { confirmBusinessProfile, getConfirmedBusinessProfile } from "@/lib/db/repos/business-context";
import { executeConnectorSync } from "./sync-execution";
import { connectorConfigSecretErrors } from "./secret-policy";
import { getAdapter } from "./registry";
import {
  ERP12_CONNECTION_ENV,
  ERP12_PREVIOUS_QUERY_HASHES,
  ERP12_TEMPLATES,
  type Erp12ConnectorTemplate,
  type Erp12TemplateKey,
} from "./templates/erp12-sqlserver";
import type { SqlConnectorConfig } from "./types";

/**
 * Masaüstü ERP12 kurulumu: şablondaki salt okunur SQL Server bağlantılarını tek kurumlu
 * masaüstü kurulumunun kök kurumunda oluşturur (eski sürüm bağlantıları şablona
 * günceller) ve ilk aktarımı arka planda yürütür.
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
  steps: Record<Erp12TemplateKey, { status: Erp12StepStatus; rounds: number; written: number; lastDate: string | null }>;
  /** Perakende iş profili: KPI'lar (brüt kâr, sepet, iade) yalnızca onaylı profille hesaplanır. */
  profile: "pending" | "confirmed" | "existing" | "skipped";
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
    steps: { products: step(), inventory: step(), summary: step(), sales: step() },
    profile: "pending",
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

/** Şablonun sorgu/eşleme alanları; mevcut bağlantının güncel olup olmadığı bunlarla karşılaştırılır. */
function templateFingerprint(config: Partial<SqlConnectorConfig>): string {
  return JSON.stringify([
    config.query,
    config.checkpointParam ?? false,
    config.idField,
    config.updatedAtField ?? null,
    config.checkpointField ?? null,
    config.kpiObservedAtField ?? null,
    Object.entries(config.kpiFieldMap ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    config.maxRows ?? null,
    config.skipUnchanged ?? false,
    config.dayWindow?.batchRows ?? null,
    config.dayWindow?.clearMissing ?? false,
    config.clearMissingStock ?? false,
    // JSONB anahtar sırasını değiştirir; karşılaştırma sıradan bağımsız olmalı.
    Object.entries(config.fieldMap ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  ]);
}

async function applyTemplate(orgId: string, found: ConnectorConfigRow, template: Erp12ConnectorTemplate): Promise<void> {
  const summary = `ERP12 şablonu güncellendi: ${found.name} (sürüm ${found.configVersion + 1})`;
  await approveConnectorMapping({
    orgId,
    configId: found.id,
    expectedVersion: found.configVersion,
    config: template.config,
    changeSummary: summary,
    actor: ERP12_ACTOR,
    audit: { type: "connector_config_updated", summary, detail: found.id },
  });
  // Özete yeni alan eklenince (ör. brüt satış, iade tutarı) eski günler de yeniden okunur:
  // günde tek satırdır (yılda 365), değişmeyen gün yeniden yazılmaz.
  if (template.key === "summary") {
    await getDb().query(
      `UPDATE connector_sync_runs SET checkpoint = NULL
        WHERE id = (SELECT id FROM connector_sync_runs WHERE org_id = $1 AND config_id = $2 AND status = 'success' ORDER BY finished_at DESC NULLS LAST LIMIT 1)`,
      [orgId, found.id]
    );
  }
}

/**
 * Eksik bağlantıları oluşturur, eski sürüm şablonla kurulmuş olanları günceller
 * (sürüm geçmişi ve denetim kaydıyla). Tekrar çağrılması güvenlidir.
 */
export async function ensureErp12Connectors(orgId: string): Promise<Record<Erp12TemplateKey, string>> {
  const existing = await listConnectorConfigs(orgId);
  const ids = {} as Record<Erp12TemplateKey, string>;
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
    const adapter = getAdapter("sqlserver");
    const errors = [
      ...(adapter ? adapter.validate(template.config) : ["SQL Server adaptörü yok."]),
      ...connectorConfigSecretErrors(template.config, orgId),
    ];
    if (errors.length) throw new Erp12InstallError("invalid_template", `${template.name}: ${errors.join(" ")}`);
    if (found) {
      ids[template.key] = found.id;
      if (templateFingerprint(found.config as Partial<SqlConnectorConfig>) !== templateFingerprint(template.config)) {
        await applyTemplate(orgId, found, template);
      }
      continue;
    }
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

/**
 * Uygulama güncellemesinden sonra: önceki ABYS sürümünün kurduğu ERP12 bağlantılarını
 * güncel sorgulara geçirir ve hemen sıraya alır. Kullanıcının kurulumu yeniden
 * çalıştırması gerekmez. Yeni bağlantı açmaz; sorgusu elle değiştirilmiş bağlantıya dokunmaz.
 */
export async function upgradeErp12Connectors(): Promise<number> {
  let orgId: string;
  try {
    orgId = await resolveDesktopOrgId();
  } catch (error) {
    if (error instanceof Erp12InstallError) return 0;
    throw error;
  }
  let upgraded = 0;
  for (const found of await listConnectorConfigs(orgId)) {
    const cfg = found.config as Partial<SqlConnectorConfig>;
    if (found.connectorId !== "sqlserver" || cfg.kind !== "sql" || cfg.connectionStringEnvVar !== ERP12_CONNECTION_ENV) continue;
    const template = ERP12_TEMPLATES.find((t) => t.config.entity === cfg.entity);
    if (!template || templateFingerprint(cfg) === templateFingerprint(template.config)) continue;
    const known = cfg.query === template.config.query || ERP12_PREVIOUS_QUERY_HASHES.includes(createHash("sha256").update(cfg.query ?? "").digest("hex"));
    if (!known) continue;
    await applyTemplate(orgId, found, template);
    await getDb().query("UPDATE connector_configs SET next_run_at = now() WHERE org_id = $1 AND id = $2 AND schedule_interval_minutes IS NOT NULL", [orgId, found.id]);
    upgraded++;
  }
  return upgraded;
}

const batchRowsOf = (key: Erp12TemplateKey) => ERP12_TEMPLATES.find((t) => t.key === key)!.config.dayWindow!.batchRows;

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

/** Kontrol noktalı bağlantıyı son 12 aya kadar, en fazla batchRows satırlık turlarla tamamlar. */
async function catchUp(orgId: string, configId: string, batchRows: number, step: Erp12InstallProgress["steps"][Erp12TemplateKey]) {
  step.status = "running";
  let previous: string | null = null;
  for (let round = 1; round <= MAX_SALES_ROUNDS; round++) {
    const result = await syncOnce(orgId, configId);
    step.rounds = round;
    step.written += result.writtenCount;
    step.lastDate = result.checkpoint;
    if (result.readCount < batchRows) break;
    // Dolu tur geldiği halde tarih ilerlemiyorsa aktarım eksiktir; "bitti" denmez.
    if (result.checkpoint === previous) throw new Error(`Satış aktarımı ${previous?.slice(0, 10) ?? "başlangıç"} gününde ilerleyemedi.`);
    previous = result.checkpoint;
  }
  step.status = "done";
}

/**
 * ERP12 bir perakende/toptan satış ERP'sidir. Kurum ilk kurulumda perakende sektörünü
 * seçtiyse ve henüz onaylı iş profili yoksa perakende paketi onaylanır; aksi halde
 * kullanıcının seçimine dokunulmaz (Keşif ekranından elle onaylanabilir).
 */
async function ensureRetailProfile(orgId: string): Promise<Erp12InstallProgress["profile"]> {
  if (await getConfirmedBusinessProfile(orgId)) return "existing";
  const org = await getDb().query<{ sector_id: string | null }>("SELECT sector_id FROM organizations WHERE id = $1", [orgId]);
  if (org.rows[0]?.sector_id !== "retail") return "skipped";
  const confirmed = await confirmBusinessProfile({ orgId, packId: "retail", acknowledgeConfidence: true, actor: ERP12_ACTOR });
  if (!confirmed.idempotent) {
    await recordAuditEvent({
      orgId,
      actor: ERP12_ACTOR,
      type: "business_profile_confirmed",
      summary: `İş profili onaylandı: ${confirmed.profile.industryPackId} v${confirmed.profile.industryPackVersion} (ERP12 kurulumu; kurum sektörü perakende)`,
      detail: JSON.stringify({ profileId: confirmed.profile.id, activatedKpis: confirmed.activation.createdCount }),
    });
  }
  return "confirmed";
}

/**
 * Ürünler → stok → günlük satış özeti → ürün-gün satışları sırasıyla aktarır; ardından
 * perakende profilini onaylar ve özet bağlantısını bir kez daha senkronlayarak aylık
 * KPI'ları (brüt kâr marjı, ortalama sepet, iade oranı) tüm geçmişten hesaplatır.
 */
export async function runErp12InitialImport(
  orgId: string,
  ids: Record<Erp12TemplateKey, string>,
  progress: Erp12InstallProgress
): Promise<void> {
  for (const key of ["products", "inventory"] as const) {
    progress.steps[key].status = "running";
    const result = await syncOnce(orgId, ids[key]);
    progress.steps[key] = { status: "done", rounds: 1, written: result.writtenCount, lastDate: null };
  }
  await catchUp(orgId, ids.summary, batchRowsOf("summary"), progress.steps.summary);
  await catchUp(orgId, ids.sales, batchRowsOf("sales"), progress.steps.sales);
  try {
    progress.profile = await ensureRetailProfile(orgId);
  } catch {
    // Profil onayı aktarımı bozmaz; Keşif ekranından elle onaylanabilir.
    progress.profile = "skipped";
  }
  if (progress.profile === "confirmed") await syncOnce(orgId, ids.summary);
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
