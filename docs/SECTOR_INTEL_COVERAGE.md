# Sektörel İstihbarat — kapsam tablosu (2026-12-01, dalga 1 sonrası)

Bu tablo koddan üretildi (`src/lib/sector-intel`). Sütunlar: S=sorun, Q=cevapsız soru, N=ihtiyaç, O=fırsat, R=risk,
G=gelecek görünümü, V=kaynaklı bulgu, K=atıf yapılan kaynak, T=bağlı çözüm aracı.

**Özet:** 21 bölüm + 88 alt bölüm (NACE Rev. 2 tam) + 10 odak alt sektör = 98 alt düğüm.
Kendi dosyası: 37 · benzer alt sektör dosyası: 12 · **yalnızca bölüm düzeyi analiz: 49** (arayüzde etiketli).
T ve U bölümleri ticari karar zekâsı kapsamı dışındadır (içerik yok, açıkça belirtilir). Çözüm aracı: 13.
Kaynak: 41 kayıt (öncelik 1–6); otomatik bağlantı kontrolünde bot korumasına takılanlar (10): unep-fwi-2024, oecd-sme-2023, oecd-hag-2025, oecd-eag-2024, oecd-steel-2025, oecd-ltc-2023, mgi-construction-2017, ihl-distortion-2023, allianz-chips-2022, gartner-procurement-2024.

