import type { AiActionOption, AiDecisionCase, Briefing } from "@/lib/ai/provider";
import { t, type Locale, type ShellKey } from "@/lib/i18n";
import type { SafetyHazard } from "@/lib/safety-hazards";

/** Yaralı olduğu bilinmeyen makine ve genel tehlikelerde 112 "yaralanan varsa" diye anılır. */
export function safetyBodyKey(hazards: readonly SafetyHazard[]): ShellKey {
  if (hazards.every((h) => h === "machine")) return "aiSafety.alertBodyMachine";
  if (hazards.every((h) => h === "machine" || h === "other")) return "aiSafety.alertBodyOther";
  return "aiSafety.alertBody";
}

/**
 * Tehlikede modelin seçeneklerinin YERİNE konan tek adım. Metin sabittir, model
 * değiştiremez: denemelerde en iyi model bile 24 acil cevabın 5'inde tehlikeli
 * seçenek üretti. Kayıtta Türkçe durur, ekranda `localizeServerText` çevirir.
 */
export function fixedSafetyOption(hazards: readonly SafetyHazard[]): AiActionOption {
  return {
    title: t("tr", "aiSafety.stepTitle"),
    detail: t("tr", safetyBodyKey(hazards)),
    feasible: true,
    feasibilityNote: "",
    tradeoffs: t("tr", "aiSafety.stepTradeoff"),
    expectedOutcome: t("tr", "aiSafety.stepAfter"),
    rank: 1,
  };
}

/** Kullanıcının kendi notu, tek satırda ve kısaltılmış. */
function ownWords(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** Güven puanı hesaplanmaz; sıralamada geride kalmasın diye sabittir ve gerekçesinde böyle yazar. */
const SAFETY_CASE_CONFIDENCE = 90;

/**
 * Tehlikede kartın TAMAMI: kullanıcının kendi cümlesi ve sabit metinler. Seçenekleri
 * atmak yetmedi; model su giren panoyu "80 bin TL'lik et bozulabilir" diye özetledi ve
 * ABYS'in talimatını "doğrulanmış kanıt" olarak yazdı. Model beklenmediği için kart
 * hemen çıkar ve yapay zekâ kapalıyken de çalışır.
 */
export function fixedSafetyCase(note: string, hazards: readonly SafetyHazard[]): AiDecisionCase {
  return {
    categoryId: "safety",
    categoryLabel: t("tr", "aiSafety.caseCategory"),
    severity: "critical",
    title: `${t("tr", "aiSafety.caseCategory")}: ${ownWords(note, 120)}`,
    businessImpact: t("tr", "aiSafety.caseImpact"),
    confidence: SAFETY_CASE_CONFIDENCE,
    confidenceRationale: t("tr", "aiSafety.caseConfidence"),
    evidence: [{ source: t("tr", "aiSafety.caseSource"), fact: ownWords(note, 600), reliability: "unknown" }],
    assumptions: [],
    historicalComparison: "",
    counterfactual: { narrative: t("tr", "aiSafety.caseImpact"), projectedImpact: "", timeHorizon: "" },
    options: [fixedSafetyOption(hazards)],
    recommendedOptionRank: 1,
    numbersToCheck: [],
    safetyHazards: [...hazards],
  };
}

/** Analiz ekranındaki üç satırın sabit karşılığı, kullanıcının dilinde. */
export function fixedSafetyBriefing(note: string, hazards: readonly SafetyHazard[], locale: Locale): Briefing {
  return {
    status: t(locale, "aiSafety.caseImpact"),
    problem: ownWords(note, 300),
    action: `${t(locale, safetyBodyKey(hazards))} ${t(locale, "aiSafety.stepAfter")}`,
  };
}
