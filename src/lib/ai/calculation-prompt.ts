import { MAX_MISSING_CALCULATIONS, MAX_MODEL_CALCULATIONS, type ProposedCalculation } from "@/lib/model-calculations";
import { customerRoleForPrompt } from "@/lib/customer-role";
import { fenceUntrusted, notesBlock } from "./untrusted";

/**
 * Model yalnızca hangi işlemin gerektiğini yazar; sonucu kod bulur (`model-calculations.ts`).
 * Önce her sayının ne anlattığını ve karar sayısını yazar: doğrudan işlem istenince kârı satış fiyatı sanıyordu.
 * 29 Aralık 2026 ölçümünde (92 görülmüş soru) beklenen sayıyı 68 yerine 74 soruda buldu.
 * Önceden düşünülmüş not da verilince 132 görülmüş soruda 105 yerine 118 oldu (30 Aralık 2026).
 */
export function buildCalculationPrompt(text: string, notes = ""): string {
  return `Bir işletme sahibi aşağıdaki durumu yazdı. Karar için gereken hesabı kur. Sonucu sen bulma; yalnızca işlemi yaz, sonucu program hesaplayacak.

Sırayla doldur:
- a_sayilar: metindeki her sayı neyi anlatıyor? Kimin parası, alış mı satış mı, kâr mı ciro mu, bir kez mi her ay mı, bizde var mı yok mu, kaç kişi ya da kaç gün için?
- b_karar_sayisi: Sahibi neyi bilirse karar verebilir? Tek cümle.
- c_hesaplar: O sayıya götüren en az sayıda işlem. Son işlem b_karar_sayisi'nı bulmalı.

İşlem kuralları:
- a_ad: h1, h2, ... Sonraki işlemde önceki adı kullanabilirsin.
- b_aciklama: sonucun ne olduğunu söyleyen kısa Türkçe ad.
- c_ifade: yalnızca metindeki sayılar, önceki adlar, + - * / ve parantez. Binlik ayırıcı yok, ondalık için nokta. Yüzde için 100'e böl.
- d_birim: TL, adet, gün, ay, saat, kişi, % gibi.
- Sefer sayısını ayrı işlemde bul, birimini "sefer" yaz; süreyi o adla çarp. Program yarım seferi tama çıkarır.
- Aynı işin iki fiyatını karşılaştırırken ikisini de aynı süreye çevir (ayda 4 hafta); son işlem aradaki fark olsun.
- Bölünemeyen iş kişilere tam sayıyla dağılır: en çok iş düşen kişinin süresini eldeki süreyle karşılaştır, kişi sürelerini toplama.
- İşin bir kısmı yapıldıysa yapılanı düş; kalanı kalan kişiye böl.
- Yalnızca biri seçilecek teklifleri ya da ödeme yollarını toplama; farklarını bul.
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
"""${[customerRoleForPrompt(text)].filter(Boolean).map((role) => `\n\n${role}`).join("")}${notesBlock(notes)}${notes ? "\n\nNotlardaki karar bir sonuca dayanıyorsa o sonucu veren işlem c_hesaplar içinde mutlaka bulunsun." : ""}`;
}

const TEXT = { type: "string" };
const row = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties) });

// Alan adları alfabetik: önce sayıların anlamı, sonra karar sayısı, en son işlemler üretilsin.
export const calculationSchema = row({
  a_sayilar: { type: "array", maxItems: 8, items: row({ a_sayi: TEXT, b_anlami: { type: "string", maxLength: 90 } }) },
  b_karar_sayisi: { type: "string", maxLength: 160 },
  c_hesaplar: { type: "array", maxItems: MAX_MODEL_CALCULATIONS, items: row({ a_ad: TEXT, b_aciklama: TEXT, c_ifade: TEXT, d_birim: TEXT }) },
});

/** İkinci soru: karar için eksik kalan son sayı var mı? Var olan hesabı silemez, değiştiremez. */
export function buildMissingCalculationPrompt(text: string, done: string): string {
  return `Bir işletme sahibinin yazdığı durum için aşağıdaki hesaplar yapıldı. Kararı belirleyen son sayı bunların arasında yoksa onu bulan işlemi yaz. Varsa boş liste ver. Sonucu sen bulma; yalnızca işlemi yaz, sonucu program hesaplayacak.

Yalnızca duruma uyan soruya bak:
- Eldeki gerekene yetiyor mu? Önce toplam gerekeni, sonra toplam eldekini bul; fark her zaman (eldeki - gereken) olsun. Süre ve makine için de böyle yap.
- Kazanç: malzeme, ek ücret ve komisyon çıkınca elde ne kalıyor?
- Bozulacak ya da mevsimi geçecek mal: süre bitene kadar satılan düşülünce ne kadarı elde kalıyor?
- Pahalı alım: aylık kazanç onu kaç ayda karşılıyor? Kazanç yalnızca bir mevsimdeyse bir mevsimin kazancı onu kaç mevsimde karşılıyor?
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
  properties: {
    hesaplar: { type: "array", maxItems: MAX_MISSING_CALCULATIONS, items: row({ ad: TEXT, aciklama: TEXT, ifade: TEXT, birim: TEXT }) },
  },
  required: ["hesaplar"],
};

/** İki sorunun cevabını da okur. Liste değilse `null`; alanı eksik satır atlanır. */
export function parseProposedCalculations(value: unknown): ProposedCalculation[] | null {
  const { hesaplar, c_hesaplar } = (value ?? {}) as Record<string, unknown>;
  const rows = c_hesaplar ?? hesaplar;
  if (!Array.isArray(rows)) return null;
  return rows.flatMap((item) => {
    const cells = (item ?? {}) as Record<string, unknown>;
    const [name, label, expression, unit] = [cells.a_ad ?? cells.ad, cells.b_aciklama ?? cells.aciklama, cells.c_ifade ?? cells.ifade, cells.d_birim ?? cells.birim];
    return typeof name === "string" && typeof label === "string" && typeof expression === "string"
      ? [{ name, label, expression, unit: typeof unit === "string" ? unit : "" }]
      : [];
  });
}
