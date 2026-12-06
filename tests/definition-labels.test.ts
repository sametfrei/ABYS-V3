import { describe, expect, it } from "vitest";
import { kpiLabelsForDefinitions } from "../src/lib/ai/definition-labels";
import { buildNumberContext, unsupportedClaims } from "../src/lib/ai/number-claims";
import { verifyRiskAssessments } from "../src/lib/ai/verify-risk";
import type { RiskAssessment } from "../src/lib/ai/provider";
import { INDUSTRY_PACKS } from "../src/lib/industry/packs";

/**
 * /api/ask, /api/assess-risk ve /api/decision-cases doğrulayıcılarına giden KPI
 * etiketleri: İngilizce ad yalnızca packDefinitionEnglish sözleşmesiyle takma ad olur.
 */
const pack = INDUSTRY_PACKS.find((p) => p.id === "manufacturing")!;
const spec = pack.kpis.find((k) => k.name === "İlk geçiş verimi")!;
const current = {
  name: spec.name,
  unit: spec.unit ?? "%",
  source: "industry-pack",
  sourceRef: `${pack.id}@${pack.version}`,
  formulaText: spec.formula,
};

describe("kpiLabelsForDefinitions", () => {
  it("güncel paket KPI'sına İngilizce adı takma ad ekler; TR adı ve birimi korur", () => {
    expect(spec.nameEn).toBeTruthy();
    expect(kpiLabelsForDefinitions([current])).toEqual([{ name: spec.name, unit: current.unit, aliases: [spec.nameEn] }]);
  });

  it("elle, eski sürüm, değiştirilmiş ad, bilinmeyen paket veya sourceRef'siz tanıma takma ad eklemez", () => {
    const variants = [
      { source: "manual" },
      { sourceRef: `${pack.id}@${pack.version - 1}` },
      { sourceRef: `${pack.id}@${pack.version}@x` },
      { name: `${spec.name} (bizim)` },
      { sourceRef: `yok@${pack.version}` },
      { sourceRef: null },
    ];
    for (const variant of variants) {
      const definition = { ...current, ...variant };
      expect(kpiLabelsForDefinitions([definition]), JSON.stringify(variant)).toEqual([{ name: definition.name, unit: definition.unit }]);
    }
  });

  it("formül değişse de ad güncel paketle eşleşiyorsa takma ad korunur (formül çevirisi ayrı sözleşmedir)", () => {
    expect(kpiLabelsForDefinitions([{ ...current, formulaText: "bizim formülümüz" }])[0]).toMatchObject({ aliases: [spec.nameEn] });
  });

  it("uçtan uca: risk doğrulayıcısı güncel paket KPI'sının İngilizce adını kabul eder, eski sürümünkini etmez", () => {
    const data = `${spec.name}: %92\nHurda oranı: %4`;
    const assessment = (explanation: string): RiskAssessment =>
      ({ title: "FPY", severity: "warning", explanation, probability: 0.5, impact: "orta", mitigation: "" }) as unknown as RiskAssessment;
    const labels = kpiLabelsForDefinitions([current, { name: "Hurda oranı", unit: "%", source: "manual", sourceRef: null, formulaText: null }]);
    // removedSentences: değerlendirme başına kaldırılan cümle sayısı.
    const ok = verifyRiskAssessments([assessment(`${spec.nameEn} is 92%.`)], data, { labels, locale: "en" });
    expect(ok.removedSentences).toEqual([0]);
    const cross = verifyRiskAssessments([assessment(`${spec.nameEn} is 4%.`)], data, { labels, locale: "en" });
    expect(cross.removedSentences).toEqual([1]);
    const staleLabels = kpiLabelsForDefinitions([{ ...current, sourceRef: `${pack.id}@${pack.version - 1}` }]);
    const stale = buildNumberContext({ labels: staleLabels, sources: [{ text: data, locale: "tr" }] });
    expect(unsupportedClaims(`${spec.nameEn} is 92%.`, stale, "en").map((c) => c.raw)).toEqual(["92"]);
  });
});
