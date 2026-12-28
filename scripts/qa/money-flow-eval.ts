/**
 * Karar okumasının parayı kimin ödeyeceğini doğru seçip seçmediğini sayar. Hiçbir şey kaydetmez.
 *
 *   OLLAMA_MODEL=gemma4:26b npx tsx scripts/qa/money-flow-eval.ts sorular.json
 *
 * Dosya: [{"id": 1, "data": "metin", "beklenen": "karsi_taraf"}]. Sınav soruları bu herkese açık depoya konmaz.
 */
import { readFileSync } from "node:fs";
import type { Payer } from "../../src/lib/ai/decision-reading";
import { ollamaProvider } from "../../src/lib/ai/providers/ollama";

async function main() {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8")) as { id: number | string; data: string; beklenen: Payer }[];
  if (!ollamaProvider.readDecision) throw new Error("Bu modelde karar okuması kapalı.");
  const count = { dogru: 0, yanlis: 0, ters: 0, hata: 0 };
  for (const { id, data, beklenen } of rows) {
    try {
      const { payer, roles } = await ollamaProvider.readDecision(data, "");
      const reversed = [payer, beklenen].sort().join() === "biz,karsi_taraf";
      count[payer === beklenen ? "dogru" : "yanlis"] += 1;
      if (reversed) count.ters += 1;
      console.log(`[${id}] ${payer === beklenen ? "DOĞRU" : reversed ? "TERS" : "YANLIŞ"} beklenen ${beklenen}, çıkan ${payer} | ${roles}`);
    } catch (err) {
      count.hata += 1;
      console.log(`[${id}] HATA: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.log(JSON.stringify({ soru: rows.length, ...count }));
}

void main();
