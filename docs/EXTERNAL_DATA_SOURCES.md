# Dış veri kaynakları — Global Industry Intelligence

Doğrulama tarihi: 2026-12-02. Durum: **kod + deterministik test** (`tests/external-intel.test.ts` 22 test,
`tests/external-global.test.ts` 58 test). Tüm sağlayıcı testleri **sahte fetch** kullanır. Gerçek API anahtarıyla
canlı doğrulama **yapılmadı**: bu ortamda hiçbir sağlayıcı anahtarı yok ve canlı çağrı yapılmadı. Canlı doğrulama
bekleyen işler aşağıda listelidir.

Temel ilke: ABYS dünyadaki her API'yi bağlamak için değil, işletmenin kararını etkileyebilecek önemli gelişmeyi
tespit etmek için tasarlanır. Yöneticiye ham kayıt değil, kurumun sektörü/ülkesi/girdileri/yazılım envanteriyle
eşleşen en fazla 3–5 gelişme gösterilir.

## İlkeler

- Dış veri **karar bağlamıdır**: risk/fırsat sinyali, senaryo girdisi, tahmin bağlamı. Deterministik tahmin motoru
  (`src/lib/forecasting.ts`) dış veriden bağımsızdır; `/api/forecast` yanıtındaki `externalContext.numericForecastAffected`
  her zaman `false`'tur. Sayısal ağırlık ancak geçmiş veride backtest ve ölçülebilir başarı artışıyla verilebilir;
  şu an hiçbir dış faktör backtest edilmemiştir (senaryolarda `backtest.status = "not_backtested"`).
- Gözlemler mevcut `external_context_*` tablolarına **aday** olarak girer; kabul/red ve vaka bağlama mevcut insan
  inceleme akışındadır. İkinci bir paralel veri mimarisi yoktur.
- Dış kaynaklar kapalı/erişilemezken ABYS çalışır; `syncExternalProvider` hiçbir zaman fırlatmaz.
- Kaynak beyanı (başlık/özet) ile **ABYS çıkarımı** (etki yönü, kanal, sektör, ilgililik nedeni) API ve arayüzde ayrı
  alanlardır (`what.sourceStatement` / `abysInference`).
- Doğrulanmamış haber başlığı, resmî kayıt, resmî istatistik, ölçülmüş gözlem ve tahmin farklı kanıt düzeyleridir
  (`unverified_headline`, `official_record`, `official_statistic`, `observation`, `forecast`, `official_alert`).

## Lisans statüleri ve etkinleştirme kapısı

Her kaynak `src/lib/external/catalog.ts` içinde şu statülerden birini, kanıt bağlantısı ve doğrulama tarihiyle taşır:
`commercial_free`, `free_test_only`, `paid`, `business_license_required`, `legal_review`, `not_relevant`.
"Ücretsiz erişim" ile "ticari kullanım izni" ayrı alanlardır.

- Yalnızca `commercial_free` kaynaklar serbestçe etkinleştirilir.
- `legal_review` ve `business_license_required` kaynaklar `review_required` olarak işaretlenir; ayar API'si
  etkinleştirmeyi **409** ile reddeder, senkron istek yapmadan `license_review_required` ile atlanır. Operatörün
  hukuki onayı sunucu ortamında `ABYS_EXTERNAL_LICENSE_APPROVED=gdacs,eonet,…` ile verilir.
- `free_test_only`/`paid` ve ticari olmayan kaynaklar (OpenSky, Open-Meteo ücretsiz katman, ACLED) **engellidir**;
  onay listesiyle de açılamaz. Ücretli plan satın alınmadı.

## Kaynak tablosu

