import { randomUUID } from "node:crypto";
import { getDb, migrate } from "../client";
import {
  addDays,
  analyzeBusinessPulse,
  businessDay,
  dayDiff,
  DEAD_STOCK_DAYS,
  emptyWindow,
  measureFollowup,
  reconcileDaily,
  type BusinessPulse,
  type DailySales,
  type FindingKind,
  type FollowupBaseline,
  type FollowupMeasurement,
  type PulseProduct,
  type Reconciliation,
  type WindowSales,
} from "@/lib/intelligence/business-pulse";
import { loadDailySummary, loadProducts, loadStock, primarySalesConfig, resolveSalesSource, saleDayRange, SALE_LINES, SALE_SUMS, VALID_LINE, type SalesSource, type SumRow } from "./sales-facts";

export interface LoadedPulse {
  source: SalesSource;
  pulse: BusinessPulse | null;
  products: Map<string, PulseProduct>;
  reconciliation: Reconciliation | null;
}

const toWindow = (r: SumRow): WindowSales => ({
  units: r.units, revenue: r.revenue, costedUnits: r.costed_units, costedRevenue: r.costed_revenue, cost: r.cost,
});

async function compute(orgId: string, configId: string, today: string): Promise<LoadedPulse | null> {
  const source = await resolveSalesSource(orgId, configId);
  if (!source) return null;
  const db = getDb();
  const products = new Map<string, PulseProduct>();
  const range = await saleDayRange(orgId, configId, today);
  if (!range) return { source, pulse: null, products, reconciliation: null };
  const { first: firstDay, last: asOf } = range;
  // Tek tarama, son 90 gün: gün toplamları ve ürün pencereleri birlikte.
  const facts = await db.query<SumRow & { day: string | null; pid: string | null; win: string | null; last_day: string; by_day: number }>(
    `SELECT day, pid, win, max(day) AS last_day, GROUPING(day)::int AS by_day, ${SALE_SUMS}
       FROM (SELECT l.*, CASE WHEN day > $6 THEN 'today' WHEN day >= $3 THEN 'current' WHEN day >= $4 THEN 'previous' ELSE 'older' END AS win
               FROM (${SALE_LINES}) l WHERE ${VALID_LINE} AND day >= $5 AND day <= $7) w
      GROUP BY GROUPING SETS ((day), (pid, win))`,
    [orgId, configId, addDays(asOf, -29), addDays(asOf, -59), addDays(asOf, -(DEAD_STOCK_DAYS - 1)), asOf, today]
  );
  const daily: DailySales[] = [];
  const windows: typeof facts.rows = [];
  for (const r of facts.rows) {
    if (r.by_day === 0) daily.push({ date: r.day!, revenue: r.revenue, units: r.units, costedRevenue: r.costed_revenue, cost: r.cost });
    else if (r.win !== "today") windows.push(r);
  }
  const stock = await loadStock(orgId, source.inventoryConfigId);
  const entry = (id: string): PulseProduct => {
    let p = products.get(id);
    if (!p) {
      p = { productId: id, name: null, category: null, unitCost: null, stock: stock.get(id) ?? null, current: emptyWindow(), previous: emptyWindow(), lastSale: null };
      products.set(id, p);
    }
    return p;
  };
  for (const r of await loadProducts(orgId, source.productConfigId)) Object.assign(entry(r.id), { name: r.name, category: r.category, unitCost: r.unit_cost });
  for (const id of stock.keys()) entry(id);
  for (const r of windows) {
    const p = entry(r.pid!);
    if (r.win === "current") p.current = toWindow(r);
    else if (r.win === "previous") p.previous = toWindow(r);
    if (p.lastSale === null || r.last_day > p.lastSale) p.lastSale = r.last_day;
  }
  const from = addDays(asOf, -29);
  const reconciliation = reconcileDaily(daily, await loadDailySummary(orgId, source.summaryConfigId, from, asOf), from, asOf);
  return { source, reconciliation, pulse: analyzeBusinessPulse(daily, [...products.values()], today, { firstDay }), products };
}

type Cache = { key: string; at: number; value: Promise<LoadedPulse | null> };
const registry = globalThis as typeof globalThis & { __abysPulse?: Map<string, Cache> };
const TTL_MS = 10 * 60_000;

/**
 * Kurumun güncel özeti. Hesap, veri yeni senkronlanmadıkça tekrarlanmaz: dükkân
 * bilgisayarında her ekran açılışı yüz binlerce satırı yeniden okumasın.
 */
