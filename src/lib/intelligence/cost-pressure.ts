/**
 * Maliyet baskısı (ileriye dönük brüt marj) — deterministik, açıklanabilir.
 *
 * Soru: "Yeni alış fiyatları ve (isteğe bağlı) bir girdi fiyatı şoku, satış
 * fiyatı değişmezse önümüzdeki aylarda brüt marjı ne kadar ve NE ZAMAN düşürür?"
 *
 * Geçmişten korelasyon öğrenmez; ürün başına bilinen büyüklüklerden mekanik
 * olarak hesaplar, bu yüzden geçmişte örneği olmayan şoklarda da çalışır:
 *  - satış fiyatı      = son `windowDays` gün satış tutarı / adet
 *  - satılan maliyet   = aynı satırlardaki satış anı birim maliyeti (adet ağırlıklı)
 *  - yerine koyma      = ürünün güncel son alış fiyatı × (1 + şok)
 *  - satış hızı        = adet / gün; stok kapsaması = eldeki stok / satış hızı
 *  - zamanlama (FIFO)  = eldeki stok bitene kadar eski maliyet, sonra yeni maliyet
 *
 * Varsayımlar açıkça döner: satış hızı ve satış fiyatı sabit, iadeler satırda
 * netleşmiş, stok tek depoda. Eksik/çelişkili veri sessizce düzeltilmez; ürün
 * dışlanır ve nedeni sayılır.
 */

export interface CostProduct {
  productId: string;
  name: string | null;
  category: string | null;
  /** Güncel son alış (yerine koyma) birim maliyeti. */
  currentUnitCost: number | null;
}

export interface CostStock {
  productId: string;
  quantity: number;
}

export interface CostSaleLine {
  productId: string;
  /** ISO tarih. */
  date: string;
  quantity: number;
  /** KDV hariç satış tutarı (iadeler eksi). */
  lineAmount: number;
  /** Satış anındaki birim maliyet. */
  unitCost: number | null;
}

export interface CostShock {
  /** null: tüm ürünler. */
  category: string | null;
  /** Ör. 0.3 = alış fiyatı %30 artar. */
  pct: number;
}

export interface CostPressureOptions {
  asOf: string;
  windowDays?: number;
  horizonMonths?: number;
  shocks?: CostShock[];
}

export type CostExclusion =
  | "no_recent_sales"
  | "non_positive_price"
  | "missing_sale_cost"
  | "missing_current_cost";

export interface ProductCostPressure {
  productId: string;
  name: string | null;
  category: string | null;
  unitsPerDay: number;
  avgPrice: number;
  costAtSale: number;
  replacementCost: number;
  stockQty: number;
  /** Eski maliyetli stokun bitmesine kalan gün (satış hızıyla). */
  coverDays: number;
  currentMarginPct: number;
  futureMarginPct: number;
  /** Aylık (30 gün) brüt kâr değişimi, satış fiyatı aynı kalırsa (eksi = kayıp). */
  monthlyGrossProfitChange: number;
  /** Bugünkü marjı korumak için gereken satış fiyatı. */
  priceToKeepMargin: number;
  shockPct: number;
}

export interface MonthProjection {
  month: number;
  /** Ayın orta günü (bugünden itibaren). */
  day: number;
  revenue: number;
  cogs: number;
  grossMarginPct: number;
  /** Bugünkü marja göre puan değişimi. */
  marginChangePts: number;
}

export interface CostPressureResult {
  asOf: string;
  windowDays: number;
  productsAnalyzed: number;
  exclusions: Partial<Record<CostExclusion, number>>;
  /** Analiz edilen ürünlerin son pencerede aylıklaştırılmış satış tutarı. */
  monthlyRevenue: number;
  currentMarginPct: number;
  /** Tüm eski stok bittikten sonraki kalıcı marj (satış fiyatı aynıysa). */
  steadyStateMarginPct: number;
  timeline: MonthProjection[];
  /** Kalıcı aylık brüt kâr kaybı en büyük ürünler. */
  topImpacts: ProductCostPressure[];
  /** Alış fiyatı düşen ürünler (fırsat). */
  topGains: ProductCostPressure[];
  assumptions: string[];
}

const DAY_MS = 86_400_000;
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

function shockFor(category: string | null, shocks: CostShock[]): number {
  const specific = shocks.find((s) => s.category !== null && category !== null && s.category.toLocaleLowerCase("tr") === category.toLocaleLowerCase("tr"));
  if (specific) return specific.pct;
  return shocks.find((s) => s.category === null)?.pct ?? 0;
}