| Kaynak | Adaptör | Statü | Anahtar | Kota / hız (uygulanan) | Ne üretir |
|---|---|---|---|---|---|
| TCMB | kur modülü | legal_review* | — | günlük bülten | TRY kurları (`docs/FX_CONVERSION.md`) |
| Frankfurter (ECB) | kur modülü | commercial_free | — | — | TRY dışı referans kurlar |
| WeatherAPI.com | `weatherapi` | legal_review | `WEATHERAPI_API_KEY` | aylık 100.000; anlık cache ≤60 dk, tahmin ≤24 sa | lokasyon hava riski (tahmin) |
| GDELT DOC 2.0 | `gdelt` | commercial_free | — | ≥6 sn küresel aralık; canlı uç HTTP 429 | 10 kategori haber başlığı (doğrulanmamış) |
| World Bank WDI | `worldbank` | commercial_free | — | 7 gün önbellek | yıllık makro göstergeler |
| USGS Earthquake | `usgs` | commercial_free | — | 15 dk önbellek, 30 dk aralık | M≥eşik depremler (ölçülmüş gözlem) |
| NASA EONET v3 | `eonet` | internal_only | — | 2 sa önbellek; canlı API HTTP 500 | açık doğal olaylar |
| GDACS | `gdacs` | internal_only | — | 200/gün | Orange/Red afet uyarıları (canlı parser 8 olay işledi) |
| CISA KEV | `cisa_kev` | commercial_free (CC0) | — | 6 sa önbellek | envanterle eşleşen / fidye yazılımında kullanılan aktif istismarlar |
| NIST NVD 2.0 | `nvd` | commercial_free | `NVD_API_KEY` (isteğe bağlı) | anahtarsız 5/30 sn; anahtarla 50/30 sn | satıcı anahtar kelimesiyle KRİTİK CVE'ler |
| OSV.dev | `osv` | commercial_free | — | 5.000/gün | kurum yazılım bileşenlerindeki açıklar (kısıtlayıcı lisanslı kaynaklar hariç) |
| Eurostat | `eurostat` | commercial_free | — | 24 sa önbellek | sanayi üretimi, ÜFE, inşaat, HICP (yalnızca AB/EFTA/aday ülkeler) |
| U.S. EIA v2 | `eia` | commercial_free | `EIA_API_KEY` | 5.000/gün | Brent, WTI, jet yakıtı, dizel, Henry Hub |
| FAOSTAT | `faostat` | commercial_free | `FAOSTAT_ACCESS_TOKEN` | 1.000/gün | tahıl/ürün üretimi (yıllık) |
| openFDA Drug Shortages | `openfda` | commercial_free (CC0 1.0 varsayılan) | `OPENFDA_API_KEY` (isteğe bağlı) | anahtarsız 240/dk + 1.000/gün/IP; 100 kayıt/sayfa | ABD ilaç tedarik riski (Current + Unavailable/Limited Availability) |
| World Bank Pink Sheet | `pink_sheet` | legal_review | — | aylık XLSX; ham dosya kalıcı cache'e alınmaz | aylık emtia fiyat serileri ve endeksler (seçili/izinli seriler saklanır) |
| TED v3 | `ted` | commercial_free | — | 1.000/gün | CPV'ye göre kamu ihaleleri (canlı parser 5 ilan işledi) |
| EUR-Lex / CELLAR | `eurlex` | commercial_free | — | 500/gün | yaptırım, anti-damping, tarife, SKDM, mevzuat (canlı parser 5 kayıt işledi) |
| UN Comtrade | `comtrade` | internal_only | `COMTRADE_API_KEY` | 500/gün, 1/sn | yıllık ithalat/ihracat (tek iç kurum) |
| WTO Timeseries | `wto` | internal_only | `WTO_API_KEY` | 500/gün | ticaret istatistikleri (tek iç kurum, ticari olmayan test) |
| UNIDO | — | business_license_required | — | — | adaptör yok (ikincil yayım lisansı gerekir) |
| OpenSky / Open-Meteo / ACLED | — | engelli | — | — | ticari olmayan / yazılı izin |
| OECD, ECB Data Portal, NOAA NWS, ReliefWeb | — | aday / legal_review | — | — | sonraki dalga adayları |

\* TCMB EVDS3 koşulları EVDS Application/Web Service/MCP verisini kaynak göstererek üçüncü taraf kullanım ve yayımına
izin verir; başka ürün/yayında kullanıldığında bu veri nedeniyle kullanıcılara/abonelere ek ücret yansıtılamaz.
EVDS içindeki dış kaynaklı serilerin hakları ayrıca geçerlidir. ABYS FX modülü EVDS değil, TCMB günlük XML bültenini
(tcmb.gov.tr/kurlar/YYYYMM/DDMMYYYY.xml) okur. TCMB ana site koşulları ticari kullanımı yazılı izne tabi tutar;
EVDS koşullarının ayrı XML uç noktasına otomatik uygulandığı varsayılmaz. Günlük XML ticari kullanımı için yazılı
kapsam teyidi alınana kadar TCMB kaynağı legal_review kalır.

