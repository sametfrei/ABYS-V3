import { describe, expect, it } from "vitest";
import { alignFactor, forecastWithFactors, type FactorSeries } from "../src/lib/forecasting-factors";

/** 2017–2024 çeyrek sonları ve aylık etken noktaları (sentetik). */
const quarterEnds = Array.from({ length: 32 }, (_, i) => {
  const y = 2017 + Math.floor(i / 4);
  const mo = [3, 6, 9, 12][i % 4];
  return new Date(Date.UTC(y, mo, 0, 12)).toISOString();
});
function monthly(fn: (i: number) => number): FactorSeries["points"] {
  return Array.from({ length: 32 * 3 }, (_, i) => ({ at: new Date(Date.UTC(2017, i, 1)).toISOString(), value: fn(i) }));
}
// Sert dalgalanan ama tekrar eden bir emtia fiyatı.
const priceMonthly = monthly((i) => 100 * (1 + 0.35 * Math.sin(i / 4.3)) * (1 + 0.15 * Math.cos(i / 1.7)));

describe("dış etkenli tahmin", () => {
  it("etken değerlerini gözlem dönemine ortalar", () => {
    const aligned = alignFactor(quarterEnds.slice(0, 2), { id: "x", label: "x", points: priceMonthly });
    expect(aligned).toHaveLength(2);
    expect(Number.isFinite(aligned[1])).toBe(true);
  });

  it("satış gerçekten etkenin gecikmeli değişimiyle oynuyorsa etken seçilir ve hata azalır", () => {
    const factor: FactorSeries = { id: "PRICE", label: "Hammadde fiyatı", points: priceMonthly };
    const levels = alignFactor(quarterEnds, factor);
    const shape = [1, 1.2, 1.05, 1.1];
    const values: number[] = [];
    for (let i = 0; i < quarterEnds.length; i++) {
      if (i < 4) values.push(1000 * shape[i]);
      else {
        const lag = i - 2 >= 4 ? levels[i - 2] / levels[i - 6] - 1 : 0;
        values.push(values[i - 4] * (1 + 0.02 - 0.5 * lag));
      }
    }
    const result = forecastWithFactors(values, quarterEnds, 4, [factor])!;
    expect(result.factor?.id).toBe("PRICE");
    expect(result.factor!.holdoutImprovementPct).toBeGreaterThan(10);
    expect(result.factor!.coefficient).toBeLessThan(0);
    expect(result.factorNote).toContain("nedensellik kanıtı değildir");
  });

  it("ilgisiz etken reddedilir ve temel tahmin döner", () => {
    const shape = [1, 1.2, 1.05, 1.1];
    // Mevsimsel + büyüme + küçük deterministik gürültü; etkenle ilgisi yok.
    const values = quarterEnds.map((_, i) => 1000 * shape[i % 4] * 1.03 ** Math.floor(i / 4) * (1 + 0.02 * Math.sin(i * 2.1)));
    const noise: FactorSeries = { id: "NOISE", label: "İlgisiz", points: priceMonthly };
    const result = forecastWithFactors(values, quarterEnds, 4, [noise])!;
    expect(result.factor).toBeNull();
  });

  it("dönem sıklığı bilinmiyorsa etken denenmez", () => {
    const stamps = quarterEnds.map((_, i) => new Date(Date.UTC(2020, 0, 1 + i * 11)).toISOString());
    const result = forecastWithFactors(quarterEnds.map((_, i) => 100 + i), stamps, 2, [{ id: "x", label: "x", points: priceMonthly }])!;
    expect(result.factor).toBeNull();
    expect(result.factorNote).toContain("Dönem sıklığı");
  });
});
