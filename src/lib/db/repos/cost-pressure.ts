import { getDb, migrate } from "../client";
import type { CostProduct, CostSaleLine, CostStock } from "@/lib/intelligence/cost-pressure";
import { loadProducts, loadStock, resolveSalesSource, saleDayRange, SALE_LINES, VALID_LINE } from "./sales-facts";

/**
 * Maliyet baskısı girdileri: satış bağlantısı ile aynı kaynak sistemin ürün ve
 * stok bağlantıları (ERP12'de üçü ayrı bağlantıdır; bkz. resolveSalesSource).
 * Farklı kaynaklar karıştırılmaz. org_id çağırandan (oturumdan) gelir.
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

export async function loadCostPressureInputs(orgId: string, configId: string, windowDays = 60): Promise<CostPressureInputs | null> {
  const source = await resolveSalesSource(orgId, configId);
  if (!source) return null;
  const db = getDb();
  const latest = (await saleDayRange(orgId, configId, "9999-12-31"))?.last ?? null;
  const latestSaleAt = latest && Number.isFinite(Date.parse(latest)) ? new Date(latest).toISOString() : null;
  const products = await loadProducts(orgId, source.productConfigId);
  const stock = await loadStock(orgId, source.inventoryConfigId);
  // Yalnızca pencere içi satırlar ürün ve birim maliyet bazında toplanır: tüm ürünler
  // kapsanır, satır sayısı sınırı yüzünden hiçbir ürün sessizce dışarıda kalmaz.
  const lines = latestSaleAt
    ? await db.query<{ pid: string; units: number; revenue: number; unit_cost: number | null }>(
        `SELECT pid, unit_cost, sum(qty)::float8 AS units, sum(amount)::float8 AS revenue
           FROM (${SALE_LINES}) l WHERE ${VALID_LINE} AND day > $3 AND day <= $4 GROUP BY pid, unit_cost`,
        [orgId, configId, new Date(Date.parse(latestSaleAt) - windowDays * 86_400_000).toISOString().slice(0, 10), latest]
      )
    : { rows: [] };
  return {
    configId,
    configName: source.salesName,
    products: products.map((p) => ({ productId: p.id, name: p.name, category: p.category, currentUnitCost: p.unit_cost })),
    stock: [...stock].map(([productId, quantity]) => ({ productId, quantity })),
    sales: lines.rows.map((r) => ({ productId: r.pid, date: latestSaleAt!, quantity: r.units, lineAmount: r.revenue, unitCost: r.unit_cost })),
    latestSaleAt,
    truncated: false,
  };
}
