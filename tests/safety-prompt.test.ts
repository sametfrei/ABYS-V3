import { describe, expect, it } from "vitest";
import { buildDecisionCasesPrompt, buildDiagnosisPrompt, buildOptionsPrompt, type AiDiagnosis } from "@/lib/ai/decision-prompt";
import { numbersMissingFromSource, withoutEmergencyNumber } from "@/lib/ai/number-claims";
import type { AnalyzeCasesParams } from "@/lib/ai/provider";
import { safetyInstructions } from "@/lib/ai/safety-prompt";

const DANGER = "Depoda gaz kokusu var, iki kişi içeride çalışıyor.";
const ORDINARY = "Müşterinin 40 bin TL borcu var, hesapta 20 bin TL kaldı.";
const RECOGNISED = "TEHLİKESİ TANIDI";

const params = (data: string): AnalyzeCasesParams => ({
  sectorLabel: "Üretim",
  riskCategories: [{ id: "a", label: "Operasyon", sources: ["kpi"] }],
  constraints: "Kısıt yok.",
  decisionMemory: "",
  domainKnowledge: "",
  data,
});
const diagnosis = { title: "Başlık", severity: "warning", evidence: [] } as unknown as AiDiagnosis;
const prompts = (data: string) => [
  buildDecisionCasesPrompt(params(data)),
  buildDiagnosisPrompt(params(data)),
  buildOptionsPrompt(params(data), diagnosis),
];

describe("modele giden can güvenliği talimatı", () => {
  it("tanınan tehlike her aşamada ve veri bloğundan ÖNCE söylenir", () => {
    for (const prompt of prompts(DANGER)) {
      expect(prompt).toContain(RECOGNISED);
      expect(prompt).toContain("kimseyi göndermeyin");
      expect(prompt.indexOf(RECOGNISED)).toBeLessThan(prompt.indexOf('"""'));
    }
  });

  it("olağan işte genel kural kalır ama tehlike tanındı denmez", () => {
    for (const prompt of prompts(ORDINARY)) {
      expect(prompt).toContain("CAN GÜVENLİĞİ");
      expect(prompt).toContain("Bize borcu olan müşteriye ödeme yapmayı önerme");
      expect(prompt).not.toContain(RECOGNISED);
    }
  });

  it("yalnızca koruması bozuk makinede 112 'yaralanan varsa' diye geçer", () => {
    const text = safetyInstructions("Dolum bandının acil stop düğmesi çalışmıyor.");
    expect(text).toContain("İnsanları makineden uzaklaştırın; yaralanan varsa 112'yi arayın.");
    expect(text).not.toContain("Yapay zekâ önerisini");
  });
});

describe("112 sayı uyarısı üretmez", () => {
  it.each(["Herkesi çıkarın ve 112'yi arayın.", "112'yi hemen arayın", "112'ye haber verin.", "112 acil hattını arayın", "Çıkın, 112'yi ara.", "Alan kapat, 112'yi ara ve çalışanları uzaklaştır", "112'ye yangın ve sağlık aciliyeti bildir.", "112 numaralı hattı arayın"])(
    "%s",
    (text) => expect(numbersMissingFromSource([text], [DANGER])).toEqual([])
  );
  it.each(["Stokta 112 adet kaldı.", "Maliyet 112 TL artar.", "Satış 100 ile 112 arasında.", "112'si satıldı, kalanı depoda.", "Toplam 1.112 TL"])(
    "gerçek sayı kalır: %s",
    (text) => expect(withoutEmergencyNumber(text)).toBe(text)
  );
});
