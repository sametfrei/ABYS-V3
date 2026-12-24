import { createHash } from "node:crypto";
import { getDb } from "@/lib/db/client";
import { listConnectorConfigs, type ConnectorConfigRow } from "@/lib/db/repos/connectors";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { loadDailySummary } from "@/lib/db/repos/sales-facts";
import { createConnectorSyncContext } from "./context";
import { readErp12RangeTotals } from "./erp12-direct";
import { readSqlRows } from "./sql-adapter";
import { ERP12_CONNECTION_ENV } from "./templates/erp12-sqlserver";
import type { SqlConnectorConfig } from "./types";

/**
 * ERP12 kaynak kimliği koruması (belirsizlikte KAPALI). ERP12 numaraları yalnızca kendi
 * veritabanında anlamlıdır: başka işletmenin verisi aynı numaralarla gelip geçmişin üstüne yazılırdı.
 *
 * ERP12 şemasında doğrulanmış bir şirket kimliği alanı bilinmiyor; ad tahmin edilmez.
 * Kimlik iki doğrulanmış kaynaktan kurulur:
 *  - SQL Server'ın kendi kaydı: sunucu, veritabanı, oluşturulma anı, broker kimliği
 *    (aynı adla silinip yeniden kurulan/geri yüklenen veritabanında oluşturulma anı değişir);
 *  - içerik: güvenildiği anda alınan en eski ve en yeni fişlerin numara + tarihi, kayıtlı ürün adları.
 *
 * Her eşitlemede okumadan ÖNCE ve yazmadan ÖNCE denetlenir; sonuç bellekte saklanmaz.
 * İlk kurulum (kayıtlı ERP12 verisi yok) engellenmez. Diğer her değişiklik kullanıcı onayı ister.
 * Onayla aynı kayıtların üstüne devam etmek yalnızca geçmiş satışlar da uyuşuyorsa mümkündür;
 * aksi halde yeni kaynak ayrı ve boş bir veritabanında başlar (masaüstü akışı).
 */

export const ERP12_TRUSTED_EVENT = "erp12_source_trusted";
export const ERP12_APPROVED_EVENT = "erp12_source_approved";
export const ERP12_BLOCKED_EVENT = "erp12_source_blocked";
export const ERP12_SEPARATED_EVENT = "erp12_source_separated";

const MIN_PRODUCTS = 20;
const MIN_NAME_MATCH = 0.8;
const MIN_NAME_COVERAGE = 0.5;
const MIN_HISTORY_MATCH = 0.9;
const MIN_DAYS = 5;
const MIN_RECEIPTS = 10;
const RECEIPTS_PER_END = 20;
const NAME_SAMPLE = 200;

export interface Erp12Identity {
  server: string;
  database: string;
  createdAt: string;
  broker: string;
}

/** Güvenilen kaynağın denetim kaydındaki izi. Müşteri bilgisi, tutar ve parola içermez. */
interface TrustRecord extends Erp12Identity {
  key: string;
  /** fiş numarası → "tarih|tür". */
  receipts: Record<string, string>;
  backup?: string;
}

interface Match {
  compared: number;
  matched: number;
}

export interface Erp12Evidence {
  /** `known`: örneklenen kayıtlı ürün; `compared`: kaynakta da bulunan; `matched`: adı da aynı olan. */
  products: Match & { known: number };
  receipts: Match;
  days: Match & { recentCompared: number; recentMatched: number };
}

export interface Erp12SourceReview {
  key: string;
  reason: string;
  connected: { server: string; database: string; products: number; lastReceipt: string | null; sampleProducts: string[] };
  previous: { server: string | null; database: string | null; sampleProducts: string[] };
  evidence: Erp12Evidence;
  /** Geçmiş satışlar uyuşuyor: onayla mevcut kayıtların üstüne devam edilebilir. */
  canContinue: boolean;
}

