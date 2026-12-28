import type { AiProvider } from "@/lib/ai/provider";
import { hasNumbersToCalculate, NO_MODEL_CALCULATIONS, runModelCalculations, type ModelCalculations } from "@/lib/model-calculations";
import { logSafeServerError } from "@/lib/server-diagnostics";
import type { TextCalculation } from "@/lib/text-calculations";

/** İşlemi model kurar, sonucu kod bulur. Model cevap vermezse öneri hesapsız sürer. */
export async function assessCalculations(
  provider: Pick<AiProvider, "proposeCalculations">,
  text: string,
  known: readonly TextCalculation[]
): Promise<ModelCalculations> {
  if (!provider.proposeCalculations || !hasNumbersToCalculate(text)) return NO_MODEL_CALCULATIONS;
  try {
    return runModelCalculations(await provider.proposeCalculations(text), text, known);
  } catch (err) {
    logSafeServerError("ai-calculations", err);
    return NO_MODEL_CALCULATIONS;
  }
}
