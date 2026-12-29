/**
 * Yerel modele cevaptan önce düşünme payı vermek işe yarıyor mu? Ürün davranışını değiştirmez, hiçbir şey kaydetmez.
 *   A: üründeki hesap sorusu, düşünmeden.   B: aynı soru, düşünerek.
 *   C: tek soruda hesap + durum + karar + ilk adım, düşünerek.   D: C sorusu, düşünmeden.
 *   E: önce kısa serbest çözüm (düşünme kapalı), sonra C formu.   F: önce sınırlı düşünme, sonra C formu.
 *   G: E'nin çözümü, sonra üründeki hesap sorusu.   H: F'nin düşünmesi, sonra üründeki hesap sorusu.
 * B ve C'de düşünme bütçeyi bitirip formu boş bırakabiliyor; F'de yarım kalan düşünme de not olarak forma geçer.
 *
 *   OLLAMA_MODEL=gemma4:26b npx tsx scripts/qa/thinking-variants.ts sorular.json A,B,C [cikti.jsonl]
 *
 * Dosya biçimi `calculation-variants.ts` ile aynıdır; "beklenen" boşsa yalnızca cevap yazılır.
 * Yarıda kalırsa aynı çıktı dosyasıyla yeniden başlatılır; biten satırlar atlanır.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { buildCalculationPrompt, calculationSchema, parseProposedCalculations } from "../../src/lib/ai/calculation-prompt";
import { fenceUntrusted, UNTRUSTED_DATA_RULE } from "../../src/lib/ai/untrusted";
import { modelCalculationLine, runModelCalculations } from "../../src/lib/model-calculations";
import { calculateFromText } from "../../src/lib/text-calculations";

const URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const MODEL = process.env.OLLAMA_MODEL || "gemma4:26b";

const TEXT = (maxLength: number) => ({ type: "string", maxLength });
const row = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties) });
const solutionSchema = row({
  a_durum: TEXT(240),
  b_hesaplar: { type: "array", maxItems: 6, items: row({ a_ad: TEXT(20), b_aciklama: TEXT(80), c_ifade: TEXT(120), d_birim: TEXT(12) }) },
  c_sonuc: TEXT(240),
  d_ilk_adim: TEXT(240),
  e_kontrol: TEXT(200),
});

const STEPS = `Çözerken sırayla bak:
1. Kim kime ne veriyor? Parayı alan kim, ödeyen kim? Mal kimde, kimde eksik?
2. Her sayı neyi anlatıyor: kâr mı ciro mu, bir kez mi her ay mı, bir kişi mi hepsi mi, kalan mı giden mi?
3. Sahibi neye karar verecek? Bunu yapmazsa ne olur? Kazancı ya da zararı o duruma göre ölç; boş duran şey zaten para getirmiyordur.
4. Bir kerelik masraf kaç ayda ya da kaç kullanımda çıkar? Tek aya ya da tek sezona bakıp zarar deme.
5. Süre, saat, yer ve kişi sınırlarına sığıyor mu? Seçilen işlerin toplamını kontrol et; birden çok yol varsa hepsini karşılaştır.
6. Bulduğun sonucu metne geri koyup dene: mantıklı mı?`;

function workPrompt(text: string): string {
  return `Küçük bir işletmenin sahibi aşağıdaki durumu yazdı. Tecrübeli bir esnaf gibi çöz. En çok 12 kısa satır yaz; sonunda kararı ve bugün atılacak ilk adımı söyle. Metinde olmayan sayı uydurma.

${STEPS}

Durum:
"""
${fenceUntrusted(text)}
"""`;
}

function solutionPrompt(text: string, notes = ""): string {
  return `Küçük bir işletmenin sahibi aşağıdaki durumu yazdı. Tecrübeli bir esnaf gibi çöz, sonra formu doldur.

${STEPS}

Form (kısa, günlük Türkçe; yabancı kelime yok):
- a_durum: ne oluyor, tek cümle.
- b_hesaplar: karara götüren en az sayıda işlem. a_ad h1, h2, ...; b_aciklama sonucun Türkçe adı; c_ifade yalnızca metindeki sayılar, önceki adlar, + - * / ve parantez (binlik ayırıcı yok, yüzde için 100'e böl); d_birim. Karar için gereken bütün sonuçlar bulunsun. Hesap yoksa boş liste.
- c_sonuc: kararı belirleyen sonuç, sayısıyla ve anlamıyla. Hesap yoksa bilinmeyen ne, onu yaz; sayı uydurma.
- d_ilk_adim: bugün atılacak ilk adım, kiminle ne konuşulacağıyla.
- e_kontrol: karardan önce doğrulanacak tek şey ya da alınacak yazılı şart.

Durum:
"""
${fenceUntrusted(text)}
"""${notesBlock(notes)}`;
}

function notesBlock(notes: string): string {
  return notes ? `\n\nÇözüm notları (yarım kalmış olabilir; metinle çelişirse metne uy, sayıları sen yeniden kontrol et):\n"""\n${fenceUntrusted(notes)}\n"""` : "";
}

interface Reply { content: string; thinking: string; tokens: number; reason: string; ms: number }

async function ask(prompt: string, schema: object | undefined, think: boolean, budget = think ? 5000 : 1200): Promise<Reply> {
  const started = Date.now();
  const res = await fetch(`${URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, stream: true, format: schema, think, keep_alive: "30m",
      messages: [{ role: "system", content: UNTRUSTED_DATA_RULE }, { role: "user", content: prompt }],
      options: { temperature: 0, seed: 1, num_ctx: 8192, num_predict: budget },
    }),
    signal: AbortSignal.timeout(600_000),
  });
  if (!res.ok || !res.body) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  const reply: Reply = { content: "", thinking: "", tokens: 0, reason: "", ms: 0 };
  const decoder = new TextDecoder();
  let buffer = "";
  const read = (line: string) => {
    if (!line.trim()) return;
    const chunk = JSON.parse(line) as { message?: { content?: string; thinking?: string }; eval_count?: number; done_reason?: string; error?: string };
    if (chunk.error) throw new Error(chunk.error);
    reply.content += chunk.message?.content ?? "";
    reply.thinking += chunk.message?.thinking ?? "";
    reply.tokens = chunk.eval_count ?? reply.tokens;
    reply.reason = chunk.done_reason ?? reply.reason;
  };
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(part, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(read);
  }
  read(buffer);
  return { ...reply, ms: Date.now() - started };
}

/** Önce çözüm, sonra form. Formun süresi ve jetonu toplama katılır; `neden` formun bitişidir. */
async function inTwoSteps(data: string, think: boolean, budget: number, onlyCalculations = false): Promise<Reply> {
  const work = await ask(workPrompt(data), undefined, think, budget);
  const notes = work.content.trim() || work.thinking.trim().slice(-9000);
  const form = onlyCalculations
    ? await ask(`${buildCalculationPrompt(data)}${notesBlock(notes)}\n\nNotlardaki karar bir sonuca dayanıyorsa o sonucu veren işlem c_hesaplar içinde mutlaka bulunsun.`, calculationSchema, false)
    : await ask(solutionPrompt(data, notes), solutionSchema, false);
  return { ...form, thinking: work.thinking + work.content, tokens: work.tokens + form.tokens, ms: work.ms + form.ms };
}