APILayer Marketplace'in 178 API'sinin tamamı ayrıca tarandı: [`APILAYER_CATALOG.md`](APILAYER_CATALOG.md). Ücretsiz ve
ticari kullanımı doğrulanmış API çıkmadı; entegre edilen APILayer API'si yok.

## Ortak sinyal modeli

`src/lib/external/signal.ts`: sağlayıcı, kaynak adı/URL, lisans/atıf, olay kategorisi (`EVENT_CATEGORIES`), sektörler,
ülkeler, coğrafya ve coğrafya dayanağı (`provider_field`/`coordinates`/`title_keyword`/`config`/`unknown`), emtialar,
yayın / olay / gözlem / alınma zamanı, geçerlilik, veri sıklığı, kanıt düzeyi, güven, temel ilgililik, etki yönü
(`risk`/`opportunity`/`mixed`/`unknown`), etki kanalları, muhtemel etki açıklaması ve orijinal kayıt referansı. Olay
zamanı bilinmiyorsa `eventAt = null`, `eventTimeKnown = false` olur ve güncel varsayılmaz. Hesaplanan değişimler
(`metric.changePct`) ABYS türevi olarak işaretlenir. `freshness()` sıklığa göre `fresh`/`aging`/`stale`/`expired` üretir.
Dönemsel serilerde yalnızca en güncel dönem gösterilir.

## Sektör etki haritası ve kurum maruziyeti

- `src/lib/external/sectors.ts`: NACE üzerine kurulu, genişletilebilir 20 sektör (tarım, gıda, enerji, petrol-gaz,
  savunma, havacılık, otomotiv, makine, kimya, inşaat-gayrimenkul, lojistik, finans-sigorta, perakende, sağlık-ilaç,
  teknoloji-telekom, madencilik-metal, turizm, tekstil, kamu-altyapı, genel imalat). Kategori → sektör etkileri
  (kanal + yön + not), CPV → sektör eşlemesi.
- Kurum maruziyeti (`external_org_exposure`, Migration 56): ülkeler, bölgeler, kritik girdiler, ürünler, tedarikçi ve
  müşteri ülkeleri, yazılım bileşenleri, satıcı/ürünler, ek sektörler. `GET/PUT /api/external-intel/exposure`.
  Sabit lokasyon veya sektör yoktur.
- İlgililik (`src/lib/external/intelligence.ts`): sektör (0,35), coğrafya (0,30), kritik girdi (0,15), sağlayıcı temel
  ilgililiği (0,20) ve envanter eşleşmesi bonusu; tazelik, kanıt düzeyi ve güvenle çarpılır. Her puanın nedenleri
  listelenir.

## Senaryo motoru

`src/lib/external/scenarios.ts`: tarım (kuraklık + tahıl üretimi + ihracat kısıtı), havacılık (jet yakıtı + çatışma +
hava + koridor), otomotiv (metal/enerji/ÜFE + ticaret kısıtı + üretim), inşaat (malzeme + enflasyon + iş gücü + afet),
lojistik (rota kesintisi + afet + yakıt + hacim), siber (envanter + KEV + NVD/OSV). Gerekli kanıt yuvaları dolmadıkça
sonuç üretilmez (`insufficient_data` + eksik kanıt listesi). Sonuç nitel risk düzeyi, kanıtlar, Temel/Olumsuz/Ağır
alternatifleri ve belirsizlik açıklamasıdır.

## Toplama, kota ve dayanıklılık

- Ortak fetcher (`adapters/context.ts`): paylaşılan önbellek → geri çekilmedeyse istek yok → küresel seri istek
  aralığı (DB-atomik) → günlük/aylık kota (DB-atomik sayaç, `consumeQuota`) → güvenli HTTP (zaman aşımı, boyut sınırı,
  yönlendirme yok, Content-Type/gövde doğrulaması, sır maskeleme).
- 429 (NVD için anahtarsız 403) ve 5xx/zaman aşımı/ağ hatası → üstel geri çekilme (30 sn × 2^n, en fazla 15 dk).
- Zamanlama kaynağın frekansına göredir (USGS 30 dk, GDACS 60 dk, EONET 3 sa, NVD 6 sa, KEV 12 sa, EIA/TED/EUR-Lex/OSV
  günlük, Eurostat/World Bank haftalık, FAOSTAT/Comtrade/WTO aylık). Mevcut zamanlayıcı (`/api/connectors/scheduler/run`,
  `ABYS_INPROCESS_SCHEDULER=1`) zamanı gelenleri atomik talep eder.
