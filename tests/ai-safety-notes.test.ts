import { describe, expect, it } from "vitest";
import { numbersMissingFromSource } from "@/lib/ai/number-claims";
import { NO_CONSTRAINTS_TEXT, verifyDecisionCases } from "@/lib/ai/verify-cases";
import { localizeServerText } from "@/lib/server-text-i18n";
import type { AiDecisionCase } from "@/lib/ai/provider";
import { calculateFromText } from "@/lib/text-calculations";
import { shellKeys, t } from "@/lib/i18n";
import { SAFETY_HAZARDS } from "@/lib/safety-hazards";

const SOURCE = "Hesapta 210 bin TL var, salı günü 620 bin vergi. Müşteri 300 binlik fatura için %2 iskonto istiyor.";

describe("numbersMissingFromSource", () => {
  it("modelin kendi topladığı sayıyı gösterir, kaynaktakileri göstermez", () => {
    expect(numbersMissingFromSource(["210 bin + 300 bin = 510 bin TL ile 620 bin ödenir."], [SOURCE])).toEqual(["510 bin"]);
  });
  it("aynı değerin başka yazımını uydurma saymaz", () => {
    expect(numbersMissingFromSource(["620.000 TL vergi, 210.000 TL nakit."], [SOURCE])).toEqual([]);
  });
  it("uydurma yüzde ve yılı gösterir, tekrar etmez", () => {
    expect(numbersMissingFromSource(["Kayıp %35 olur.", "Ocak 2025'te %35."], [SOURCE])).toEqual(["%35", "2025"]);
  });
  it("küçük adetleri iddia saymaz, boş metinde hata vermez", () => {
    expect(numbersMissingFromSource(["3 seçenek var.", undefined, null, ""], [SOURCE])).toEqual([]);
  });
  it("İngilizce binlik ayırıcıyı doğru okur", () => {
    expect(numbersMissingFromSource(["We owe 620,000 and hold 99,500."], [SOURCE], { locale: "en" })).toEqual(["99,500"]);
  });
});

const AI_CASE: AiDecisionCase = {
  categoryId: "capacity", categoryLabel: "Kapasite", severity: "critical",
  title: "Depoda risk", businessImpact: "Zarar 10.000 TL olabilir.", confidence: 80, confidenceRationale: "",
  evidence: [], assumptions: [], historicalComparison: "",
  counterfactual: { narrative: "", projectedImpact: "", timeHorizon: "" },
  options: [{ title: "Paleti taşı", detail: "Forkliftle dışarı al.", feasible: true, feasibilityNote: "", tradeoffs: "", expectedOutcome: "", rank: 1 }],
  recommendedOptionRank: 1,
  // Model bu alanları kendisi doldurmaya kalksa da sunucu değeri geçerlidir.
  numbersToCheck: [], safetyHazards: [],
};

describe("karar vakası uyarıları", () => {
  const verify = (data: string) =>
    verifyDecisionCases([AI_CASE], { data, constraints: "", domainKnowledge: "", decisionMemory: "" }).cases[0];

  it("model tehlikeyi hiç anmasa da uyarı kullanıcının metninden gelir", () => {
    const result = verify("Lityum pil paletinden ince duman çıkıyor, 11 kişi içeride.");
    expect(result.safetyHazards).toEqual(["fire"]);
    expect(result.severity).toBe("critical");
    expect(result.numbersToCheck).toEqual(["10.000"]);
  });
  it("model önemsiz dese de tehlikeli vaka kritik sayılır; olağan vakada modelin derecesi kalır", () => {
    const run = (data: string) =>
      verifyDecisionCases([{ ...AI_CASE, severity: "info" }], { data, constraints: "", domainKnowledge: "", decisionMemory: "" }).cases[0].severity;
    expect(run("Mutfakta gaz kokusu var.")).toBe("critical");
    expect(run("Bordroyu yapan kişi ayrılıyor.")).toBe("info");
  });
  it("günlük işte tehlike uyarısı yoktur, sayı alanı yine yazılır", () => {
    const result = verify("Depoda 10.000 TL değerinde fazla stok var.");
    expect(result.safetyHazards).toEqual([]);
    expect(result.numbersToCheck).toEqual([]);
  });
});

describe("ABYS'in kendi hesabı", () => {
  const data = "Kasada 180 bin TL var. Cuma 240 bin TL maaş ödenecek.";
  const run = (businessImpact: string) =>
    verifyDecisionCases([{ ...AI_CASE, businessImpact }], { data, constraints: "", domainKnowledge: "", decisionMemory: "" }, {
      calculations: calculateFromText(data),
    }).cases[0];
  it("kaynakta yok diye cezalandırılmaz", () => {
    expect(run("Kasadaki 180.000 TL, 240.000 TL için 60.000 TL eksik.").confidenceRationale).not.toMatch(/Otomatik doğrulama/);
  });
  it("modelin uydurduğu sayı yine yakalanır", () => {
    expect(run("Kasada 75.000 TL eksik var.").confidenceRationale).toMatch(/Otomatik doğrulama/);
  });
});

describe("modele verilen yönerge ekrana sızmaz", () => {
  const withNote = (feasible: boolean, feasibilityNote: string) =>
    verifyDecisionCases(
      [{ ...AI_CASE, options: [{ ...AI_CASE.options[0], feasible, feasibilityNote }] }],
      { data: "Stok 10 adet.", constraints: NO_CONSTRAINTS_TEXT, domainKnowledge: "", decisionMemory: "" }
    ).cases[0].options[0].feasibilityNote;

  it("uygulanamaz seçenekte dürüst bir not, uygulanabilirde boş kalır", () => {
    const note = withNote(false, `Bu kısıt engelliyor: ${NO_CONSTRAINTS_TEXT}`);
    expect(note).not.toMatch(/makullük/);
    expect(localizeServerText(note, "en")).toMatch(/gave no concrete reason/);
    expect(withNote(true, NO_CONSTRAINTS_TEXT)).toBe("");
  });
  it("gerçek gerekçeye dokunmaz", () => {
    expect(withNote(false, "Hafta sonu ekip yok.")).toBe("Hafta sonu ekip yok.");
  });
});

describe("uyarı metinleri", () => {
  it("her tehlikenin iki dilde açıklaması vardır", () => {
    const keys = shellKeys() as string[];
    for (const hazard of SAFETY_HAZARDS) {
      const key = `aiSafety.hint.${hazard}` as Parameters<typeof t>[1];
      expect(keys).toContain(key);
      expect(t("tr", key)).not.toBe(t("en", key));
    }
  });
});
