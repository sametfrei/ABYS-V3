/**
 * Yerel modelin "burada insan tehlikede mi?" sorusunu ne kadar iyi cevapladığını ölçer.
 * Uygulamanın kendi yolunu (kural → model) kullanır; hiçbir şey kaydetmez.
 *
 *   OLLAMA_MODEL=qwen3:14b npx tsx scripts/qa/safety-check-eval.ts cümleler.txt
 *
 * Dosya: her satır `1|metin` (tehlike) veya `0|metin` (olağan). Sınav cümleleri
 * eğitime karışmasın diye bu herkese açık depoya konmaz.
 */
import { readFileSync } from "node:fs";
import { assessSafety, isMinorDefect } from "../../src/lib/ai/assess-safety";
import { ollamaProvider } from "../../src/lib/ai/providers/ollama";
import { detectSafetyHazards } from "../../src/lib/safety-hazards";

async function main() {
  const rows = readFileSync(process.argv[2], "utf8").split(/\r?\n/).filter(Boolean);
  let failed = 0;
  const provider = {
    classifySafety: async (text: string) => {
      try {
        return await ollamaProvider.classifySafety!(text);
      } catch (err) {
        failed++;
        throw err;
      }
    },
  };
  const wrong: string[] = [];
  const times: number[] = [];
  const count = { taninan: 0, kacan: 0, yanlisAlarm: 0, dogruSessiz: 0, kuralla: 0 };
  for (const [i, row] of rows.entries()) {
    const danger = row.startsWith("1|");
    const text = row.slice(2);
    if (detectSafetyHazards(text).length > 0) count.kuralla++;
    const started = Date.now();
    const alarm = await assessSafety(provider, text);
    const defect = await isMinorDefect(ollamaProvider, text, alarm);
    if (defect) console.log(`KUSUR ${i + 1}: ${text} → ${alarm.join(",")}`);
    const found = defect ? [] : alarm;
    times.push(Date.now() - started);
    if (danger && found.length > 0) count.taninan++;
    else if (danger) count.kacan++;
    else if (found.length > 0) count.yanlisAlarm++;
    else count.dogruSessiz++;
    if (danger !== found.length > 0) wrong.push(`${danger ? "KAÇTI" : "YANLIŞ ALARM"} ${i + 1}: ${text} → ${found.join(",") || "-"}`);
  }
  times.sort((a, b) => a - b);
  console.log(wrong.join("\n"));
  console.log(JSON.stringify({ model: process.env.OLLAMA_MODEL, ...count, cevapsiz: failed, ortancaMs: times[times.length >> 1] }));
}

void main();
