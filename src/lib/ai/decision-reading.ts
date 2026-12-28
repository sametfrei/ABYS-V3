import type { AiProvider } from "@/lib/ai/provider";
import { numbersMissingFromSource } from "@/lib/ai/number-claims";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { MONEY_DIRECTION_RULE } from "./safety-prompt";
import { fenceUntrusted } from "./untrusted";

/**
 * Öneriden önce tek kısa soru: durum ne, karar hangi yönde?
 *
 * Neden: kör okumalarda hata çoğu kez teşhiste başlıyordu. Model elde kalan malı "bitecek" sanıyor,
 * yeten makineye yenisini aldırıyordu; seçenek istemine eklenen uzun kurallar bunu düzeltmedi.
 */
export const DECISION_DIRECTIONS = [
  "yap", "yapma", "sartla_yap", "kucuk_yap", "hemen_duzelt", "ertele", "once_bilgi_al", "karsi_tarafla_gorus",
] as const;

/**
 * Parayı kim ödeyecek? Alıcı açıkça "bizden" demeyince model onu satıcı sanıp bize ödeme yaptırıyordu.
 * Doğrudan "onlar bize / biz onlara" seçtirmek 34 cümlenin 10'unda ters sonuç verdi (29 Aralık 2026):
 * bu yüzden önce roller cümleyle yazılır, sonra yalnızca ödeyen seçilir.
 */
export const PAYERS = ["biz", "karsi_taraf", "ikisi", "yok"] as const;
export type Payer = (typeof PAYERS)[number];

const PAYER_TEXT: Record<Payer, string> = {
  biz: "Parayı biz ödeyeceğiz; borçlu biziz.",
  karsi_taraf: "Parayı karşı taraf bize ödeyecek; alacaklı biziz. Bu para için bizim ödeme yapmamızı önerme.",
  ikisi: "İki tarafın da birbirinden alacağı var; kimin ne ödeyeceğini ayrı yaz.",
  yok: "",
};

export interface DecisionReading {
  roles: string;
  payer: Payer;
  situation: string;
  otherParty: string;
  direction: (typeof DECISION_DIRECTIONS)[number];
  firstStep: string;
}

const DIRECTION_TEXT: Record<DecisionReading["direction"], string> = {
  yap: "yap",
  yapma: "yapma",
  sartla_yap: "şu şartla yap",
  kucuk_yap: "daha küçük ya da sınırlı yap",
  hemen_duzelt: "sorunu hemen düzelt",
  ertele: "ertele",
  once_bilgi_al: "önce eksik bilgiyi öğren",
  karsi_tarafla_gorus: "önce karşı tarafla görüş",
};

export function buildDecisionReadingPrompt(text: string, results: string): string {
  return `Bir işletme sahibi aşağıdaki durumu yazdı. Öneri yazma; yalnızca durumu doğru oku ve kararın yönünü söyle.

- a0_roller: Metni işletme sahibi yazdı; "biz" odur. Kim kime mal, hizmet, yer ya da emanet para verdi, karşılığını kim ödeyecek? "Biz ..." ya da karşı tarafın adıyla başlayan tek kısa cümle. Metin "bizden" demese de başka biri mal alıyor, iş yaptırıyor, kiralıyor ya da yiyip içiyorsa o bizim müşterimizdir. Kendi işini bize yapan, bize mal getiren ya da bizden para isteyen ise satıcıdır.
  Örnek: "Bir otel çarşaf yıkatıyor, hesabı ay sonunda kapatıyor." -> "Biz otelin çarşaflarını yıkıyoruz, parasını otel bize ödeyecek."
  Örnek: "Camcı vitrini taktı, hesabı soruyor." -> "Camcı bize cam taktı, parasını biz camcıya ödeyeceğiz."
  Örnek: "Vazgeçen müşterinin ön ödemesi kasada." -> "Müşterinin parası bizde duruyor, biz ona geri ödeyeceğiz."
- a1_odeyen: a0_roller'e göre parayı kim ödeyecek? ${PAYERS.join(" | ")}. İki taraf da birbirine borçluysa ikisi; ödenecek para yoksa yok.
- a_durum: Ne oluyor, sahibinin önündeki karar ne? Tek kısa cümle. Neyin elde kalacağını ya da biteceğini, neyin yettiğini ya da yetmediğini, kimin kime borçlu olduğunu hesap sonuçlarına bakarak yaz.
- b_karsi_taraf: Kiminle ne konuşulmalı? Para, mal veya imza el değiştirmeden önce alınacak şart ya da izin; söz tutulamayacaksa verilecek haber; geri istenecek mal ya da para. Karşı taraf yoksa "yok" yaz.
- c_karar: ${DECISION_DIRECTIONS.join(" | ")}
- d_ilk_adim: Bugün atılacak ilk adım, tek cümle. Kararı belirleyen sayıyı içinde yaz.

Kararın yönü:
- Hesap zarar, sıfır kazanç ya da cezadan küçük tasarruf gösteriyorsa: yapma.
- Bozulan, kaçan ya da her gün zarar yazan bir şey varsa: hemen_duzelt. Miktar fazlaysa: kucuk_yap.
- ertele yalnızca beklenen belli bir gün ya da para varsa seçilir; neyin beklendiğini d_ilk_adim içinde yaz.
- Eldeki, gerekene eşitse ya da ondan büyükse yetiyor demektir: yenisini aldırma, isteği reddet. Eksi çıkan fark tek başına açık demek değildir; işlemdeki iki sayıya bak.
- Mevsimi ya da ömrü dolacak mal elde kaldıysa ilk adım onu hızla satmaktır; yeniden sipariş vermemek tek başına adım değildir.
- ${MONEY_DIRECTION_RULE}
- Yanlışlıkla gönderilen para gönderenindir: bize geldiyse biz iade ederiz, biz gönderdiysek geri isteriz.
- Sahibi bir şeyi yapıp yapmamayı soruyor ve hesap iyi sonuç veriyorsa sorun uydurma: yap.
- "İyi mi?" diye soruyor ama karşılaştıracak önceki dönem yoksa: once_bilgi_al. Müşterinin gelmemesi ya da azalması iyi sonuç değildir.
- Taksitli ödemede bu ay yalnızca bu ayın taksiti çıkar; toplamı bugün ödenmiş sayma.
- Yetişmeyecekse saati son andan geriye say; daha erken başlat. En geç başlama saati açılıştan önceyse o gün yetişmez: önceki günden hazırla ya da karşı tarafa yeni saati bildir.
- Kesinti, suçlama ve işten çıkarma öncesinde nedenini öğrenmek gerekir: once_bilgi_al.
- Hesabın sonucu doğrudur ama adı yanlış konmuş olabilir. Ad metinle çelişiyorsa metne uy: "duruyor, kaldı, ödenmedi" gibi sözler esastır.
- Metinde ve hesaplarda olmayan sayı yazma.

Durum:
"""
${fenceUntrusted(text)}
"""

Programın hesapladığı sonuçlar:
"""
${fenceUntrusted(results) || "(hesap yok)"}
"""`;
}