- Sağlık: kurumun son 5 çalışması ve sağlayıcı geri çekilme durumu → `healthy`/`degraded`/`down`/`unknown`.

## API ve arayüz

| Uç | İzin | Açıklama |
|---|---|---|
| `GET /api/external-intel/status` | `view_decisions` | sağlayıcı durumu, sağlık, kota, lisans, eksik yapılandırma, anahtar var/yok |
| `GET /api/external-intel/signals` | `view_decisions` | puanlanmış sinyaller + en önemli 3–5; `country`/`sector`/`category`/`provider` filtresi |
| `GET /api/external-intel/scenarios` | `view_decisions` | sektör senaryoları |
| `GET /api/external-intel/catalog` | `view_decisions` | kaynak kataloğu (statü, kota, maliyet, kanıt) |
| `GET/PUT /api/external-intel/exposure` | görüntüle / `ingest_data` | kurum maruziyet profili |
| `GET/PUT /api/external-intel/settings` | görüntüle / `ingest_data` | sağlayıcı yapılandırması (lisans kapısı) |
| `POST /api/external-intel/refresh` | `ingest_data` | kontrollü yenileme |
| `GET /api/external-intel/highlights`, `/weather` | `view_decisions` | panel kartı ve hava görünümü |

Arayüz: `/dashboard/external-sources` (İstihbarat / Kaynaklar / Maruziyet profili / Kaynak kataloğu). Tüm uçlar
`org_id`'yi oturumdan alır; sayfa açılışı dış API çağırmaz.

## Canlı doğrulama ve onay bekleyenler

- Anahtarlı canlı çağrı yapılmadı: WeatherAPI, EIA, FAOSTAT, Comtrade ve WTO. NVD anahtarsız HTTP 200 ile doğrulandı; anahtar isteğe bağlı ve yüksek kota içindir. openFDA da anahtarsız HTTP 200 ile doğrulandı.
- 2026-12-02 canlı parser doğrulaması: GDACS HTTP 200 / 8 olay / 0 reddedilen; TED v3 HTTP 200 / 5 ilan / 0 reddedilen; EUR-Lex CELLAR HTTP 200 / 5 kayıt / 0 reddedilen; NVD HTTP 200 / 1 CVE / 0 reddedilen; openFDA HTTP 200 / filtre toplamı 450; canlı adaptör geçici test DB'sine 449 tekil gözlem aldı (yinelenen kayıtlar birleştirildi).
- Pink Sheet 2026-11-03 tarihli aylık XLSX dosyası indirildi; Monthly Prices/Description sayfaları parser testiyle doğrulandı. Üçüncü taraf girdili seriler ayrı seri izni olmadan yapılandırılamaz.
- GDELT canlı DOC isteği tekrarlı HTTP 429 döndürdü; bu lisans değil, sağlayıcı hız sınırıdır. Adaptörün bekleme/geri çekilme koruması vardır. EONET canlı uç HTTP 500 HTML döndürdü; JSON biçimi doğrulanamadı.
- EIA seri kimlikleri (jet yakıtı, dizel, Henry Hub rotası) ve Eurostat parametreleri canlıda ayrıca teyit edilmeli. FAOSTAT jeton alma akışı operatöre bırakıldı.
- Hukuki teyit gerekenler: WeatherAPI saklama/expiry; EONET ve GDACS yeniden kullanım kapsamı; TCMB günlük XML bülteninin ticari kullanımı; Comtrade/WTO müşteri/ürün gösterimi; Pink Sheet üçüncü taraf kaynaklı seri hakları; APILayer'daki 6 satıcı.

## Kurum içi / deneysel kaynaklar (2026-12-02)

