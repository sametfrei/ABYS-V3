import { getDb, migrate } from "../client";

/**
 * Satış satırlarının ortak SQL okuması. ERP12'de ürün, stok ve satış AYRI
 * bağlantılara yazılır (aynı SQL Server veritabanı); kimlikler yalnızca aynı
 * kaynak sistemde anlamlıdır. Bu modül satış bağlantısına ait ürün/stok
 * bağlantılarını bulur ve toplamları SQL'de hesaplar (satır sınırı yoktur).
 */

export const field = (...names: string[]) => `COALESCE(${names.map((n) => `r.data->'fields'->>'${n}'`).join(", ")})`;
/** Sayı olmayan metin hata vermez; NULL sayılır. */
export const numeric = (expr: string) => `CASE WHEN ${expr} ~ '^\\s*-?[0-9]+(\\.[0-9]+)?([eE][+-]?[0-9]+)?\\s*$' THEN (${expr})::float8 END`;

const PRODUCT = field("productId", "product_id");
/**
 * Satış günü (YYYY-MM-DD). İfade, migration 66'daki connector_records_sale_day
 * dizinininkiyle AYNI kalmalıdır; böylece dönem sorguları tüm geçmişi okumaz.
 */
export const SALE_DAY = `left(${field("order_date", "orderDate", "date")}, 10)`;
/** Geçerli satırlar: ürün, ISO gün, adet, tutar, satış anı birim maliyeti. $1 = org, $2 = bağlantı. */
export const SALE_LINES = `
  SELECT COALESCE(x."productId", x.product_id) AS pid, ${SALE_DAY} AS day,
         ${numeric('COALESCE(x.quantity, x.qty)')} AS qty,
         ${numeric('COALESCE(x.line_amount, x."lineAmount", x.amount)')} AS amount,
         ${numeric('COALESCE(x.unit_cost, x."unitCost")')} AS unit_cost
    FROM connector_records r
   CROSS JOIN LATERAL jsonb_to_record(r.data->'fields') AS x(
         "productId" text, product_id text, quantity text, qty text, line_amount text, "lineAmount" text, amount text, unit_cost text, "unitCost" text)
   WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'order_line'
     AND COALESCE(x."productId", x.product_id) IS NOT NULL AND ${SALE_DAY} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`;

/** Maliyeti bilinen satırların toplamları. Net iade satırı (eksi adet) maliyeti de geri alır. */
export const SALE_SUMS = `
  sum(qty)::float8 AS units, sum(amount)::float8 AS revenue,
  COALESCE(sum(qty) FILTER (WHERE unit_cost > 0), 0)::float8 AS costed_units,
  COALESCE(sum(amount) FILTER (WHERE unit_cost > 0), 0)::float8 AS costed_revenue,
  COALESCE(sum(qty * unit_cost) FILTER (WHERE unit_cost > 0), 0)::float8 AS cost`;
export const VALID_LINE = `qty IS NOT NULL AND amount IS NOT NULL`;

export interface SumRow {
  units: number;
  revenue: number;
  costed_units: number;
  costed_revenue: number;
  cost: number;
}

export interface SalesSource {
  salesConfigId: string;
  salesName: string;
  productConfigId: string | null;
  inventoryConfigId: string | null;
  /** Aynı sunucunun günlük satış özeti bağlantısı (mutabakat için). */
  summaryConfigId: string | null;
}

interface ConfigRow {
  id: string;
  name: string;
  connector_id: string;
  config: { kind?: string; connectionStringEnvVar?: string } | string;
}

/**
 * Satış bağlantısının ürün ve stok bağlantıları. Sıra:
 *  1. aynı bağlantıda kayıt varsa o;
 *  2. aynı SQL sunucusunu okuyan bağlantı (aynı connectionStringEnvVar);
 *  3. kurumda o türü veren TEK bağlantı varsa ve satılan ürünlerin en az %80'i orada bulunuyorsa o.
 * Hiçbiri yoksa null: farklı sistemlerin aynı numaralı ürünleri birbirine karıştırılmaz.
 */
