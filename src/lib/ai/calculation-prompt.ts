import { MAX_MODEL_CALCULATIONS, type ProposedCalculation } from "@/lib/model-calculations";
import { fenceUntrusted } from "./untrusted";

/**
 * Model yalnızca hangi işlemin gerektiğini yazar; sonucu kod bulur (`model-calculations.ts`).
 * Metin 28 Aralık 2026 kör ölçümünde dondurulan istemdir; değiştirilirse yeniden ölçülür.
 */
export function buildCalculationPrompt(text: string): string {
  return `Bir işletme sahibi aşağıdaki durumu yazdı. Doğru karar için hangi hesaplar gerekiyorsa onları listele. Sonucu sen bulma; yalnızca işlemi yaz, sonucu program hesaplayacak.

Kurallar:
- ad: kısa değişken adı (h1, h2, ...). Sonraki işlemde önceki adı kullanabilirsin.
- aciklama: sonucun ne olduğunu söyleyen kısa Türkçe ad. Sonucu ya da yorumu yazma.
- ifade: yalnızca sayılar, önceki adlar, + - * / ve parantez. Binlik ayırıcı kullanma, ondalık için nokta kullan. Yüzde için 100'e böl.
- birim: TL, adet, gün, ay, % gibi.
- Yalnızca metinde yazan sayıları kullan. Metinde olmayan bir değer gerekiyorsa o hesabı yazma.
- Paranın yönüne dikkat et: bize gelecek para eklenir, bizim ödeyeceğimiz para çıkarılır. Karardan önce gelecek parayı da kat.
- Elimizde zaten duran para (alınmış depozito, kapora, avans) yeni gelir değildir; ilgili borçtan ya da alacaktan düşülür.
- Her ay tekrarlanan tutarı tek seferlik tutarla doğrudan toplama. Önce aylık farkı bul; tek seferlik tutarı aylık farka bölerek kaç ayda karşılandığını yaz.
- Aylık taksit ya da gider, aylık elde kalan parayla karşılaştırılır; aylık farkı yaz.
- Farklı uzunlukta dönemler karşılaştırılacaksa her dönemin günlük ortalamasını yaz.
- Seçenekler karşılaştırılacaksa her birini aynı koşulda hesapla ve aradaki farkı yaz.
- Sonuç eksi çıkabilecekse aciklama iki durumu da söylesin, örneğin "kâr (eksiyse zarar)" ya da "kalan para (eksiyse açık)".
- Hesaplanacak bir şey yoksa boş liste ver.

Durum:
"""
${fenceUntrusted(text)}
"""`;
}

const TEXT = { type: "string" };
export const calculationSchema = {
  type: "object",
  properties: {
    hesaplar: {
      type: "array",
      maxItems: MAX_MODEL_CALCULATIONS,
      items: {
        type: "object",
        properties: { ad: TEXT, aciklama: TEXT, ifade: TEXT, birim: TEXT },
        required: ["ad", "aciklama", "ifade", "birim"],
      },
    },
  },
  required: ["hesaplar"],
};

/** Liste değilse `null`; alanı eksik satır atlanır. */
export function parseProposedCalculations(value: unknown): ProposedCalculation[] | null {
  const list = (value as { hesaplar?: unknown } | null)?.hesaplar;
  if (!Array.isArray(list)) return null;
  return list.flatMap((item) => {
    const { ad, aciklama, ifade, birim } = (item ?? {}) as Record<string, unknown>;
    return typeof ad === "string" && typeof aciklama === "string" && typeof ifade === "string"
      ? [{ name: ad, label: aciklama, expression: ifade, unit: typeof birim === "string" ? birim : "" }]
      : [];
  });
}
