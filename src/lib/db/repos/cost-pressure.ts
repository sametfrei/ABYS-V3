import { getDb, migrate } from "../client";
import type { CanonicalRecord } from "@/lib/connectors/types";
import type { CostProduct, CostSaleLine, CostStock } from "@/lib/intelligence/cost-pressure";

/**
 * Maliyet baskısı girdileri: tek bir bağlantının ürün, stok ve ürün-satış
 * kayıtları. Kimlikler aynı kaynaktan geldiği için birleştirme bağlantı içinde
 * yapılır; farklı kaynaklar karıştırılmaz. org_id çağırandan (oturumdan) gelir.
 */
export interface CostPressureInputs {
  configId: string;
  configName: string;
  products: CostProduct[];
  stock: CostStock[];
  sales: CostSaleLine[];
  /** Kayıtlardaki en son satış tarihi; analiz bu güne göre yapılır. */
  latestSaleAt: string | null;
  truncated: boolean;
}

const MAX_ROWS = 50_000;

type Fields = CanonicalRecord["fields"];

function pick(fields: Fields, keys: string[]): unknown {
  for (const k of keys) if (fields[k] !== undefined && fields[k] !== null) return fields[k];
  return undefined;
}
function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}
function date(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString();
  const s = str(v);
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Ürün-satış kaydı olan bağlantılar, en çok kaydı olan önce. */
export async function listCostPressureSources(orgId: string): Promise<{ configId: string; name: string; saleRecords: number }[]> {
  await migrate();
  const rows = await getDb().query<{ config_id: string; name: string; n: number }>(
    `SELECT r.config_id, c.name, count(*)::int AS n
       FROM connector_records r JOIN connector_configs c ON c.id = r.config_id AND c.org_id = r.org_id
      WHERE r.org_id = $1 AND r.entity = 'order_line'
      GROUP BY r.config_id, c.name
      ORDER BY n DESC`,
    [orgId]
  );
  return rows.rows.map((r) => ({ configId: r.config_id, name: r.name, saleRecords: Number(r.n) }));
}

export async function loadCostPressureInputs(orgId: string, configId: string): Promise<CostPressureInputs | null> {
  await migrate();
  const db = getDb();
  const config = await db.query<{ name: string }>(
    `SELECT name FROM connector_configs WHERE org_id = $1 AND id = $2`,
    [orgId, configId]
  );
  if (config.rows.length === 0) return null;

  let truncated = false;
  const load = async (entity: string) => {
    const res = await db.query<{ external_id: string; data: { fields?: Fields } | string }>(
      `SELECT external_id, data FROM connector_records
        WHERE org_id = $1 AND config_id = $2 AND entity = $3
        ORDER BY external_id LIMIT ${MAX_ROWS + 1}`,
      [orgId, configId, entity]
    );
    if (res.rows.length > MAX_ROWS) truncated = true;
    return res.rows.slice(0, MAX_ROWS).map((row) => {
      const data = typeof row.data === "string" ? (JSON.parse(row.data) as { fields?: Fields }) : row.data;
      return { id: row.external_id, fields: data?.fields ?? {} };
    });
  };

  const [productRows, stockRows, saleRows] = [await load("product"), await load("inventory"), await load("order_line")];

  const products: CostProduct[] = productRows.map((r) => ({
    productId: r.id,
    name: str(pick(r.fields, ["name", "sku"])),
    category: str(pick(r.fields, ["category"])),
    currentUnitCost: num(pick(r.fields, ["unit_cost", "unitCost"])),
  }));
  const stock: CostStock[] = [];
  for (const r of stockRows) {
    const productId = str(pick(r.fields, ["productId", "product_id"]));
    const quantity = num(pick(r.fields, ["quantity"]));
    if (productId && quantity !== null) stock.push({ productId, quantity });
  }
  const sales: CostSaleLine[] = [];
  let latest = -Infinity;
  for (const r of saleRows) {
    const productId = str(pick(r.fields, ["productId", "product_id"]));
    const at = date(pick(r.fields, ["order_date", "orderDate", "date"]));
    const quantity = num(pick(r.fields, ["quantity", "qty"]));
    const lineAmount = num(pick(r.fields, ["line_amount", "lineAmount", "amount"]));
    if (!productId || !at || quantity === null || lineAmount === null) continue;
    sales.push({ productId, date: at, quantity, lineAmount, unitCost: num(pick(r.fields, ["unit_cost", "unitCost"])) });
    latest = Math.max(latest, Date.parse(at));
  }

  return {
    configId,
    configName: config.rows[0].name,
    products,
    stock,
    sales,
    latestSaleAt: Number.isFinite(latest) ? new Date(latest).toISOString() : null,
    truncated,
  };
}