| Kod | Sektör | Kapsam | S | Q | N | O | R | G | V | K | T |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **A** | Tarım, ormancılık ve balıkçılık | Kendi dosyası | 3 | 5 | 3 | 3 | 3 | 3 | 3 | 3 | 6 |
| 01 | Bitkisel ve hayvansal üretim, avcılık | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 3 | 4 |
| 02 | Ormancılık ve tomrukçuluk | Bölüm düzeyi (A) | 3 | 5 | 3 | 3 | 3 | 3 | 3 | 3 | 6 |
| 03 | Balıkçılık ve su ürünleri yetiştiriciliği | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 2 | 4 |
| **B** | Madencilik ve taş ocakçılığı | Kendi dosyası | 3 | 4 | 2 | 2 | 2 | 2 | 2 | 1 | 5 |
| 05 | Kömür ve linyit çıkartılması | Bölüm düzeyi (B) | 3 | 4 | 2 | 2 | 2 | 2 | 2 | 1 | 5 |
| 06 | Ham petrol ve doğal gaz çıkarımı | Bölüm düzeyi (B) | 3 | 4 | 2 | 2 | 2 | 2 | 2 | 1 | 5 |
| 07 | Metal cevherleri madenciliği | Bölüm düzeyi (B) | 3 | 4 | 2 | 2 | 2 | 2 | 2 | 1 | 5 |
| 08 | Diğer madencilik ve taş ocakçılığı | Bölüm düzeyi (B) | 3 | 4 | 2 | 2 | 2 | 2 | 2 | 1 | 5 |
| 09 | Madenciliği destekleyici hizmet faaliyetleri | Bölüm düzeyi (B) | 3 | 4 | 2 | 2 | 2 | 2 | 2 | 1 | 5 |
| **C** | İmalat | Kendi dosyası | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 10 | Gıda ürünleri imalatı | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 3 | 5 |
| 11 | İçecek imalatı | Benzer alt sektör (10) | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 3 | 5 |
| 12 | Tütün ürünleri imalatı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 13 | Tekstil ürünleri imalatı | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| 14 | Giyim eşyası imalatı | Benzer alt sektör (13) | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| 15 | Deri ve ilgili ürünlerin imalatı | Benzer alt sektör (13) | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 6 |
| 16 | Ağaç, ağaç ürünleri ve mantar ürünleri imalatı (mobilya hariç) | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 17 | Kâğıt ve kâğıt ürünleri imalatı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 18 | Kayıtlı medyanın basılması ve çoğaltılması | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 19 | Kok ve rafine petrol ürünleri imalatı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 20 | Kimyasalların ve kimyasal ürünlerin imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 2 | 6 |
| 21 | Temel eczacılık ürünleri ve preparatları imalatı | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 2 | 5 |
| 22 | Kauçuk ve plastik ürünlerin imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 1 | 4 |
| 23 | Diğer metalik olmayan mineral ürünlerin imalatı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 24 | Ana metal sanayii | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 2 | 1 | 5 |
| 25 | Fabrikasyon metal ürünleri imalatı (makine ve teçhizat hariç) | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| 26 | Bilgisayar, elektronik ve optik ürünlerin imalatı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 27 | Elektrikli teçhizat imalatı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 28 | Başka yerde sınıflandırılmamış makine ve ekipman imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 2 | 5 |
| 29 | Motorlu kara taşıtı, treyler ve yarı treyler imalatı | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 2 | 2 | 5 |
| 30 | Diğer ulaşım araçlarının imalatı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 31 | Mobilya imalatı | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 5 |
| 32 | Diğer imalatlar | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| 33 | Makine ve ekipmanların kurulumu ve onarımı | Bölüm düzeyi (C) | 4 | 5 | 3 | 3 | 3 | 3 | 4 | 4 | 8 |
| **D** | Elektrik, gaz, buhar ve iklimlendirme üretimi ve dağıtımı | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 5 |
| 35 | Elektrik, gaz, buhar ve iklimlendirme üretimi ve dağıtımı | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 5 |
| **E** | Su temini; kanalizasyon, atık yönetimi ve iyileştirme | Kendi dosyası | 3 | 3 | 2 | 2 | 2 | 1 | 2 | 1 | 4 |
| 36 | Suyun toplanması, arıtılması ve dağıtılması | Bölüm düzeyi (E) | 3 | 3 | 2 | 2 | 2 | 1 | 2 | 1 | 4 |
| 37 | Kanalizasyon | Bölüm düzeyi (E) | 3 | 3 | 2 | 2 | 2 | 1 | 2 | 1 | 4 |
| 38 | Atığın toplanması, ıslahı ve bertarafı; maddelerin geri kazanımı | Bölüm düzeyi (E) | 3 | 3 | 2 | 2 | 2 | 1 | 2 | 1 | 4 |
| 39 | İyileştirme faaliyetleri ve diğer atık yönetimi hizmetleri | Bölüm düzeyi (E) | 3 | 3 | 2 | 2 | 2 | 1 | 2 | 1 | 4 |
| **F** | İnşaat | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 2 | 5 | 4 | 6 |
| 41 | Bina inşaatı | Kendi dosyası | 4 | 4 | 1 | 1 | 2 | 1 | 5 | 4 | 4 |
| 42 | Bina dışı yapıların inşaatı | Bölüm düzeyi (F) | 4 | 4 | 2 | 2 | 2 | 2 | 5 | 4 | 6 |
| 43 | Özel inşaat faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 3 | 2 | 4 |
| **G** | Toptan ve perakende ticaret; motorlu kara taşıtlarının onarımı | Kendi dosyası | 4 | 5 | 2 | 2 | 2 | 2 | 6 | 3 | 6 |
| 45 | Motorlu kara taşıtları ticareti ve onarımı | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 3 | 2 | 4 |
| 46 | Toptan ticaret (motorlu taşıtlar hariç) | Kendi dosyası | 3 | 4 | 1 | 1 | 1 | 1 | 3 | 2 | 5 |
| 47 | Perakende ticaret (motorlu taşıtlar hariç) | Kendi dosyası | 4 | 5 | 3 | 2 | 2 | 2 | 5 | 2 | 5 |
| **H** | Ulaştırma ve depolama | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 2 | 3 | 2 | 4 |
| 49 | Kara taşımacılığı ve boru hattı taşımacılığı | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 1 | 4 | 2 | 5 |
| 50 | Su yolu taşımacılığı | Bölüm düzeyi (H) | 3 | 3 | 1 | 2 | 2 | 2 | 3 | 2 | 4 |
| 51 | Hava yolu taşımacılığı | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 4 | 2 | 5 |
| 52 | Taşımacılık için depolama ve destekleyici faaliyetler | Kendi dosyası | 4 | 3 | 1 | 1 | 1 | 1 | 3 | 2 | 5 |
| 53 | Posta ve kurye faaliyetleri | Bölüm düzeyi (H) | 3 | 3 | 1 | 2 | 2 | 2 | 3 | 2 | 4 |
| **I** | Konaklama ve yiyecek hizmeti faaliyetleri | Kendi dosyası | 3 | 4 | 2 | 2 | 3 | 2 | 4 | 2 | 4 |
| 55 | Konaklama | Benzer alt sektör (I) | 3 | 4 | 2 | 2 | 3 | 2 | 4 | 2 | 4 |
| 56 | Yiyecek ve içecek hizmeti faaliyetleri | Kendi dosyası | 3 | 4 | 1 | 1 | 2 | 1 | 2 | 1 | 5 |
| **J** | Bilgi ve iletişim | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 2 | 3 | 2 | 4 |
| 58 | Yayımcılık faaliyetleri | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 59 | Sinema filmi, video ve TV programı yapımcılığı, ses kaydı ve müzik yayımlama | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 60 | Programcılık ve yayıncılık faaliyetleri | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 61 | Telekomünikasyon | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 3 | 1 | 4 |
| 62 | Bilgisayar programlama, danışmanlık ve ilgili faaliyetler | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 3 | 2 | 4 |
| 63 | Bilgi hizmet faaliyetleri | Bölüm düzeyi (J) | 3 | 4 | 1 | 2 | 2 | 2 | 3 | 2 | 4 |
| **K** | Finans ve sigorta faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 2 | 6 | 3 | 2 |
| 64 | Finansal hizmet faaliyetleri (sigorta ve emeklilik fonları hariç) | Kendi dosyası | 3 | 3 | 1 | 1 | 2 | 1 | 4 | 2 | 2 |
| 65 | Sigorta, reasürans ve emeklilik fonları | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 3 | 2 |
| 66 | Finansal hizmetler ve sigorta faaliyetleri için yardımcı faaliyetler | Bölüm düzeyi (K) | 3 | 3 | 1 | 2 | 2 | 2 | 6 | 3 | 2 |
| **L** | Gayrimenkul faaliyetleri | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 1 | 2 | 2 | 3 |
| 68 | Gayrimenkul faaliyetleri | Kendi dosyası | 3 | 4 | 1 | 2 | 2 | 1 | 2 | 2 | 3 |
| **M** | Mesleki, bilimsel ve teknik faaliyetler | Kendi dosyası | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| 69 | Hukuk ve muhasebe faaliyetleri | Bölüm düzeyi (M) | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| 70 | İdare merkezi faaliyetleri; idari danışmanlık | Bölüm düzeyi (M) | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| 71 | Mimarlık ve mühendislik; teknik test ve analiz | Bölüm düzeyi (M) | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| 72 | Bilimsel araştırma ve geliştirme | Bölüm düzeyi (M) | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| 73 | Reklamcılık ve piyasa araştırması | Benzer alt sektör (medya-reklam) | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| 74 | Diğer mesleki, bilimsel ve teknik faaliyetler | Bölüm düzeyi (M) | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| 75 | Veterinerlik hizmetleri | Bölüm düzeyi (M) | 4 | 3 | 1 | 2 | 2 | 1 | 3 | 2 | 4 |
| **N** | İdari ve destek hizmet faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| 77 | Kiralama ve leasing faaliyetleri | Bölüm düzeyi (N) | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| 78 | İstihdam faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 5 | 4 |
| 79 | Seyahat acentesi, tur operatörü ve rezervasyon hizmetleri | Bölüm düzeyi (N) | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| 80 | Güvenlik ve soruşturma faaliyetleri | Bölüm düzeyi (N) | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| 81 | Binalar ile ilgili hizmetler ve çevre düzenlemesi | Bölüm düzeyi (N) | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| 82 | Büro yönetimi, büro destek ve diğer iş destek faaliyetleri | Bölüm düzeyi (N) | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| **O** | Kamu yönetimi ve savunma; zorunlu sosyal güvenlik | Kendi dosyası | 2 | 3 | 2 | 1 | 1 | 1 | 2 | 1 | 3 |
| 84 | Kamu yönetimi ve savunma; zorunlu sosyal güvenlik | Kendi dosyası | 2 | 3 | 2 | 1 | 1 | 1 | 2 | 1 | 3 |
| **P** | Eğitim | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| 85 | Eğitim | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 1 | 5 |
| **Q** | İnsan sağlığı ve sosyal hizmet faaliyetleri | Kendi dosyası | 4 | 4 | 1 | 2 | 2 | 2 | 3 | 2 | 5 |
| 86 | İnsan sağlığı hizmetleri | Kendi dosyası | 4 | 3 | 1 | 1 | 2 | 1 | 4 | 3 | 5 |
| 87 | Yatılı bakım faaliyetleri | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 3 | 1 | 4 |
| 88 | Barınacak yer sağlanmaksızın verilen sosyal yardım | Bölüm düzeyi (Q) | 4 | 4 | 1 | 2 | 2 | 2 | 3 | 2 | 5 |
| **R** | Kültür, sanat, eğlence, dinlence ve spor | Kendi dosyası | 2 | 3 | 1 | 2 | 2 | 1 | 2 | 1 | 4 |
| 90 | Yaratıcı sanatlar, gösteri sanatları ve eğlence | Bölüm düzeyi (R) | 2 | 3 | 1 | 2 | 2 | 1 | 2 | 1 | 4 |
| 91 | Kütüphaneler, arşivler, müzeler ve diğer kültürel faaliyetler | Bölüm düzeyi (R) | 2 | 3 | 1 | 2 | 2 | 1 | 2 | 1 | 4 |
| 92 | Kumar ve müşterek bahis faaliyetleri | Bölüm düzeyi (R) | 2 | 3 | 1 | 2 | 2 | 1 | 2 | 1 | 4 |
| 93 | Spor faaliyetleri, eğlence ve dinlence faaliyetleri | Bölüm düzeyi (R) | 2 | 3 | 1 | 2 | 2 | 1 | 2 | 1 | 4 |
| **S** | Diğer hizmet faaliyetleri | Kendi dosyası | 3 | 3 | 2 | 1 | 2 | 1 | 2 | 2 | 3 |
| 94 | Üye olunan kuruluşların faaliyetleri | Bölüm düzeyi (S) | 3 | 3 | 2 | 1 | 2 | 1 | 2 | 2 | 3 |
| 95 | Bilgisayarların, kişisel ve ev eşyalarının onarımı | Bölüm düzeyi (S) | 3 | 3 | 2 | 1 | 2 | 1 | 2 | 2 | 3 |
| 96 | Diğer hizmet faaliyetleri | Bölüm düzeyi (S) | 3 | 3 | 2 | 1 | 2 | 1 | 2 | 2 | 3 |
| **T** | Hanehalklarının işveren olarak faaliyetleri | Kendi dosyası | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 97 | Ev içi çalışan personelin işverenleri olarak hanehalklarının faaliyetleri | Bölüm düzeyi (T) | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 98 | Hanehalklarının kendi kullanımlarına yönelik mal ve hizmet üretim faaliyetleri | Bölüm düzeyi (T) | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| **U** | Uluslararası örgütler ve temsilciliklerinin faaliyetleri | Kendi dosyası | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 99 | Uluslararası örgütler ve temsilciliklerinin faaliyetleri | Kendi dosyası | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| ★ eticaret | E-ticaret | Kendi dosyası | 4 | 4 | 2 | 2 | 2 | 2 | 3 | 2 | 5 |
| ★ savunma-havacilik | Savunma sanayii ve havacılık | Kendi dosyası | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 3 |
| ★ otomotiv-yan-sanayi | Otomotiv yan sanayi | Benzer alt sektör (29) | 3 | 3 | 1 | 2 | 2 | 1 | 2 | 2 | 5 |
| ★ biyoteknoloji | Biyoteknoloji | Benzer alt sektör (21) | 4 | 4 | 2 | 2 | 2 | 1 | 4 | 2 | 5 |
| ★ turizm | Turizm (konaklama + seyahat) | Benzer alt sektör (I) | 3 | 4 | 2 | 2 | 3 | 2 | 4 | 2 | 4 |
| ★ ik-ise-alim | İnsan kaynakları ve işe alım | Benzer alt sektör (78) | 3 | 3 | 1 | 1 | 1 | 1 | 4 | 5 | 4 |
| ★ tesis-yonetimi | Tesis yönetimi ve güvenlik hizmetleri | Bölüm düzeyi (N) | 3 | 3 | 1 | 1 | 1 | 1 | 2 | 2 | 4 |
| ★ medya-reklam | Medya, reklam ve yaratıcı endüstriler | Kendi dosyası | 3 | 3 | 1 | 2 | 2 | 1 | 5 | 3 | 4 |
| ★ yerel-yonetim | Kamu hizmetleri ve yerel yönetimler | Bölüm düzeyi (O) | 2 | 3 | 2 | 1 | 1 | 1 | 2 | 1 | 3 |
| ★ afet-acil | Afet yönetimi ve acil durum hizmetleri | Kendi dosyası | 3 | 3 | 2 | 1 | 1 | 1 | 3 | 2 | 3 |

