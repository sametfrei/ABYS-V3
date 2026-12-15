import { describe, expect, it } from "vitest";
import { analyzeCostPressure, type CostSaleLine } from "../src/lib/intelligence/cost-pressure";

const asOf = "2026-06-30T00:00:00Z";
function dailySales(productId: string, days: number, qty: number, price: number, cost: number): CostSaleLine[] {
  return Array.from({ length: days }, (_, i) => ({
    productId,
    date: new Date(Date.parse(asOf) - i * 86_400_000).toISOString(),
    quantity: qty,
    lineAmount: qty * price,
    unitCost: cost,
  }));
}

describe("maliyet baskısı", () => {
  it("alış fiyatı artan ürünün marj düşüşünü stok bitince gösterir", () => {
    // 10 adet/gün, fiyat 100, eski maliyet 60, yeni alış 75, stok 300 adet = 30 gün.
    const r = analyzeCostPressure(
      [{ productId: "A", name: "Çikolata", category: "Gıda", currentUnitCost: 75 }],
      [{ productId: "A", quantity: 300 }],
      dailySales("A", 60, 10, 100, 60),
      { asOf, horizonMonths: 3 }
    );
    expect(r.productsAnalyzed).toBe(1);
    expect(r.currentMarginPct).toBe(40);
    expect(r.steadyStateMarginPct).toBe(25);
    expect(r.timeline[0].grossMarginPct).toBe(40); // ilk ay eski stok
    expect(r.timeline[1].grossMarginPct).toBe(25); // stok bitti
    const p = r.topImpacts[0];
    expect(p.coverDays).toBe(30);
    expect(p.monthlyGrossProfitChange).toBe(-4500); // (75-60)*10*30
    expect(p.priceToKeepMargin).toBe(125); // 75 / 0.6
  });

  it("kategori şoku yalnızca o kategoriye uygulanır", () => {
    const r = analyzeCostPressure(
      [
        { productId: "A", name: "Çikolata", category: "Kakao", currentUnitCost: 60 },
        { productId: "B", name: "Su", category: "İçecek", currentUnitCost: 10 },
      ],
      [],
      [...dailySales("A", 60, 10, 100, 60), ...dailySales("B", 60, 10, 20, 10)],
      { asOf, shocks: [{ category: "kakao", pct: 0.5 }] }
    );
    const a = r.topImpacts.find((x) => x.productId === "A")!;
    expect(a.shockPct).toBe(0.5);
    expect(a.replacementCost).toBe(90);
    expect(r.topImpacts.find((x) => x.productId === "B")).toBeUndefined();
    // Stok yok → etki ilk aydan başlar.
    expect(r.timeline[0].grossMarginPct).toBe(r.steadyStateMarginPct);
  });

  it("eksik veriyi sessizce düzeltmez, nedenini sayar", () => {
    const r = analyzeCostPressure(
      [
        { productId: "A", name: null, category: null, currentUnitCost: null },
        { productId: "B", name: null, category: null, currentUnitCost: 5 },
        { productId: "C", name: null, category: null, currentUnitCost: 5 },
      ],
      [],
      [...dailySales("A", 10, 1, 10, 5), ...dailySales("C", 10, 1, 10, 0).map((l) => ({ ...l, unitCost: null }))],
      { asOf }
    );
    expect(r.productsAnalyzed).toBe(0);
    expect(r.exclusions).toEqual({ missing_current_cost: 1, no_recent_sales: 1, missing_sale_cost: 1 });
  });

  it("alış fiyatı düşen ürün fırsat olarak listelenir", () => {
    const r = analyzeCostPressure(
      [{ productId: "A", name: "Un", category: null, currentUnitCost: 40 }],
      [],
      dailySales("A", 60, 5, 100, 50),
      { asOf }
    );
    expect(r.topImpacts).toHaveLength(0);
    expect(r.topGains[0].productId).toBe("A");
    expect(r.steadyStateMarginPct).toBeGreaterThan(r.currentMarginPct);
  });
});