// Alan adları alfabetik: bazı sürümler alanları bu sırayla üretiyor, okuma karardan önce gelmeli.
export const decisionReadingSchema = {
  type: "object",
  properties: {
    a0_roller: { type: "string", maxLength: 180 },
    a1_odeyen: { type: "string", enum: [...PAYERS] },
    a_durum: { type: "string", maxLength: 240 },
    b_karsi_taraf: { type: "string", maxLength: 200 },
    c_karar: { type: "string", enum: [...DECISION_DIRECTIONS] },
    d_ilk_adim: { type: "string", maxLength: 240 },
  },
  required: ["a0_roller", "a1_odeyen", "a_durum", "b_karsi_taraf", "c_karar", "d_ilk_adim"],
};

const cleanText = (value: string) => value.replace(/[\p{C}"`<>#*|]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 240);

/** Model yön kodunu cümleye de yazabiliyor ("once_bilgi_al"); karta Türkçesi gider. */
const plain = (value: string) =>
  cleanText(DECISION_DIRECTIONS.filter((code) => code.includes("_")).reduce((text, code) => text.replaceAll(code, DIRECTION_TEXT[code]), value));

export function parseDecisionReading(value: unknown): DecisionReading | null {
  const { a0_roller, a1_odeyen, a_durum, b_karsi_taraf, c_karar, d_ilk_adim } = (value ?? {}) as Record<string, unknown>;
  if (typeof a_durum !== "string" || typeof b_karsi_taraf !== "string" || typeof d_ilk_adim !== "string") return null;
  const direction = DECISION_DIRECTIONS.find((item) => item === c_karar);
  const reading = { roles: typeof a0_roller === "string" ? plain(a0_roller) : "", situation: plain(a_durum), otherParty: plain(b_karsi_taraf), firstStep: plain(d_ilk_adim) };
  if (!direction || !reading.situation || !reading.firstStep) return null;
  return { ...reading, direction, payer: PAYERS.find((item) => item === a1_odeyen) ?? "yok" };
}

/** Okuma model metnidir, istemde veri olarak durur. Uydurma sayı içeriyorsa yalnızca ödeyen (sabit seçenek) kalır. */
export async function readDecision(
  provider: Pick<AiProvider, "readDecision">,
  text: string,
  results: string
): Promise<DecisionReading | Pick<DecisionReading, "payer"> | null> {
  if (!provider.readDecision) return null;
  try {
    const reading = await provider.readDecision(text, results);
    const claimed = [reading.roles, reading.situation, reading.otherParty, reading.firstStep];
    return numbersMissingFromSource(claimed, [text, results]).length > 0 ? { payer: reading.payer } : reading;
  } catch (err) {
    logSafeServerError("ai-decision-reading", err);
    return null;
  }
}

export function decisionReadingForPrompt(reading: DecisionReading | Pick<DecisionReading, "payer"> | null): string {
  if (!reading) return "";
  const lines = [PAYER_TEXT[reading.payer] && `Para yönü: ${PAYER_TEXT[reading.payer]}`];
  if ("situation" in reading) {
    if (reading.payer !== "yok") lines.push(reading.roles && `Roller: ${reading.roles}`);
    lines.push(`Durum: ${reading.situation}`, `Karar: ${DIRECTION_TEXT[reading.direction]}`, `İlk adım: ${reading.firstStep}`);
    if (!/^yok\.?$/iu.test(reading.otherParty)) lines.push(reading.otherParty && `Karşı taraf: ${reading.otherParty}`);
  }
  const body = lines.filter(Boolean).join("\n");
  return body && `ÖN OKUMA (durum ve kararın yönü; teşhis bununla çelişmesin, 1. seçenek bu yönde olsun. Operasyonel veri ya da REFERANS HESAPLAR ile çelişirse onlar geçerlidir):
"""
${body}
"""`;
}
