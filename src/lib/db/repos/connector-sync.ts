import type { Transaction } from "@electric-sql/pglite";
import { getDb, migrate } from "../client";
import type {
  CanonicalRecord,
  ConnectorRecordRejection,
  ObservedSourceField,
  ConnectorConfig,
} from "@/lib/connectors/types";
import { CANONICAL_CONTRACT_VERSION, type MappingSuggestion } from "@/lib/connectors/contracts";
import { checkReferenceIntegrity } from "./reference-integrity";
import { SALE_DAY } from "./sales-facts";
import { quarantineIssue } from "./data-quality";
import { promoteConnectorRecords, type ConnectorPromotionResult } from "./connector-promotion";
import { finishSyncRun, upsertCanonicalRecordsVersioned, type SourceVersionRejection } from "./connectors";

/**
 * Bir connector çalıştırmasının kalıcı sonucunu tek transaction'da yazar.
 *
 * Sıra önemlidir: run satırı hâlâ `running` olduğu doğrulanır, karantina ve
 * kanonik kayıtlar yazılır, aynı transaction içinde KPI/olay promosyonu
 * yapılır ve run başarıyla kapatılır. Herhangi bir adım başarısız olursa
 * kanonik yazım, karantina ve promosyon birlikte geri alınır.
 */
export interface ConnectorSyncCommitInput {
  orgId: string;
  configId: string;
  configName: string;
  config: ConnectorConfig;
  runId: string;
  records: CanonicalRecord[];
  rejected: ConnectorRecordRejection[];
  pages: number;
  readCount: number;
  skippedCount: number;
  checkpoint: string | null;
  warnings: string[];
  sourceSchema: ObservedSourceField[];
  mappingSuggestions: MappingSuggestion[];
}

export interface ConnectorSyncCommitResult {
  written: number;
  /** Kaynak sürüm politikası: değişmeyen tekrarlar ve reddedilen eski/çelişen sürümler. */
  sourceVersion: { unchanged: number; rejected: SourceVersionRejection[] };
  promotion: ConnectorPromotionResult;
  warnings: string[];
}

/** Kayıt başına kimlik aramaları yapılan tablolar (planlayıcı istatistiği gerekir). */
const PER_RECORD_LOOKUP_TABLES = [
  "connector_records",
  "connector_record_history",
  "canonical_entity_links",
  "data_quality_issues",
];

/**
 * Gömülü PGlite'ta autovacuum/autoanalyze çalışmaz: istatistik hiç oluşmazsa planlayıcı
 * tabloyu boş sanır ve kayıt başına kimlik aramasında benzersiz indeks yerine
 * (org_id, entity) indeksini seçip tüm satırları süzer. Senkron süresi o zaman veri
 * büyüdükçe doğrusal artar (ölçüm: 4000 satırlık turlar 3,9 sn → 17 sn). Her senkrondan
 * önce istatistik tazelenir; PostgreSQL sunucusunda autovacuum bunu zaten yapar.
 */
export async function refreshLookupStatistics(db: object = getDb(), incomingRows?: number): Promise<void> {
  if (typeof (db as { withMigrationLock?: unknown }).withMigrationLock === "function") return;
  const query = (db as { query: <T>(sql: string) => Promise<{ rows: T[] }> }).query.bind(db);
  // PostgreSQL autoanalyze eşiği (50 satır + %10): istatistik yalnızca tablo
  // anlamlı değiştiyse tazelenir. Her senkronda koşulsuz ANALYZE büyük tabloda
  // her turda saniyeler sürüyordu (ölçüm: 18 turda 5,3 sn). Süreçteki ilk senkron
  // ve satır sayısı bilinmeyen çağrı her zaman tazeler.
  const state = analyzeState();
  if (incomingRows !== undefined && Number.isFinite(incomingRows) && state.analyzed.has(db)) {
    state.pendingWrites += Math.max(0, incomingRows);
    const rel = await query<{ n: number }>(
      "SELECT coalesce(max(reltuples), 0)::float8 AS n FROM pg_class WHERE relname = 'connector_records'"
    );
    const tuples = Math.max(0, Number(rel.rows[0]?.n ?? 0));
    if (state.pendingWrites < 50 + 0.1 * tuples) return;
  }
  await query(`ANALYZE ${PER_RECORD_LOOKUP_TABLES.join(", ")}`);
  state.analyzed.add(db);
  state.pendingWrites = 0;
}

