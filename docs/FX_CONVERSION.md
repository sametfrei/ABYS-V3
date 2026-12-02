# Çoklu para birimi ve kur dönüşümü

Sektörel İstihbarat araçları bağlı veriyle çalışırken yabancı para birimli kayıtlar artık dışlanmaz; kurumun
baz para birimine **seçili sağlayıcının işlem tarihi için yayımladığı kurla** dönüştürülür. Kaynak kayıtlar hiçbir zaman değiştirilmez.

## Kaynak
- Varsayılan sağlayıcı: **T.C. Merkez Bankası günlük döviz kurları** — `https://www.tcmb.gov.tr/kurlar/YYYYMM/DDMMYYYY.xml`
  (resmî, API anahtarı gerektirmez). Hafta sonu ve resmî tatilde dosya yoktur (HTTP 404 → "bülten yok").
- İkinci sağlayıcı: **ECB euro referans kurları** (`provider: "ecb"`) — ECB Data Portal SDMX API
  (`https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A?startPeriod=…&endPeriod=…&format=csvdata`, anahtarsız).
  EUR bazlıdır (`quoteCurrency = EUR`); kurlar "1 EUR = x yabancı para" biçiminde yayımlanır, burada EUR cinsinden birim kura (1/x) çevrilir.
  **Kur türü `reference`'tır: ECB'nin tek, gösterge niteliğindeki günlük referans kurudur. TCMB döviz alış/satış kuru ya da bankanın gerçek
  işlem kuru değildir ve öyle sunulmaz.** ECB tek kur yayımladığından alış/satış ayrımı yoktur: ayardaki tür sağlayıcıda yoksa
  (`effectiveRateType`) `reference` kullanılır ve sonuçta/notta gerçek tür yazılır. ECB'nin yayımlamadığı para birimi için kur uydurulmaz
  (`missing`). Hafta sonu ve TARGET tatilinde veri yoktur (404/204/boş → "bülten yok"). Seçim kuralları (önceki bülten, bayatlık, projected)
  sağlayıcıdan bağımsız aynıdır. Not: ECB adapter'ı birim testlerle (sahte fetch, SDMX CSV fikstürü) doğrulandı; canlı ECB yanıtına karşı
  bu oturumda doğrulanmadı (ağ komutları kısıtlıydı) — ilk canlı kullanımda `GET /api/fx/rate` ile kontrol edin.
- Üçüncü sağlayıcı: **Frankfurter v2 karma orta referans kurları** (`provider: "frankfurter"`) —
  `GET https://api.frankfurter.dev/v2/rates?date=YYYY-MM-DD&base=EUR&expand=providers&quotes=<izinli kodlar>` (anahtarsız, SLA yok; v1 kullanımdan kalkmıştır).
  Süzme: adaptör önce `GET /v2/currencies?scope=all` kataloğunu (sağlayıcı örneği başına bir kez; hata olursa önbellek temizlenir) okur; `scope=all` tedavülden kalkmış tarihsel ISO kodlarını da kapsar. Yalnız
  `type = currency` + ISO alfa (3 harf) + ISO sayısal (3 rakam) kodlu kayıtları izin listesine alır; **kripto (ör. AAVE, ADA) ve maden (ör. XAU) hariç tutulur**.
  `quotes` yalnız bu sıralı listeyle istenir; listede olmayan satır gelirse yanıt reddedilir.
  EUR bazlıdır; yanıt `{date, base, quote, rate, providers?}` dizisidir ("1 EUR = rate yabancı para"), burada 1/rate olarak EUR cinsinden
  birim kura çevrilir. Kur türü `reference`'tır: birden çok kaynağın **harmanlanmış orta kuru**dur — alış/satış (bid/ask) içermez, canlı
  işlem kuru ya da banka icra kuru DEĞİLDİR. Ayrıştırıcı katıdır: tarih/baz/para birimi kodu/kur değeri bozuksa hata verir, eksik para birimi
  için kur uydurulmaz; EUR özdeşlik satırı saklanmaz. 404/204/boş dizi → "bülten yok".
  `expand=providers` ile gelen kaynak katkıları (`key`, gözlem `date`, ham `rate`, `excluded`) **para birimi başına** `fx_rates.provider_details`
  (JSONB, boş bırakılabilir; Migration 54, yıkıcı değil) alanında saklanır ve `FxLookup.providerDetails` → dönüştürülmüş kaydın `__fx.providerDetails`
  alanına taşınır (TCMB/ECB satırlarında alan yoktur). API kataloğu ve 30.11.2026 kur yanıtı 01.12.2026 tarihinde canlı olarak kontrol edildi; otomatik adapter testleri yine de sahte fetch/fixtür kullanır. Örneğin 31.12.2001 tarihinde DEM satırı da döndü. Katkı kayıtlarında `excluded: true` kaynakları harmana dahil edilmiş saymayız; yalnız denetim izi olarak saklarız. Frankfurter'ın harman oranı ticari kullanım için sunulsa da tekil katkı verilerinin yeniden dağıtımı ilgili kaynakların kullanım koşullarına tabidir.
