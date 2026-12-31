import { describe, expect, it } from "vitest";
import { customerRoleForPrompt } from "@/lib/customer-role";

describe("alan taraf başkasıysa satan biziz", () => {
  it.each([
    "Bir çay bahçesi her ay 3.500 TL'lik bardak alıp parasını sonra veriyor.",
    "Bir veteriner tabela yaptırdı, 5.100 TL bekliyor.",
    "Komşu büfe geçen salı 12 kasa su götürdü. Parası gelmedi.",
    "Bir spor salonunun minderlerini diktik, 14.200 TL'nin 6.000 TL'sini verdi.",
    "Kreşe 80 örtü yıkadık. Kreş üçü yırtık deyip 5.100 TL yatırdı.",
    "BİR DÜKKÂN İKİ VİTRİN KİRALADI, 7.250 TL kaldı.",
  ])("müşteri: %s", (text) => {
    expect(customerRoleForPrompt(text)).toContain("bizim ALACAĞIMIZDIR");
  });
  it.each([
    "Dükkânı boyadık, ortağım 10.000 TL verdi.",
    "Depoya raf taktık, 7.000 TL tuttu.",
    "Bir toptancıdan her hafta 4.500 TL'lik süt alıyoruz.",
    "Bir firma bize 9.000 TL'lik teklif verdi, işi alıp yapacak.",
    "Bir tedarikçi bozuk malı geri aldı.",
    "Bir garson haftada iki gün izin alıyor.",
    "Bir çalışan ayda 30.000 TL maaş alıyor.",
    "Bir taşeron bizden 15.000 TL avans aldı.",
    "Bir danışman aylık 15.000 TL alıyor.",
    "Bir avukat dosya başına ücret alıyor.",
    "Bir banka taksit başına yüzde 6 komisyon alıyor.",
    "Bir kurye paket başına 90 TL alıyor.",
    "Bir usta günde 40 metre duvar örüyor.",
    "Bir kutu bardak aldık, 3 tanesi kırık.",
    "Satışlar düştü, kasada 20.000 TL var.",
    "",
  ])("emin değilse susar: %s", (text) => {
    expect(customerRoleForPrompt(text)).toBe("");
  });
});