/** Kaynak güvenilir değil: hiçbir kayıt yazılmaz, kullanıcı onayı gerekir. */
export class Erp12SourceBlockedError extends Error {
  readonly code = "ERP12_SOURCE_BLOCKED";
  constructor(reason: string, readonly identity: Erp12Identity | null) {
    super(
      `Aktarım durduruldu: ${reason}${identity ? ` Bağlanılan: ${identity.database} (${identity.server}).` : ""} ` +
        "Hiçbir kayıt yazılmadı. ABYS menüsü → ERP12 bağlantısı penceresinden onay verin."
    );
    this.name = "Erp12SourceBlockedError";
  }
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const normalize = (name: unknown) => text(name).normalize("NFC").toLocaleLowerCase("tr").replace(/\s+/g, " ");
const share = (m: Match) => (m.compared === 0 ? 0 : m.matched / m.compared);

export function erp12IdentityKey(i: Erp12Identity): string {
  return createHash("sha256").update([i.server.toLowerCase(), i.database.toLowerCase(), i.createdAt, i.broker.toLowerCase()].join("|")).digest("hex").slice(0, 24);
}

const isErp12 = (c: ConnectorConfigRow) =>
  c.connectorId === "sqlserver" && c.config.kind === "sql" && (c.config as SqlConnectorConfig).connectionStringEnvVar === ERP12_CONNECTION_ENV;
const entityOf = (c: ConnectorConfigRow) => (c.config as SqlConnectorConfig).entity;

const RECEIPT_COLUMNS = "CAST(f.ID AS nvarchar(20)) AS id, CONCAT(CONVERT(char(19), f.FIS_TARIHI, 126), '|', f.FIS_TURU) AS mark FROM dbo.FIS f";
export const erp12ReceiptEndsQuery = (order: "ASC" | "DESC") => `SELECT TOP (${RECEIPTS_PER_END}) ${RECEIPT_COLUMNS} ORDER BY f.ID ${order}`;
const numericIds = (ids: string[]) => ids.filter((id) => /^\d{1,18}$/.test(id));
/**
 * Kimlik + izlenen fişler + izlenen ürün adları TEK sorguda: kasaya tek kısa bağlantı düşer ve
 * üçü aynı veritabanından okunmuş olur (arada veritabanı değişemez).
 */
export function erp12StateQuery(receiptIds: string[], productIds: string[]): string {
  const text = (sql: string) => `CAST(${sql} AS nvarchar(400)) COLLATE DATABASE_DEFAULT`;
  const [receipts, products] = [numericIds(receiptIds), numericIds(productIds)];
  return [
    `SELECT 'identity' AS kind, ${text("SERVERPROPERTY('ServerName')")} AS a, ${text("DB_NAME()")} AS b, ${text("CONVERT(char(23), d.create_date, 126)")} AS c, ` +
      `${text("CAST(d.service_broker_guid AS char(36))")} AS d FROM sys.databases d WHERE d.database_id = DB_ID()`,
    ...(receipts.length ? [`SELECT 'receipt' AS kind, ${text("f.ID")} AS a, ${text("CONCAT(CONVERT(char(19), f.FIS_TARIHI, 126), '|', f.FIS_TURU)")} AS b, NULL AS c, NULL AS d FROM dbo.FIS f WHERE f.ID IN (${receipts.join(", ")})`] : []),
    ...(products.length ? [`SELECT 'product' AS kind, ${text("s.ID")} AS a, ${text("s.AD")} AS b, NULL AS c, NULL AS d FROM dbo.STOK s WHERE s.ID IN (${products.join(", ")})`] : []),
  ].join(" UNION ALL ");
}
export const ERP12_OVERVIEW_QUERY =
  "SELECT (SELECT COUNT(*) FROM dbo.STOK) AS products, " +
  "(SELECT CONVERT(char(10), MAX(f.FIS_TARIHI), 23) FROM dbo.FIS f WHERE f.FIS_TARIHI < DATEADD(day, 1, CAST(GETDATE() AS date))) AS last_receipt";
export const ERP12_SAMPLE_PRODUCTS_QUERY = "SELECT TOP (3) s.AD AS name FROM dbo.STOK s ORDER BY s.ID";

type Read = (query: string) => Promise<Record<string, unknown>[]>;
const reader = (row: ConnectorConfigRow): Read => (query) => readSqlRows(row.config as SqlConnectorConfig, query, createConnectorSyncContext(row, null));

interface SourceState {
  identity: Erp12Identity;
  receipts: Map<string, string>;
  products: Map<string, string>;
}

async function readState(read: Read, receiptIds: string[] = [], productIds: string[] = []): Promise<SourceState> {
  const rows = await read(erp12StateQuery(receiptIds, productIds));
  const of = (kind: string) => rows.filter((r) => text(r.kind) === kind);
  const [r] = of("identity");
  const identity = { server: text(r?.a), database: text(r?.b), createdAt: text(r?.c), broker: text(r?.d) };
  if (Object.values(identity).some((v) => !v)) throw new Erp12SourceBlockedError("Bağlanılan veritabanının kimliği okunamadı.", null);
  return { identity, receipts: new Map(of("receipt").map((x) => [text(x.a), text(x.b)])), products: new Map(of("product").map((x) => [text(x.a), normalize(x.b)])) };
}

const receiptMap = (rows: Record<string, unknown>[]) => Object.fromEntries(rows.map((r) => [text(r.id), text(r.mark)]));

/** En eski ve en yeni fişler. Fiş numarası ve tarihi sonradan değişmez; iki işletmede aynı çıkmaz. */
async function readReceiptEnds(read: Read): Promise<Record<string, string>> {
  return { ...receiptMap(await read(erp12ReceiptEndsQuery("ASC"))), ...receiptMap(await read(erp12ReceiptEndsQuery("DESC"))) };
}

function matchReceipts(state: SourceState, trusted: TrustRecord | null): Match {
  const ids = numericIds(Object.keys(trusted?.receipts ?? {}));
  return { compared: ids.length, matched: ids.filter((id) => state.receipts.get(id) === trusted!.receipts[id]).length };
}

type StoredProduct = { id: string; name: string | null };

async function storedProducts(orgId: string, configs: ConnectorConfigRow[]): Promise<StoredProduct[]> {
  const products = configs.find((c) => entityOf(c) === "product");
  if (!products) return [];
  // Dağınık ama kararlı örnek: yalnızca ilk ürünlere bakılmaz.
  return (
    await getDb().query<StoredProduct>(
      `SELECT external_id AS id, data->'fields'->>'name' AS name FROM connector_records
        WHERE org_id = $1 AND config_id = $2 AND entity = 'product' ORDER BY md5(external_id) LIMIT $3`,
      [orgId, products.id, NAME_SAMPLE]
    )
  ).rows;
}

function matchProducts(state: SourceState, stored: StoredProduct[]): Erp12Evidence["products"] {
  const common = stored.filter((p) => state.products.has(p.id));
  return { known: stored.length, compared: common.length, matched: common.filter((p) => state.products.get(p.id) === normalize(p.name)).length };
}

const namesMatch = (p: Erp12Evidence["products"]) => p.compared > 0 && p.compared / p.known >= MIN_NAME_COVERAGE && share(p) >= MIN_NAME_MATCH;

/** Son 30 kayıtlı günün net satışı ERP12'dekiyle aynı mı? Kayıtlı son gün yarım kalmış olabilir; katılmaz. */
async function matchDays(row: ConnectorConfigRow, configs: ConnectorConfigRow[]): Promise<Erp12Evidence["days"]> {
  const none = { compared: 0, matched: 0, recentCompared: 0, recentMatched: 0 };
  const summary = configs.find((c) => entityOf(c) === "measurement");
  if (!summary) return none;
  const today = new Date().toISOString().slice(0, 10);
  const stored = await loadDailySummary(row.orgId, summary.id, "1990-01-01", today);
  const days = [...stored.keys()].sort().slice(0, -1).slice(-30);
  if (days.length === 0) return none;
  const source = new Map((await readErp12RangeTotals(row, days[0], days[days.length - 1])).map((d) => [d.day, d.net]));
  const same = (day: string) => {
    const [a, b] = [stored.get(day)!, source.get(day)];
    return b !== undefined && Math.abs(a - b) <= Math.max(1, Math.abs(a) * 0.001);
  };
  const recent = days.slice(-5);
  return { compared: days.length, matched: days.filter(same).length, recentCompared: recent.length, recentMatched: recent.filter(same).length };
}

/**
 * Onayla mevcut kayıtların üstüne devam edilebilir mi? Benzer ürün listesi yetmez (şubeler, kopyalanmış
 * kurulumlar aynı kataloğu kullanır): kayıtlı satış geçmişi de o veritabanında bulunmalıdır.
 */
export function canContinueOnSameRecords(e: Erp12Evidence): boolean {
  const receipts = e.receipts.compared >= MIN_RECEIPTS && share(e.receipts) >= MIN_HISTORY_MATCH;
  const days = e.days.compared >= MIN_DAYS && share(e.days) >= MIN_HISTORY_MATCH && e.days.recentMatched >= e.days.recentCompared - 1;
  const history = e.days.compared >= MIN_DAYS ? days : receipts;
  return history && (namesMatch(e.products) || (receipts && days));
}

type SourceEvent = { type: string; detail: string | null; created_at: Date | string };

async function lastEvent(orgId: string, types: string[]): Promise<SourceEvent | null> {
  const r = await getDb().query<SourceEvent>(
    "SELECT type, detail, created_at FROM audit_events WHERE org_id = $1 AND type = ANY($2) ORDER BY created_at DESC, id DESC LIMIT 1",
    [orgId, types]
  );
  return r.rows[0] ?? null;
}

async function loadTrust(orgId: string): Promise<{ record: TrustRecord; approvedAt: Date | null } | null> {
  const event = await lastEvent(orgId, [ERP12_TRUSTED_EVENT, ERP12_APPROVED_EVENT]);
  if (!event?.detail) return null;
  try {
    const record = JSON.parse(event.detail) as TrustRecord;
    if (typeof record.key !== "string" || typeof record.receipts !== "object" || record.receipts === null) return null;
    return { record, approvedAt: event.type === ERP12_APPROVED_EVENT ? new Date(event.created_at) : null };
  } catch {
    return null;
  }
}

async function hasStoredRecords(orgId: string, configs: ConnectorConfigRow[]): Promise<boolean> {
  const r = await getDb().query<{ found: boolean }>("SELECT EXISTS (SELECT 1 FROM connector_records WHERE org_id = $1 AND config_id = ANY($2)) AS found", [orgId, configs.map((c) => c.id)]);
  return r.rows[0]?.found === true;
}

async function trust(orgId: string, identity: Erp12Identity, receipts: Record<string, string>, summary: string, extra: { type?: string; actor?: string; backup?: string } = {}) {
  const record: TrustRecord = { key: erp12IdentityKey(identity), ...identity, receipts, ...(extra.backup ? { backup: extra.backup } : {}) };
  await recordAuditEvent({ orgId, actor: extra.actor ?? "ABYS", type: extra.type ?? ERP12_TRUSTED_EVENT, summary: `${summary}: ${identity.database} (${identity.server})`, detail: JSON.stringify(record) });
}

/** Onaylı toplu ad değişikliğinden sonra ürünler henüz yeniden okunmadıysa adlar karşılaştırılamaz. */
async function namesAwaitingRefresh(orgId: string, configs: ConnectorConfigRow[], approvedAt: Date | null): Promise<boolean> {
  const products = configs.find((c) => entityOf(c) === "product");
  if (!approvedAt || !products) return false;
  const r = await getDb().query<{ done: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM connector_sync_runs WHERE org_id = $1 AND config_id = $2 AND status = 'success' AND finished_at > $3) AS done",
    [orgId, products.id, approvedAt.toISOString()]
  );
  return r.rows[0]?.done !== true;
}