- Sağlayıcı ayrımı: **TCMB** = döviz alış/satış (TRY); **ECB** = resmî euro referans kuru (EUR); **Frankfurter** = karma orta referans (EUR).
  Her sağlayıcının kendi ABYS önbelleği vardır; doğrudan TCMB ve ECB kayıtları Frankfurter önbelleğine karışmaz. Bununla birlikte Frankfurter kendi harmanının kaynak katkıları arasında TCMB ve ECB gibi kurumları içerebilir; bunlar ayrı Frankfurter serisinin bileşenleridir. Varsayılan (ve fiilî) yönlendirme için bkz. "Otomatik sağlayıcı yönlendirmesi".
- Mimari sağlayıcıdan bağımsızdır: `FxProvider` arayüzü (`src/lib/fx/types.ts`). Yeni sağlayıcı = `fetchBulletin(date)` uygulaması.
- `ABYS_FX_PROVIDER=none` kuru kapatır (hava boşluklu kurulum, testler). Kapalıyken yabancı para birimli kayıtlar
  "kur bulunamadı" notuyla dışlanır; **hiçbir sabit/örnek kur kullanılmaz**.

## Otomatik sağlayıcı yönlendirmesi (kullanıcı sağlayıcı seçmez)
Sağlayıcı **kur çiftine göre** otomatik seçilir (`resolveProviderForPair`):

| Çift | Sağlayıcı | Kur türü |
|---|---|---|
| TRY içeren her çift (USD/TRY, TRY/EUR, GBP/TRY …) | **TCMB** | `forex_buying` / `forex_selling` (ayardaki `rateType`) |
| TRY içermeyen yabancı para çifti (USD/EUR, JPY/CHF …) | **Frankfurter** | yalnızca `reference` |

- Frankfurter kuru **yalnızca `reference`** olarak sunulur (karma orta referans kuru); alış/satış, canlı piyasa veya banka işlem kuru
  gibi gösterilmez. Not metni bunu açıkça söyler.
- Sağlayıcı bulunamazsa (`ABYS_FX_PROVIDER=none`), kur eskiyse (`stale`) veya yayımlanmış kur yoksa **kur uydurulmaz**; kayıt dışlanır ve sebep yazılır.
- Aynı analizde birden çok sağlayıcı kullanılırsa `provenance.fx` özeti bunları **ayrı ayrı** gösterir: `pairs[]` her satırda
  `provider`, `rateType`, bülten tarih aralığı/no, kur aralığı ve kayıt sayısını taşır; üst düzey `provider` alanı kullanılanları
  `frankfurter + tcmb` gibi listeler. Her dönüştürülen kayıtta `__fx` (sağlayıcı, kur türü, bülten tarihi/no, orijinal tutar) bulunur.
- **Kur geçmişi yenileme** (`POST /api/fx/refresh`) her iki sağlayıcının bültenlerini yükler (bütçe sağlayıcılar arasında bölünür);
  yanıt `providers[]` ile sağlayıcı başına sonucu verir.
