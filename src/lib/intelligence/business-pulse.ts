/**
 * Kâr Merkezi motoru — deterministik, dil modeli kullanmaz.
 *
 * Soru: "Dün ne kazandım, hangi üründe para kaybediyorum, ne bitiyor, para nerede
 * bağlı duruyor?" Girdi, ERP satış satırlarının gün ve ürün bazında toplamlarıdır.
 *
 * İlkeler:
 *  - Tüm karşılaştırmalar KAPANMIŞ son güne göredir; içinde bulunulan gün yarım
 *    olduğu için "düştü" diye gösterilmez, ayrıca verilir.
 *  - Kâr yalnızca maliyeti bilinen satışlardan hesaplanır; kapsama oranı döner.
 *  - Farklı anlamdaki tutarlar (aylık kayıp, kaçabilecek kâr, bağlı para) toplanmaz.
 */

export interface DailySales {
  /** YYYY-MM-DD */
  date: string;
  revenue: number;
  units: number;
  /** Maliyeti bilinen satışların tutarı ve maliyeti. */
  costedRevenue: number;
  cost: number;
}

export interface WindowSales {
  units: number;
  revenue: number;
  costedUnits: number;
  costedRevenue: number;
  cost: number;
}

export interface PulseProduct {
  productId: string;
  name: string | null;
  category: string | null;
  /** Son alış (yerine koyma) maliyeti. */
  unitCost: number | null;
  /** null: stok kaydı yok. */
  stock: number | null;
  current: WindowSales;
  previous: WindowSales;
  /** Son 90 kapanmış gündeki son satış günü (YYYY-MM-DD); bu sürede satış yoksa null. */
  lastSale: string | null;
}

export type FindingKind = "below_cost" | "margin_squeeze" | "stockout" | "decline" | "dead_stock";
export const FINDING_KINDS: readonly FindingKind[] = ["below_cost", "margin_squeeze", "stockout", "decline", "dead_stock"];

/** Bulgunun güvenini düşüren nedenler; hiçbiri yoksa güven yüksektir. */
export type FindingDoubt = "stock_record" | "few_sales" | "partial_cost" | "short_history" | "old_data";
export type FindingConfidence = "high" | "medium" | "low";

export interface Finding {
  kind: FindingKind;
  confidence: FindingConfidence;
  doubts: FindingDoubt[];
  productId: string;
  name: string;
  category: string | null;
  /**
   * TL etkisi; anlamı türe göredir: below_cost/margin_squeeze/decline = 30 günlük
   * brüt kâr, stockout = önümüzdeki 14 günde kaçabilecek brüt kâr, dead_stock = bağlı para.
   */
  impact: number;
  price: number | null;
  costAtSale: number | null;
  unitCost: number | null;
  stock: number | null;
  /** Bugünkü satış hızıyla stokun yeteceği gün. */
  coverDays: number | null;
  unitsPerDay: number;
  /** below_cost: zararı durduran en düşük fiyat; margin_squeeze: bugünkü marjı koruyan fiyat. */
  suggestedPrice: number | null;
  /** stockout: 30 günlük satışa yetecek sipariş adedi. */
  suggestedOrder: number | null;
  lastSale: string | null;
  /** decline: satış adedindeki değişim yüzdesi. */
  changePct: number | null;
  cause: "out_of_stock" | "price_up" | null;
  /** Stok kaydı eksi: gerçekten bitmiş olabilir ya da ERP stok kaydı hatalıdır. */
  stockSuspect: boolean;
}

export interface PeriodSummary {
  from: string;
  to: string;
  revenue: number;
  profit: number;
  /** Maliyeti bilinen satışlardaki brüt marj; hiç yoksa null. */
  marginPct: number | null;
  /** Karşılaştırma dönemine göre ciro değişimi; kıyas yoksa null. */
  revenueChangePct: number | null;
  profitChangePct: number | null;
}

