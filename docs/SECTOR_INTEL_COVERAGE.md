# Sektörel İstihbarat — kapsam tablosu (2026-12-02, ticari arama eş adları ve fırın/unlu mamuller dosyası)

Bu tablo koddan üretildi (`npx tsx scripts/sector-coverage.ts`). Sütunlar: S=sorun, Q=cevapsız soru, N=ihtiyaç, O=fırsat, R=risk,
G=gelecek görünümü, V=kaynaklı bulgu, K=atıf yapılan kaynak, T=bağlı çözüm aracı.

**Özet:** 21 bölüm + 88 alt bölüm (NACE Rev. 2 tam) + 11 odak alt sektör = 99 alt düğüm.
Kendi dosyası: 85 · benzer alt sektör dosyası: 12 · **yalnızca bölüm düzeyi analiz: 0** · kapsam dışı (gerekçeli): 2.
Kapsam dışı: hanehalkının kendi kullanımı için üretimi (98) ve uluslararası örgütler (99) işletme karar zekâsı konusu değildir; içerik uydurulmaz, arayüzde açıkça belirtilir. 97 (ev içi çalışan istihdamı) ILO verisiyle kendi dosyasına sahiptir. Çözüm aracı: 17.
Kaynak: 91 kayıt (öncelik 1–6); otomatik bağlantı kontrolünde bot korumasına takılanlar (10): unep-fwi-2024, oecd-sme-2023, oecd-hag-2025, oecd-eag-2024, oecd-steel-2025, oecd-ltc-2023, mgi-construction-2017, ihl-distortion-2023, allianz-chips-2022, gartner-procurement-2024.

