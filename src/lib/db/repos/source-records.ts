import { getDb, migrate } from "../client";
import { DATED_ENTITIES, orderFields, SORTABLE } from "@/lib/source-record-fields";
import { field, numeric, SALE_DAY } from "./sales-facts";

/**
 * ERP/kaynak sistemlerden alınan kayıtların işlenmemiş (kanonik alanlarıyla)
 * görünümü. Yalnızca oturumdaki kurumun verisi okunur; bağlantı ayarları
 * (sırlar içerebilir) asla döndürülmez. Kayıtlar değiştirilmez.
 */
export interface SourceSummary {
  configId: string;
  name: string;
  connectorId: string;
  entities: { entity: string; count: number; lastSyncedAt: string | null }[];
}

export interface SourceRecordRow {
  externalId: string;
  entity: string;
  fields: Record<string, unknown>;
  sourceUpdatedAt: string | null;
  syncedAt: string;
}

/**
 * Arama kalıbı: ERP'de büyük harfle yazılmış "ÇİKOLATA", "çikolata" ya da
 * "cikolata" yazınca da bulunur. Metin düz aranır (özel karakterler kaçırılır);
 * yalnızca Türkçe harfler eş harfleriyle genişletilir. `~*` ile kullanılır ve
 * satır başına translate/lower çağrısından belirgin biçimde hızlıdır.
 */
