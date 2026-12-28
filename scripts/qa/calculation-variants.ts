/**
 * Hesap adımını beklenen sayılarla ölçer: yalnız ilk soru (T) ve üründeki akış (U, gerekirse eksik hesap sorusuyla).
 * Ürün davranışını değiştirmez, hiçbir şey kaydetmez. Yalnızca geliştirme içindir; kanıt kör sınavdır.
 *
 *   OLLAMA_MODEL=gemma4:26b npx tsx scripts/qa/calculation-variants.ts sorular.json [T,U]
 *
 * Dosya: [{"id": "1", "data": "metin", "beklenen": "15&20|5"}] ("&" ikisi de, "|" biri yeter).
 * Sınav soruları bu herkese açık depoya konmaz.
 */
import { readFileSync } from "node:fs";
import { assessCalculations } from "../../src/lib/ai/assess-calculations";
import { ollamaProvider } from "../../src/lib/ai/providers/ollama";
import { hasNumbersToCalculate, modelCalculationLine, type ModelCalculation } from "../../src/lib/model-calculations";
import { calculateFromText, type TextCalculation } from "../../src/lib/text-calculations";

type Run = (data: string, known: readonly TextCalculation[]) => Promise<ModelCalculation[]>;
const VARIANTS: Record<string, Run> = {
  T: async (data, known) => (await assessCalculations({ proposeCalculations: ollamaProvider.proposeCalculations }, data, known)).items,
  U: async (data, known) => (await assessCalculations(ollamaProvider, data, known)).items,
};

/** Beklenen sayı %1 payla sonuçlarda ya da kural hesabında var mı? */
function found(expected: string, values: readonly number[]): boolean {
  const has = (wanted: number) => values.some((value) => Math.abs(Math.abs(value) - wanted) <= Math.max(0.005, wanted * 0.01));
  return expected.split("|").some((option) => option.split("&").every((part) => has(Number(part))));
}

async function main() {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8")) as { id: string; data: string; beklenen: string }[];
  const names = (process.argv[3] ?? "T,U").split(",");
  const total = Object.fromEntries(names.map((name) => [name, { bulundu: 0, satir: 0, bos: 0, hata: 0, sureMs: [] as number[] }]));
  for (const { id, data, beklenen } of rows) {
    const known = calculateFromText(data);
    console.log(`\n[${id}] beklenen ${beklenen}`);
    for (const name of names) {
      const score = total[name];
      const started = Date.now();
      try {
        const items = hasNumbersToCalculate(data) ? await VARIANTS[name](data, known) : [];
        const hit = found(beklenen, [...items.map((item) => item.result), ...known.flatMap((item) => Object.values(item.values))]);
        score.bulundu += hit ? 1 : 0;
        score.satir += items.length;
        score.bos += items.length === 0 ? 1 : 0;
        console.log(`  ${name} ${hit ? "VAR" : "YOK"}: ${items.map((item) => modelCalculationLine(item, "tr")).join(" ; ") || "-"}`);
      } catch (err) {
        score.hata += 1;
        console.log(`  ${name} HATA: ${err instanceof Error ? err.message : String(err)}`);
      }
      score.sureMs.push(Date.now() - started);
    }
  }
  console.log();
  for (const name of names) {
    const { sureMs, ...rest } = total[name];
    sureMs.sort((a, b) => a - b);
    console.log(JSON.stringify({ yontem: name, soru: rows.length, ...rest, ortancaMs: sureMs[sureMs.length >> 1] }));
  }
}

void main();