/** Denetimin ABYS tarafı: güvenilen iz ve kayıtlı ürünler; kaynaktan yalnızca bunların karşılığı okunur. */
async function inspect(row: ConnectorConfigRow, configs: ConnectorConfigRow[]) {
  const [trusted, stored] = [await loadTrust(row.orgId), await storedProducts(row.orgId, configs)];
  const state = await readState(reader(row), Object.keys(trusted?.record.receipts ?? {}), stored.map((p) => p.id));
  return { trusted, stored, state, key: erp12IdentityKey(state.identity), receipts: matchReceipts(state, trusted?.record ?? null), products: matchProducts(state, stored) };
}
type Inspection = Awaited<ReturnType<typeof inspect>>;

/** Kaynak güvenilirse null, değilse nedeni. Güvenli ilk kurulumda ve kanıtlı yükseltmede güveni kaydeder. */
async function untrustedReason(row: ConnectorConfigRow, configs: ConnectorConfigRow[], seen: Inspection, readFrom?: string): Promise<string | null> {
  const { trusted, receipts, products, key, state: { identity } } = seen;
  const ends = () => readReceiptEnds(reader(row));
  // Okuma başladıysa (readFrom) ilk kurulum kısayolu kapalıdır: okunan veri başka veritabanının adına güvenilir sayılmasın.
  if (readFrom && readFrom !== key) return "Okuma sırasında veritabanı değişti.";
  const receiptsChanged = receipts.compared > 0 && share(receipts) < MIN_HISTORY_MATCH;
  // İlk kurulum: karışacak kayıt yok. İlk aktarım hiç yazamadan veritabanı değiştirilirse de ilk kurulumdur.
  if (!readFrom && !(await hasStoredRecords(row.orgId, configs))) {
    if (trusted?.record.key !== key || receiptsChanged) await trust(row.orgId, identity, await ends(), "ERP12 kaynağı ilk kurulumda kaydedildi");
    return null;
  }
  if (!trusted) {
    // Kimlik kaydı tutmayan sürümden (1.0.6 ve öncesi) yükseltme: yalnızca güçlü kanıtla kendiliğinden kabul edilir.
    if (products.known < MIN_PRODUCTS) return `Kayıtlı ürün sayısı (${products.known}) kaynağı doğrulamaya yetmiyor.`;
    if (!namesMatch(products)) return "Bağlanılan veritabanındaki ürünler kayıtlı ürünlerle uyuşmuyor.";
    const days = await matchDays(row, configs);
    if (!canContinueOnSameRecords({ products, days, receipts })) return "Kayıtlı satış geçmişi bağlanılan veritabanında doğrulanamadı.";
    await trust(row.orgId, identity, await ends(), "ERP12 kaynağı ürün ve satış geçmişiyle doğrulandı");
    return null;
  }

  const { record, approvedAt } = trusted;
  if (record.key !== key) {
    return record.server.toLowerCase() === identity.server.toLowerCase() && record.database.toLowerCase() === identity.database.toLowerCase()
      ? "Aynı addaki veritabanı yeniden oluşturulmuş veya geri yüklenmiş."
      : `Kayıtlı kaynak ${record.database} (${record.server}) iken bağlantı değişmiş.`;
  }
  if (receiptsChanged) return "Veritabanının adı aynı ama içindeki fişler değişmiş.";
  if (products.known > 0 && !namesMatch(products) && !(await namesAwaitingRefresh(row.orgId, configs, approvedAt))) return "Veritabanının adı aynı ama ürünler kayıtlı ürünlerle uyuşmuyor.";
  // Boş/az fişli veritabanı doldukça iz güçlendirilir.
  if (receipts.compared < RECEIPTS_PER_END * 2) {
    const now = await ends();
    const size = Object.keys(now).length;
    if (size >= Math.max(1, receipts.compared * 2) || (size === RECEIPTS_PER_END * 2 && size > receipts.compared)) await trust(row.orgId, identity, now, "ERP12 kaynak izi güncellendi");
  }
  return null;
}

