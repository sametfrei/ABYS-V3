import { describe, expect, it } from "vitest";
import { buildOptionsPrompt, DECISION_RULE, type AiDiagnosis } from "../src/lib/ai/decision-prompt";
import type { AnalyzeCasesParams } from "../src/lib/ai/provider";

function baseParams(overrides: Partial<AnalyzeCasesParams> = {}): AnalyzeCasesParams {
  return {
    sectorLabel: "Üretim",
    riskCategories: [{ id: "cat-1", label: "Operasyonel", sources: ["kpi-1"] }],
    constraints: "Kısıt yok.",
    decisionMemory: "",
    domainKnowledge: "",
    data: "örnek veri",
    ...overrides,
  };
}

describe("buildOptionsPrompt", () => {
  it("evidence undefined geldiğinde çökmeden çalışır", () => {
    const diagnosis = {
      categoryId: "cat-1",
      categoryLabel: "Operasyonel",
      severity: "warning",
      title: "Teşhis başlığı",
      businessImpact: "Etki metni.",
      confidence: 70,
      confidenceRationale: "Gerekçe.",
      // evidence kasıtlı olarak eksik — kesik JSON onarımı bu alanı düşürebilir
      assumptions: [],
      historicalComparison: "",
      counterfactual: { narrative: "Senaryo.", projectedImpact: "Etki.", timeHorizon: "1 hafta" },
    } as unknown as AiDiagnosis;

    expect(() => buildOptionsPrompt(baseParams(), diagnosis)).not.toThrow();
    const prompt = buildOptionsPrompt(baseParams(), diagnosis);
    expect(prompt).toContain("kanıt bildirilmedi");
    // Modelin kendi güven yüzdesi ölçülmemiştir; seçenek metnine "%0 güven" diye sızmasın.
    expect(prompt).not.toMatch(/Güven: %/);
  });

  it("counterfactual tamamen eksik geldiğinde çökmeden 'bilinmiyor' ile devam eder", () => {
    const diagnosis = {
      categoryId: "cat-1",
      categoryLabel: "Operasyonel",
      severity: "warning",
      title: "Teşhis başlığı",
      businessImpact: "Etki metni.",
      confidence: 70,
      confidenceRationale: "Gerekçe.",
      evidence: [{ source: "kpi-1", fact: "olgu", reliability: "verified" }],
      assumptions: [],
      historicalComparison: "",
      // counterfactual kasıtlı olarak eksik
    } as unknown as AiDiagnosis;

    expect(() => buildOptionsPrompt(baseParams(), diagnosis)).not.toThrow();
    const prompt = buildOptionsPrompt(baseParams(), diagnosis);
    expect(prompt).toContain("bilinmiyor");
  });

  it("sayıyı karara çevirme kuralı seçenek aşamasına veri bloğundan önce girer", () => {
    const prompt = buildOptionsPrompt(baseParams({ data: "OPERASYONEL METİN" }), {} as AiDiagnosis);
    expect(prompt).toContain(DECISION_RULE);
    expect(prompt.indexOf(DECISION_RULE)).toBeLessThan(prompt.indexOf("OPERASYONEL METİN"));
    expect(DECISION_RULE).toMatch(/Yapmamak, almamak, ertelemek/);
  });

  it("kanıtlanmamış şube, kanal, depo, ekip veya tedarikçi varsayımıyla aksiyon üretmeyi engeller", () => {
    const diagnosis: AiDiagnosis = {
      categoryId: "inventory",
      categoryLabel: "Stok",
      severity: "warning",
      title: "Stok kapsamı kısa.",
      businessImpact: "Tedarik gecikirse satış aksayabilir.",
      confidence: 70,
      confidenceRationale: "Stok ve satış verisi mevcut.",
      evidence: [{ source: "ERP", fact: "18 adet stok var.", reliability: "verified" }],
      assumptions: [],
      historicalComparison: "Geçmiş veri sağlanmadı.",
      counterfactual: { narrative: "Stok tükenebilir.", projectedImpact: "Bilinmiyor.", timeHorizon: "Bilinmiyor." },
    };
    const prompt = buildOptionsPrompt(baseParams(), diagnosis);
    expect(prompt).toContain("şube, kanal, ayrı depo, ekip, alternatif tedarikçi");
    expect(prompt).toContain("varmış gibi varsayma");
    expect(prompt).toContain("ön koşulu");
  });

  it("counterfactual'ın yalnızca bir alt alanı eksikken diğerlerini korur", () => {
    const diagnosis: AiDiagnosis = {
      categoryId: "cat-1",
      categoryLabel: "Operasyonel",
      severity: "warning",
      title: "Teşhis başlığı",
      businessImpact: "Etki metni.",
      confidence: 70,
      confidenceRationale: "Gerekçe.",
      evidence: [],
      assumptions: [],
      historicalComparison: "",
      counterfactual: {
        narrative: "Aksiyon alınmazsa gecikme büyür.",
        projectedImpact: "",
        timeHorizon: "",
      } as unknown as AiDiagnosis["counterfactual"],
    };
    // projectedImpact/timeHorizon boş string (falsy değil) olduğundan aynen korunmalı
    const prompt = buildOptionsPrompt(baseParams(), diagnosis);
    expect(prompt).toContain("Aksiyon alınmazsa gecikme büyür.");
  });
});
