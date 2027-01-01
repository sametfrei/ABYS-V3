import type { ModelCalculations } from "@/lib/model-calculations";

/**
 * "Bir araç daha tutarsak günde 4 sefer fazla yaparız": iş henüz başlamamış. Hesap zarar gösterdiğinde yerel model
 * yine de işi büyütmeyi önerdi ve sürüyormuş gibi anlattı; genel kural yetmedi (1 Ocak 2027). Fiil kipini kod görür.
 * Yalnızca açık kalıpta ve tek bir net zararda konuşur; emin değilse boş döner.
 */
const PLANNED = /(?<!\p{L})(?:\p{L}+(?:[ıiuüae]rsak|[ıiuüae]rsek)|(?:daha|fazla(?:dan)?)\s+(?:\p{L}+\s+)?\p{L}+[ıiuüae]r[ıiuü]z|(?:açmayı|almayı|tutmayı|kurmayı|kiralamayı|başlamayı)\s+(?:düşünüyoruz|planlıyoruz|istiyoruz))(?!\p{L})/u;
/** Ödeme sırası, borç ya da kiradan satın almaya geçiş: eksi sonuç "işe başlama" demek değildir. */
const CASH_OR_SWAP = /(?<!\p{L})(?:kasada|hesapta|bankada|borcumuz|çek(?:i|imiz)?(?!\p{L})|vade|taksit|indirim|satın al)/u;
const NET = /(?<!\p{L})(?:net|zarar)(?!\p{L}).*|kâr\s*(?:\/|veya|ya da)\s*zarar/u;
const RESULT = /kâr|kazanç|sonuç|zarar|gelir/u;

export function unstartedLossForPrompt(text: string, calculations: ModelCalculations): string {
  const lowered = text.toLocaleLowerCase("tr");
  if (!PLANNED.test(lowered) || CASH_OR_SWAP.test(lowered)) return "";
  const nets = calculations.items.filter((item) => {
    const label = item.label.toLocaleLowerCase("tr");
    return item.unit.toLocaleLowerCase("tr").startsWith("tl") && NET.test(label) && RESULT.test(label);
  });
  if (nets.length === 0 || nets.some((item) => item.result >= 0)) return "";
  return "KARAR (metindeki fiilden ve hesaptan): Bu iş henüz BAŞLAMADI ve bu hâliyle zarar ediyor. 1. seçenek bu hâliyle başlamamak olsun. Daha çok iş bularak zararı kapatmak en fazla 2. seçenek olabilir, o da iş kesinleştikten sonra başlamak şartıyla. Sürüyormuş gibi anlatma.";
}