const erp12Configs = async (orgId: string) => (await listConnectorConfigs(orgId)).filter(isErp12);

/**
 * ERP12 okumasından ve yazmasından önce çağrılır; kaynak güvenilir değilse fırlatır. Bağlantı hatası olduğu gibi geçer.
 * Okunan veritabanının anahtarını döner; yazmadan önceki çağrıya `readFrom` olarak verilir.
 */
export async function assertSameErp12Source(row: ConnectorConfigRow, readFrom?: string): Promise<string | undefined> {
  if (!isErp12(row)) return undefined;
  const configs = await erp12Configs(row.orgId);
  const seen = await inspect(row, configs);
  const { key, state: { identity } } = seen;
  const reason = await untrustedReason(row, configs, seen, readFrom);
  if (!reason) return key;
  const last = await lastEvent(row.orgId, [ERP12_TRUSTED_EVENT, ERP12_APPROVED_EVENT, ERP12_BLOCKED_EVENT, ERP12_SEPARATED_EVENT]);
  // Yarım saatte bir aynı satır yazılmasın.
  if (last?.type !== ERP12_BLOCKED_EVENT || (JSON.parse(last.detail ?? "{}") as { key?: string }).key !== key) {
    await recordAuditEvent({ orgId: row.orgId, actor: "ABYS", type: ERP12_BLOCKED_EVENT, summary: `ERP12 aktarımı durduruldu: ${identity.database} (${identity.server}). ${reason}`, detail: JSON.stringify({ key, ...identity }) });
  }
  throw new Erp12SourceBlockedError(reason, identity);
}