| Kod | Sektör | Kapsam | S | Q | N | O | R | G | V | K | T |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **A** | Tarım, ormancılık ve balıkçılık | Kendi dosyası | 3 | 5 | 3 | 3 | 3 | 3 | 3 | 4 | 7 |
| 01 | Bitkisel ve hayvansal üretim, avcılık | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 4 | 4 |
| 02 | Ormancılık ve tomrukçuluk | Kendi dosyası | 4 | 3 | 2 | 2 | 2 | 3 | 4 | 2 | 5 |
| 03 | Balıkçılık ve su ürünleri yetiştiriciliği | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 3 | 4 |
| **B** | Madencilik ve taş ocakçılığı | Kendi dosyası | 3 | 4 | 2 | 2 | 2 | 2 | 2 | 1 | 5 |
| 05 | Kömür ve linyit çıkartılması | Kendi dosyası | 4 | 3 | 2 | 2 | 2 | 3 | 3 | 2 | 7 |
| 06 | Ham petrol ve doğal gaz çıkarımı | Kendi dosyası | 4 | 3 | 2 | 2 | 2 | 3 | 5 | 2 | 5 |
| 07 | Metal cevherleri madenciliği | Kendi dosyası | 4 | 3 | 2 | 2 | 2 | 3 | 5 | 2 | 7 |
| 08 | Diğer madencilik ve taş ocakçılığı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 6 |
| 09 | Madenciliği destekleyici hizmet faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 7 |
| **C** | İmalat | Kendi dosyası | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 10 | Gıda ürünleri imalatı | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 4 | 5 |
| 11 | İçecek imalatı | Benzer alt sektör (10) | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 4 | 5 |
| 12 | Tütün ürünleri imalatı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 7 |
| 13 | Tekstil ürünleri imalatı | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| 14 | Giyim eşyası imalatı | Benzer alt sektör (13) | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| 15 | Deri ve ilgili ürünlerin imalatı | Benzer alt sektör (13) | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| 16 | Ağaç, ağaç ürünleri ve mantar ürünleri imalatı (mobilya hariç) | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 7 |
| 17 | Kâğıt ve kâğıt ürünleri imalatı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 4 | 2 | 8 |
| 18 | Kayıtlı medyanın basılması ve çoğaltılması | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 5 |
| 19 | Kok ve rafine petrol ürünleri imalatı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 7 |
| 20 | Kimyasalların ve kimyasal ürünlerin imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 2 | 6 |
| 21 | Temel eczacılık ürünleri ve preparatları imalatı | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 2 | 5 |
| 22 | Kauçuk ve plastik ürünlerin imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 1 | 4 |
| 23 | Diğer metalik olmayan mineral ürünlerin imalatı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 1 | 4 | 1 | 6 |
| 24 | Ana metal sanayii | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 2 | 1 | 5 |
| 25 | Fabrikasyon metal ürünleri imalatı (makine ve teçhizat hariç) | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| 26 | Bilgisayar, elektronik ve optik ürünlerin imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 3 | 5 |
| 27 | Elektrikli teçhizat imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 5 | 4 | 5 |
| 28 | Başka yerde sınıflandırılmamış makine ve ekipman imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 2 | 5 |
| 29 | Motorlu kara taşıtı, treyler ve yarı treyler imalatı | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 2 | 2 | 5 |
| 30 | Diğer ulaşım araçlarının imalatı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 4 | 1 | 7 |
| 31 | Mobilya imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 5 |
| 32 | Diğer imalatlar | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 7 |
| 33 | Makine ve ekipmanların kurulumu ve onarımı | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| **D** | Elektrik, gaz, buhar ve iklimlendirme üretimi ve dağıtımı | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| 35 | Elektrik, gaz, buhar ve iklimlendirme üretimi ve dağıtımı | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| **E** | Su temini; kanalizasyon, atık yönetimi ve iyileştirme | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 1 | 2 | 1 | 4 |
| 36 | Suyun toplanması, arıtılması ve dağıtılması | Kendi dosyası | 4 | 3 | 2 | 2 | 2 | 3 | 4 | 2 | 5 |
| 37 | Kanalizasyon | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 7 |
| 38 | Atığın toplanması, ıslahı ve bertarafı; maddelerin geri kazanımı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 2 | 7 |
| 39 | İyileştirme faaliyetleri ve diğer atık yönetimi hizmetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 6 |
| **F** | İnşaat | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 2 | 5 | 4 | 7 |
| 41 | Bina inşaatı | Kendi dosyası | 4 | 4 | 1 | 1 | 2 | 1 | 5 | 4 | 5 |
| 42 | Bina dışı yapıların inşaatı | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 1 | 8 | 6 | 5 |
| 43 | Özel inşaat faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 3 | 2 | 5 |
| **G** | Toptan ve perakende ticaret; motorlu kara taşıtlarının onarımı | Kendi dosyası | 4 | 5 | 2 | 2 | 2 | 2 | 6 | 3 | 6 |
| 45 | Motorlu kara taşıtları ticareti ve onarımı | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 3 | 2 | 4 |
| 46 | Toptan ticaret (motorlu taşıtlar hariç) | Kendi dosyası | 3 | 4 | 1 | 1 | 1 | 1 | 3 | 2 | 5 |
| 47 | Perakende ticaret (motorlu taşıtlar hariç) | Kendi dosyası | 4 | 5 | 3 | 2 | 2 | 2 | 5 | 2 | 5 |
| **H** | Ulaştırma ve depolama | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 2 | 3 | 2 | 4 |
| 49 | Kara taşımacılığı ve boru hattı taşımacılığı | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 1 | 4 | 2 | 5 |
| 50 | Su yolu taşımacılığı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 6 |
| 51 | Hava yolu taşımacılığı | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 4 | 2 | 5 |
| 52 | Taşımacılık için depolama ve destekleyici faaliyetler | Kendi dosyası | 4 | 3 | 1 | 1 | 1 | 1 | 3 | 2 | 5 |
| 53 | Posta ve kurye faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 1 | 1 | 4 | 2 | 7 |
| **I** | Konaklama ve yiyecek hizmeti faaliyetleri | Kendi dosyası | 3 | 4 | 2 | 2 | 3 | 2 | 4 | 2 | 4 |
| 55 | Konaklama | Benzer alt sektör (I) | 3 | 4 | 2 | 2 | 3 | 2 | 4 | 2 | 4 |
| 56 | Yiyecek ve içecek hizmeti faaliyetleri | Kendi dosyası | 3 | 4 | 1 | 1 | 2 | 1 | 2 | 1 | 6 |
| **J** | Bilgi ve iletişim | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 2 | 3 | 2 | 4 |
| 58 | Yayımcılık faaliyetleri | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 59 | Sinema filmi, video ve TV programı yapımcılığı, ses kaydı ve müzik yayımlama | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 60 | Programcılık ve yayıncılık faaliyetleri | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 61 | Telekomünikasyon | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 3 | 1 | 4 |
| 62 | Bilgisayar programlama, danışmanlık ve ilgili faaliyetler | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 3 | 2 | 4 |
| 63 | Bilgi hizmet faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 4 | 2 | 5 |
| **K** | Finans ve sigorta faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 2 | 6 | 3 | 2 |
| 64 | Finansal hizmet faaliyetleri (sigorta ve emeklilik fonları hariç) | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 2 | 2 |
| 65 | Sigorta, reasürans ve emeklilik fonları | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 3 | 2 |
| 66 | Finansal hizmetler ve sigorta faaliyetleri için yardımcı faaliyetler | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 4 |
| **L** | Gayrimenkul faaliyetleri | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 1 | 2 | 2 | 3 |
| 68 | Gayrimenkul faaliyetleri | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 1 | 2 | 2 | 3 |
| **M** | Mesleki, bilimsel ve teknik faaliyetler | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| 69 | Hukuk ve muhasebe faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 1 | 1 | 4 | 2 | 5 |
| 70 | İdare merkezi faaliyetleri; idari danışmanlık | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 7 |
| 71 | Mimarlık ve mühendislik; teknik test ve analiz | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 3 | 2 | 4 |
| 72 | Bilimsel araştırma ve geliştirme | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 6 |
| 73 | Reklamcılık ve piyasa araştırması | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 74 | Diğer mesleki, bilimsel ve teknik faaliyetler | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 6 |
| 75 | Veterinerlik hizmetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 7 |
| **N** | İdari ve destek hizmet faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| 77 | Kiralama ve leasing faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 1 | 1 | 3 | 1 | 5 |
| 78 | İstihdam faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 5 | 4 |
| 79 | Seyahat acentesi, tur operatörü ve rezervasyon hizmetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 1 | 4 | 2 | 6 |
| 80 | Güvenlik ve soruşturma faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 2 | 1 | 4 | 3 | 7 |
| 81 | Binalar ile ilgili hizmetler ve çevre düzenlemesi | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 3 | 2 | 5 |
| 82 | Büro yönetimi, büro destek ve diğer iş destek faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 7 |
| **O** | Kamu yönetimi ve savunma; zorunlu sosyal güvenlik | Kendi dosyası | 2 | 3 | 2 | 1 | 1 | 1 | 2 | 1 | 3 |
| 84 | Kamu yönetimi ve savunma; zorunlu sosyal güvenlik | Kendi dosyası | 2 | 3 | 2 | 1 | 1 | 1 | 2 | 1 | 3 |
| **P** | Eğitim | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| 85 | Eğitim | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| **Q** | İnsan sağlığı ve sosyal hizmet faaliyetleri | Kendi dosyası | 4 | 4 | 1 | 2 | 2 | 2 | 3 | 2 | 5 |
| 86 | İnsan sağlığı hizmetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 2 | 1 | 4 | 3 | 6 |
| 87 | Yatılı bakım faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 3 | 1 | 5 |
| 88 | Barınacak yer sağlanmaksızın verilen sosyal yardım | Kendi dosyası | 4 | 3 | 2 | 2 | 2 | 3 | 4 | 2 | 7 |
| **R** | Kültür, sanat, eğlence, dinlence ve spor | Kendi dosyası | 2 | 3 | 1 | 2 | 2 | 1 | 2 | 1 | 4 |
| 90 | Yaratıcı sanatlar, gösteri sanatları ve eğlence | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 7 |
| 91 | Kütüphaneler, arşivler, müzeler ve diğer kültürel faaliyetler | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 7 |
| 92 | Kumar ve müşterek bahis faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 2 | 3 | 2 | 1 | 4 |
| 93 | Spor faaliyetleri, eğlence ve dinlence faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 1 | 1 | 6 |
| **S** | Diğer hizmet faaliyetleri | Kendi dosyası | 3 | 3 | 2 | 1 | 2 | 1 | 2 | 2 | 3 |
| 94 | Üye olunan kuruluşların faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 2 | 1 | 4 |
| 95 | Bilgisayarların, kişisel ve ev eşyalarının onarımı | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 3 | 1 | 6 |
| 96 | Diğer hizmet faaliyetleri | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 3 | 1 | 1 | 6 |
| **T** | Hanehalklarının işveren olarak faaliyetleri | Kapsam dışı (gerekçeli) | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 97 | Ev içi çalışan personelin işverenleri olarak hanehalklarının faaliyetleri | Kendi dosyası | 4 | 3 | 2 | 1 | 2 | 3 | 2 | 1 | 4 |
| 98 | Hanehalklarının kendi kullanımlarına yönelik mal ve hizmet üretim faaliyetleri | Kapsam dışı (gerekçeli) | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| **U** | Uluslararası örgütler ve temsilciliklerinin faaliyetleri | Kapsam dışı (gerekçeli) | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 99 | Uluslararası örgütler ve temsilciliklerinin faaliyetleri | Kapsam dışı (gerekçeli) | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| ★ eticaret | E-ticaret | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 2 | 3 | 2 | 5 |
| ★ savunma-havacilik | Savunma sanayii ve havacılık | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 3 |
| ★ otomotiv-yan-sanayi | Otomotiv yan sanayi | Benzer alt sektör (29) | 3 | 3 | 1 | 2 | 2 | 1 | 2 | 2 | 5 |
| ★ biyoteknoloji | Biyoteknoloji | Benzer alt sektör (21) | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 2 | 5 |
| ★ turizm | Turizm (konaklama + seyahat) | Benzer alt sektör (I) | 3 | 4 | 2 | 2 | 3 | 2 | 4 | 2 | 4 |
| ★ ik-ise-alim | İnsan kaynakları ve işe alım | Benzer alt sektör (78) | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 5 | 4 |
| ★ tesis-yonetimi | Tesis yönetimi ve güvenlik hizmetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 1 | 1 | 3 | 2 | 7 |
| ★ medya-reklam | Medya, reklam ve yaratıcı endüstriler | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| ★ yerel-yonetim | Kamu hizmetleri ve yerel yönetimler | Kendi dosyası | 4 | 3 | 2 | 2 | 2 | 3 | 7 | 4 | 8 |
| ★ afet-acil | Afet yönetimi ve acil durum hizmetleri | Kendi dosyası | 3 | 3 | 2 | 1 | 1 | 1 | 3 | 2 | 3 |
| ★ firin-unlu-mamuller | Fırın ve unlu mamuller | Kendi dosyası | 5 | 5 | 3 | 3 | 3 | 3 | 1 | 1 | 8 |

## Yalnızca bölüm düzeyi analiz alan alt sektörler (0)

- Yok.

## Kapsam dışı alt düğümler (2)

- 98 Hanehalklarının kendi kullanımlarına yönelik mal ve hizmet üretim faaliyetleri
- 99 Uluslararası örgütler ve temsilciliklerinin faaliyetleri
