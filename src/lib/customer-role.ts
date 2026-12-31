/**
 * Metinde mal ya da hizmeti alan başka biriyse satan biziz: "Bir otel çarşaf yıkatıyor" gibi.
 * Yerel model bu cümlelerde rolleri ters çevirip alacaklı olduğumuz kişiye ödeme önerdi; kendisine sorulunca da
 * güvenilir seçemedi (29 Aralık 2026). Türkçede fiil eki kişiyi söylediği için bunu kod görür.
 * Yalnızca açık kalıpta konuşur; emin değilse boş döner.
 */
const BUYS = /(?<!\p{L})(?:al(?:ıyor|dı|ıp|mış)|götür(?:üyor|dü|üp)|kirala(?:dı|yıp|mış)|kiralıyor|(?:yaptır|bastır|diktir|taktır|boyat|yenilet|yıkat|onart)\p{L}{0,2}(?:ıyor|iyor|uyor|dı|di|du|tı|ti|ıp|ip|up))(?!\p{L})/u;
const OTHER_BUYER = /^(?:bir|bazı|yan(?:daki)?|komşu|üst kattaki|alt kattaki|mahalledeki|karşıdaki)\s+(?!kez|kere|gün|hafta|ay|yıl|ay(?:da|lık)|günde|haftada|yılda|de|da|tane|adet|kilo|usta|işçi|çalışan|eleman|garson)\p{L}+/u;
/** Biz de alan olabiliriz, ya da "almak" satın almak değildir. */
const UNSURE = /(?<!\p{L})(?:biz\p{L}*|geri|teklif|izin|rapor|karar|ödünç|randevu|kredi|haber|(?:para|ücret|komisyon|maaş|avans|prim|pay|yevmiye|bahşiş|kapora|peşinat|depozito|ceza|tl|lira)\p{L}*\s+al\p{L}*|iade|çalış\p{L}*|\p{L}+(?:d[ıiuü]k|t[ıiuü]k|yoruz|ece[ğk]iz|aca[ğk]ız|m[ıiuü]şız))(?!\p{L})/u;

/** "Bir otelin halılarını yıkadık … 4.000 TL yatırdı": işi yapan biziz, ödeyen müşteri. */
const WE_WORKED = /(?<!\p{L})(?:tamir ettik|teslim ettik|monte ettik|onardık|yıkadık|diktik|bastık|boyadık|taktık|kurduk|temizledik|ördük|ürettik|taşıdık|hazırladık)(?!\p{L})/u;
const THEY_PAID = /(?:tl|₺|lira)\p{L}*(?:['’]\p{L}+)?\s+(?:\p{L}+\s+){0,2}(?:verdi(?:ler)?|yatırdı(?:lar)?|ödedi(?:ler)?|gönderdi(?:ler)?)(?!\p{L})/u;
/** Ödeyen müşteri olmayabilir ya da işi kendimiz için yapmışızdır. */
const OTHER_PAYER = /(?<!\p{L})(?:orta[kğ]|banka|sigorta|belediye|devlet|kardeş|baba|anne|oğl|eşim|kira|usta|taşeron|kredi|teklif|ceza|kendi)\p{L}*/u;

export function customerRoleForPrompt(text: string): string {
  const buyer = text.toLocaleLowerCase("tr").split(/[.!?]+(?:\s+|$)|\n+/u).some((sentence) => {
    const verb = BUYS.exec(sentence);
    return verb !== null && OTHER_BUYER.test(sentence) && !UNSURE.test(sentence);
  });
  const lowered = text.toLocaleLowerCase("tr").replace(/['’]/gu, "'");
  const worked = WE_WORKED.test(lowered) && THEY_PAID.test(lowered) && !OTHER_PAYER.test(lowered);
  return buyer || worked
    ? "ROLLER (metindeki fiilin kişisinden): Malı ya da hizmeti alan taraf bizim müşterimizdir, satan biziz. Geciken ve ödenecek para bizim ALACAĞIMIZDIR; onu biz ödemeyiz. Yatırdıkları para bu alacaktan düşer."
    : "";
}
