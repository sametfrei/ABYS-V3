import { describe, expect, it } from "vitest";
import { detectAnomalies, ANOMALY_MAX_SCORE } from "../src/lib/anomaly";
import { deriveDataNotices, type DataStatus } from "../src/lib/command-center/model";
import { fold, parseBusinessQuestion } from "../src/lib/ai/ask-business";
import { addDays, analyzeBusinessPulse, businessDay, emptyWindow, findingSentence, measureFollowup, type DailySales, type PulseProduct, type WindowSales } from "../src/lib/intelligence/business-pulse";

const TODAY = "2026-12-22";
const daily = (days: number, revenue = 1000, cost = 600): DailySales[] =>
  Array.from({ length: days }, (_, i) => ({ date: addDays(TODAY, -(i + 1)), revenue, units: 10, costedRevenue: revenue, cost }));
const win = (units: number, price: number, cost: number): WindowSales => ({ units, revenue: units * price, costedUnits: units, costedRevenue: units * price, cost: units * cost });
const product = (p: Partial<PulseProduct> & { productId: string }): PulseProduct => ({
  name: p.productId, category: null, unitCost: null, stock: null, current: emptyWindow(), previous: emptyWindow(), lastSale: null, ...p,
});
const run = (products: PulseProduct[], days = 120) => analyzeBusinessPulse(daily(days), products, TODAY)!;

describe("Kâr Merkezi motoru", () => {
  it("kapanmamış günü düşüş saymaz, ayrıca verir", () => {
    const pulse = analyzeBusinessPulse([{ date: TODAY, revenue: 50, units: 1, costedRevenue: 50, cost: 30 }, ...daily(60)], [], TODAY)!;
    expect(pulse.asOf).toBe("2026-12-21");
    expect(pulse.day.revenueChangePct).toBe(0);
    expect(pulse.month.revenue).toBe(30_000);
    expect(pulse.month.marginPct).toBe(40);
    expect(pulse.today).toEqual({ date: TODAY, revenue: 50, profit: 20 });
    expect(analyzeBusinessPulse([{ date: TODAY, revenue: 5, units: 1, costedRevenue: 0, cost: 0 }], [], TODAY)).toBeNull();
  });

  it("kısa geçmişte kıyas uydurmaz", () => {
    const pulse = run([], 10);
    expect(pulse.month.revenueChangePct).toBeNull();
    expect(pulse.day.revenueChangePct).toBeNull();
  });

  it("zararına satışı ve zararı durduran fiyatı bulur", () => {
    const f = run([product({ productId: "A", unitCost: 13, stock: 500, current: win(100, 10, 12), previous: win(100, 10, 12) })]).findings.below_cost[0];
    expect(f).toMatchObject({ impact: 200, price: 10, costAtSale: 12, suggestedPrice: 13 });
  });

  it("büyük cirolu mağazada küçük zararı gizlemez", () => {
    const pulse = analyzeBusinessPulse(daily(120, 1_200_000, 800_000), [product({ productId: "A", stock: 500, current: win(50, 10, 12) })], TODAY)!;
    expect(pulse.findings.below_cost[0]).toMatchObject({ productId: "A", impact: 100 });
  });

  it("alış zammı yansımayan ürünü bir kez sayar ve marjı koruyan fiyatı verir", () => {
    const pulse = run([product({ productId: "B", unitCost: 60, stock: 500, current: win(100, 100, 50), previous: win(100, 100, 50) })]);
    expect(pulse.findings.margin_squeeze[0]).toMatchObject({ impact: 1000, suggestedPrice: 120 });
    expect(pulse.totals.below_cost.count).toBe(0);
  });

  it("biten ürün için kaçabilecek kârı ve siparişi hesaplar; eksi stoku işaretler", () => {
    // Günde 1 adet, birim kâr 40, stok 4 → 14 günün 10'u boş.
    expect(run([product({ productId: "C", stock: 4, current: win(30, 100, 60) })]).findings.stockout[0]).toMatchObject({ impact: 400, coverDays: 4, suggestedOrder: 26, stockSuspect: false });
    expect(run([product({ productId: "C", stock: -5, current: win(30, 100, 60) })]).findings.stockout[0]).toMatchObject({ coverDays: 0, suggestedOrder: 30, stockSuspect: true });
    expect(run([product({ productId: "C", stock: null, current: win(30, 100, 60) })]).totals.stockout.count).toBe(0);
  });

  it("ölü stok ancak 90 günlük geçmişle söylenir", () => {
    const p = product({ productId: "D", unitCost: 20, stock: 50, lastSale: null });
    expect(run([p], 120).findings.dead_stock[0].impact).toBe(1000);
    expect(run([p], 60).totals.dead_stock.count).toBe(0);
    expect(run([{ ...p, lastSale: addDays(TODAY, -20) }], 120).totals.dead_stock.count).toBe(0);
  });

  it("satışı düşen üründe olası nedeni ayırır", () => {
    const pulse = run([product({ productId: "E", stock: 900, current: win(20, 120, 60), previous: win(100, 100, 60) })]);
    expect(pulse.findings.decline[0]).toMatchObject({ changePct: -80, cause: "price_up", impact: 2800 });
  });

  it("maliyeti bilinmeyen satıştan kâr üretmez", () => {
    const pulse = run([product({ productId: "F", stock: 1, current: { ...emptyWindow(), units: 30, revenue: 3000 } })]);
    expect(Object.values(pulse.totals).every((t) => t.count === 0)).toBe(true);
    expect(pulse.topProducts[0].profit).toBeNull();
  });

  it("cümleler iki dilde ve sayılarla", () => {
    const f = run([product({ productId: "A", name: "Çikolata", unitCost: 13, stock: 500, current: win(100, 10, 12) })]).findings.below_cost[0];
    expect(findingSentence(f)).toBe("Çikolata zararına satılıyor: ortalama fiyat 10 TL, maliyet 12 TL. 30 günde 200 TL kayıp.");
    expect(findingSentence(f, "en")).toContain("sells below cost");
  });

  it("işletme günü Türkiye saatine göredir", () => {
    expect(businessDay(new Date("2026-12-21T22:30:00Z"))).toBe("2026-12-22");
  });
});