export function analyzeCostPressure(
  products: CostProduct[],
  stock: CostStock[],
  sales: CostSaleLine[],
  options: CostPressureOptions
): CostPressureResult {
  const windowDays = Math.max(7, Math.round(options.windowDays ?? 60));
  const horizon = Math.min(12, Math.max(1, Math.round(options.horizonMonths ?? 6)));
  const shocks = options.shocks ?? [];
  const asOf = Date.parse(options.asOf);
  const from = asOf - windowDays * DAY_MS;

  const stockBy = new Map<string, number>();
  for (const s of stock) stockBy.set(s.productId, (stockBy.get(s.productId) ?? 0) + (Number.isFinite(s.quantity) ? s.quantity : 0));

  const agg = new Map<string, { qty: number; amount: number; costQty: number; cost: number }>();
  for (const line of sales) {
    const t = Date.parse(line.date);
    if (!Number.isFinite(t) || t <= from || t > asOf) continue;
    const a = agg.get(line.productId) ?? { qty: 0, amount: 0, costQty: 0, cost: 0 };
    a.qty += line.quantity;
    a.amount += line.lineAmount;
    if (line.unitCost !== null && Number.isFinite(line.unitCost) && line.unitCost > 0 && line.quantity > 0) {
      a.costQty += line.quantity;
      a.cost += line.quantity * line.unitCost;
    }
    agg.set(line.productId, a);
  }

  const exclusions: Partial<Record<CostExclusion, number>> = {};
  const bump = (k: CostExclusion) => (exclusions[k] = (exclusions[k] ?? 0) + 1);
  const rows: ProductCostPressure[] = [];
  for (const p of products) {
    const a = agg.get(p.productId);
    if (!a || a.qty <= 0) {
      bump("no_recent_sales");
      continue;
    }
    const avgPrice = a.amount / a.qty;
    if (!(avgPrice > 0)) {
      bump("non_positive_price");
      continue;
    }
    if (a.costQty <= 0) {
      bump("missing_sale_cost");
      continue;
    }
    if (p.currentUnitCost === null || !Number.isFinite(p.currentUnitCost) || p.currentUnitCost <= 0) {
      bump("missing_current_cost");
      continue;
    }
    const costAtSale = a.cost / a.costQty;
    const shockPct = shockFor(p.category, shocks);
    const replacementCost = p.currentUnitCost * (1 + shockPct);
    const unitsPerDay = a.qty / windowDays;
    const stockQty = Math.max(0, stockBy.get(p.productId) ?? 0);
    const coverDays = unitsPerDay > 0 ? stockQty / unitsPerDay : 0;
    const currentMarginPct = ((avgPrice - costAtSale) / avgPrice) * 100;
    const futureMarginPct = ((avgPrice - replacementCost) / avgPrice) * 100;
    const keep = 1 - currentMarginPct / 100;
    rows.push({
      productId: p.productId,
      name: p.name,
      category: p.category,
      unitsPerDay,
      avgPrice,
      costAtSale,
      replacementCost,
      stockQty,
      coverDays,
      currentMarginPct,
      futureMarginPct,
      monthlyGrossProfitChange: -(replacementCost - costAtSale) * unitsPerDay * 30,
      priceToKeepMargin: keep > 0 ? replacementCost / keep : NaN,
      shockPct,
    });
  }

  const monthlyRevenue = rows.reduce((s, r) => s + r.avgPrice * r.unitsPerDay * 30, 0);
  const cogsAt = (day: number) =>
    rows.reduce((s, r) => s + (day < r.coverDays ? r.costAtSale : r.replacementCost) * r.unitsPerDay * 30, 0);
  const margin = (cogs: number) => (monthlyRevenue > 0 ? ((monthlyRevenue - cogs) / monthlyRevenue) * 100 : 0);
  const currentCogs = rows.reduce((s, r) => s + r.costAtSale * r.unitsPerDay * 30, 0);
  const steadyCogs = rows.reduce((s, r) => s + r.replacementCost * r.unitsPerDay * 30, 0);
  const currentMarginPct = margin(currentCogs);

  const timeline: MonthProjection[] = [];
  for (let month = 1; month <= horizon; month++) {
    // Ay içinde stok bitişi kısmi etki yaratır: ayın 30 gününün ortalaması alınır.
    let cogs = 0;
    for (let d = (month - 1) * 30; d < month * 30; d++) cogs += cogsAt(d);
    cogs /= 30;
    const gm = margin(cogs);
    timeline.push({
      month,
      day: (month - 1) * 30 + 15,
      revenue: round(monthlyRevenue),
      cogs: round(cogs),
      grossMarginPct: round(gm),
      marginChangePts: round(gm - currentMarginPct),
    });
  }

  const byImpact = [...rows].sort((a, b) => a.monthlyGrossProfitChange - b.monthlyGrossProfitChange);
  const tidy = (r: ProductCostPressure): ProductCostPressure => ({
    ...r,
    unitsPerDay: round(r.unitsPerDay, 3),
    avgPrice: round(r.avgPrice),
    costAtSale: round(r.costAtSale),
    replacementCost: round(r.replacementCost),
    coverDays: round(r.coverDays, 1),
    currentMarginPct: round(r.currentMarginPct),
    futureMarginPct: round(r.futureMarginPct),
    monthlyGrossProfitChange: round(r.monthlyGrossProfitChange),
    priceToKeepMargin: round(r.priceToKeepMargin),
  });

  return {
    asOf: new Date(asOf).toISOString(),
    windowDays,
    productsAnalyzed: rows.length,
    exclusions,
    monthlyRevenue: round(monthlyRevenue),
    currentMarginPct: round(currentMarginPct),
    steadyStateMarginPct: round(margin(steadyCogs)),
    timeline,
    topImpacts: byImpact.filter((r) => r.monthlyGrossProfitChange < 0).slice(0, 15).map(tidy),
    topGains: byImpact.filter((r) => r.monthlyGrossProfitChange > 0).reverse().slice(0, 5).map(tidy),
    assumptions: [
      `Satış hızı ve satış fiyatı son ${windowDays} günün ortalamasıyla sabit kabul edildi.`,
      "Eldeki stok önce satılır (FIFO); stok bitince yeni alış fiyatı geçerli olur.",
      "Yeni alış fiyatı ürünün son alış fiyatıdır" + (shocks.length > 0 ? "; senaryo şoku bunun üzerine uygulandı." : "."),
      "Satış fiyatı değişmezse hesaplanır; fiyat güncellemesi bu etkiyi azaltır.",
    ],
  };
}