const ANALYZE_STATE = Symbol.for("abys.lookupAnalyzeState");
function analyzeState(): { analyzed: WeakSet<object>; pendingWrites: number } {
  const g = globalThis as unknown as Record<symbol, { analyzed: WeakSet<object>; pendingWrites: number } | undefined>;
  return (g[ANALYZE_STATE] ??= { analyzed: new WeakSet(), pendingWrites: 0 });
}

/**
 * Kaynak, okunan günler için TAM sonuç döndürür; o günlerde saklı olup artık gelmeyen
 * satış satırı iptal edilmiş/silinmiş fiştir. Satır silinmez: adet ve tutarı sıfırlanan
 * yeni sürümü yazılır, eski değer geçmişte kalır. İlk gün (yarım olabilir) ve sonuç
 * kırpıldıysa son gün dışarıda bırakılır.
 */
async function missingSaleLines(tx: Transaction, input: ConnectorSyncCommitInput): Promise<CanonicalRecord[]> {
  const window = input.config.kind === "sql" ? input.config.dayWindow : undefined;
  if (!window?.clearMissing || input.records.length === 0 || input.records.some((r) => r.entity !== "order_line")) return [];
  let first = "9999-12-31";
  let last = "";
  let version: string | null = null;
  for (const r of input.records) {
    const day = String(r.fields.order_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
    if (day < first) first = day;
    if (day > last) last = day;
    if (r.sourceUpdatedAt && (!version || r.sourceUpdatedAt > version)) version = r.sourceUpdatedAt;
  }
  if (!version) return [];
  const present = new Set([...input.records.map((r) => r.externalId), ...input.rejected.map((r) => r.sourceRef)]);
  const stored = await tx.query<{ external_id: string; data: { fields?: CanonicalRecord["fields"] } }>(
    `SELECT r.external_id, r.data FROM connector_records r
      WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'order_line' AND ${SALE_DAY} > $3 AND ${SALE_DAY} < $4`,
    [input.orgId, input.configId, first, input.readCount >= window.batchRows ? last : "9999-12-31"]
  );
  return stored.rows
    .filter((r) => !present.has(r.external_id) && !(Number(r.data.fields?.quantity) === 0 && Number(r.data.fields?.line_amount) === 0))
    .map((r) => ({
      entity: "order_line" as const,
      externalId: r.external_id,
      sourceUpdatedAt: version,
      fields: { ...r.data.fields, quantity: 0, line_amount: 0, unit_cost: null },
    }));
}

/** Tam stok okumasında artık gelmeyen ürün: miktar sıfırlanır. Boş ya da kırpılmış sonuç kanıt sayılmaz. */
async function missingStock(tx: Transaction, input: ConnectorSyncCommitInput): Promise<CanonicalRecord[]> {
  const { config } = input;
  if (config.kind !== "sql" || !config.clearMissingStock || input.records.length === 0 || input.records.some((r) => r.entity !== "inventory")) return [];
  if (!config.maxRows || input.readCount >= config.maxRows) return [];
  const present = new Set([...input.records.map((r) => r.externalId), ...input.rejected.map((r) => r.sourceRef)]);
  const stored = await tx.query<{ external_id: string; data: { fields?: CanonicalRecord["fields"] } }>(
    `SELECT external_id, data FROM connector_records
      WHERE org_id = $1 AND config_id = $2 AND entity = 'inventory' AND data->'fields'->>'quantity' IS DISTINCT FROM '0'`,
    [input.orgId, input.configId]
  );
  return stored.rows
    .filter((r) => !present.has(r.external_id))
    .map((r) => ({ entity: "inventory" as const, externalId: r.external_id, sourceUpdatedAt: null, fields: { ...r.data.fields, quantity: 0 } }));
}

export async function commitConnectorSync(
  input: ConnectorSyncCommitInput
): Promise<ConnectorSyncCommitResult> {
  await migrate();
  const db = getDb();
  await refreshLookupStatistics(db, 0);
  const result = await db.transaction(async (tx) => {
    const run = await tx.query<{ config_id: string; status: string }>(
      `SELECT config_id, status FROM connector_sync_runs
        WHERE id = $1 AND org_id = $2
        FOR UPDATE`,
      [input.runId, input.orgId]
    );
    const current = run.rows[0];
    if (!current || current.config_id !== input.configId) {
      throw new Error("Senkron çalıştırması bu konnektöre ait değil.");
    }
    if (current.status !== "running") {
      throw new Error(`Senkron çalıştırması '${current.status}' durumunda; sonuç yazılamaz.`);
    }

    for (const item of input.rejected) {
      await quarantineIssue({
        orgId: input.orgId,
        source: `connector:${input.configId}`,
        entity: item.entity,
        sourceRef: item.sourceRef,
        code: item.code,
        connectorRunId: input.runId,
        reason: item.reason.slice(0, 500),
        payload: { contractVersion: CANONICAL_CONTRACT_VERSION, code: item.code },
        tx,
      });
    }

    const cleared = await missingSaleLines(tx, input);
    const clearedStock = await missingStock(tx, input);
    const upsert = await upsertCanonicalRecordsVersioned(
      input.orgId,
      input.configId,
      [...input.records, ...cleared, ...clearedStock],
      tx,
      { runId: input.runId, skipUnchanged: input.config.kind === "sql" && input.config.skipUnchanged === true }
    );
    const written = upsert.written;
    // KPI hesaplama ve bütünlük kontrolü yalnızca saklı güncel sürümleri görür:
    // reddedilen eski sürüm, yeni veriyi KPI'da da ezemez.
    const currentRecords = upsert.accepted;
    const promotion = await promoteConnectorRecords({
      orgId: input.orgId,
      configId: input.configId,
      configName: input.configName,
      config: input.config,
      records: currentRecords,
      runId: input.runId,
      tx,
    });
    const integrity = await checkReferenceIntegrity(tx, {
      orgId: input.orgId,
      configId: input.configId,
      runId: input.runId,
      records: currentRecords,
    });
    const warnings = [...input.warnings, ...promotion.warnings];
    if (cleared.length > 0) warnings.push(`${cleared.length} satış satırı kaynakta artık yok (iptal/düzeltme); ABYS'de sıfırlandı.`);
    if (clearedStock.length > 0) warnings.push(`${clearedStock.length} ürünün stok hareketi kaynakta kalmadı; stok sıfırlandı.`);
    if (integrity.flagged > 0) {
      warnings.push(
        `${integrity.flagged} kayıt bu kurumda bulunmayan bir varlığa referans veriyor (veri kalitesi kaydı açıldı; kayıtlar yazıldı)` +
          (integrity.truncated ? "; ilk 500 kayıt listelendi." : ".")
      );
    }
    if (integrity.autoResolved > 0) {
      warnings.push(`${integrity.autoResolved} önceki sarkan referans, başvurulan kayıt geldiği için otomatik kapatıldı.`);
    }
    if (input.rejected.length > 0) {
      warnings.push(`${input.rejected.length} kayıt kanonik sözleşme nedeniyle karantinaya alındı.`);
    }
    if (upsert.rejected.length > 0) {
      const byCode = new Map<string, number>();
      for (const item of upsert.rejected) byCode.set(item.code, (byCode.get(item.code) ?? 0) + 1);
      warnings.push(
        `${upsert.rejected.length} kayıt kaynak sürüm politikası nedeniyle yazılmadı (` +
          [...byCode].map(([code, count]) => `${code}: ${count}`).join(", ") +
          "); saklı güncel sürüm korundu."
      );
    }

    await finishSyncRun({
      orgId: input.orgId,
      runId: input.runId,
      status: "success",
      pages: input.pages,
      readCount: input.readCount,
      writtenCount: written,
      skippedCount: input.skippedCount,
      rejectedCount: input.rejected.length + upsert.rejected.length,
      checkpoint: input.checkpoint,
      warnings: warnings.slice(0, 50),
      sourceSchema: input.sourceSchema,
      mappingSuggestions: input.mappingSuggestions,
      tx,
    });

    return { written, promotion, warnings, sourceVersion: { unchanged: upsert.unchanged, rejected: upsert.rejected } };
  });
  // Tek seferlik büyük aktarımdan sonra ekran sorguları boş tablo istatistiğiyle planlanmasın
  // (ölçüm: 18 bin satırda İş Keşfi 44 sn, tazelenince 0,1 sn). Veri yazıldı; hata senkronu bozmaz.
  await refreshLookupStatistics(db, input.records.length).catch(() => {
    console.warn("[connector-sync] istatistik tazelenemedi");
  });
  return result;
}