export interface CategorySummary {
  /** null: kategorisi olmayan ürünler. */
  name: string | null;
  revenue: number;
  sharePct: number;
  profit: number | null;
  marginPct: number | null;
  /** Önceki 30 güne göre ciro değişimi; kıyas yoksa null. */
  revenueChangePct: number | null;
}

export interface BusinessPulse {
  /** Kapanmış son satış günü. */
  asOf: string;
  /** Bugünün (kapanmamış) satışı; kayıt yoksa null. */
  today: { date: string; revenue: number; profit: number } | null;
  /** Kapanmış son günün bugüne uzaklığı (dün = 1). */
  dataAgeDays: number;
  historyDays: number;
  day: PeriodSummary;
  week: PeriodSummary;
  month: PeriodSummary;
  /** Son 30 gün cirosunun maliyeti bilinen kısmı (%). */
  costCoveragePct: number;
  /** Son 30 kapanmış gün (satışsız gün 0). */
  daily: { date: string; revenue: number; profit: number }[];
  /** Son 30 günün kategorileri, ciroya göre. */
  categories: CategorySummary[];
  topProducts: { productId: string; name: string; revenue: number; units: number; profit: number | null }[];
  findings: Record<FindingKind, Finding[]>;
  totals: Record<FindingKind, { count: number; impact: number }>;
  headlines: Finding[];
}

export const PULSE_WINDOW_DAYS = 30;
export const STOCKOUT_COVER_DAYS = 7;
export const STOCKOUT_HORIZON_DAYS = 14;
export const DEAD_STOCK_DAYS = 90;
const MIN_UNITS_FOR_VELOCITY = 3;
const DAY_MS = 86_400_000;

const r2 = (x: number) => Math.round(x * 100) / 100;
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const dayDiff = (later: string, earlier: string) => Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / DAY_MS);
/** İşletme günü: Türkiye saatine göre. */
export const businessDay = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now);
export const changePct = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

export function emptyWindow(): WindowSales {
  return { units: 0, revenue: 0, costedUnits: 0, costedRevenue: 0, cost: 0 };
}

export function summarizeRange(daily: DailySales[], from: string, to: string) {
  let revenue = 0, costedRevenue = 0, cost = 0, units = 0;
  for (const d of daily) {
    if (d.date < from || d.date > to) continue;
    revenue += d.revenue;
    costedRevenue += d.costedRevenue;
    cost += d.cost;
    units += d.units;
  }
  return { revenue, profit: costedRevenue - cost, costedRevenue, units };
}

function period(daily: DailySales[], from: string, to: string, compare: { revenue: number; profit: number } | null): PeriodSummary {
  const s = summarizeRange(daily, from, to);
  return {
    from,
    to,
    revenue: r2(s.revenue),
    profit: r2(s.profit),
    marginPct: s.costedRevenue > 0 ? Math.round((s.profit / s.costedRevenue) * 1000) / 10 : null,
    revenueChangePct: compare ? changePct(s.revenue, compare.revenue) : null,
    profitChangePct: compare ? changePct(s.profit, compare.profit) : null,
  };
}