Aşağıdaki sağlayıcılar `internal_only` statüsündedir: EONET, GDACS, UN Comtrade ve WTO Timeseries. Adaptörleri mevcut olsa da varsayılan olarak kapalıdır. Yalnızca tek iç kurum için şu üç sunucu ortam değişkeni birlikte tanımlanırsa açılabilir: `ABYS_EXTERNAL_INTERNAL_MODE=1`, `ABYS_EXTERNAL_INTERNAL_ORG_ID=<tek iç kurumun ID'si>`, `ABYS_EXTERNAL_INTERNAL_PROVIDERS=eonet,gdacs,comtrade,wto`. `org_id` oturumdan doğrulanır; diğer tenant'lar kullanamaz. Bu mod varsayılan olarak kapalıdır ve üretim/müşteri dağıtımı için değildir.

- **UN Comtrade:** UNSD, iç kullanımı aynı kurumsal birimin personelinin yararına kullanım olarak tanımlar; kurum dışına veri yayımı bu tanıma girmez. Kaynak `UN Comtrade` olarak belirtilir. Müşteri/harici tenant gösterimi, dış rapor/API, ticari ürün geliştirme/dağıtım veya başka kuruma aktarım öncesi yazılı UNSD izni gerekir. Ücretsiz kayıt/API anahtarı gerekir.
- **WTO:** güncel şartlar ticari kullanımı yalnızca ücret almaya indirgemez; ticari bir ürünü/hizmeti desteklemek veya geliştirmek de ticari kullanım sayılabilir. Yeniden dağıtım önceden yazılı onay olmadan yasaktır. Bu kaynak yalnızca iç kurumda ticari olmayan araştırma/test için; ABYS'nin ticari ürün geliştirmesine/dağıtımına geçmeden önce WTO'dan yazılı izin alınmalıdır.
- **GDACS:** API quickstart kaynak adıyla atıf ister. Otomatik uyarılar hatalı/gecikmeli olabilir; resmî makam uyarılarını geçersiz kılamaz ve karar öncesi doğrulanmalıdır.
- **NASA EONET:** yalnızca olay metaverisi ve özgün kaynak bağlantıları alınır; olayların özgün kaynakları kendi şartlarına tabidir. Görsel/layer verisi kopyalanmaz. NASA onayı ima edilmez.

**Diğer bekleyenler:** WeatherAPI güncel şartları ücretsiz kullanıcıya adla atıfla kullanım hakkı verir; ancak anlık veri en fazla 60 dakika, tahmin 24 saat cache edilebilir ve abonelik süresi sonrasında saklanamaz. ABYS'nin değiştirilemez gözlem kayıtları için retention/expiry düzenlemesi tamamlanmadığından WeatherAPI `review_required` tutulur. Son kullanıcıya gösterilirse zorunlu hava güvenliği feragat metni görünmelidir. TCMB EVDS yeniden kullanım koşulları güncel olarak doğrulandı; ancak mevcut günlük XML kur dosyası ayrı site koşullarına tabi olduğundan yazılı ticari kapsam teyidi bekler. APILayer'daki altı `legal_review` satıcının koşulları doğrulanmadığından bu iç-kullanım geçidiyle açılmaz.

**Anahtar durumu:** `.env.example` içinde WeatherAPI, EIA, FAOSTAT, NVD, Comtrade, WTO ve isteğe bağlı openFDA için boş anahtar yer tutucuları vardır. Bu çalışma sırasında gerçek anahtar değerleri eklenmedi. NVD ve openFDA anahtarsız düşük kota sınırında çalışabilir.


Yeni adaptörler (2026-12-02): openFDA Drug Shortages, varsayılan CC0 1.0 lisansı ve tıbbi karar feragatiyle commercial_free olarak eklendi. Yalnızca Current + Unavailable/Limited Availability kayıtları sinyale dönüşür; 100 kayıt/sayfa ve 5 sayfa/çalıştırma sınırı vardır, toplam daha yüksekse senkron sonucu kısmi işaretlenir. Pink Sheet aylık XLSX adaptörü eklendi ancak legal_review durumundadır. Varsayılan yalnızca Description sayfasında World Bank tek kaynak görünen üç seri seçilidir; üçüncü taraf girdili seri için hem ABYS_EXTERNAL_LICENSE_APPROVED=pink_sheet hem de ABYS_EXTERNAL_PINK_SHEET_SERIES_APPROVED=aluminum,copper,iron_ore,urea,maize,wheat_us_hrw (yalnızca yazılı izni doğrulanan üçüncü taraf serileri) gerekir. Bu teknik kapılar yazılı izin yerine geçmez.
