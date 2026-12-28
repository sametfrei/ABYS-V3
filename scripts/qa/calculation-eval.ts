/**
 * Yerel modelin kurduğu hesapları okunabilir biçimde yazar: ilk hesap, denetim, karta giden son hâl
 * ve öneriden önceki karar okuması.
 * Uygulamanın kendi istemini, denetimini ve hesaplayıcısını kullanır; hiçbir şey kaydetmez, puan vermez.
 *
 *   OLLAMA_MODEL=gemma4:26b npx tsx scripts/qa/calculation-eval.ts sorular.json
 *
 * Dosya: [{"id": 1, "data": "metin"}]. Sınav soruları bu herkese açık depoya konmaz.
 */
import { readFileSync } from "node:fs";
import { decisionReadingForPrompt, readDecision } from "../../src/lib/ai/decision-reading";
import { ollamaProvider } from "../../src/lib/ai/providers/ollama";
import {
  applyReview, hasNumbersToCalculate, modelCalculationLine, modelCalculationsForPrompt, NO_MODEL_CALCULATIONS, runModelCalculations,
  type ModelCalculations, type ProposedCalculation,
} from "../../src/lib/model-calculations";
import { calculateFromText, calculationLine, calculationsForPrompt } from "../../src/lib/text-calculations";

const raw = (rows: readonly ProposedCalculation[]) => rows.map((row) => `${row.name}: ${row.label} = ${row.expression} [${row.unit}]`).join(" ; ") || "-";
const shown = (run: ModelCalculations) => run.items.map((item) => modelCalculationLine(item, "tr")).join(" ; ") || "-";

async function main() {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8")) as { id: number; data: string }[];
  if (!ollamaProvider.proposeCalculations || !ollamaProvider.reviewCalculations) throw new Error("Bu modelde hesap adımı kapalı.");
  const times: number[] = [];
  let failed = 0;
  for (const { id, data } of rows) {
    const known = calculateFromText(data);
    console.log(`\n[${id}] ${data}\n  kural   : ${known.map((item) => calculationLine(item, "tr")).join(" ") || "-"}`);
    const started = Date.now();
    let last = NO_MODEL_CALCULATIONS;
    try {
      if (!hasNumbersToCalculate(data)) throw new Error("sayı yok, hesap sorulmadı");
      const proposed = await ollamaProvider.proposeCalculations(data);
      const review = await ollamaProvider.reviewCalculations(data, proposed);
      last = runModelCalculations(applyReview(proposed, review), data, known);
      console.log(`  model   : ${raw(proposed)}\n  ilk kart: ${shown(runModelCalculations(proposed, data, known))}`);
      console.log(`  yanlış  : ${review.wrong.join(", ") || "-"}\n  eksik   : ${raw(review.missing)}\n  son kart: ${shown(last)}`);
      if (last.unusedAmounts.length > 0) console.log(`  dışarıda: ${last.unusedAmounts.join(", ")} TL`);
    } catch (err) {
      if (hasNumbersToCalculate(data)) failed += 1;
      console.log(`  hesap   : ${err instanceof Error ? err.message : String(err)}`);
    }
    const results = [calculationsForPrompt(known), modelCalculationsForPrompt(last)].filter(Boolean).join("\n\n");
    const block = decisionReadingForPrompt(await readDecision(ollamaProvider, data, results));
    console.log(`  okuma   : ${block.split("\n").slice(2, -1).join(" / ") || "yok (cevap geçersiz ya da uydurma sayı var)"}`);
    times.push(Date.now() - started);
  }
  times.sort((a, b) => a - b);
  console.log(`\n${JSON.stringify({ model: process.env.OLLAMA_MODEL, soru: rows.length, hata: failed, ortancaMs: times[times.length >> 1] })}`);
}

void main();