export async function resolveSalesSource(orgId: string, salesConfigId: string): Promise<SalesSource | null> {
  await migrate();
  const db = getDb();
  const configs = await db.query<ConfigRow>("SELECT id, name, connector_id, config FROM connector_configs WHERE org_id = $1", [orgId]);
  const sales = configs.rows.find((c) => c.id === salesConfigId);
  if (!sales) return null;
  const parsed = (c: ConfigRow) => (typeof c.config === "string" ? (JSON.parse(c.config) as Exclude<ConfigRow["config"], string>) : c.config);
  const env = parsed(sales).kind === "sql" ? parsed(sales).connectionStringEnvVar : undefined;
  const sameServer = new Set(
    env ? configs.rows.filter((c) => c.connector_id === sales.connector_id && parsed(c).kind === "sql" && parsed(c).connectionStringEnvVar === env).map((c) => c.id) : []
  );

  const find = async (entity: "product" | "inventory"): Promise<string | null> => {
    const found = await db.query<{ config_id: string }>(
      `SELECT c.id AS config_id FROM connector_configs c
        WHERE c.org_id = $1 AND EXISTS (SELECT 1 FROM connector_records r WHERE r.org_id = $1 AND r.config_id = c.id AND r.entity = $2)
        ORDER BY c.created_at DESC`,
      [orgId, entity]
    );
    const ids = found.rows.map((r) => r.config_id);
    if (ids.includes(salesConfigId)) return salesConfigId;
    const sibling = ids.find((id) => sameServer.has(id));
    if (sibling) return sibling;
    if (ids.length !== 1) return null;
    const key = entity === "product" ? "p.external_id" : "COALESCE(p.data->'fields'->>'productId', p.data->'fields'->>'product_id')";
    const overlap = await db.query<{ total: number; matched: number }>(
      `WITH sold AS (SELECT DISTINCT ${PRODUCT} AS pid FROM connector_records r WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'order_line'),
            known AS (SELECT DISTINCT ${key} AS pid FROM connector_records p WHERE p.org_id = $1 AND p.config_id = $3 AND p.entity = $4)
       SELECT count(*)::int AS total, count(known.pid)::int AS matched FROM sold LEFT JOIN known USING (pid) WHERE sold.pid IS NOT NULL`,
      [orgId, salesConfigId, ids[0], entity]
    );
    const { total, matched } = overlap.rows[0] ?? { total: 0, matched: 0 };
    return total > 0 && matched / total >= 0.8 ? ids[0] : null;
  };
  const [productConfigId, inventoryConfigId] = [await find("product"), await find("inventory")];
  const summaryConfigId = configs.rows.find((c) => sameServer.has(c.id) && (parsed(c) as { entity?: string }).entity === "measurement")?.id ?? null;
  return { salesConfigId, salesName: sales.name, productConfigId, inventoryConfigId, summaryConfigId };
}

/** Kayıtlı ilk ve (verilen günden önceki) son satış günü; dizinden okunur. */
export async function saleDayRange(orgId: string, configId: string, before: string): Promise<{ first: string; last: string } | null> {
  const edge = async (order: "ASC" | "DESC") =>
    (
      await getDb().query<{ day: string }>(
        `SELECT ${SALE_DAY} AS day FROM connector_records r
          WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'order_line' AND ${SALE_DAY} >= '1990-01-01' AND ${SALE_DAY} < $3
          ORDER BY ${SALE_DAY} ${order} LIMIT 1`,
        [orgId, configId, before]
      )
    ).rows[0]?.day;
  const [first, last] = [await edge("ASC"), await edge("DESC")];
  return first && last ? { first, last } : null;
}

/** Kaynağın kendi hesapladığı günlük net satışlar (YYYY-MM-DD → tutar). */
export async function loadDailySummary(orgId: string, configId: string | null, from: string, to: string): Promise<Map<string, number>> {
  if (!configId) return new Map();
  const r = await getDb().query<{ day: string; v: number | null }>(
    `SELECT left(${field("observed_at")}, 10) AS day, ${numeric(field("net_sales"))} AS v
       FROM connector_records r
      WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'measurement' AND left(${field("observed_at")}, 10) BETWEEN $3 AND $4`,
    [orgId, configId, from, to]
  );
  return new Map(r.rows.filter((x): x is { day: string; v: number } => x.v !== null).map((x) => [x.day, x.v]));
}

export interface SourceSync {
  lastSuccessAt: string | null;
  /** Son biten eşitleme başarısızsa nedeni. */
  error: string | null;
}

export async function loadSourceSync(orgId: string, configId: string): Promise<SourceSync> {
  const r = await getDb().query<{ ok: string | Date | null; status: string | null; error: string | null }>(
    `SELECT (SELECT max(finished_at) FROM connector_sync_runs WHERE org_id = $1 AND config_id = $2 AND status = 'success') AS ok, l.status, l.error
       FROM (SELECT 1) one LEFT JOIN LATERAL (
         SELECT status, error FROM connector_sync_runs WHERE org_id = $1 AND config_id = $2 AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1) l ON true`,
    [orgId, configId]
  );
  const row = r.rows[0];
  return { lastSuccessAt: row?.ok ? new Date(row.ok).toISOString() : null, error: row?.status === "failed" ? row.error ?? "" : null };
}

/** Satış kaydı en çok olan bağlantı (Maliyet Baskısı ile aynı seçim). */
export async function primarySalesConfig(orgId: string): Promise<string | null> {
  await migrate();
  const r = await getDb().query<{ config_id: string }>(
    `SELECT config_id FROM connector_records WHERE org_id = $1 AND entity = 'order_line' GROUP BY config_id ORDER BY count(*) DESC, config_id LIMIT 1`,
    [orgId]
  );
  return r.rows[0]?.config_id ?? null;
}

export async function loadProducts(orgId: string, configId: string | null) {
  if (!configId) return [];
  const r = await getDb().query<{ id: string; name: string | null; category: string | null; unit_cost: number | null }>(
    `SELECT r.external_id AS id, ${field("name", "sku")} AS name, ${field("category")} AS category, ${numeric(field("unit_cost", "unitCost"))} AS unit_cost
       FROM connector_records r WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'product'`,
    [orgId, configId]
  );
  return r.rows;
}

export async function loadStock(orgId: string, configId: string | null): Promise<Map<string, number>> {
  if (!configId) return new Map();
  const r = await getDb().query<{ pid: string | null; qty: number | null }>(
    `SELECT ${PRODUCT} AS pid, sum(${numeric(field("quantity"))})::float8 AS qty
       FROM connector_records r WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'inventory' GROUP BY 1`,
    [orgId, configId]
  );
  return new Map(r.rows.filter((x): x is { pid: string; qty: number } => x.pid !== null && x.qty !== null).map((x) => [x.pid, x.qty]));
}