## Yalnızca bölüm düzeyi analiz alan alt sektörler (49)

- 02 Ormancılık ve tomrukçuluk
- 05 Kömür ve linyit çıkartılması
- 06 Ham petrol ve doğal gaz çıkarımı
- 07 Metal cevherleri madenciliği
- 08 Diğer madencilik ve taş ocakçılığı
- 09 Madenciliği destekleyici hizmet faaliyetleri
- 12 Tütün ürünleri imalatı
- 16 Ağaç, ağaç ürünleri ve mantar ürünleri imalatı (mobilya hariç)
- 17 Kâğıt ve kâğıt ürünleri imalatı
- 18 Kayıtlı medyanın basılması ve çoğaltılması
- 19 Kok ve rafine petrol ürünleri imalatı
- 23 Diğer metalik olmayan mineral ürünlerin imalatı
- 26 Bilgisayar, elektronik ve optik ürünlerin imalatı
- 27 Elektrikli teçhizat imalatı
- 30 Diğer ulaşım araçlarının imalatı
- 32 Diğer imalatlar
- 33 Makine ve ekipmanların kurulumu ve onarımı
- 36 Suyun toplanması, arıtılması ve dağıtılması
- 37 Kanalizasyon
- 38 Atığın toplanması, ıslahı ve bertarafı; maddelerin geri kazanımı
- 39 İyileştirme faaliyetleri ve diğer atık yönetimi hizmetleri
- 42 Bina dışı yapıların inşaatı
- 50 Su yolu taşımacılığı
- 53 Posta ve kurye faaliyetleri
- 63 Bilgi hizmet faaliyetleri
- 66 Finansal hizmetler ve sigorta faaliyetleri için yardımcı faaliyetler
- 69 Hukuk ve muhasebe faaliyetleri
- 70 İdare merkezi faaliyetleri; idari danışmanlık
- 71 Mimarlık ve mühendislik; teknik test ve analiz
- 72 Bilimsel araştırma ve geliştirme
- 74 Diğer mesleki, bilimsel ve teknik faaliyetler
- 75 Veterinerlik hizmetleri
- 77 Kiralama ve leasing faaliyetleri
- 79 Seyahat acentesi, tur operatörü ve rezervasyon hizmetleri
- 80 Güvenlik ve soruşturma faaliyetleri
- 81 Binalar ile ilgili hizmetler ve çevre düzenlemesi
- 82 Büro yönetimi, büro destek ve diğer iş destek faaliyetleri
- 88 Barınacak yer sağlanmaksızın verilen sosyal yardım
- 90 Yaratıcı sanatlar, gösteri sanatları ve eğlence
- 91 Kütüphaneler, arşivler, müzeler ve diğer kültürel faaliyetler
- 92 Kumar ve müşterek bahis faaliyetleri
- 93 Spor faaliyetleri, eğlence ve dinlence faaliyetleri
- 94 Üye olunan kuruluşların faaliyetleri
- 95 Bilgisayarların, kişisel ve ev eşyalarının onarımı
- 96 Diğer hizmet faaliyetleri
- 97 Ev içi çalışan personelin işverenleri olarak hanehalklarının faaliyetleri
- 98 Hanehalklarının kendi kullanımlarına yönelik mal ve hizmet üretim faaliyetleri
- tesis-yonetimi Tesis yönetimi ve güvenlik hizmetleri
- yerel-yonetim Kamu hizmetleri ve yerel yönetimler
