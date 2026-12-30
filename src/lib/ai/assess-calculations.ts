import type { AiProvider } from "@/lib/ai/provider";
import {
  hasNumbersToCalculate, namedResults, needsCompletion, NO_MODEL_CALCULATIONS, runModelCalculations, withMissing, type ModelCalculations,
} from "@/lib/model-calculations";
import { logSafeServerError } from "@/lib/server-diagnostics";
import type { TextCalculation } from "@/lib/text-calculations";

/**
 * İşlemi model kurar, sonucu kod bulur. İlk hesap yetmediyse ikinci soruda model,
 * karar için eksik kalan sayının işlemini yazar. Model cevap vermezse öneri eldeki hesapla, o da yoksa hesapsız sürer.
 */
export async function assessCalculations(
  provider: Pick<AiProvider, "proposeCalculations" | "completeCalculations">,
  text: string,
  known: readonly TextCalculation[],
  notes = ""
): Promise<ModelCalculations> {
  if (!provider.proposeCalculations || !hasNumbersToCalculate(text)) return NO_MODEL_CALCULATIONS;
  try {
    const proposed = await provider.proposeCalculations(text, notes);
    if (!provider.completeCalculations || !needsCompletion(proposed, text)) return runModelCalculations(proposed, text, known);
    try {
      return runModelCalculations(withMissing(proposed, await provider.completeCalculations(text, namedResults(proposed, text))), text, known);
    } catch (err) {
      logSafeServerError("ai-calculation-completion", err);
      return runModelCalculations(proposed, text, known);
    }
  } catch (err) {
    logSafeServerError("ai-calculations", err);
    return NO_MODEL_CALCULATIONS;
  }
}
