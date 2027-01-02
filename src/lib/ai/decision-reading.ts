import type { AiProvider } from "@/lib/ai/provider";
import { numbersMissingFromSource } from "@/lib/ai/number-claims";
import { roundedFromResults, supportingCalculations, modelCalculationsForPrompt, type ModelCalculation, type ProposedCalculation } from "@/lib/model-calculations";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { parseProposedCalculations } from "./calculation-prompt";
import { customerRoleForPrompt } from "@/lib/customer-role";
import { MONEY_DIRECTION_RULE } from "./safety-prompt";
import { fenceUntrusted, notesBlock } from "./untrusted";

/**
 * Öneriden önce çözüm: model durumu önce serbestçe düşünür, sonra sonucu forma yazar. Aynı not hesap sorusuna da girer.
 *
 * Neden: doğrudan form isteyince kör sınavlarda boş saati "gelir kaybı", ikinci sezonda çıkacak alımı "zarar"
 * sandı ve sığmayan işleri seçti. Aynı sorularda önce çözüp sonra yazınca çoğunu doğru okudu (30 Aralık 2026).
 */
export interface DecisionReading {
  situation: string;
  calculations: ProposedCalculation[];
  result: string;
  firstStep: string;
  check: string;
}

export interface CheckedReading {
  reading: DecisionReading;
  /** Okumadaki sayının dayanağı olup ilk hesapta bulunmayan işlemler; karta eklenir. */
  added: ModelCalculation[];
}

const STEPS = `Çözerken sırayla bak:
1. Kim kime ne veriyor? Parayı alan kim, ödeyen kim? Mal kimde, kimde eksik?
2. Her sayı neyi anlatıyor: kâr mı ciro mu, bir kez mi her ay mı, bir kişi mi hepsi mi, kalan mı giden mi?
3. Sahibi neye karar verecek? Bunu yapmazsa ne olur? Kazancı ya da zararı o duruma göre ölç; boş duran şey zaten para getirmiyordur. Henüz başlanmamış iş zarar gösteriyorsa karar "başlama"dır; daha çok satma umuduyla başlatma.
4. Bir kerelik masraf kaç ayda ya da kaç kullanımda çıkar? Önce aylık kazançtan bu işin getirdiği yeni aylık giderleri düş, sonra böl. Kazanç her yıl ya da her sezon tekrarlanıyorsa masrafı bir sezonun kazancına böl ve kaç sezonda çıktığını yaz; tek sezona bakıp zarar deme.
5. Süre, saat, yer ve kişi sınırlarına sığıyor mu? Makine ya da kişi belli bir saatte boşalıyorsa iş ondan önce başlayamaz; yetişmiyorsa karşı tarafa haber ver, yetişen kısmı söyle. Seçilen işlerin toplamını kontrol et; birden çok yol varsa hepsini karşılaştır. Eldeki para ucuz yola yetiyorsa pahalı yolu ancak metinde o paraya başka bir ihtiyaç yazıyorsa seç.
6. Bulduğun sonucu metne geri koyup dene: mantıklı mı? Metinde yazmayan bir tahmin hesabın gösterdiği kararı tersine çevirmez; doğrulanacak şey olarak yazılır. Hesapta zaten düşülmüş gideri bir daha düşme. Ucuz olanı rakamla karşılaştırmadan "pahalı" deme.`;

const blocks = (text: string, results: string) => `Durum:
"""
${fenceUntrusted(text)}
"""

Programın hesapladığı sonuçlar (işlem doğrudur; adı metinle çelişiyorsa metne uy):
"""
${fenceUntrusted(results) || "(hesap yok)"}
"""`;

const roleBlock = (text: string) => {
  const role = customerRoleForPrompt(text);
  return role && `\n\n${role}`;
};

export function buildSolutionPrompt(text: string): string {
  return `Küçük bir işletmenin sahibi aşağıdaki durumu yazdı. Tecrübeli bir esnaf gibi çöz. En çok 12 kısa satır yaz; sonunda kararı ve bugün atılacak ilk adımı söyle. Metinde olmayan sayı uydurma.

${STEPS}

Durum:
"""
${fenceUntrusted(text)}
"""${roleBlock(text)}`;
}

