import { describe, expect, it } from "vitest";
import { withoutForeignTerms, withTurkishLetters } from "@/lib/plain-turkish";

describe("karttaki yabancı terimler", () => {
  it.each([
    ["Rekabet nedeniyle müşteri kaybı (churn) riski.", "Rekabet nedeniyle müşteri kaybı riski."],
    ["Teklif dönüşüm oranında (conversion rate) düşüş.", "Teklif dönüşüm oranında düşüş."],
    ["Durum 'unknown' olarak yazılmış.", "Durum bilinmiyor olarak yazılmış."],
    ["Potansiyel müşteri kaybı ('churn') riski.", "Potansiyel müşteri kaybı riski."],
    ["Yılda 9.000 TL (Operasyonel Veri) masraf, 2 yıl (Referans Hesaplar).", "Yılda 9.000 TL masraf, 2 yıl."],
    ["Referans hesaplardaki 70 adete in, leasing düşünme.", "Hesaptaki 70 adete in, finansal kiralama düşünme."],
    ["5 sandalye eksik (REFERANS HESAPLAR: Fark: 30 - 25 = 5 adet; yer dar). Haber ver.", "5 sandalye eksik. Haber ver."],
    ["REFERANS HESAPLAR: 30 adet kaldı.", "30 adet kaldı."],
    ["Alım karar motoru tarafından ertelendi (karar bizim).", "Alım ertelendi (karar bizim)."],
    ["Churn artabilir.", "Müşteri kaybı artabilir."],
  ])("%s", (text, expected) => expect(withoutForeignTerms(text)).toBe(expected));

  it("kullanıcının kendi yazdığı terim kalır", () => {
    expect(withoutForeignTerms("Churn yükseldi.", "Bu ay churn arttı")).toBe("Churn yükseldi.");
  });

  it("başka sözcüğün parçasına dokunmaz", () => {
    expect(withoutForeignTerms("Recall'daki ürünler ve Tcoşkun Ltd.")).toBe("Recall'daki ürünler ve Tcoşkun Ltd.");
  });
});

describe("Türkçe harfsiz hesap adı", () => {
  it("bilinen sözcükleri düzeltir", () => {
    expect(withTurkishLetters("Aylik toplam gelir artisi")).toBe("Aylık toplam gelir artışı");
    expect(withTurkishLetters("Yatirim karsilama suresi")).toBe("Yatırım karşılama süresi");
  });
  it("Türkçe harf varsa ya da sözcük bilinmiyorsa dokunmaz", () => {
    expect(withTurkishLetters("Günlük kar kapanma")).toBe("Günlük kar kapanma");
    expect(withTurkishLetters("Toplam su miktari")).toBe("Toplam su miktari");
  });
});