describe("takip ölçümü", () => {
  const baseline = { asOf: "2026-12-01", impact: 200, dailyProfit: -5, price: 10, stock: 100, tiedCapital: null };
  const after = { days: 10, profit: 150, units: 50, revenue: 700, stock: 80, unitCost: 10, stillFound: false };
  it("7 günden önce sonuç söylemez", () => {
    expect(measureFollowup("below_cost", baseline, { ...after, days: 6 })).toMatchObject({ state: "waiting", gain: null, resolved: false });
  });
  it("brüt kâr farkını başlangıç hızıyla karşılaştırır", () => {
    expect(measureFollowup("below_cost", baseline, after)).toMatchObject({ state: "measured", gain: 200, resolved: true, priceNow: 14 });
  });
  it("ölü stokta serbest kalan parayı ölçer; stok bilinmiyorsa ölçmez", () => {
    expect(measureFollowup("dead_stock", { ...baseline, tiedCapital: 1000 }, after).gain).toBe(200);
    expect(measureFollowup("dead_stock", { ...baseline, tiedCapital: 1000 }, { ...after, stock: null }).gain).toBeNull();
  });
});

describe("işletme soruları", () => {
  const p = (q: string) => parseBusinessQuestion(q, TODAY);
  it("konu ve dönemi tanır", () => {
    expect(p("Geçen ay en çok satan 5 ürün hangisi?")).toMatchObject({ topic: "top", limit: 5, terms: [], period: { from: "2026-11-01", to: "2026-11-30", compareFrom: "2026-10-01", compareTo: "2026-10-31" } });
    expect(p("Kasım ayı cirom ne kadar?")).toMatchObject({ topic: "totals", by: "revenue", terms: [], period: { from: "2026-11-01", to: "2026-11-30" } });
    expect(p("Kasım'da ne kadar sattık?")).toMatchObject({ topic: "totals", period: { from: "2026-11-01" } });
    expect(p("bu ay kârım ne kadar")).toMatchObject({ topic: "totals", by: "profit", period: { from: "2026-12-01", to: TODAY, compareFrom: "2026-11-01", compareTo: "2026-11-22" } });
    expect(p("dün kaç adet sattık")).toMatchObject({ topic: "totals", period: { from: "2026-12-21", to: "2026-12-21" } });
    expect(p("son 7 gün satışlar")).toMatchObject({ period: { from: "2026-12-15", to: "2026-12-21" } });
    expect(p("Hangi ürünlerin stoğu bitmek üzere?")).toMatchObject({ topic: "stock_low", terms: [] });
    expect(p("Hangi ürünlerde para kaybediyorum?")).toMatchObject({ topic: "losing", terms: [] });
    expect(p("90 gündür satılmayan ürünler")).toMatchObject({ topic: "dead_stock" });
    expect(p("What are the top 5 selling products?")).toMatchObject({ topic: "top", limit: 5, terms: [] });
    expect(p("What was my revenue last month?")).toMatchObject({ topic: "totals", terms: [], period: { from: "2026-11-01" } });
    expect(p("Çikolatanın stoğu kaç?")).toMatchObject({ topic: "product_stock", terms: ["cikolatanin"] });
  });
  it("ocak ayında 'geçen ay' önceki yılın aralığıdır", () => {
    expect(parseBusinessQuestion("geçen ay ciro", "2027-01-10")!.period).toMatchObject({ from: "2026-12-01", to: "2026-12-31", compareFrom: "2026-11-01", compareTo: "2026-11-30" });
  });
  it("başka ekranların sorularını almaz", () => {
    for (const q of ["Gelecek ay ciro tahmini nedir?", "Satışlar neden düştü?", "Bekleyen kararlar neler?", "Hangi KPI'larda hedeften sapma var?", "Satış prosedürü nedir?", "Merhaba"]) expect(p(q), q).toBeNull();
  });
  it("fold Türkçe harfleri ve kesme ekini sadeleştirir", () => {
    expect(fold("Kasım'da ÇİKOLATA kârı")).toBe("kasim cikolata kari");
  });
});

