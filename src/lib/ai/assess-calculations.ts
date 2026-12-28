import type { AiProvider } from "@/lib/ai/provider";
import {
  applyReview, hasNumbersToCalculate, NO_MODEL_CALCULATIONS, runModelCalculations, type ModelCalculations,
} from "@/lib/model-calculations";
import { logSafeServerError } from "@/lib/server-diagnostics";
import type { TextCalculation } from "@/lib/text-calculations";

/**
 * İşlemi model kurar, sonucu kod bulur. İkinci soruda model kendi kurduğu hesabı denetler ve karar
 * için eksik kalan sayıyı ekler. Model cevap vermezse öneri eldeki hesapla, o da yoksa hesapsız sürer.
 */
export async function assessCalculations(
  provider: Pick<AiProvider, "proposeCalculations" | "reviewCalculations">,
  text: string,
  known: readonly TextCalculation[]
): Promise<ModelCalculations> {
  if (!provider.proposeCalculations || !hasNumbersToCalculate(text)) return NO_MODEL_CALCULATIONS;
  try {
    const proposed = await provider.proposeCalculations(text);
    if (!provider.reviewCalculations) return runModelCalculations(proposed, text, known);
    try {
      return runModelCalculations(applyReview(proposed, await provider.reviewCalculations(text, proposed)), text, known);
    } catch (err) {
      logSafeServerError("ai-calculation-review", err);
      return runModelCalculations(proposed, text, known);
    }
  } catch (err) {
    logSafeServerError("ai-calculations", err);
    return NO_MODEL_CALCULATIONS;
  }
}
