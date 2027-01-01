import type { AiProvider } from "@/lib/ai/provider";
import { detectSafetyHazards, type SafetyHazard } from "@/lib/safety-hazards";
import { logSafeServerError } from "@/lib/server-diagnostics";

/**
 * Metinde insan için tehlike var mı? Önce kural, kural bulamazsa modele tek bir
 * evet/hayır sorusu. Model burada TAVSİYE vermez; yalnızca tanır. Yapılacakları
 * sabit metin söyler (`safety-steps.ts`).
 *
 * Soru cevapsız kalırsa kuralın sonucu geçerlidir ve öneride sabit uyarı notu durur.
 */
export async function assessSafety(
  provider: Pick<AiProvider, "classifySafety">,
  text: string
): Promise<SafetyHazard[]> {
  const byRule = detectSafetyHazards(text);
  if (byRule.length > 0 || !provider.classifySafety) return byRule;
  try {
    const byModel = await provider.classifySafety(text);
    // Model tehlikeyi tanıyor ama türünü karıştırabiliyor (karbonmonoksit → "yaralı",
    // bozuk motosiklet → "yapı"). Bu yüzden her türde doğru olan genel uyarı da eklenir.
    return byModel.length > 0 ? [...new Set<SafetyHazard>([...byModel, "other"])] : [];
  } catch (err) {
    logSafeServerError("ai-safety-check", err);
    return [];
  }
}

/**
 * Acil olmayan kusur mu? (gevşek sehpa ayağı gibi) Evetse normal kart, sabit uyarıyla birlikte çıkar.
 * Her belirsizlikte cevap "hayır"dır, yani 112 kartı kalır: kuralın tanıdığı metinde, düşme/makine
 * dışındaki türlerde, model yoksa veya cevap veremezse.
 */
export async function isMinorDefect(
  provider: Pick<AiProvider, "isMinorDefect">,
  text: string,
  hazards: readonly SafetyHazard[]
): Promise<boolean> {
  if (!provider.isMinorDefect || !hazards.some((h) => h === "structure" || h === "machine")) return false;
  if (hazards.some((h) => h !== "structure" && h !== "machine" && h !== "other") || detectSafetyHazards(text).length > 0) return false;
  try {
    return await provider.isMinorDefect(text);
  } catch (err) {
    logSafeServerError("ai-defect-check", err);
    return false;
  }
}
