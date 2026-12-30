/**
 * Yerel modelin kurduğu hesapları okunabilir biçimde yazar: ilk hesap, eksik tamamlama, karta giden son hâl
 * ve öneriden önceki karar okuması.
 * Uygulamanın kendi istemlerini ve hesaplayıcısını kullanır; hiçbir şey kaydetmez, puan vermez.
 *
 *   OLLAMA_MODEL=gemma4:26b npx tsx scripts/qa/calculation-eval.ts sorular.json
 *
 * Dosya: [{"id": 1, "data": "metin"}]. Sınav soruları bu herkese açık depoya konmaz.
 */
import { readFileSync } from "node:fs";
import { decisionReadingForPrompt, readDecision, thinkThrough, type DecisionReading } from "../../src/lib/ai/decision-reading";
import { ollamaProvider } from "../../src/lib/ai/providers/ollama";
import {
  hasNumbersToCalculate, modelCalculationLine, modelCalculationsForPrompt, namedResults, needsCompletion, NO_MODEL_CALCULATIONS, runModelCalculations, withMissing,
  type ModelCalculations, type ProposedCalculation,
} from "../../src/lib/model-calculations";
import { calculateFromText, calculationLine, calculationsForPrompt } from "../../src/lib/text-calculations";

const raw = (rows: readonly ProposedCalculation[]) => rows.map((row) => `${row.name}: ${row.label} = ${row.expression} [${row.unit}]`).join(" ; ") || "-";
const shown = (run: ModelCalculations) => run.items.map((item) => modelCalculationLine(item, "tr")).join(" ; ") || "-";

async function main() {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8")) as { id: number; data: string }[];
  if (!ollamaProvider.proposeCalculations || !ollamaProvider.completeCalculations) throw new Error("Bu modelde hesap adımı kapalı.");
  const times: number[] = [];
  let failed = 0;
  let unused = 0;
  let unthought = 0;
  for (const { id, data } of rows) {
    const known = calculateFromText(data);
    console.log(`\n[${id}] ${data}\n  kural   : ${known.map((item) => calculationLine(item, "tr")).join(" ") || "-"}`);
    const started = Date.now();
    const notes = await thinkThrough(ollamaProvider, data);
    if (!notes) unthought += 1;
    let last = NO_MODEL_CALCULATIONS;
    try {
      if (!hasNumbersToCalculate(data)) throw new Error("sayı yok, hesap sorulmadı");
      const proposed = await ollamaProvider.proposeCalculations(data, notes);
      const asked = needsCompletion(proposed, data);
      const missing = asked ? await ollamaProvider.completeCalculations(data, namedResults(proposed, data)) : [];
      last = runModelCalculations(withMissing(proposed, missing), data, known);
      console.log(`  model   : ${raw(proposed)}\n  ilk kart: ${shown(runModelCalculations(proposed, data, known))}`);
      console.log(`  eksik   : ${asked ? raw(missing) : "sorulmadı"}\n  son kart: ${shown(last)}`);
      if (last.unusedAmounts.length > 0) console.log(`  dışarıda: ${last.unusedAmounts.join(", ")} TL`);
    } catch (err) {
      if (hasNumbersToCalculate(data)) failed += 1;
      console.log(`  hesap   : ${err instanceof Error ? err.message : String(err)}`);
    }
    const results = [calculationsForPrompt(known), modelCalculationsForPrompt(last)].filter(Boolean).join("\n\n");
    let answer: DecisionReading | null = null;
    const capture = async (text: string, known: string) => (answer = await ollamaProvider.readDecision!(text, known, notes));
    const checked = await readDecision({ readDecision: capture }, data, results, notes);
    const block = decisionReadingForPrompt(checked?.reading ?? null);
    if (!checked) unused += 1;
    if (checked?.added.length) console.log(`  eklenen : ${shown({ items: checked.added, unusedAmounts: [] })}`);
    console.log(`  okuma   : ${block.split("\n").slice(2, -1).join(" / ") || `kullanılmadı: ${answer ? JSON.stringify(answer) : "geçersiz cevap"}`}`);
    times.push(Date.now() - started);
  }
  times.sort((a, b) => a - b);
  console.log(`\n${JSON.stringify({ model: process.env.OLLAMA_MODEL, soru: rows.length, hata: failed, okumaKullanilmadi: unused, notsuz: unthought, ortancaMs: times[times.length >> 1] })}`);
}

void main();
