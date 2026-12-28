import { MAX_MISSING_CALCULATIONS, MAX_MODEL_CALCULATIONS, type CalculationReview, type ProposedCalculation } from "@/lib/model-calculations";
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
const list = (maxItems: number) => ({
  type: "array",
  maxItems,
  items: {
    type: "object",
    properties: { ad: TEXT, aciklama: TEXT, ifade: TEXT, birim: TEXT },
    required: ["ad", "aciklama", "ifade", "birim"],
  },
});
export const calculationSchema = {
  type: "object",
  properties: { hesaplar: list(MAX_MODEL_CALCULATIONS) },
  required: ["hesaplar"],
};

/** İkinci soru: kurulan hesaplar karara cevap veriyor mu? */
export function buildCalculationReviewPrompt(text: string, proposed: readonly ProposedCalculation[]): string {
  const done = proposed.map((entry) => `${entry.name} | ${entry.label} | ${entry.expression} | ${entry.unit}`).join("\n") || "(hesap yazılmadı)";
  return `Bir işletme sahibinin yazdığı durum için aşağıdaki hesaplar kuruldu. Bu hesapları denetle. Sonucu sen bulma; yalnızca işlemi yaz, sonucu program hesaplayacak.

yanlis: Adı işlemiyle uyuşmayan hesapların adları (h1 gibi). Emin değilsen yazma. Yanlış sayılanlar:
- Fiyatı, malın kullanılacağı süre yerine başka bir süreye bölmek.
- Ay ile günü ya da iki farklı dönemi karıştırmak.
- Bizde emanet duran parayı alacağımız gibi toplamak.
- Bir kısmın tutarına toplam demek.

eksik: Karar için gereken son sayı hesaplarda yoksa onu bulan işlemler, en çok ${MAX_MISSING_CALCULATIONS} tane. Hepsi varsa boş bırak. Sırayla bak:
- Gereken ile eldeki karşılaştırıldı mı, ne kadar kaldığı ya da eksik olduğu bulundu mu?
- Kazançtan malzeme dahil bütün masraf çıkarıldı mı, elde ne kaldığı bulundu mu?
- Alınacak mal bozulmadan önce ne kadar satılır, ne kadarı elde kalır?
- Pahalı alım aylık kazancı kaç ayda karşılıyor?
- Farklı uzunlukta dönemler aylık ya da günlük ortalamaya çevrildi mi?
- Kaybedilebilecek tutar bulundu mu?

eksik için kurallar:
- ad: kullanılmamış yeni ad (e1, e2, ...). ifade içinde önceki adları kullanabilirsin.
- aciklama: sonucun ne olduğunu söyleyen kısa Türkçe ad.
- ifade: yalnızca metinde yazan sayılar, önceki adlar, + - * / ve parantez. Binlik ayırıcı kullanma, ondalık için nokta kullan. Yüzde için 100'e böl.
- birim: TL, adet, gün, ay, saat, kişi, % gibi.

Durum:
"""
${fenceUntrusted(text)}
"""

Kurulan hesaplar (ad | açıklama | ifade | birim):
"""
${fenceUntrusted(done)}
"""`;
}

export const calculationReviewSchema = {
  type: "object",
  properties: { yanlis: { type: "array", maxItems: MAX_MODEL_CALCULATIONS, items: TEXT }, eksik: list(MAX_MISSING_CALCULATIONS) },
  required: ["yanlis", "eksik"],
};

/** Liste değilse `null`; alanı eksik satır atlanır. */
export function parseProposedCalculations(value: unknown): ProposedCalculation[] | null {
  return parseList((value as { hesaplar?: unknown } | null)?.hesaplar);
}

export function parseCalculationReview(value: unknown): CalculationReview | null {
  const { yanlis, eksik } = (value ?? {}) as { yanlis?: unknown; eksik?: unknown };
  const missing = parseList(eksik);
  if (!Array.isArray(yanlis) || !missing) return null;
  return { wrong: yanlis.filter((name): name is string => typeof name === "string"), missing };
}

function parseList(rows: unknown): ProposedCalculation[] | null {
  if (!Array.isArray(rows)) return null;
  return rows.flatMap((item) => {
    const { ad, aciklama, ifade, birim } = (item ?? {}) as Record<string, unknown>;
    return typeof ad === "string" && typeof aciklama === "string" && typeof ifade === "string"
      ? [{ name: ad, label: aciklama, expression: ifade, unit: typeof birim === "string" ? birim : "" }]
      : [];
  });
}