describe("yanıltıcı uyarılar", () => {
  it("kayan nokta artığı dev sapma skoru üretmez; gerçek skor üst sınırlıdır", () => {
    const flat = Array.from({ length: 10 }, (_, i) => 30 + (i % 2) * 1e-14);
    expect(detectAnomalies([...flat, 25])).toEqual([]);
    const real = detectAnomalies([100, 100.01, 100, 100.02, 100, 100.01, 100, 100.01, 100, 100.01, 50]);
    expect(real.at(-1)?.score).toBe(ANOMALY_MAX_SCORE);
  });
  it("aylık KPI, sonraki ay kapanmadan bayat sayılmaz", () => {
    const status = { lastObservationAt: "2026-11-01T00:00:00.000Z", lastSuccessfulSyncAt: null, failingConnectors: 0, pipelineFailures: 0, pendingQualityIssues: 0, ai: "configured" } as DataStatus;
    const stale = (now: string) => deriveDataNotices(status, Date.parse(now)).find((n) => n.kind === "stale_data");
    expect(stale("2026-12-22T10:00:00Z")).toBeUndefined();
    expect(stale("2027-01-10T10:00:00Z")).toMatchObject({ value: 40 });
    expect(deriveDataNotices({ ...status, lastObservationAt: "2026-12-10T00:00:00.000Z" }, Date.parse("2026-12-22T10:00:00Z")).some((n) => n.kind === "stale_data")).toBe(true);
  });
});

describe("bulgu güveni", () => {
  const base = { units: 100, costedUnits: 100, stock: 5, historyDays: 90, dataAgeDays: 1 };
  it("veri yeterliyse yüksek; eksik neden varsa düşer ve nedeni söylenir", async () => {
    const { findingConfidence } = await import("../src/lib/intelligence/business-pulse");
    expect(findingConfidence("below_cost", base)).toEqual({ confidence: "high", doubts: [] });
    expect(findingConfidence("below_cost", { ...base, units: 4, costedUnits: 4 })).toEqual({ confidence: "medium", doubts: ["few_sales"] });
    expect(findingConfidence("margin_squeeze", { ...base, costedUnits: 50, dataAgeDays: 9 })).toEqual({ confidence: "low", doubts: ["partial_cost", "old_data"] });
    expect(findingConfidence("stockout", { ...base, stock: -3 })).toEqual({ confidence: "low", doubts: ["stock_record"] });
    // Zararına satış stok kaydına dayanmaz; ölü stokta satış azlığı kuşku değil, bulgunun kendisidir.
    expect(findingConfidence("below_cost", { ...base, stock: -3 }).confidence).toBe("high");
    expect(findingConfidence("dead_stock", { ...base, units: 0, costedUnits: 0 }).confidence).toBe("high");
  });
});
