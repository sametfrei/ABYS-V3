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
    return await provider.classifySafety(text);
  } catch (err) {
    logSafeServerError("ai-safety-check", err);
    return [];
  }
}
