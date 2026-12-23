import { addDays, changePct, dayDiff, reconcileDaily, type DailySales, type Reconciliation } from "@/lib/intelligence/business-pulse";

/**
 * Tarih aralıklı satış raporu — saf hesap, dil modeli kullanmaz. Formüller ve eksik
 * veri kuralları: docs/KPI_SOZLUGU.md. Bilinmeyen değer null kalır, 0 yazılmaz.
 */

export type ReportGroup = "day" | "week" | "month";
export const REPORT_GROUPS: readonly ReportGroup[] = ["day", "week", "month"];
export const MAX_REPORT_DAYS = 400;

/** Kaynağın kendi hesapladığı günlük özet; eski sürümle okunan günlerde brüt/iade yoktur. */
export interface SourceDay {
  net: number;
  gross: number | null;
  returns: number | null;
  returnedUnits: number | null;
  receipts: number | null;
}

export interface ReportRow {
  /** Dönemin ilk ve son günü (rapor aralığıyla kırpılmış). */
  from: string;
  to: string;
  net: number;
  gross: number | null;
  returns: number | null;
  units: number;
  receipts: number | null;
  /** Maliyeti bilinen satışların maliyeti ve bunların net satışı. */
  cost: number;
  costedNet: number;
  /** costedNet − cost; maliyeti bilinen satış yoksa null. */
  grossProfit: number | null;
  /** grossProfit ÷ costedNet × 100. */
  marginPct: number | null;
}

export interface GroupRow {
  key: string;
  name: string | null;
  net: number;
  units: number;
  grossProfit: number | null;
  marginPct: number | null;
  sharePct: number | null;
}

export interface SalesReport {
  from: string;
  to: string;
  group: ReportGroup;
  total: ReportRow;
  previous: { from: string; to: string; net: number; grossProfit: number | null; netChangePct: number | null; profitChangePct: number | null; openDayExcluded: boolean } | null;
  rows: ReportRow[];
  categories: GroupRow[];
  products: GroupRow[];
  /** Net satışın maliyeti bilinen kısmı (%). */
  costCoveragePct: number | null;
  /** Satışı olup brüt/iade ayrımı bulunmayan gün sayısı; 0 değilse brüt ve iade gösterilmez. */
  daysWithoutReturnsSplit: number;
  /** Aralıkta hiç satış kaydı olmayan gün sayısı (kapalı gün ya da eksik veri). */
  daysWithoutSales: number;
  /** Net kâr hesaplanmaz: işletme giderleri hiçbir kaynaktan okunmuyor. */
  netProfit: null;
  reconciliation: Reconciliation | null;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const pct1 = (x: number) => Math.round(x * 1000) / 10;

/** Haftanın pazartesisi / ayın ilk günü. */
export function periodStart(day: string, group: ReportGroup): string {
  if (group === "month") return `${day.slice(0, 7)}-01`;
  if (group === "week") return addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  return day;
}

function row(from: string, to: string, days: { sales?: DailySales; source?: SourceDay }[]): ReportRow {
  let net = 0, units = 0, cost = 0, costedNet = 0;
  let gross: number | null = 0, returns: number | null = 0, receipts: number | null = 0;
  let any = false;
  for (const { sales, source } of days) {
    if (!sales && !source) continue;
    any = true;
    net += sales?.revenue ?? 0;
    units += sales?.units ?? 0;
    cost += sales?.cost ?? 0;
    costedNet += sales?.costedRevenue ?? 0;
    const add = (sum: number | null, v: number | null | undefined) => (sum === null || v === null || v === undefined ? null : sum + v);
    gross = add(gross, source?.gross);
    returns = add(returns, source?.returns);
    receipts = add(receipts, source?.receipts);
  }
  const grossProfit = costedNet !== 0 || cost !== 0 ? costedNet - cost : null;
  return {
    from, to, net: r2(net), units: r2(units), cost: r2(cost), costedNet: r2(costedNet),
    gross: any && gross !== null ? r2(gross) : null,
    returns: any && returns !== null ? r2(returns) : null,
    receipts: any ? receipts : null,
    grossProfit: grossProfit === null ? null : r2(grossProfit),
    marginPct: grossProfit !== null && costedNet > 0 ? pct1(grossProfit / costedNet) : null,
  };
}

export interface ItemSales {
  id: string;
  name: string | null;
  category: string | null;
  net: number;
  units: number;
  costedNet: number;
  cost: number;
}

function groupItems(items: ItemSales[], keyOf: (i: ItemSales) => { key: string; name: string | null }, total: number, limit: number): GroupRow[] {
  const groups = new Map<string, { name: string | null; net: number; units: number; costedNet: number; cost: number }>();
  for (const i of items) {
    const { key, name } = keyOf(i);
    const g = groups.get(key) ?? { name, net: 0, units: 0, costedNet: 0, cost: 0 };
    g.net += i.net;
    g.units += i.units;
    g.costedNet += i.costedNet;
    g.cost += i.cost;
    groups.set(key, g);
  }
  return [...groups]
    .sort((a, b) => b[1].net - a[1].net || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key, g]) => {
      const known = g.costedNet !== 0 || g.cost !== 0;
      return {
        key, name: g.name, net: r2(g.net), units: r2(g.units),
        grossProfit: known ? r2(g.costedNet - g.cost) : null,
        marginPct: known && g.costedNet > 0 ? pct1((g.costedNet - g.cost) / g.costedNet) : null,
        sharePct: total > 0 ? pct1(g.net / total) : null,
      };
    });
}

