/**
 * Yerel modelin Türkçe karta karıştırdığı yabancı terimleri ve Türkçe harfsiz yazdığı hesap adlarını düzeltir.
 * İstemde "yabancı kelime yok" demek yetmedi (Aralık 2026 kör sınavları). Yalnızca bilinen sözcüklere dokunur;
 * kullanıcının kendi metninde geçen terim olduğu gibi kalır.
 */
const FOREIGN: Record<string, string> = {
  churn: "müşteri kaybı", unknown: "bilinmiyor", verified: "doğrulanmış", estimated: "tahmini",
  leasing: "finansal kiralama", tco: "toplam maliyet", outsourcing: "dışarıya yaptırma", input: "giriş", chargeback: "ters ibraz", recall: "geri çağırma",
  "conversion rate": "dönüşüm oranı", "cash flow": "nakit akışı", "root cause": "kök neden",
  "break-even": "başa baş", "trade-off": "ödünleşim", feedback: "geri bildirim", deadline: "son tarih",
};
const TERMS = Object.keys(FOREIGN).sort((a, b) => b.length - a.length).join("|");
const IN_BRACKETS = new RegExp(`\\s*\\((?:${TERMS})\\)`, "giu");
const ALONE = new RegExp(`(?<!\\p{L})['"“]?(${TERMS})['"”]?(?![\\p{L}'’])`, "giu");

/** İstemdeki bölüm adları kaynak gösterir gibi karta yazılıyordu: "9.000 TL (Operasyonel Veri)". */
const INTERNAL = /\s*\((?:operasyonel veri|referans hesap(?:lar)?|sektör bilgi paketi|ön okuma|teşhis)\)/giu;

/** "(REFERANS HESAPLAR: Fark: 30 - 20 = 10)": istemden kopyalanan satır, parantezin tamamıyla atılır. */
const INTERNAL_COPY = /\s*\((?:operasyonel veri|referans hesap(?:lar)?|sektör bilgi paketi|ön okuma|karar)\s*:[^()]*\)/giu;
const INTERNAL_HEADING = /(?<!\p{L})(?:REFERANS HESAPLAR|ÖN OKUMA|SEKTÖR BİLGİ PAKETİ|KARAR \(metinden ve hesaptan\))\s*:\s*/gu;
const INTERNAL_ACTOR = /(?<!\p{L})karar motoru tarafından\s+/giu;

/** "referans hesaplardaki 40 adet" → "hesaptaki 40 adet" */
const INTERNAL_IN_SENTENCE = /(?<!\p{L})(r)eferans hesaplar(daki|dan|a göre)(?!\p{L})/giu;
const IN_SENTENCE: Record<string, string> = { daki: "hesaptaki", dan: "hesaptan", "a göre": "hesaba göre" };

/** `source`: kullanıcının metni. */
export function withoutForeignTerms(text: string, source = ""): string {
  const own = source.toLowerCase();
  const keep = (term: string) => own.includes(term.toLowerCase());
  return text
    .replace(INTERNAL, "")
    .replace(INTERNAL_COPY, "")
    .replace(INTERNAL_HEADING, "")
    .replace(INTERNAL_ACTOR, "")
    .replace(INTERNAL_IN_SENTENCE, (_, first: string, ending: string) => {
      const plain = IN_SENTENCE[ending.toLowerCase()];
      return first === "R" ? plain.charAt(0).toUpperCase() + plain.slice(1) : plain;
    })
    .replace(IN_BRACKETS, (match) => (keep(match.trim().slice(1, -1)) ? match : ""))
    .replace(ALONE, (match, term: string) => {
      if (keep(term)) return match;
      const turkish = FOREIGN[term.toLowerCase()];
      return /^\p{Lu}\p{Ll}/u.test(term) ? turkish.charAt(0).toLocaleUpperCase("tr-TR") + turkish.slice(1) : turkish;
    })
    // "müşteri kaybı ('churn')" çevrilince aynı söz iki kez kalıyordu.
    .replace(/(?<!\p{L})(\p{L}+(?: \p{L}+){0,3}) \(\1\)/giu, "$1");
}

const ASCII: Record<string, string> = Object.fromEntries(
  ("açık açığı aylık yıllık günlük haftalık farkı artış artışı satış satışı alış alışı kâr kârı zararı kaybı kazancı tutarı fiyatı kirası " +
    "geliri gideri maliyeti yatırım yatırımın süre süresi süresinin kişi kişilik başı başına sayısı işi işin iş gün günü ödeme ödemesi ödenecek ödenen " +
    "gerçek geçen bugünkü sipariş siparişi müşteri müşterinin çalışan çalışma işçi işçilik ürün ürünün yetişmeyen için borç borcu alacağı " +
    "düşen düşünce çıkınca karşılama karşılaştırma kapasitesi fazlası eksiği kalanı toplamı oranı indirimi değeri ücreti masrafı")
    .split(" ")
    .map((word) => [toAscii(word), word])
    .filter(([ascii, word]) => ascii !== word)
);

function toAscii(word: string): string {
  return word.replace(/[ıçğöşüâ]/g, (letter) => ({ ı: "i", ç: "c", ğ: "g", ö: "o", ş: "s", ü: "u", â: "a" })[letter] ?? letter);
}

/** "Aylik toplam gelir artisi" → "Aylık toplam gelir artışı". Adda Türkçe harf varsa yazım bilinçlidir, dokunulmaz. */
export function withTurkishLetters(label: string): string {
  if (/[ıçğöşüâİÇĞÖŞÜÂ]/u.test(label)) return label;
  return label.replace(/\p{L}+/gu, (word) => {
    const turkish = ASCII[word.toLowerCase()];
    if (!turkish) return word;
    return /^\p{Lu}/u.test(word) ? turkish.charAt(0).toLocaleUpperCase("tr-TR") + turkish.slice(1) : turkish;
  });
}