function summarizeCategories(products: PulseProduct[], comparable: boolean): CategorySummary[] {
  const groups = new Map<string | null, { now: WindowSales; before: number }>();
  for (const p of products) {
    if (p.current.revenue === 0 && p.previous.revenue === 0) continue;
    const name = p.category?.trim() || null;
    const g = groups.get(name) ?? { now: emptyWindow(), before: 0 };
    for (const k of ["units", "revenue", "costedUnits", "costedRevenue", "cost"] as const) g.now[k] += p.current[k];
    g.before += p.previous.revenue;
    groups.set(name, g);
  }
  const total = [...groups.values()].reduce((s, g) => s + g.now.revenue, 0);
  return [...groups]
    .map(([name, { now, before }]) => ({
      name,
      revenue: r2(now.revenue),
      sharePct: total > 0 ? Math.round((now.revenue / total) * 1000) / 10 : 0,
      profit: now.costedRevenue > 0 ? r2(now.costedRevenue - now.cost) : null,
      marginPct: now.costedRevenue > 0 ? Math.round(((now.costedRevenue - now.cost) / now.costedRevenue) * 1000) / 10 : null,
      revenueChangePct: comparable ? changePct(now.revenue, before) : null,
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 12);
}

export interface Reconciliation {
  days: number;
  matched: number;
  /** Kaynağın günlük toplamı ile ürün satırlarının toplamı tutmayan günler (yeniden eskiye). */
  mismatches: { date: string; source: number; lines: number }[];
}

/**
 * Kendi kendini denetleme: aynı ERP'den bağımsız gelen günlük satış özeti ile ürün
 * satırlarının toplamı her gün için karşılaştırılır. Kuruş farkı sayılmaz.
 */
export function reconcileDaily(daily: DailySales[], source: Map<string, number>, from: string, to: string): Reconciliation | null {
  const lines = new Map(daily.map((d) => [d.date, d.revenue]));
  const mismatches: Reconciliation["mismatches"] = [];
  let days = 0;
  for (let d = to; d >= from; d = addDays(d, -1)) {
    const expected = source.get(d);
    if (expected === undefined) continue;
    days++;
    const actual = lines.get(d) ?? 0;
    if (Math.abs(expected - actual) > Math.max(1, Math.abs(expected) * 0.001)) mismatches.push({ date: d, source: r2(expected), lines: r2(actual) });
  }
  return days === 0 ? null : { days, matched: days - mismatches.length, mismatches: mismatches.slice(0, 10) };
}

/** Kapanmış son gün: bugünden önceki en son satış günü. */
export function closedDay(daily: DailySales[], today: string): string | null {
  let last: string | null = null;
  for (const d of daily) if (d.date < today && (last === null || d.date > last)) last = d.date;
  return last;
}

const HEADLINE_WEIGHT: Record<FindingKind, number> = { below_cost: 1.2, margin_squeeze: 1, stockout: 1, decline: 0.5, dead_stock: 0.1 };

export function analyzeBusinessPulse(daily: DailySales[], products: PulseProduct[], today: string, options: { firstDay?: string; listLimit?: number } = {}): BusinessPulse | null {
  const asOf = closedDay(daily, today);
  if (!asOf) return null;
  const listLimit = options.listLimit ?? 50;
  const firstDay = options.firstDay ?? daily.reduce((min, d) => (d.date < min ? d.date : min), asOf);
  const historyDays = dayDiff(asOf, firstDay) + 1;

  // Gün kıyası: önceki dört haftanın aynı günü (hafta içi/sonu farkı düşüş sanılmasın).
  const sameWeekdays = [7, 14, 21, 28].map((n) => addDays(asOf, -n)).filter((d) => d >= firstDay).map((d) => summarizeRange(daily, d, d));
  const avg = (pick: (s: { revenue: number; profit: number }) => number) => sameWeekdays.reduce((s, x) => s + pick(x), 0) / sameWeekdays.length;
  const dayCompare = sameWeekdays.length >= 2 ? { revenue: avg((s) => s.revenue), profit: avg((s) => s.profit) } : null;
  const against = (days: number) => (historyDays >= days * 2 ? summarizeRange(daily, addDays(asOf, -(days * 2 - 1)), addDays(asOf, -days)) : null);
  const month = period(daily, addDays(asOf, -29), asOf, against(30));
  const monthTotals = summarizeRange(daily, addDays(asOf, -29), asOf);

  // Yuvarlama gürültüsü bulgu sayılmaz; eşik ciroyla sınırsız büyümez, yoksa büyük
  // mağazada zararına satılan ürünler gizlenir.
  const minImpact = Math.min(25, Math.max(1, monthTotals.revenue * 0.0001));
  const windowDays = Math.min(PULSE_WINDOW_DAYS, historyDays);
  const findings: Record<FindingKind, Finding[]> = { below_cost: [], margin_squeeze: [], stockout: [], decline: [], dead_stock: [] };

  for (const p of products) {
    const c = p.current;
    const unitsPerDay = Math.max(0, c.units) / windowDays;
    const price = c.units > 0 && c.revenue > 0 ? c.revenue / c.units : null;
    const costAtSale = c.costedUnits > 0 && c.cost > 0 ? c.cost / c.costedUnits : null;
    const costedPrice = c.costedUnits > 0 && c.costedRevenue > 0 ? c.costedRevenue / c.costedUnits : null;
    const profit = c.costedRevenue - c.cost;
    const unitCost = p.unitCost !== null && p.unitCost > 0 ? p.unitCost : null;
    const coverDays = p.stock !== null && unitsPerDay > 0 ? Math.max(0, p.stock) / unitsPerDay : null;
    const base = {
      productId: p.productId,
      name: p.name ?? p.productId,
      category: p.category,
      price: price === null ? null : r2(price),
      costAtSale: costAtSale === null ? null : r2(costAtSale),
      unitCost,
      stock: p.stock,
      coverDays: coverDays === null ? null : Math.round(coverDays * 10) / 10,
      unitsPerDay: Math.round(unitsPerDay * 100) / 100,
      suggestedPrice: null,
      suggestedOrder: null,
      lastSale: p.lastSale,
      changePct: null,
      cause: null,
      stockSuspect: p.stock !== null && p.stock < 0,
    };
    const push = (kind: FindingKind, impact: number, extra: Partial<Finding> = {}) => {
      if (impact < minImpact) return;
      // Düşüşte kanıt önceki dönemin satışıdır; bugünkü az satış bulgunun kendisidir.
      const evidence = kind === "decline" ? p.previous : c;
      const trust = findingConfidence(kind, { units: evidence.units, costedUnits: evidence.costedUnits, stock: p.stock, historyDays, dataAgeDays: dayDiff(today, asOf) });
      findings[kind].push({ ...base, ...trust, kind, impact: r2(impact), ...extra });
    };

    if (costAtSale !== null && costedPrice !== null) {
      if (costedPrice < costAtSale) {
        push("below_cost", c.cost - c.costedRevenue, { suggestedPrice: r2(Math.max(costAtSale, unitCost ?? 0)) });
      } else if (unitCost !== null && unitCost > costAtSale * 1.005) {
        push("margin_squeeze", (unitCost - costAtSale) * c.costedUnits, { suggestedPrice: r2((unitCost * costedPrice) / costAtSale) });
      }
    }

    const runningOut = coverDays !== null && c.units >= MIN_UNITS_FOR_VELOCITY && coverDays < STOCKOUT_COVER_DAYS;
    if (runningOut && c.costedUnits > 0 && profit > 0) {
      push("stockout", (profit / c.costedUnits) * unitsPerDay * (STOCKOUT_HORIZON_DAYS - coverDays), {
        suggestedOrder: Math.max(1, Math.ceil(unitsPerDay * 30 - Math.max(0, p.stock ?? 0))),
      });
    }

    const prev = p.previous;
    if (historyDays >= 60 && !runningOut && prev.units >= MIN_UNITS_FOR_VELOCITY * 2 && c.units <= prev.units * 0.5) {
      const prevPrice = prev.revenue / prev.units;
      push("decline", prev.costedRevenue - prev.cost - profit, {
        changePct: changePct(c.units, prev.units),
        cause: p.stock !== null && p.stock <= 0 ? "out_of_stock" : price !== null && price > prevPrice * 1.05 ? "price_up" : null,
      });
    }

    if (historyDays >= DEAD_STOCK_DAYS && p.stock !== null && p.stock > 0 && unitCost !== null && (p.lastSale === null || dayDiff(asOf, p.lastSale) >= DEAD_STOCK_DAYS)) {
      push("dead_stock", p.stock * unitCost);
    }
  }

  const totals = {} as BusinessPulse["totals"];
  for (const kind of FINDING_KINDS) {
    findings[kind].sort((a, b) => b.impact - a.impact || a.productId.localeCompare(b.productId));
    totals[kind] = { count: findings[kind].length, impact: r2(findings[kind].reduce((s, f) => s + f.impact, 0)) };
    findings[kind] = findings[kind].slice(0, listLimit);
  }
  const headlines = FINDING_KINDS.flatMap((kind) => findings[kind].slice(0, 2))
    .sort((a, b) => b.impact * HEADLINE_WEIGHT[b.kind] - a.impact * HEADLINE_WEIGHT[a.kind])
    .slice(0, 5);

  const todayTotals = summarizeRange(daily, today, today);
  return {
    asOf,
    today: daily.some((d) => d.date === today) ? { date: today, revenue: r2(todayTotals.revenue), profit: r2(todayTotals.profit) } : null,
    dataAgeDays: dayDiff(today, asOf),
    historyDays,
    day: period(daily, asOf, asOf, dayCompare),
    week: period(daily, addDays(asOf, -6), asOf, against(7)),
    month,
    costCoveragePct: monthTotals.revenue > 0 ? Math.round(Math.min(1, monthTotals.costedRevenue / monthTotals.revenue) * 1000) / 10 : 0,
    daily: Array.from({ length: windowDays }, (_, i) => {
      const date = addDays(asOf, i - windowDays + 1);
      const s = summarizeRange(daily, date, date);
      return { date, revenue: r2(s.revenue), profit: r2(s.profit) };
    }),
    categories: summarizeCategories(products, historyDays >= 60),
    topProducts: [...products]
      .filter((p) => p.current.revenue > 0)
      .sort((a, b) => b.current.revenue - a.current.revenue)
      .slice(0, 10)
      .map((p) => ({
        productId: p.productId,
        name: p.name ?? p.productId,
        revenue: r2(p.current.revenue),
        units: r2(p.current.units),
        profit: p.current.costedUnits > 0 ? r2(p.current.costedRevenue - p.current.cost) : null,
      })),
    findings,
    totals,
    headlines,
  };
}

/** Takibe alınan bulgunun başlangıç ölçüsü; istemciden alınmaz, sunucuda hesaplanır. */
export interface FollowupBaseline {
  asOf: string;
  impact: number;
  dailyProfit: number;
  price: number | null;
  stock: number | null;
  tiedCapital: number | null;
}

export interface FollowupMeasurement {
  /** waiting: ölçüm için en az 7 kapanmış gün gerekir. */
  state: "waiting" | "measured";
  days: number;
  /** Ölçülen toplam fark (TL): ölü stokta serbest kalan para, diğerlerinde brüt kâr farkı. */
  gain: number | null;
  /** Bulgu artık görünmüyor. */
  resolved: boolean;
  priceNow: number | null;
}

export const FOLLOWUP_MIN_DAYS = 7;

/**
 * Önce/sonra karşılaştırması. Nedensellik iddiası değildir: mevsim ve kampanya
 * etkisi ayrıştırılmaz; arayüzde böyle etiketlenir.
 */
export function measureFollowup(
  kind: FindingKind,
  baseline: FollowupBaseline,
  after: { days: number; profit: number; units: number; revenue: number; stock: number | null; unitCost: number | null; stillFound: boolean }
): FollowupMeasurement {
  const priceNow = after.units > 0 && after.revenue > 0 ? r2(after.revenue / after.units) : null;
  if (after.days < FOLLOWUP_MIN_DAYS) return { state: "waiting", days: Math.max(0, after.days), gain: null, resolved: false, priceNow };
  const gain =
    kind === "dead_stock"
      ? baseline.tiedCapital !== null && after.stock !== null && after.unitCost !== null
        ? baseline.tiedCapital - Math.max(0, after.stock) * after.unitCost
        : null
      : after.profit - baseline.dailyProfit * after.days;
  return { state: "measured", days: after.days, gain: gain === null ? null : r2(gain), resolved: !after.stillFound, priceNow };
}

type TextLocale = "tr" | "en";
export function money(value: number, locale: TextLocale = "tr"): string {
  return `${value.toLocaleString(locale === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: Math.abs(value) < 100 ? 2 : 0 })} ${locale === "en" ? "TRY" : "TL"}`;
}

/**
 * Güven kuralı (tahmin değil, veri yeterliliği): hiç kuşku yoksa yüksek, tek kuşku orta,
 * iki ve üzeri ya da hatalı görünen stok kaydına dayanan bulgu düşük.
 */
export function findingConfidence(
  kind: FindingKind,
  x: { units: number; costedUnits: number; stock: number | null; historyDays: number; dataAgeDays: number }
): Pick<Finding, "confidence" | "doubts"> {
  const doubts: FindingDoubt[] = [];
  const usesStock = kind === "stockout" || kind === "dead_stock";
  if (usesStock && x.stock !== null && x.stock < 0) doubts.push("stock_record");
  if (kind !== "dead_stock" && x.units < 10) doubts.push("few_sales");
  if (kind !== "dead_stock" && x.units > 0 && x.costedUnits < x.units * 0.8) doubts.push("partial_cost");
  if (x.historyDays < 28) doubts.push("short_history");
  if (x.dataAgeDays > 3) doubts.push("old_data");
  return { doubts, confidence: doubts.length === 0 ? "high" : doubts.length > 1 || doubts.includes("stock_record") ? "low" : "medium" };
}

/** Bulgunun tek cümlelik, sayıyla desteklenen anlatımı (ana ekran, Öncelikler ve Ask aynı metni kullanır). */
export function findingSentence(f: Pick<Finding, "kind" | "name" | "impact" | "price" | "costAtSale" | "unitCost" | "stock" | "coverDays" | "suggestedPrice" | "suggestedOrder" | "changePct">, locale: TextLocale = "tr"): string {
  const m = (v: number | null) => (v === null ? "—" : money(v, locale));
  const n = (v: number | null) => (v === null ? "—" : v.toLocaleString(locale === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 1 }));
  const en = locale === "en";
  switch (f.kind) {
    case "below_cost":
      return en
        ? `${f.name} sells below cost: average price ${m(f.price)}, cost ${m(f.costAtSale)}. Lost ${m(f.impact)} in 30 days.`
        : `${f.name} zararına satılıyor: ortalama fiyat ${m(f.price)}, maliyet ${m(f.costAtSale)}. 30 günde ${m(f.impact)} kayıp.`;
    case "margin_squeeze":
      return en
        ? `${f.name}: purchase cost rose to ${m(f.unitCost)} (was ${m(f.costAtSale)}), price did not follow. ${m(f.impact)} a month at stake; ${m(f.suggestedPrice)} keeps today's margin.`
        : `${f.name}: alış fiyatı ${m(f.costAtSale)} iken ${m(f.unitCost)} oldu, satış fiyatı geride kaldı. Ayda ${m(f.impact)} erir; bugünkü marjı ${m(f.suggestedPrice)} korur.`;
    case "stockout":
      return en
        ? `${f.name}: ${(f.stock ?? 0) <= 0 ? "out of stock" : `${n(f.stock)} left, enough for about ${n(f.coverDays)} days`}. ${m(f.impact)} profit at risk over 14 days; order about ${n(f.suggestedOrder)}.`
        : `${f.name}: ${(f.stock ?? 0) <= 0 ? "stokta kalmadı" : `${n(f.stock)} adet kaldı, yaklaşık ${n(f.coverDays)} gün yeter`}. 14 günde ${m(f.impact)} kâr kaçabilir; ${n(f.suggestedOrder)} adet sipariş önerilir.`;
    case "decline":
      return en
        ? `${f.name}: units sold changed ${n(f.changePct)}% versus the previous 30 days; profit is down ${m(f.impact)}.`
        : `${f.name}: satış adedi önceki 30 güne göre %${n(f.changePct === null ? null : Math.abs(f.changePct))} düştü; kâr ${m(f.impact)} azaldı.`;
    case "dead_stock":
      return en
        ? `${f.name}: ${n(f.stock)} in stock, no sale for over 90 days. ${m(f.impact)} is tied up.`
        : `${f.name}: ${n(f.stock)} adet rafta, 90 günden uzun süredir satılmadı. ${m(f.impact)} bağlı duruyor.`;
  }
}
