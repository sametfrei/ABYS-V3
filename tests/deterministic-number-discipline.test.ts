import { describe, expect, it } from "vitest";
import { deterministicProvider } from "../src/lib/ai/providers/deterministic";
import { extractOccurrences } from "../src/lib/ai/number-claims";

/**
 * Deterministik demo sağlayıcısı sayı uyduramaz: üretilen metindeki her sayı
 * girdide aynen bulunmalı. Eski davranış ondalık noktayı silip ("4.8" → 48)
 * kanıtta olmayan "en yüksek değer"i karşı-olgu metnine yazıyordu.
 */
const values = (text: string) =>
  new Set(extractOccurrences(text, { patterns: [] }).flatMap((o) => (o.value === null ? [] : [o.value])));

const INPUT = [
  "Mağaza durumu: sabah raporu geldi",
  "Kampanya ürünü SKU-1180 için stok 320 adet kaldı",
  "Günlük satış hızı 410 adet/gün, plan 250",
  "Dönüşüm oranı 4.8 puan geriledi",
  "Tedarikçi teslimatında 2 gün gecikme var",
  "Bölge deposunda bekleyen 12.500 sipariş var",
].join("\n");

describe("deterministik sağlayıcı — sayı disiplini", () => {
  it("karşı-olgu sayısal etki üretmez; üretilen metindeki her sayı girdide vardır", async () => {
    const [c] = await deterministicProvider.analyzeDecisionCases({
      sectorLabel: "Perakende & Ticaret",
      riskCategories: [{ id: "stok", label: "Stok", sources: [] }],
      constraints: "",
      decisionMemory: "",
      domainKnowledge: "",
      data: INPUT,
    });
    expect(c.counterfactual.projectedImpact).not.toMatch(/\d/);
    const generated = [
      c.title,
      c.businessImpact,
      c.historicalComparison,
      c.counterfactual.narrative,
      c.counterfactual.projectedImpact,
      ...c.evidence.map((e) => e.fact),
      ...c.options.flatMap((o) => [o.detail, o.tradeoffs, o.expectedOutcome]),
    ].join("\n");
    const allowed = values(INPUT);
    const unsupported = [...values(generated)].filter((n) => !allowed.has(n));
    expect(unsupported).toEqual([]);
  });

  it("kanıt yalnız girdideki satırları aynen taşır", async () => {
    const [c] = await deterministicProvider.analyzeDecisionCases({
      sectorLabel: "Genel",
      riskCategories: [],
      constraints: "",
      decisionMemory: "",
      domainKnowledge: "",
      data: INPUT,
    });
    for (const e of c.evidence) expect(INPUT).toContain(e.fact);
    // Ondalık/binlik sayı bölünmez: "4.8" ve "12.500" kanıtta bütün kalır.
    const all = c.evidence.map((e) => e.fact).join("\n");
    expect(all).not.toMatch(/oranı 4$/m);
    expect(all).toContain("Dönüşüm oranı 4.8 puan geriledi");
  });
});
