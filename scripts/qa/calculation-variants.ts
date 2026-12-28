/**
 * Hesap adımının üç yöntemini aynı sorularda karşılaştırır ve beklenen sayının çıkıp çıkmadığını sayar.
 *   A: ürünün bugünkü iki sorusu   B: önce her sayının anlamı, sonra işlem   C: B üç kez, çoğunluk
 * Ürün davranışını değiştirmez, hiçbir şey kaydetmez. Yalnızca geliştirme içindir; kanıt kör sınavdır.
 *
 *   OLLAMA_MODEL=gemma4:26b npx tsx scripts/qa/calculation-variants.ts sorular.json [A,B,C]
 *
 * Dosya: [{"id": "1", "data": "metin", "beklenen": "15&20|5"}] ("&" ikisi de, "|" biri yeter).
 * Sınav soruları bu herkese açık depoya konmaz.
 */
import { readFileSync } from "node:fs";
import { ollamaProvider } from "../../src/lib/ai/providers/ollama";
import { fenceUntrusted, UNTRUSTED_DATA_RULE } from "../../src/lib/ai/untrusted";
import {
  hasNumbersToCalculate, modelCalculationLine, namedResults, needsCompletion, runModelCalculations, withMissing,
  type ModelCalculation, type ProposedCalculation,
} from "../../src/lib/model-calculations";
import { calculateFromText, type TextCalculation } from "../../src/lib/text-calculations";

const TEXT = { type: "string" };
const row = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties) });
// Alan adları alfabetik: önce sayıların anlamı, sonra karar sorusu, en son işlemler üretilsin.
const schema = row({
  a_sayilar: { type: "array", maxItems: 8, items: row({ a_sayi: TEXT, b_anlami: { type: "string", maxLength: 90 } }) },
  b_karar_sayisi: { type: "string", maxLength: 160 },
  c_hesaplar: { type: "array", maxItems: 5, items: row({ a_ad: TEXT, b_aciklama: TEXT, c_ifade: TEXT, d_birim: TEXT }) },
});

const prompt = (text: string) => `Bir işletme sahibi aşağıdaki durumu yazdı. Karar için gereken hesabı kur. Sonucu sen bulma; yalnızca işlemi yaz, sonucu program hesaplayacak.

Sırayla doldur:
- a_sayilar: metindeki her sayı neyi anlatıyor? Kimin parası, alış mı satış mı, kâr mı ciro mu, bir kez mi her ay mı, bizde var mı yok mu, kaç kişi ya da kaç gün için?
- b_karar_sayisi: Sahibi neyi bilirse karar verebilir? Tek cümle.
- c_hesaplar: O sayıya götüren en az sayıda işlem. Son işlem b_karar_sayisi'nı bulmalı.

İşlem kuralları:
- a_ad: h1, h2, ... Sonraki işlemde önceki adı kullanabilirsin.
- b_aciklama: sonucun ne olduğunu söyleyen kısa Türkçe ad.
- c_ifade: yalnızca metindeki sayılar, önceki adlar, + - * / ve parantez. Binlik ayırıcı yok, ondalık için nokta. Yüzde için 100'e böl.
- d_birim: TL, adet, gün, ay, saat, kişi, % gibi.
- Metinde olmayan bir değeri uydurma. Gereken değer yoksa ya da hesaplanacak bir şey yoksa c_hesaplar boş kalsın.

Örnek 1: "Bir bisikletten bize 900 TL kalıyor. Kuryeyle gönderirsek 120 TL ödüyoruz."
900 = bir satıştan kalan kâr, satış fiyatı değil; 120 = satış başına ek masraf. Karar sayısı: kuryeyle satınca kalan kâr. h1 = 900 - 120.
Örnek 2: "Ön büroda 4 kişi günde 52 dosyaya, arka büroda 6 kişi 60 dosyaya bakıyor."
Karar sayısı: hangi büroda kişi başına daha çok iş düşüyor. h1 = 52 / 4, h2 = 60 / 6. Büyük çıkan daha yoğundur.
Örnek 3: "70 metre kablo lazım, depoda 25 metrelik iki top var."
Karar sayısı: kablo yetiyor mu. h1 = 2 * 25, h2 = h1 - 70 (eksi çıkarsa o kadar eksik).

Durum:
"""
${fenceUntrusted(text)}
"""`;

async function ask(text: string, seed: number, temperature: number): Promise<ProposedCalculation[]> {
  const base = process.env.OLLAMA_URL || "http://localhost:11434";
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OLLAMA_MODEL,
      messages: [{ role: "system", content: UNTRUSTED_DATA_RULE }, { role: "user", content: prompt(text) }],
      stream: false,
      think: false,
      keep_alive: "30m",
      format: schema,
      options: { temperature, seed, num_ctx: 8192, num_predict: 1200 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}`);
  const body = (await res.json()) as { message: { content: string } };
  const { c_hesaplar } = JSON.parse(body.message.content) as { c_hesaplar: Record<string, string>[] };
  return c_hesaplar.map((item) => ({ name: item.a_ad, label: item.b_aciklama, expression: item.c_ifade, unit: item.d_birim }));
}

type Run = (data: string, known: readonly TextCalculation[]) => Promise<ModelCalculation[]>;
const VARIANTS: Record<string, Run> = {
  A: async (data, known) => {
    const proposed = await ollamaProvider.proposeCalculations!(data);
    const missing = needsCompletion(proposed, data) ? await ollamaProvider.completeCalculations!(data, namedResults(proposed, data)) : [];
    return runModelCalculations(withMissing(proposed, missing), data, known).items;
  },
  B: async (data, known) => runModelCalculations(await ask(data, 1, 0), data, known).items,
  C: async (data, known) => {
    const runs: ModelCalculation[][] = [];
    for (const seed of [1, 2, 3]) runs.push(runModelCalculations(await ask(data, seed, 0.5), data, known).items);
    const same = (a: ModelCalculation, b: ModelCalculation) => Math.abs(Math.abs(a.result) - Math.abs(b.result)) < 0.01;
    const kept: ModelCalculation[] = [];
    for (const item of runs.flat()) {
      if (kept.some((other) => same(item, other))) continue;
      if (runs.filter((run) => run.some((other) => same(item, other))).length >= 2) kept.push(item);
    }
    return kept;
  },
};

/** Beklenen sayı %1 payla sonuçlarda ya da kural hesabında var mı? */
function found(expected: string, values: readonly number[]): boolean {
  const has = (wanted: number) => values.some((value) => Math.abs(Math.abs(value) - wanted) <= Math.max(0.005, wanted * 0.01));
  return expected.split("|").some((option) => option.split("&").every((part) => has(Number(part))));
}

async function main() {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8")) as { id: string; data: string; beklenen: string }[];
  const names = (process.argv[3] ?? "A,B,C").split(",");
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