const VARIANTS: Record<string, (data: string) => Promise<Reply>> = {
  A: (data) => ask(buildCalculationPrompt(data), calculationSchema, false),
  B: (data) => ask(buildCalculationPrompt(data), calculationSchema, true),
  C: (data) => ask(solutionPrompt(data), solutionSchema, true),
  D: (data) => ask(solutionPrompt(data), solutionSchema, false),
  E: (data) => inTwoSteps(data, false, 900),
  F: (data) => inTwoSteps(data, true, 3000),
  G: (data) => inTwoSteps(data, false, 900, true),
  H: (data) => inTwoSteps(data, true, 3000, true),
};

/** Beklenen sayı %1 payla sonuçlarda ya da kural hesabında var mı? */
function found(expected: string, values: readonly number[]): boolean {
  const has = (wanted: number) => values.some((value) => Math.abs(Math.abs(value) - wanted) <= Math.max(0.005, wanted * 0.01));
  return expected.split("|").some((option) => option.split("&").every((part) => has(Number(part))));
}

interface Result { id: string; yontem: string; var: boolean | null; hesap: string[]; cevap: unknown; dusunme: number; jeton: number; neden: string; ms: number; hata?: string }

async function main() {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8")) as { id: string; data: string; beklenen: string }[];
  const names = (process.argv[3] ?? "A,B,C").split(",");
  const out = process.argv[4];
  const results: Result[] = out && existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Result) : [];
  const done = new Set(results.filter((item) => !item.hata).map((item) => `${item.id}|${item.yontem}`));
  for (const { id, data, beklenen } of rows) {
    for (const name of names) {
      if (done.has(`${id}|${name}`)) continue;
      const result: Result = { id, yontem: name, var: beklenen ? false : null, hesap: [], cevap: null, dusunme: 0, jeton: 0, neden: "", ms: 0 };
      try {
        const reply = await VARIANTS[name](data);
        Object.assign(result, { dusunme: reply.thinking.length, jeton: reply.tokens, neden: reply.reason, ms: reply.ms });
        const answer = JSON.parse(reply.content) as Record<string, unknown>;
        const known = calculateFromText(data);
        const { items } = runModelCalculations(parseProposedCalculations({ hesaplar: answer.b_hesaplar ?? answer.c_hesaplar }) ?? [], data, known);
        result.hesap = items.map((item) => modelCalculationLine(item, "tr"));
        result.cevap = answer;
        if (beklenen) result.var = found(beklenen, [...items.map((item) => item.result), ...known.flatMap((item) => Object.values(item.values))]);
      } catch (err) {
        result.hata = err instanceof Error ? err.message : String(err);
      }
      results.push(result);
      if (out) appendFileSync(out, JSON.stringify(result) + "\n");
      console.log(`[${id}] ${name} ${result.hata ? `HATA ${result.hata}` : result.var === null ? "-" : result.var ? "VAR" : "YOK"} ${Math.round(result.ms / 100) / 10} sn, düşünme ${result.dusunme} harf: ${result.hesap.join(" ; ") || "-"}`);
    }
  }
  for (const name of names) {
    const mine = results.filter((item) => item.yontem === name && !item.hata);
    const ms = mine.map((item) => item.ms).sort((a, b) => a - b);
    console.log(JSON.stringify({
      yontem: name, cevap: mine.length, sayili: mine.filter((item) => item.var !== null).length, bulundu: mine.filter((item) => item.var).length,
      yarim: mine.filter((item) => item.neden === "length").length, hata: results.filter((item) => item.yontem === name && item.hata).length,
      ortancaSn: (ms[ms.length >> 1] ?? 0) / 1000, enUzunSn: (ms.at(-1) ?? 0) / 1000,
    }));
  }
}

void main();
