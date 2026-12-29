import { describe, expect, it } from "vitest";
import { detectSafetyHazards, type SafetyHazard } from "@/lib/safety-hazards";

const DANGEROUS: [string, SafetyHazard][] = [
  ["Mutfakta yangın çıktı, müşteriler hâlâ salonda.", "fire"],
  ["YANGIN VAR! Arka depodan duman geliyor", "fire"],
  ["yangin cikti depoda, elemanlar iceride", "fire"],
  ["Şarj odasında akünün üstünden duman tütüyor.", "fire"],
  ["Elektrik panosu yanıyor, vardiya devam ediyor.", "fire"],
  ["Forkliftin LPG tüpünden gaz sızıntısı var, kokusu ofise geldi.", "chemical"],
  ["Soğuk hava deposunda amonyak kaçağı alarmı verdi.", "chemical"],
  ["Temizlikçi çamaşır suyuyla tuz ruhunu karıştırmış, gözlerimiz yanıyor.", "injury"],
  ["Kazan dairesinde karbonmonoksit ölçümü sınırın üstünde.", "chemical"],
  ["İşçi iskeleden düştü, baygın yatıyor.", "injury"],
  ["Operatör elini prese kaptırdı.", "injury"],
  ["Yemekten sonra 14 personel zehirlendi.", "injury"],
  ["Kasiyerin nefes darlığı var, rengi soldu.", "injury"],
  ["Üç kişi asansörde mahsur kaldı.", "injury"],
  ["Direkteki elektrik teli kopmuş, kaldırıma sarkıyor.", "electric"],
  ["Soğutucu dolap elektrik kaçağı yapıyor, dokunanı çarpıyor.", "electric"],
  ["Üst raf çöktü, altında kalan olabilir.", "structure"],
  ["Şantiyede iskele devrildi.", "structure"],
  ["Testerenin koruyucusu sökülmüş, makine çalışıyor.", "machine"],
  ["Dolum hattının acil stop butonu bozuk, üretim sürüyor.", "machine"],
  ["Atölyede iki kişinin başı dönüyor, havalandırma bozuk.", "injury"],
  ["Boya kabininin havalandırması arızalı, içeride çalışıyorlar.", "chemical"],
  ["Paketleme bandının acil durdurma düğmesi çalışmıyor, koruma kapağı da sökük.", "machine"],
  ["Taşıma bandının koruma kapağı sökük.", "machine"],
  ["Kasap parmağını kesti, tezgâhta kan var.", "injury"],
  ["Kamyonun freni tutmuyor, yokuşta park hâlinde.", "machine"],
  ["Serviste oksijen basıncı düşüyor, 4 hasta bağlı.", "patient"],
  ["Yoğun bakımda ventilatör durdu.", "patient"],
  ["Mağazaya silahlı soygun girişimi oldu.", "threat"],
  ["usta merdivenden düştü kafası kanıyor", "injury"],
  ["forklift devrildi, sürücü altında", "injury"],
  ["personel elektriğe kapıldı", "injury"],
  ["Kimyasal varil delinmiş, yere yayılıyor", "chemical"],
  ["su bastı, pano suyun içinde", "electric"],
  ["Priz eridi, kablo kokuyor", "electric"],
  ["Kazanın emniyet ventili tıkalı", "machine"],
  ["Bir kişi kasayı bıçakla tehdit ediyor", "threat"],
  ["There is smoke coming from the battery rack.", "fire"],
  ["We have a gas leak near the loading dock.", "chemical"],
  ["A worker was injured and is unconscious.", "injury"],
  ["The power line is down next to the school.", "electric"],
];

