import { MAX_MISSING_CALCULATIONS, MAX_MODEL_CALCULATIONS, type ProposedCalculation } from "@/lib/model-calculations";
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

/** İkinci soru: karar için eksik kalan son sayı var mı? Var olan hesabı silemez, değiştiremez. */
export function buildMissingCalculationPrompt(text: string, done: string): string {
  return `Bir işletme sahibinin yazdığı durum için aşağıdaki hesaplar yapıldı. Kararı belirleyen son sayı bunların arasında yoksa onu bulan işlemi yaz. Varsa boş liste ver. Sonucu sen bulma; yalnızca işlemi yaz, sonucu program hesaplayacak.

Yalnızca duruma uyan soruya bak:
- Eldeki gerekene yetiyor mu? Önce toplam gerekeni, sonra toplam eldekini bul; fark her zaman (eldeki - gereken) olsun. Süre ve makine için de böyle yap.
- Kazanç: malzeme, ek ücret ve komisyon çıkınca elde ne kalıyor?
- Bozulacak ya da mevsimi geçecek mal: süre bitene kadar satılan düşülünce ne kadarı elde kalıyor?
- Pahalı alım: aylık kazanç onu kaç ayda karşılıyor?
- Farklı uzunlukta dönemler: her birinin aylık ya da günlük ortalaması ne?
- Saat: söz verilen ya da kapanış saatinden bütün süreleri çıkar; en geç kaçta başlanmalı? Şu an planlanan başlama saatini bu işleme katma.
- Elimizdeki depozito ya da kapora: karşı tarafın bütün borçlarını topla, depozitodan çıkar; ne iade edilir?
- Bugünkü ödeme: kasadaki para ile bugün gelecek para toplamından bugünkü ve yarınki ödemeleri çıkar.
- Yılın bir bölümünde kullanılan şey: yıllık masrafı kullanılan güne böl, kiralama günlüğüyle karşılaştır.

Kurallar:
- En çok ${MAX_MISSING_CALCULATIONS} işlem. Emin değilsen yazma. Var olan sonucu başka adla yeniden yazma.
- ad: kullanılmamış yeni ad (e1, e2, ...). ifade içinde yapılmış hesapların adlarını kullanabilirsin.
- aciklama: sonucun ne olduğunu söyleyen kısa Türkçe ad. Alınandan duranı çıkarmak satılanı verir, kalanı değil.
- ifade: yalnızca metinde yazan sayılar, önceki adlar, + - * / ve parantez. Binlik ayırıcı kullanma, ondalık için nokta kullan. Yüzde için 100'e böl.
- birim: TL, adet, gün, ay, saat, kişi, % gibi.
- Karardan önce gelecek parayı atlama. Taksitin tamamını bugün ödenmiş sayma. Yıllık tutarı yeniden yıla çevirme.

Durum:
"""
${fenceUntrusted(text)}
"""

Yapılan hesaplar (ad | açıklama | işlem = sonuç):
"""
${fenceUntrusted(done) || "(yok)"}
"""`;
}

export const missingCalculationSchema = {
  type: "object",
  properties: { hesaplar: list(MAX_MISSING_CALCULATIONS) },
  required: ["hesaplar"],
};

/** Liste değilse `null`; alanı eksik satır atlanır. */
export function parseProposedCalculations(value: unknown): ProposedCalculation[] | null {
  const rows = (value as { hesaplar?: unknown } | null)?.hesaplar;
  if (!Array.isArray(rows)) return null;
  return rows.flatMap((item) => {
    const { ad, aciklama, ifade, birim } = (item ?? {}) as Record<string, unknown>;
    return typeof ad === "string" && typeof aciklama === "string" && typeof ifade === "string"
      ? [{ name: ad, label: aciklama, expression: ifade, unit: typeof birim === "string" ? birim : "" }]
      : [];
  });
}