const LETTER_GROUPS = ["iİıI", "cçCÇ", "gğGĞ", "oöOÖ", "sşSŞ", "uüUÜ"];
export function searchPattern(text: string): string {
  return [...text.normalize("NFC")]
    .map((c) => {
      const group = LETTER_GROUPS.find((g) => g.includes(c));
      if (group) return `[${group}]`;
      return /[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(c) ? `\\${c}` : c;
    })
    .join("");
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

export async function listSourceSummaries(orgId: string): Promise<SourceSummary[]> {
  await migrate();
  const rows = await getDb().query<{
    config_id: string;
    name: string;
    connector_id: string;
    entity: string;
    n: number;
    last: string | Date | null;
  }>(
    `SELECT c.id AS config_id, c.name, c.connector_id, r.entity, count(*)::int AS n,
            -- Değişmeyen kayıt yeniden yazılmaz: son eşitleme, son başarılı çalıştırmadır.
            GREATEST(max(r.synced_at), (SELECT max(s.finished_at) FROM connector_sync_runs s WHERE s.org_id = c.org_id AND s.config_id = c.id AND s.status = 'success')) AS last
       FROM connector_records r
       JOIN connector_configs c ON c.id = r.config_id AND c.org_id = r.org_id
      WHERE r.org_id = $1
      GROUP BY c.id, c.org_id, c.name, c.connector_id, r.entity
      ORDER BY c.name, r.entity`,
    [orgId]
  );
  const out = new Map<string, SourceSummary>();
  for (const r of rows.rows) {
    const s = out.get(r.config_id) ?? { configId: r.config_id, name: r.name, connectorId: r.connector_id, entities: [] };
    s.entities.push({ entity: r.entity, count: r.n, lastSyncedAt: iso(r.last) });
    out.set(r.config_id, s);
  }
  return [...out.values()];
}

/** Bağlantı bu kuruma mı ait? (Sayfa isteklerinde tüm özeti hesaplamadan doğrulama.) */
export async function sourceBelongsToOrg(orgId: string, configId: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query("SELECT 1 FROM connector_configs WHERE id = $1 AND org_id = $2", [configId, orgId]);
  return r.rows.length > 0;
}

export interface SourceRecordFilter {
  configId: string;
  entity: string;
  query?: string;
  /** Dahil gün aralığı (YYYY-MM-DD); yalnızca günü olan türlerde. */
  from?: string;
  to?: string;
}

/** Satış günü ifadesi dizinlidir; diğer günlü türler (günlük özet) az satırlıdır. */
const dayOf = (entity: string) => (entity === "order_line" ? SALE_DAY : `left(${field("observed_at", "order_date", "orderDate", "date")}, 10)`);

/** Liste ve indirme aynı süzgeci kullanır. Tablo takma adı `r`; parametreler $1'den başlar. */
async function recordFilter(orgId: string, f: SourceRecordFilter): Promise<{ where: string; values: unknown[] }> {
  const values: unknown[] = [orgId, f.configId, f.entity];
  const add = (v: unknown) => `$${values.push(v)}`;
  // Tür sabit yazılırsa planlayıcı satış günü dizinini (kısmi dizin) kullanabilir.
  let where = `r.org_id = $1 AND r.config_id = $2 AND r.entity = $3${f.entity === "order_line" ? " AND r.entity = 'order_line'" : ""}`;
  if (DATED_ENTITIES.has(f.entity)) {
    if (f.from) where += ` AND ${dayOf(f.entity)} >= ${add(f.from)}`;
    if (f.to) where += ` AND ${dayOf(f.entity)} <= ${add(f.to)}`;
  }
  const q = searchPattern(f.query?.trim() ?? "");
  if (!q) return { where, values };
  // Satış/stok kayıtlarında yalnızca ürün kodu vardır: ada uyan ürünlerin kodlarıyla da aranır.
  let productIds: string[] = [];
  if (f.entity !== "product") {
    const products = await getDb().query<{ external_id: string }>(
      `SELECT DISTINCT external_id FROM connector_records
        WHERE org_id = $1 AND entity = 'product'
          AND (data->'fields'->>'name' ~* $2 OR data->'fields'->>'sku' ~* $2)`,
      [orgId, q]
    );
    productIds = products.rows.map((r) => r.external_id);
  }
  where += ` AND ((r.data->'fields')::text ~* ${add(q)} OR r.data->'fields'->>'productId' = ANY(${add(productIds)}::text[]))`;
  return { where, values };
}

/** Yalnızca SORTABLE listesindeki alan adları SQL'e girer. Boş değerler sonda. */
function orderBy(entity: string, sort: string | undefined, dir: "asc" | "desc"): string {
  const kind = sort ? SORTABLE.get(sort) : undefined;
  if (sort && kind) {
    const raw = field(sort);
    return `${kind === "number" ? numeric(raw) : raw} ${dir === "asc" ? "ASC" : "DESC"} NULLS LAST, r.external_id`;
  }
  return DATED_ENTITIES.has(entity) ? `${dayOf(entity)} DESC, r.external_id` : "r.synced_at DESC, r.external_id DESC";
}

export async function listSourceRecords(
  orgId: string,
  params: SourceRecordFilter & { sort?: string; dir?: "asc" | "desc"; limit: number; offset: number }
): Promise<{ records: SourceRecordRow[]; hasMore: boolean; productNames: Record<string, string> }> {
  await migrate();
  const { where, values } = await recordFilter(orgId, params);
  const rows = await getDb().query<{
    external_id: string;
    entity: string;
    data: { fields?: Record<string, unknown> } | string;
    source_updated_at: string | Date | null;
    synced_at: string | Date;
  }>(
    `SELECT r.external_id, r.entity, r.data, r.source_updated_at, r.synced_at
       FROM connector_records r
      WHERE ${where}
      ORDER BY ${orderBy(params.entity, params.sort, params.dir ?? "desc")}
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, params.limit + 1, params.offset]
  );
  const records = rows.rows.slice(0, params.limit).map((r) => {
    const data = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
    return {
      externalId: r.external_id,
      entity: r.entity,
      fields: data?.fields ?? {},
      sourceUpdatedAt: iso(r.source_updated_at),
      syncedAt: iso(r.synced_at)!,
    };
  });
  // Satış/stok satırlarında ürün kodunun yanında adı gösterilir (aynı kurumun ürün kayıtlarından).
  const ids = [...new Set(records.map((r) => r.fields.productId).filter((v): v is string | number => typeof v === "string" || typeof v === "number").map(String))];
  const productNames: Record<string, string> = {};
  if (ids.length && params.entity !== "product") {
    const names = await getDb().query<{ external_id: string; name: string | null }>(
      `SELECT DISTINCT ON (external_id) external_id, data->'fields'->>'name' AS name
         FROM connector_records
        WHERE org_id = $1 AND entity = 'product' AND external_id = ANY($2)
        ORDER BY external_id, synced_at DESC`,
      [orgId, ids]
    );
    for (const n of names.rows) if (n.name) productNames[n.external_id] = n.name;
  }
  return { records, hasMore: rows.rows.length > params.limit, productNames };
}

/** Tek dosyada en fazla satır: Excel ve az bellekli bilgisayar sorunsuz açabilsin. */
export const MAX_EXPORT_ROWS = 300_000;
const EXPORT_CHUNK = 5000;

export interface SourceExport {
  total: number;
  columns: string[];
  /** Ürün kaydı dışındaki türlerde ürün kodunun yanına adı da yazılır. */
  withProductName: boolean;
  rows: AsyncGenerator<{ externalId: string; productName: string | null; fields: Record<string, unknown>; sourceUpdatedAt: string | null }[]>;
}

/** Süzgece uyan bütün kayıtlar, kaynak kimliği sırasıyla parça parça (sayfa kaydırması yoktur; her satır bir kez okunur). */
export async function exportSourceRecords(orgId: string, f: SourceRecordFilter): Promise<SourceExport> {
  await migrate();
  const { where, values } = await recordFilter(orgId, f);
  const count = await getDb().query<{ n: number }>(`SELECT count(*)::int AS n FROM connector_records r WHERE ${where}`, values);
  const total = count.rows[0]?.n ?? 0;
  if (total > MAX_EXPORT_ROWS) return { total, columns: [], withProductName: false, rows: (async function* () {})() };
  const keys = await getDb().query<{ k: string; n: number }>(
    `SELECT k, count(*)::int AS n FROM connector_records r CROSS JOIN LATERAL jsonb_object_keys(r.data->'fields') AS k WHERE ${where} GROUP BY k`,
    values
  );
  const columns = orderFields(new Map(keys.rows.map((r) => [r.k, r.n])));
  const withProductName = f.entity !== "product" && columns.includes("productId");
  const names = new Map<string, string>();
  if (withProductName) {
    const products = await getDb().query<{ external_id: string; name: string | null }>(
      "SELECT external_id, data->'fields'->>'name' AS name FROM connector_records WHERE org_id = $1 AND entity = 'product' ORDER BY synced_at",
      [orgId]
    );
    for (const p of products.rows) if (p.name) names.set(p.external_id, p.name);
  }
  async function* rows() {
    let after = "";
    for (;;) {
      const page = await getDb().query<{ external_id: string; data: { fields?: Record<string, unknown> }; source_updated_at: string | Date | null }>(
        `SELECT r.external_id, r.data, r.source_updated_at FROM connector_records r
          WHERE ${where} AND r.external_id > $${values.length + 1} ORDER BY r.external_id LIMIT ${EXPORT_CHUNK}`,
        [...values, after]
      );
      if (page.rows.length === 0) return;
      after = page.rows[page.rows.length - 1].external_id;
      yield page.rows.map((r) => {
        const fields = r.data?.fields ?? {};
        return { externalId: r.external_id, productName: names.get(String(fields.productId ?? "")) ?? null, fields, sourceUpdatedAt: iso(r.source_updated_at) };
      });
      if (page.rows.length < EXPORT_CHUNK) return;
    }
  }
  return { total, columns, withProductName, rows: rows() };
}