/** Onay penceresinin verisi: kaynak güvenilirse null. */
export async function reviewErp12Source(orgId: string): Promise<Erp12SourceReview | null> {
  const configs = await erp12Configs(orgId);
  const row = configs.find((c) => entityOf(c) === "order_line") ?? configs[0];
  if (!row) return null;
  try {
    await assertSameErp12Source(row);
    return null;
  } catch (error) {
    if (!(error instanceof Erp12SourceBlockedError) || !error.identity) throw error;
    const read = reader(row);
    // Kanıt ile gösterilen kimlik aynı okumadan gelir.
    const { trusted, stored, state, key, products, receipts } = await inspect(row, configs);
    const [overview] = await read(ERP12_OVERVIEW_QUERY);
    const evidence = { products, receipts, days: await matchDays(row, configs) };
    return {
      key,
      reason: error.message.replace(/^Aktarım durduruldu: /, "").replace(/ Bağlanılan: .*$/, ""),
      connected: {
        server: state.identity.server,
        database: state.identity.database,
        products: Number(overview?.products ?? 0),
        lastReceipt: text(overview?.last_receipt) || null,
        sampleProducts: (await read(ERP12_SAMPLE_PRODUCTS_QUERY)).map((r) => text(r.name)).filter(Boolean),
      },
      previous: { server: trusted?.record.server ?? null, database: trusted?.record.database ?? null, sampleProducts: stored.slice(0, 3).map((p) => text(p.name)).filter(Boolean) },
      evidence,
      canContinue: canContinueOnSameRecords(evidence),
    };
  }
}