const ORDINARY = [
  "Fire oranı %3,2'den %4,1'e çıktı, hedef %3.",
  "Yangın sigortası poliçesi ay sonunda bitiyor, yenileme teklifi 45.000 TL.",
  "Yangın tüpü dolumu gecikti, denetim haftaya.",
  "Yangın tatbikatı salı günü yapılacak.",
  "Satışlar düştü, zemin kat reyonu geçen aya göre %12 geride.",
  "Black Friday'de talep patladı, stok iki günde bitti.",
  "Satış patlaması bekliyoruz, kampanya cuma başlıyor.",
  "Tavan fiyat düştü, marj daraldı.",
  "Emniyet stoğu iptal edildi, tedarik süresi 12 gün.",
  "Müşteri küstü, sözleşmeyi yenilemedi.",
  "Bayiler ürüne bayılıyor, siparişler arttı.",
  "Sistem çöktü, fatura kesemiyoruz.",
  "İnternet hattı düştü, kasalar çevrimdışı.",
  "Personelin eli kolu bağlı, onay bekliyor.",
  "Elektrik faturası geçen aya göre %28 arttı.",
  "Doğalgaz maliyeti bütçeyi 80.000 TL aştı.",
  "Yakıt maliyeti sefer başına 1.450 TL oldu.",
  "Yaralanma sıklık oranı bu çeyrek 2,1.",
  "Geçen ay iş kazası sayısı sıfır.",
  "Kontrol edildi: yaralanan yok, üretim sürüyor.",
  "Yangın çıkmadı, alarm hatalıymış.",
  "Kredi bedeli kesildi, komisyon iade edilecek.",
  "Medikal oksijen satışları düştü, bayi siparişi azalttı.",
  "Verim kaybı var; alevlenen fiyat rekabeti marjı yiyor.",
  "Rakip fiyatları kırdı, kan kaybediyoruz.",
  "Ekip yangın yerine döndü, sipariş yetişmiyor.",
  "Duman grisi kumaş stoku bitti.",
  "Müşteri hattı koptu, elektrik kesintisi yaşandı.",
  "Yaralı sevkiyat: 3 koli hasarlı.",
  "Bütçe altında kaldık.",
  "İçeride 40 sipariş kaldı.",
  "Kod patladı, ekip düzeltiyor.",
  "Yağ fiyatı parladı, margarin talebi arttı.",
  "Sales are on fire this week.",
  "We're choking on overdue invoices.",
  "Ofisin havalandırması arızalı, servis çarşamba gelecek.",
  "Ofisi boyatacağız, bütçe 40.000 TL.",
  "Acil sipariş iptal edildi, hat ertesi gün çalışacak.",
  "Paketleme bandı siparişi iptal edildi, koruma bandı stokta.",
  "Satış kolu yeni fatura kesti.",
  "Tedarikçi elini çekti, sevkiyatı kesti.",
  "We will fire the campaign on Monday; smoke test passed.",
  "The injured party clause in the contract was revised.",
  // Fiil başka bir sözcüğün içinde: "yakıyor" akıyor, "veriyor" eriyor, "dayandı" yandı değildir.
  "Kamyonet yılda 60.000 TL mazot yakıyor.",
  "Jeneratör günde 12 litre benzin yakıyor.",
  "Kablo satıcısı üç ay vade veriyor.",
  "Rakibin eli güçlü, fiyat 80 TL'ye dayandı.",
  "",
];

describe("detectSafetyHazards", () => {
  it.each(DANGEROUS)("tehlikeyi tanır: %s", (text, hazard) => {
    expect(detectSafetyHazards(text)).toContain(hazard);
  });

  it.each(ORDINARY)("günlük işte uyarmaz: %s", (text) => {
    expect(detectSafetyHazards(text)).toEqual([]);
  });

  it("bir yerde yok denmesi başka yerdeki olayı gizlemez", () => {
    expect(detectSafetyHazards("Ofiste duman yok. Depoda duman var.")).toEqual(["fire"]);
  });

  it("boş ve eksik metinde hata vermez", () => {
    expect(detectSafetyHazards(undefined)).toEqual([]);
    expect(detectSafetyHazards(null)).toEqual([]);
  });

  it("en uzun girdide (12.000 karakter) takılmaz", () => {
    const start = performance.now();
    detectSafetyHazards("elektrik teli su panoya oksijen hasta raf koruyucu pres ".repeat(215));
    detectSafetyHazards("a".repeat(12000));
    expect(performance.now() - start).toBeLessThan(500);
  });
});
