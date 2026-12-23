import { getDb } from "../client";
import { addDays, businessDay, dayDiff, type DailySales } from "@/lib/intelligence/business-pulse";
import { buildSalesReport, type ReportGroup, type SalesReport, type SourceDay } from "@/lib/reports/sales-report";
import { field, loadProducts, numeric, primarySalesConfig, resolveSalesSource, saleDayRange, SALE_LINES, SALE_SUMS, VALID_LINE, type SalesSource, type SumRow } from "./sales-facts";

export interface LoadedSalesReport {
  source: SalesSource;
  /** ABYS'deki satış günlerinin aralığı. */
  available: { first: string; last: string };
  daily: DailySales[];
  report: SalesReport;
}

async function loadSourceDays(orgId: string, configId: string | null, from: string, to: string): Promise<Map<string, SourceDay>> {
  if (!configId) return new Map();
  const n = (...names: string[]) => numeric(field(...names));
  const r = await getDb().query<{ day: string; net: number | null; gross: number | null; returns: number | null; returned_units: number | null; receipts: number | null }>(
    `SELECT left(${field("observed_at")}, 10) AS day, ${n("net_sales")} AS net, ${n("gross_sales")} AS gross, ${n("returns_total")} AS returns,
            ${n("returned_units")} AS returned_units, ${n("transactions")} AS receipts
       FROM connector_records r
      WHERE r.org_id = $1 AND r.config_id = $2 AND r.entity = 'measurement' AND left(${field("observed_at")}, 10) BETWEEN $3 AND $4`,
    [orgId, configId, from, to]
  );
  return new Map(r.rows.filter((x) => x.net !== null).map((x) => [x.day, { net: x.net!, gross: x.gross, returns: x.returns, returnedUnits: x.returned_units, receipts: x.receipts }]));
}

/** Satış verisi yoksa null. Toplamlar SQL'de hesaplanır; satır sınırı yoktur. */
export async function loadSalesReport(orgId: string, from: string, to: string, group: ReportGroup, now = new Date()): Promise<LoadedSalesReport | null> {
  const configId = await primarySalesConfig(orgId);
  const source = configId ? await resolveSalesSource(orgId, configId) : null;
  if (!configId || !source) return null;
  const available = await saleDayRange(orgId, configId, addDays(businessDay(now), 1));
  if (!available) return null;
  const db = getDb();
  const prevFrom = addDays(from, -(dayDiff(to, from) + 1));
  const days = await db.query<SumRow & { day: string }>(
    `SELECT day, ${SALE_SUMS} FROM (${SALE_LINES}) l WHERE ${VALID_LINE} AND day >= $3 AND day <= $4 GROUP BY day`,
    [orgId, configId, prevFrom, to]
  );
  const items = await db.query<SumRow & { pid: string }>(
    `SELECT pid, ${SALE_SUMS} FROM (${SALE_LINES}) l WHERE ${VALID_LINE} AND day >= $3 AND day <= $4 GROUP BY pid`,
    [orgId, configId, from, to]
  );
  const products = new Map((await loadProducts(orgId, source.productConfigId)).map((p) => [p.id, p]));
  const daily: DailySales[] = days.rows.map((r) => ({ date: r.day, revenue: r.revenue, units: r.units, costedRevenue: r.costed_revenue, cost: r.cost }));
  return {
    source, available, daily,
    report: buildSalesReport({
      from, to, group, daily, firstDay: available.first, today: businessDay(now),
      source: await loadSourceDays(orgId, source.summaryConfigId, from, to),
      items: items.rows
        .filter((r) => r.revenue !== 0 || r.units !== 0)
        .map((r) => ({ id: r.pid, name: products.get(r.pid)?.name ?? null, category: products.get(r.pid)?.category ?? null, net: r.revenue, units: r.units, costedNet: r.costed_revenue, cost: r.cost })),
    }),
  };
}