- **Ayar API'si** (`GET /api/fx/settings`) `automaticRouting` nesnesiyle bu mantığı açıklar. **Geriye dönük uyumluluk:** eski `provider`
  alanı hâlâ kabul edilir ve saklanır, `provider`/`providerAvailable` alanları aynı adla döner (`"automatic"`), fakat yönlendirmeyi
  değiştirmez (`legacyProviderIgnored: true`). `rateType` yalnızca TCMB çiftlerine uygulanır; ECB/Frankfurter için `reference` kullanılır.

## Kurum ayarları (`/api/fx/settings`, tablo `fx_settings`)
| Ayar | Varsayılan | Anlamı |
|---|---|---|
| `baseCurrency` | TRY | Analizlerin dönüştürüldüğü para birimi |
| `provider` | `tcmb` | `tcmb`, `ecb` veya `frankfurter` (isteğe bağlı; `ABYS_FX_PROVIDER` ortam değişkeni önceliklidir) |
| `rateType` | `forex_buying` | TCMB döviz alış (alternatif: döviz satış); ECB ve Frankfurter için yalnızca `reference` |
| `maxStalenessDays` | 10 | İşlem tarihinden bu kadar günden eski bülten kullanılmaz (uzun bayram tatillerini karşılar) |
| `sameDayRule` | false | false: işlem tarihinden ÖNCEKİ son bülten; true: aynı günün bülteni de kabul |

Ayar değişikliği yalnızca sonraki analizleri etkiler; kaydedilmiş analiz sonuçları ve kaynak kayıtlar değişmez. Güncelleme
`ingest_data` izni ister ve denetim kaydı (`fx_settings_updated`) düşer.

## Kur seçim kuralı
1. İşlem tarihi `d` için kesim tarihi `d−1` (aynı gün kuralı açıksa `d`).
2. Kesim tarihine kadar yayımlanmış **en son bülten** kullanılır. Cumartesi/pazar/pazartesi → cuma bülteni; resmî tatil → önceki iş günü.
3. Bülten işlem tarihinden `maxStalenessDays`'ten eskiyse **kullanılmaz** (`stale`); hiç kur yoksa `missing`. İkisinde de kayıt
   analizden dışlanır ve sonuçta açık uyarı verilir.
4. **Geçmiş tarihli işlem asla güncel kurla dönüştürülmez.** Gelecek tarihli (planlanan) hareket için en son bülten kullanılır
   ve "tahmini dönüşüm" olarak işaretlenir (`projected`).
5. Çapraz kur: `A→B = (A→TRY) / (B→TRY)`. Birim çarpanı (ör. JPY 100) kaydedilirken birim başına kura indirgenir.
6. Tarihi olmayan yabancı para birimli kayıt dışlanır (kur seçilemez). Para birimi boş kayıt baz para biriminde kabul edilir (notla bildirilir).
7. Stok değerleme, vardiya saatlik maliyeti, nakit/banka bakiyesi gibi **anlık değerler** bugünün bülteniyle; toplulaştırılmış proje
   tutarları proje başlangıç tarihindeki kurla (yaklaşık, notla) dönüştürülür.

## Orijinal tutar ve izlenebilirlik
- `connector_records` içindeki orijinal tutar ve para birimi **değişmez**.
- Dönüştürülmüş kopyada alan başına orijinal değer, kur, bülten tarihi/no, kur türü ve sağlayıcı `__fx` altında tutulur.
- Her analiz sonucunun `provenance.fx` alanı (solution_runs.result) şunları saklar: sağlayıcı, kur türü, kurallar, dönüşen kayıt
  sayısı, çift başına kur aralığı ve bülten tarih/no aralığı, orijinal para birimi toplamları, dışlanan kayıt sayıları.
- Alacak riskinde tahsilat faturanın kendi para biriminde düşülür; dönüştürülen faturada **ödenen oran** korunur (kur farkı
  yapay kalıntı üretmez). Farklı para birimli tahsilat eşlenmez ve bildirilir.