export async function loadBusinessPulse(orgId: string, now = new Date()): Promise<LoadedPulse | null> {
  await migrate();
  const configId = await primarySalesConfig(orgId);
  if (!configId) return null;
  const stamp = await getDb().query<{ v: string | null }>(
    `SELECT string_agg(e || ':' || COALESCE((SELECT max(synced_at)::text FROM connector_records WHERE org_id = $1 AND entity = e), ''), '|') AS v
       FROM unnest(ARRAY['order_line','product','inventory','measurement']) AS e`,
    [orgId]
  );
  const today = businessDay(now);
  const key = `${configId}|${today}|${stamp.rows[0]?.v}`;
  const cache = (registry.__abysPulse ??= new Map());
  const hit = cache.get(orgId);
  if (hit && hit.key === key && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = compute(orgId, configId, today);
  cache.set(orgId, { key, at: Date.now(), value });
  if (cache.size > 50) cache.delete(cache.keys().next().value!);
  value.catch(() => cache.delete(orgId));
  return value;
}

export interface Followup {
  id: string;
  kind: FindingKind;
  productId: string;
  productName: string;
  note: string | null;
  baseline: FollowupBaseline;
  createdBy: string;
  createdAt: string;
  closedAt: string | null;
  measurement: FollowupMeasurement | null;
}

interface FollowupRow {
  id: string; kind: FindingKind; config_id: string; product_id: string; product_name: string; note: string | null;
  baseline: FollowupBaseline | string; created_by_name: string; created_at: string | Date; closed_at: string | Date | null;
}

export async function listFollowups(orgId: string, loaded: LoadedPulse | null): Promise<Followup[]> {
  await migrate();
  const db = getDb();
  const rows = (
    await db.query<FollowupRow>(
      `SELECT id, kind, config_id, product_id, product_name, note, baseline, created_by_name, created_at, closed_at
         FROM insight_followups WHERE org_id = $1 ORDER BY closed_at IS NOT NULL, created_at DESC LIMIT 100`,
      [orgId]
    )
  ).rows;
  if (rows.length === 0) return [];
  const pulse = loaded?.pulse ?? null;
  const sales = pulse
    ? (
        await db.query<SumRow & { pid: string; day: string }>(
          `SELECT pid, day, ${SALE_SUMS} FROM (${SALE_LINES}) l WHERE ${VALID_LINE} AND day >= $4 AND pid = ANY($3::text[]) GROUP BY pid, day`,
          [orgId, loaded!.source.salesConfigId, [...new Set(rows.map((r) => r.product_id))], businessDay(new Date(Math.min(...rows.map((r) => new Date(r.created_at).getTime()))))]
        )
      ).rows
    : [];
  return rows.map((row) => {
    const baseline = typeof row.baseline === "string" ? (JSON.parse(row.baseline) as FollowupBaseline) : row.baseline;
    let measurement: FollowupMeasurement | null = null;
    // Bağlantı değiştiyse ürün numarası başka ürünü gösterebilir: ölçüm yapılmaz.
    if (pulse && row.config_id === loaded!.source.salesConfigId) {
      const started = businessDay(new Date(row.created_at));
      const closed = row.closed_at ? businessDay(new Date(row.closed_at)) : null;
      const end = closed && closed < pulse.asOf ? closed : pulse.asOf;
      const after = sales.filter((s) => s.pid === row.product_id && s.day > started && s.day <= end);
      const product = loaded!.products.get(row.product_id);
      measurement = measureFollowup(row.kind, baseline, {
        days: dayDiff(end, started),
        profit: after.reduce((s, x) => s + x.costed_revenue - x.cost, 0),
        units: after.reduce((s, x) => s + x.units, 0),
        revenue: after.reduce((s, x) => s + x.revenue, 0),
        stock: product?.stock ?? null,
        unitCost: product?.unitCost ?? null,
        stillFound: pulse.findings[row.kind].some((f) => f.productId === row.product_id),
      });
    }
    return {
      id: row.id, kind: row.kind, productId: row.product_id, productName: row.product_name, note: row.note, baseline,
      createdBy: row.created_by_name, createdAt: new Date(row.created_at).toISOString(),
      closedAt: row.closed_at ? new Date(row.closed_at).toISOString() : null, measurement,
    };
  });
}

/** Bulguyu takibe alır. Başlangıç ölçüsü sunucudaki güncel bulgudan yazılır; bulgu yoksa null. */
export async function createFollowup(p: { orgId: string; userId: string; userName: string; kind: FindingKind; productId: string; note?: string }): Promise<{ id: string; created: boolean } | null> {
  const loaded = await loadBusinessPulse(p.orgId);
  const finding = loaded?.pulse?.findings[p.kind].find((f) => f.productId === p.productId);
  const product = loaded?.products.get(p.productId);
  if (!loaded?.pulse || !finding || !product) return null;
  const baseline: FollowupBaseline = {
    asOf: loaded.pulse.asOf,
    impact: finding.impact,
    dailyProfit: (product.current.costedRevenue - product.current.cost) / Math.min(30, loaded.pulse.historyDays),
    price: finding.price,
    stock: finding.stock,
    tiedCapital: p.kind === "dead_stock" ? finding.impact : null,
  };
  const id = randomUUID();
  const r = await getDb().query<{ id: string }>(
    `INSERT INTO insight_followups (id, org_id, config_id, kind, product_id, product_name, note, baseline, created_by_id, created_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
     ON CONFLICT (org_id, config_id, kind, product_id) WHERE closed_at IS NULL DO NOTHING RETURNING id`,
    [id, p.orgId, loaded.source.salesConfigId, p.kind, p.productId, finding.name, p.note?.trim() || null, JSON.stringify(baseline), p.userId, p.userName]
  );
  return { id: r.rows[0]?.id ?? "", created: r.rows.length > 0 };
}

export async function closeFollowup(orgId: string, id: string, userName: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query("UPDATE insight_followups SET closed_at = now(), closed_by_name = $3 WHERE org_id = $1 AND id = $2 AND closed_at IS NULL RETURNING id", [orgId, id, userName]);
  return r.rows.length > 0;
}