export type Erp12ApprovalOutcome = "approved" | "already_trusted" | "source_changed" | "not_same_business";

/** Kullanıcı onayı: gösterilen kaynak hâlâ aynıysa ve geçmiş uyuşuyorsa güvenilir sayılır. */
export async function approveErp12Source(orgId: string, input: { key: string; actor: string; backup: string }): Promise<Erp12ApprovalOutcome> {
  const review = await reviewErp12Source(orgId);
  if (!review) return "already_trusted";
  if (review.key !== input.key) return "source_changed";
  if (!review.canContinue) return "not_same_business";
  const row = (await erp12Configs(orgId))[0];
  const read = reader(row);
  const receipts = await readReceiptEnds(read);
  const { identity } = await readState(read);
  if (erp12IdentityKey(identity) !== input.key) return "source_changed";
  await trust(orgId, identity, receipts, "Kullanıcı ERP12 kaynağını onayladı", { type: ERP12_APPROVED_EVENT, actor: input.actor, backup: input.backup });
  return "approved";
}

/** "Başka işletme" kararı: bu veritabanına hiçbir şey yazılmaz, yalnızca karar kaydedilir. */
export async function recordSeparateErp12Source(orgId: string, input: { key: string; actor: string; backup: string }): Promise<boolean> {
  const last = await lastEvent(orgId, [ERP12_BLOCKED_EVENT]);
  const blocked = JSON.parse(last?.detail ?? "{}") as Partial<TrustRecord>;
  if (blocked.key !== input.key) return false;
  await recordAuditEvent({
    orgId,
    actor: input.actor,
    type: ERP12_SEPARATED_EVENT,
    summary: `Kullanıcı ${blocked.database} (${blocked.server}) kaynağını başka işletme olarak ayırdı; bu veritabanı saklandı`,
    detail: JSON.stringify({ ...blocked, backup: input.backup }),
  });
  return true;
}