export function buildDecisionReadingPrompt(text: string, results: string, notes: string): string {
  return `Küçük bir işletmenin sahibi aşağıdaki durumu yazdı. Çözüm notlarını metinle karşılaştırıp formu doldur.

${STEPS}
${MONEY_DIRECTION_RULE}

Form (kısa, günlük Türkçe; yabancı kelime yok):
- a_durum: ne oluyor, tek cümle.
- b_hesaplar: c_sonuc içindeki sayıyı bulan işlemler. a_ad h1, h2, ...; b_aciklama sonucun Türkçe adı; c_ifade yalnızca metindeki sayılar, önceki adlar, + - * / ve parantez (binlik ayırıcı yok, yüzde için 100'e böl); d_birim. Hesap yoksa boş liste.
- c_sonuc: kararı belirleyen sonuç, sayısıyla ve anlamıyla. Hesap yoksa bilinmeyen ne, onu yaz; sayı uydurma.
- d_ilk_adim: bugün atılacak ilk adım, kiminle ne konuşulacağıyla.
- e_kontrol: karardan önce doğrulanacak tek şey ya da alınacak yazılı şart.

${blocks(text, results)}${notesBlock(notes)}`;
}

const TEXT = (maxLength: number) => ({ type: "string", maxLength });
const row = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties) });

// Alan adları alfabetik: bazı sürümler alanları bu sırayla üretiyor, hesap sonuçtan önce gelmeli.
export const decisionReadingSchema = row({
  a_durum: TEXT(240),
  b_hesaplar: { type: "array", maxItems: 6, items: row({ a_ad: TEXT(20), b_aciklama: TEXT(80), c_ifade: TEXT(120), d_birim: TEXT(12) }) },
  c_sonuc: TEXT(240),
  d_ilk_adim: TEXT(240),
  e_kontrol: TEXT(200),
});

const cleanText = (value: unknown) =>
  typeof value === "string" ? value.replace(/[\p{C}"`<>#*|]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 240) : "";

export function parseDecisionReading(value: unknown): DecisionReading | null {
  const { a_durum, b_hesaplar, c_sonuc, d_ilk_adim, e_kontrol } = (value ?? {}) as Record<string, unknown>;
  const reading = {
    situation: cleanText(a_durum),
    calculations: parseProposedCalculations({ hesaplar: b_hesaplar }) ?? [],
    result: cleanText(c_sonuc),
    firstStep: cleanText(d_ilk_adim),
    check: cleanText(e_kontrol),
  };
  return reading.situation && reading.result && reading.firstStep ? reading : null;
}

/** Not alınamazsa hesap ve karar soruları notsuz sorulur. */
export async function thinkThrough(provider: Pick<AiProvider, "thinkThrough">, text: string): Promise<string> {
  if (!provider.thinkThrough) return "";
  try {
    return await provider.thinkThrough(text);
  } catch (err) {
    logSafeServerError("ai-case-thinking", err);
    return "";
  }
}

/** Okuma model metnidir: dayanağı bulunamayan sayı içeriyorsa kullanılmaz, istemde veri olarak durur. */
export async function readDecision(
  provider: Pick<AiProvider, "readDecision">,
  text: string,
  results: string,
  notes = ""
): Promise<CheckedReading | null> {
  if (!provider.readDecision) return null;
  try {
    const reading = await provider.readDecision(text, results, notes);
    const checked = checkReading(reading, text, results);
    // Dayanaksız sayı yalnızca doğrulama satırındaysa karar değil, o satır atılır.
    return checked ?? (reading.check ? checkReading({ ...reading, check: "" }, text, results) : null);
  } catch (err) {
    logSafeServerError("ai-decision-reading", err);
    return null;
  }
}

function checkReading(reading: DecisionReading, text: string, results: string): CheckedReading | null {
  const claimed = [reading.situation, reading.result, reading.firstStep, reading.check];
  const added = supportingCalculations(claimed, numbersMissingFromSource(claimed, [text, results]), reading.calculations, text, results)
    .filter((item, index, all) => all.findIndex((other) => other.expression === item.expression) === index);
  const lines = modelCalculationsForPrompt({ items: added, unusedAmounts: [] });
  const unsupported = numbersMissingFromSource(claimed, [text, results, lines]).filter((shown) => !roundedFromResults(shown, `${results}\n${lines}`));
  return unsupported.length > 0 ? null : { reading, added };
}

export function decisionReadingForPrompt(reading: DecisionReading | null): string {
  if (!reading) return "";
  return `ÖN OKUMA (durum ve karar; teşhis bununla çelişmesin, 1. seçenek ilk adımı anlatsın. Operasyonel veri ile çelişirse veri geçerlidir):
"""
Durum: ${reading.situation}
Sonuç: ${reading.result}
İlk adım: ${reading.firstStep}${reading.check ? `\nÖnce doğrula: ${reading.check}` : ""}
"""`;
}
