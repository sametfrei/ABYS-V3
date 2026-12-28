import type { AiActionOption } from "@/lib/ai/provider";
import { t, type Locale, type ShellKey } from "@/lib/i18n";
import type { SafetyHazard } from "@/lib/safety-hazards";

/** Yaralı olduğu bilinmeyen makine ve genel tehlikelerde 112 "yaralanan varsa" diye anılır. */
export function safetyBodyKey(hazards: readonly SafetyHazard[]): ShellKey {
  if (hazards.every((h) => h === "machine")) return "aiSafety.alertBodyMachine";
  if (hazards.every((h) => h === "machine" || h === "other")) return "aiSafety.alertBodyOther";
  return "aiSafety.alertBody";
}

/**
 * Tehlikede modelin seçeneklerinin YERİNE konan tek adım. Metni insan yazdı, model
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

/** Analiz ekranındaki "ne yapılmalı" satırı için aynı sabit metin, kullanıcının dilinde. */
export function fixedSafetyAction(hazards: readonly SafetyHazard[], locale: Locale): string {
  return `${t(locale, safetyBodyKey(hazards))} ${t(locale, "aiSafety.stepAfter")}`;
}