export function buildSalesReport(input: {
  from: string;
  to: string;
  group: ReportGroup;
  /** Aralığın ve bir önceki eşit aralığın ürün satırlarından günlük toplamları. */
  daily: DailySales[];
  source: Map<string, SourceDay>;
  items: ItemSales[];
  /** ABYS'deki ilk satış günü; önceki dönem tamamen kapsanmıyorsa kıyas verilmez. */
  firstDay: string;
  /** İşletmenin bugünü: gün bitmediği için önceki dönem kıyasına girmez. */
  today: string;
}): SalesReport {
  const { from, to, group, source } = input;
  const byDay = new Map(input.daily.map((d) => [d.date, d]));
  const buckets = new Map<string, string[]>();
  let daysWithoutSales = 0, daysWithoutReturnsSplit = 0;
  const all: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    all.push(d);
    const key = periodStart(d, group);
    buckets.set(key, [...(buckets.get(key) ?? []), d]);
    if (!byDay.has(d) && !source.has(d)) daysWithoutSales++;
    else if (source.get(d)?.gross == null || source.get(d)?.returns == null) daysWithoutReturnsSplit++;
  }
  const pick = (days: string[]) => days.map((d) => ({ sales: byDay.get(d), source: source.get(d) }));
  const total = row(from, to, pick(all));

  const closedTo = to < input.today ? to : addDays(input.today, -1);
  const length = dayDiff(closedTo, from) + 1;
  const [prevFrom, prevTo] = [addDays(from, -length), addDays(from, -1)];
  let previous: SalesReport["previous"] = null;
  if (length > 0 && prevFrom >= input.firstDay) {
    const now = closedTo === to ? total : row(from, closedTo, pick(all.filter((d) => d <= closedTo)));
    const p = row(prevFrom, prevTo, input.daily.filter((d) => d.date >= prevFrom && d.date <= prevTo).map((sales) => ({ sales })));
    previous = {
      from: prevFrom, to: prevTo, net: p.net, grossProfit: p.grossProfit,
      netChangePct: changePct(now.net, p.net),
      profitChangePct: now.grossProfit !== null && p.grossProfit !== null ? changePct(now.grossProfit, p.grossProfit) : null,
      openDayExcluded: closedTo !== to,
    };
  }
  return {
    from, to, group, total, previous,
    rows: [...buckets.values()].map((days) => row(days[0], days[days.length - 1], pick(days))),
    categories: groupItems(input.items, (i) => ({ key: i.category?.trim() || "", name: i.category?.trim() || null }), total.net, 100),
    products: groupItems(input.items, (i) => ({ key: i.id, name: i.name ?? i.id }), total.net, 100),
    costCoveragePct: total.net > 0 ? pct1(Math.min(1, Math.max(0, total.costedNet / total.net))) : null,
    daysWithoutReturnsSplit, daysWithoutSales, netProfit: null,
    reconciliation: reconcileDaily(input.daily, new Map([...source].map(([day, s]) => [day, s.net])), from, to),
  };
}

export interface LiveDay {
  date: string;
  erp: number;
  abys: number;
  match: boolean;
}

/** ERP12'den şimdi okunan günlük toplamlarla ABYS'deki satırların karşılaştırması. */
export function compareLive(daily: DailySales[], erp: { day: string; net: number }[], from: string, to: string): { days: number; matched: number; mismatches: LiveDay[]; erpTotal: number; abysTotal: number } {
  const abys = new Map(daily.filter((d) => d.date >= from && d.date <= to).map((d) => [d.date, d.revenue]));
  const source = new Map(erp.map((d) => [d.day, d.net]));
  const days = [...new Set([...abys.keys(), ...source.keys()])].sort();
  const mismatches: LiveDay[] = [];
  let erpTotal = 0, abysTotal = 0;
  for (const date of days) {
    const [a, e] = [abys.get(date) ?? 0, source.get(date) ?? 0];
    abysTotal += a;
    erpTotal += e;
    if (Math.abs(a - e) > 0.01 * Math.max(1, Math.abs(e) / 1000)) mismatches.push({ date, erp: r2(e), abys: r2(a), match: false });
  }
  return { days: days.length, matched: days.length - mismatches.length, mismatches: mismatches.reverse().slice(0, 31), erpTotal: r2(erpTotal), abysTotal: r2(abysTotal) };
}