## Yuvarlama ve hassasiyet
Kurlar bülten hassasiyetinde (TCMB 4 ondalık) `NUMERIC(24,10)` saklanır; dönüştürülen tutar **kayıt başına iki ondalığa,
sıfırdan uzağa yarım yukarı** yuvarlanır; toplamlar yuvarlanmış kayıtların toplamıdır.

## Bülten alımı
- Bülten, analiz sırasında önbellekte yoksa alınır (hafta sonları ağa gitmeden "yok" işaretlenir; hata alınan günler kaydedilmez, tekrar denenir).
- Tek analizde en fazla 60 bülten alınır; geçmiş uzunsa kalanı sonraki çalıştırmada tamamlanır (notla bildirilir).
  Geçmişi önceden yüklemek için: `POST /api/fx/refresh {"from":"YYYY-AA-GG"}` (≤120 bülten/çağrı, `ingest_data`).
- `GET /api/fx/rate?from=USD&date=2026-11-27` seçilen kuru ve kaynağını gösterir (şeffaflık).

## TCMB veri kullanım koşulları (ayrı kapsam)

TCMB'nin EVDS3 güncel koşulları, EVDS Application, EVDS Web Service ve EVDS MCP üzerinden sunulan verilerin
kaynak gösterilerek üçüncü kişilerce kullanılmasına ve yayımlanmasına izin verir. Bu veri başka bir ürün/yayında
ticari veya ticari olmayan amaçla kullanılsa bile sırf bu veri nedeniyle kullanıcıya/aboneye ek ücret yansıtılamaz.
EVDS içeriğindeki dış kaynaklardan temin edilmiş seriler için ilgili dış sağlayıcının hakları ayrıca geçerlidir.

ABYS bu FX modülünde EVDS web servisini kullanmaz; TCMB'nin günlük XML bültenini doğrudan
https://www.tcmb.gov.tr/kurlar/YYYYMM/DDMMYYYY.xml üzerinden okur. TCMB ana site kullanım şartları,
sitedeki bilgilerin ticari kullanımını yazılı izne tabi tutar. EVDS'nin ayrı yeniden kullanım izninin günlük XML
bültenine de otomatik uygulandığı varsayılmamalıdır. Bu nedenle TCMB günlük XML kaynağı için ticari ABYS
kullanımı öncesinde TCMB'den yazılı kapsam teyidi gerekir; katalog statüsü legal_review kalır.

Resmî metinler:
- EVDS Türkçe kullanım şartları: https://evds3.tcmb.gov.tr/igmevdsms-dis/documents/showDocument?docId=18
- EVDS İngilizce kullanım şartları: https://evds3.tcmb.gov.tr/igmevdsms-dis/documents/showDocument?docId=21
- TCMB ana site kullanım şartları: https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB%2BTR/Bottom%2BMenu/Diger

## Bilinen sınırlar
- Sağlayıcılar: TCMB, ECB ve Frankfurter (SLA yok; ticari kullanım izinli; v2 karma kur. Kaynak katkılarının yeniden dağıtımında her kaynağın kendi kullanım koşulları geçerlidir). Çapraz kurlar sağlayıcının baz para birimi (TRY/EUR/EUR) üzerinden hesaplanır (TCMB'nin çapraz kur sütunları kullanılmaz). Sağlayıcı değişince bülten önbelleği sağlayıcıya göre ayrıdır; kurlar karıştırılmaz.
- Resmî tatil takvimi tutulmaz; tatil, bültenin yokluğundan (404) anlaşılır.
- Banka kaynak verisi (dekont/ekstre işlem kuru) olmadan gerçekleşmiş kur **uydurulmaz**; bankanın/ödeme gününün gerçek işlem kuru alanı ancak banka verisi içe aktarılırsa eklenebilir (henüz yok). Bankalarla yapılan gerçek işlem kuru bülten kurundan farklı olabilir; bu bir muhasebe/vergi kuru değil, analiz kuru bilgisidir.
