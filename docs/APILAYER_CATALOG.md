# APILayer Marketplace — tam tarama ve ABYS uygunluk kaydı

Doğrulama tarihi: **2026-12-02**. Kaynak: `https://marketplace.apilayer.com/` (katalog 178 sonuç). Makine okunur kayıt: [`docs/data/apilayer-catalog.json`](data/apilayer-catalog.json).

## Yöntem

- Katalog listesi marketplace'in kendi liste uç noktasından (`/get-api-data?view_by=list`) alındı: **178 API** (60 APILayer'da barındırılan ürün + 118 dış sağlayıcı listelemesi). Kart kimlikleri iki ayrı numaralandırma kullandığından kayıtlar ada göre tekilleştirildi (178 tekil ad).
- Her API'nin marketplace detay sayfası indirildi; plan adları, fiyatları ve istek kotaları sayfadan ayrıştırıldı. Listeleme kayıtlarında marketplace'te plan bilgisi yoktur.
- Ticari kullanım hakkı için resmî şartlar okundu: APILayer Marketplace Terms of Use (§3.1(a): üçüncü taraf API'ler **satıcının şartlarına** tabidir; APILayer satıcı şartlarından sorumlu değildir) ve APILayer Master SaaS Subscription Agreement (§16 Freeware: ücretsiz sunulan hizmet **yalnızca müşterinin kendi test ve değerlendirmesi** içindir; ticari lisans/abonelik alındığında sözleşmenin geri kalanı uygulanır).
- Önemli ürünlerin kendi ürün sayfaları ayrıca kontrol edildi: aviationstack ve positionstack ücretsiz planı sayfada açıkça **"Non-Commercial Use"**; marketstack/mediastack/weatherstack/fixer/coinlayer/exchangerate.host ücretsiz planı 100 istek/ay.
- **Hiçbir hesap açılmadı, abonelik alınmadı, ödeme yapılmadı, API anahtarı kullanılmadı.** Canlı API çağrısı yapılmadı.

## Sonuç özeti

| Statü | Sayı | Anlamı |
|---|---:|---|
| `commercial_free` | 0 | Ücretsiz ve ticari kullanım resmî olarak doğrulandı |
| `free_test_only` | 12 | Ücretsiz plan yalnızca test/değerlendirme veya ticari olmayan kullanım |
| `paid` | 1 | Ticari kullanım ücretli plan ister |
| `business_license_required` | 0 | Ayrı ticari lisans/yazılı izin |
| `legal_review` | 6 | Satıcı şartları doğrulanamadı; hukuki inceleme |
| `not_relevant` | 159 | ABYS'nin sektörel karar istihbaratı için yeterli değer yok |

- İncelenen: **178 / 178**. ABYS için ilgili bulunan (not_relevant dışı): **19**.
- **Ticari kullanıma ücretsiz uygun (commercial_free): 0.** APILayer'ın kendi ürünlerinde ücretsiz plan SaaS §16 gereği test/değerlendirme kapsamındadır; üçüncü taraf satıcıların şartları bu taramada doğrulanamadı.
- **ABYS'ye entegre edilen APILayer API sayısı: 0.** Ücretsiz-ticari kullanım hakkı doğrulanmadığı ve ücretli plan satın alınmadığı için adaptör yazılmadı. İlgili ihtiyaçlar ücretsiz-ticari resmî kaynaklarla karşılandı (kur: TCMB/Frankfurter; haber: GDELT; hava: WeatherAPI; açıklar: OSV/NVD/CISA KEV).
- Ücretli olanlar silinmedi: aşağıdaki ilgili listede satın alma kararı için gerekçeleriyle duruyor.

## ABYS için ilgili API'ler (ayrıntılı)

### World News API — `legal_review`

| Alan | Değer |
|---|---|
| Sağlayıcı | Üçüncü taraf satıcı (LLC; APILayer ticari ajan) |
| Katalog kategorisi / türü | News / APILayer'da barındırılan |
| Veri | The World News API gives you access to thousands of news sources in over 50 languages from over 150 countries. News are semantically tagged allowing for semantic news search like never before. |
| Etkilenebilecek sektörler | tüm sektörler (haber) |
| Üretebileceği sinyal | Haber tabanlı risk (doğrulanmamış) |
| Ücretsiz kota | 1,500 istek/gün |
| Güncellik / geçmiş | Gerçek zamanlı |
| Kapsam | Küresel, 50+ dil |
| Ticari kullanım | Satıcı şartlarına tabi (Marketplace §3.1(a)); ABYS bu taramada satıcı şartını doğrulamadı. |
| Saklama / önbellek / müşteriye gösterim | Satıcı şartlarına tabi; doğrulanmadı. |
| Yeniden dağıtım / atıf | Satıcı şartlarına tabi; doğrulanmadı. |
| Anahtar / entegrasyon | API anahtarı (APILayer hesabı) — başlık 'apikey' |
| Bağlantılar | https://marketplace.apilayer.com/world_news-api, https://worldnewsapi.com/, https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use |
| ABYS önceliği | orta — Üçüncü taraf satıcı (Marketplace §3.1(a) satıcı şartları); satıcının ticari/saklama şartları doğrulanmadı. |
| Doğrulama | 2026-12-02 |

### Checkiday - National Holiday API — `legal_review`

| Alan | Değer |
|---|---|
| Sağlayıcı | Westy92 LLC |
| Katalog kategorisi / türü | Business / APILayer'da barındırılan |
| Veri | Industry-leading Holiday API. Over 5,000 holidays and thousands of descriptions. Trusted by the World’s leading companies. |
| Etkilenebilecek sektörler | retail_consumer, logistics, tourism |
| Üretebileceği sinyal | Ülke tatili → talep/operasyon takvimi |
| Ücretsiz kota | 100 istek/gün |
| Güncellik / geçmiş | Yıllık takvim |
| Kapsam | Küresel tatiller |
| Ticari kullanım | Satıcı şartlarına tabi (Marketplace §3.1(a)); ABYS bu taramada satıcı şartını doğrulamadı. |
| Saklama / önbellek / müşteriye gösterim | Satıcı şartlarına tabi; doğrulanmadı. |
| Yeniden dağıtım / atıf | Satıcı şartlarına tabi; doğrulanmadı. |
| Anahtar / entegrasyon | API anahtarı (APILayer hesabı) — başlık 'apikey' |
| Bağlantılar | https://marketplace.apilayer.com/checkiday-api, https://www.checkiday.com/, https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use |
| ABYS önceliği | orta — Satıcı Westy92 LLC şartları doğrulanmadı. |
| Doğrulama | 2026-12-02 |

### Fixer API — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Currency / APILayer'da barındırılan |
| Veri | Foreign exchange rates and currency conversion JSON API. |
| Etkilenebilecek sektörler | finance_insurance, retail_consumer |
| Üretebileceği sinyal | Kur riski/maliyet kanalı |
| Ücretsiz kota | 100 istek/gün |
| Güncellik / geçmiş | Saatlik (ücretsiz plan), tarihsel 1999– |
| Kapsam | 170+ döviz |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | API anahtarı (APILayer hesabı) — başlık 'apikey' |
| Bağlantılar | https://marketplace.apilayer.com/fixer-api?utm_source=apilayermarketplace&utm_medium=featured, https://fixer.io/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — ABYS'de TCMB/Frankfurter otomatik kur yönlendirmesi zaten var; ticari kullanım ücretli plan ister. |
| Doğrulama | 2026-12-02 |

### Exchange Rates Data API — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Currency / APILayer'da barındırılan |
| Veri | Real-Time, Intraday & Historical Market Data API. |
| Etkilenebilecek sektörler | finance_insurance |
| Üretebileceği sinyal | Kur riski |
| Ücretsiz kota | 100 istek/gün |
| Güncellik / geçmiş | Gerçek zamanlı/tarihsel |
| Kapsam | 170+ döviz |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | API anahtarı (APILayer hesabı) — başlık 'apikey' |
| Bağlantılar | https://marketplace.apilayer.com/exchangerates_data-api?utm_source=apilayermarketplace&utm_medium=featured, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — Mevcut FX modülüyle örtüşür; ücretsiz plan yalnızca değerlendirme. |
| Doğrulama | 2026-12-02 |

### Currency Data API — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Currency / APILayer'da barındırılan |
| Veri | Reliable Exchange Rates & Currency Conversion for your Business. |
| Etkilenebilecek sektörler | finance_insurance |
| Üretebileceği sinyal | Kur riski |
| Ücretsiz kota | 100 istek/gün |
| Güncellik / geçmiş | Gerçek zamanlı/tarihsel |
| Kapsam | 168 döviz |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | API anahtarı (APILayer hesabı) — başlık 'apikey' |
| Bağlantılar | https://marketplace.apilayer.com/currency_data-api?utm_source=apilayermarketplace&utm_medium=featured, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — Mevcut FX modülüyle örtüşür. |
| Doğrulama | 2026-12-02 |

### Finance News API — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | News / APILayer'da barındırılan |
| Veri | Real-time Finance News API using the JSON payload to extract dynamic financial data. |
| Etkilenebilecek sektörler | finance_insurance |
| Üretebileceği sinyal | Finansal haber riski (doğrulanmamış başlık) |
| Ücretsiz kota | 100 istek/gün |
| Güncellik / geçmiş | Gerçek zamanlı |
| Kapsam | Küresel |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | API anahtarı (APILayer hesabı) — başlık 'apikey' |
| Bağlantılar | https://marketplace.apilayer.com/financelayer-api?utm_source=apilayermarketplace&utm_medium=featured, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | orta — GDELT'e ek finans odaklı haber; ticari kullanım ücretli. |
| Doğrulama | 2026-12-02 |

### Geography API — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Geolocation / APILayer'da barındırılan |
| Veri | Searchable database of countries, cities, calling codes, currencies and a lot more. |
| Etkilenebilecek sektörler | — |
| Üretebileceği sinyal | Referans veri (ülke/şehir/para birimi) |
| Ücretsiz kota | 30,000 istek/gün |
| Güncellik / geçmiş | Statik |
| Kapsam | Küresel |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | API anahtarı (APILayer hesabı) — başlık 'apikey' |
| Bağlantılar | https://marketplace.apilayer.com/geo-api, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — Coğrafya eşlemesi için yardımcı; sinyal üretmez. |
| Doğrulama | 2026-12-02 |

### Transport for London Unified API — `legal_review`

| Alan | Değer |
|---|---|
| Sağlayıcı | Üçüncü taraf: Transport for London Unified |
| Katalog kategorisi / türü | Transport / Listeleme (dış sağlayıcı) |
| Veri | Our unified API brings together data across all modes of transport into a single RESTful API. |
| Etkilenebilecek sektörler | logistics, retail_consumer |
| Üretebileceği sinyal | Londra ulaşım kesintisi |
| Ücretsiz kota | Marketplace sayfasında belirtilmemiş |
| Güncellik / geçmiş | Gerçek zamanlı |
| Kapsam | Londra |
| Ticari kullanım | Marketplace'te plan yok; satıcının kendi sitesi ve şartları geçerli; doğrulanmadı. |
| Saklama / önbellek / müşteriye gösterim | Satıcı şartlarına tabi; doğrulanmadı. |
| Yeniden dağıtım / atıf | Satıcı şartlarına tabi; doğrulanmadı. |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/transport_for_london_unified-api, https://api-portal.tfl.gov.uk/, https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use |
| ABYS önceliği | düşük — Yalnızca Londra; TfL açık veri lisansı bu taramada doğrulanmadı. |
| Doğrulama | 2026-12-02 |

### Snyk API — `paid`

| Alan | Değer |
|---|---|
| Sağlayıcı | Üçüncü taraf: Snyk |
| Katalog kategorisi / türü | Open Source / Listeleme (dış sağlayıcı) |
| Veri | The Snyk API allows programmatic access to security scanning, monitoring, and management of vulnerabilities in open-source code, containers, and infrastructure. |
| Etkilenebilecek sektörler | tech_telecom |
| Üretebileceği sinyal | Yazılım bağımlılık açıkları |
| Ücretsiz kota | Marketplace sayfasında belirtilmemiş |
| Güncellik / geçmiş | Sürekli |
| Kapsam | Açık kaynak ekosistemleri |
| Ticari kullanım | Marketplace'te plan yok; satıcının kendi sitesi ve şartları geçerli; doğrulanmadı. |
| Saklama / önbellek / müşteriye gösterim | Satıcı şartlarına tabi; doğrulanmadı. |
| Yeniden dağıtım / atıf | Satıcı şartlarına tabi; doğrulanmadı. |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/snyk-api, https://docs.snyk.io/snyk-api, https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use |
| ABYS önceliği | düşük — API erişimi Snyk ücretli planlarındadır; OSV.dev ücretsiz-ticari alternatif olarak entegre. |
| Doğrulama | 2026-12-02 |

### CIS Automotive API — `legal_review`

| Alan | Değer |
|---|---|
| Sağlayıcı | Üçüncü taraf: CIS Automotive |
| Katalog kategorisi / türü | Vehicle / Listeleme (dış sağlayıcı) |
| Veri | The Auto Dealer Data API offers automotive inventory, pricing, and dealership data for integration into applications. |
| Etkilenebilecek sektörler | automotive |
| Üretebileceği sinyal | ABD bayi stok/fiyat → otomotiv talep sinyali |
| Ücretsiz kota | Marketplace sayfasında belirtilmemiş |
| Güncellik / geçmiş | Günlük |
| Kapsam | ABD |
| Ticari kullanım | Marketplace'te plan yok; satıcının kendi sitesi ve şartları geçerli; doğrulanmadı. |
| Saklama / önbellek / müşteriye gösterim | Satıcı şartlarına tabi; doğrulanmadı. |
| Yeniden dağıtım / atıf | Satıcı şartlarına tabi; doğrulanmadı. |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/cis_automotive-api, https://autodealerdata.com/, https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use |
| ABYS önceliği | orta — Yalnızca ABD; satıcı şartları ve fiyatlandırma doğrulanmadı. |
| Doğrulama | 2026-12-02 |

### Aviationstack — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Geolocation / Listeleme (dış sağlayıcı) |
| Veri | Free, Real-time Flight Status & Global Aviation Data API |
| Etkilenebilecek sektörler | aviation, logistics, tourism |
| Üretebileceği sinyal | Uçuş iptal/gecikme operasyon riski |
| Ücretsiz kota | Ürün sitesinde 100 istek (ticari olmayan) |
| Güncellik / geçmiş | Gerçek zamanlı |
| Kapsam | Küresel uçuşlar |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/aviationstack-api?utm_source=apilayermarketplace&utm_medium=featured, https://aviationstack.com/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | yüksek (lisans çözülürse) — Havacılık senaryosu için değerli; ücretsiz plan sayfada açıkça 'Non-Commercial Use'. |
| Doğrulama | 2026-12-02 |

### Coinlayer — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Finance / Listeleme (dış sağlayıcı) |
| Veri | Real-time Crypto Currency Exchange Rates JSON Rest API |
| Etkilenebilecek sektörler | finance_insurance |
| Üretebileceği sinyal | Kripto kur oynaklığı |
| Ücretsiz kota | Ürün sitesinde 100 istek/ay |
| Güncellik / geçmiş | Saatlik (ücretsiz) |
| Kapsam | 385+ kripto |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/coinlayer-api?utm_source=apilayermarketplace&utm_medium=featured, https://coinlayer.com/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — Kurumların çoğu için düşük karar değeri. |
| Doğrulama | 2026-12-02 |

### Marketstack — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Finance / Listeleme (dış sağlayıcı) |
| Veri | Real-Time, Intraday & Historical Market Data API |
| Etkilenebilecek sektörler | finance_insurance, mining_metals, oil_gas |
| Üretebileceği sinyal | Borsa/emtia hisse eğilimi |
| Ücretsiz kota | Ürün sitesinde 100 istek/ay |
| Güncellik / geçmiş | Gün sonu (ücretsiz) |
| Kapsam | 70+ borsa |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/marketstack-api?utm_source=apilayermarketplace&utm_medium=featured, https://marketstack.com/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | orta — Gün sonu veri (ücretsiz 100 istek/ay, 1 yıl geçmiş); ticari kullanım ücretli. |
| Doğrulama | 2026-12-02 |

### Mediastack — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | News / Listeleme (dış sağlayıcı) |
| Veri | Free, Simple REST API for Live News & Blog Articles |
| Etkilenebilecek sektörler | tüm sektörler (haber) |
| Üretebileceği sinyal | Jeopolitik/sektörel haber riski |
| Ücretsiz kota | Ürün sitesinde 100 istek/ay |
| Güncellik / geçmiş | Ücretsiz planda gecikmeli |
| Kapsam | Küresel, 7.500+ kaynak |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/mediastack-api?utm_source=apilayermarketplace&utm_medium=featured, https://mediastack.com/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | orta — Ücretsiz planda gecikmeli haber; GDELT ücretsiz-ticari alternatif olarak kullanımda. |
| Doğrulama | 2026-12-02 |

### positionstack — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Geolocation / Listeleme (dış sağlayıcı) |
| Veri | Accurate Forward & Reverse Batch Geocoding REST API |
| Etkilenebilecek sektörler | — |
| Üretebileceği sinyal | Lokasyon geokodlama (yardımcı) |
| Ücretsiz kota | Ürün sitesinde 100 istek (ticari olmayan) |
| Güncellik / geçmiş | Statik |
| Kapsam | Küresel |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/positionstack-api?utm_source=apilayermarketplace&utm_medium=featured, https://positionstack.com/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — Kurum lokasyonlarını koordinata çevirmek için yararlı; ücretsiz plan 'Non-Commercial Use'. |
| Doğrulama | 2026-12-02 |

### Weatherstack — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Geolocation / Listeleme (dış sağlayıcı) |
| Veri | Real-Time & Historical World Weather Data API |
| Etkilenebilecek sektörler | agriculture, construction_realestate, logistics |
| Üretebileceği sinyal | Hava riski |
| Ücretsiz kota | Ürün sitesinde 100 istek/ay |
| Güncellik / geçmiş | Gerçek zamanlı (ücretsiz), tarihsel ücretli |
| Kapsam | Küresel |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/weatherstack-api?utm_source=apilayermarketplace&utm_medium=featured, https://weatherstack.com/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — WeatherAPI (ticari ücretsiz katman) zaten entegre. |
| Doğrulama | 2026-12-02 |

### ELLIO: Threat Intel Extended IP lookup — `legal_review`

| Alan | Değer |
|---|---|
| Sağlayıcı | Üçüncü taraf: ELLIO: Threat Intel Extended IP lookup |
| Katalog kategorisi / türü | Security / Listeleme (dış sağlayıcı) |
| Veri | Information about an IP address, including targeted ports, spoofability, targeted continents, event volume over the last 30 days, and GeoIP details. |
| Etkilenebilecek sektörler | tech_telecom, finance_insurance |
| Üretebileceği sinyal | IP tehdit istihbaratı (operasyonel) |
| Ücretsiz kota | Marketplace sayfasında belirtilmemiş |
| Güncellik / geçmiş | Gerçek zamanlı |
| Kapsam | Küresel IP |
| Ticari kullanım | Marketplace'te plan yok; satıcının kendi sitesi ve şartları geçerli; doğrulanmadı. |
| Saklama / önbellek / müşteriye gösterim | Satıcı şartlarına tabi; doğrulanmadı. |
| Yeniden dağıtım / atıf | Satıcı şartlarına tabi; doğrulanmadı. |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/ellio_threat_intel_extended_ip_lookup-api, https://ellio.tech/, https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use |
| ABYS önceliği | düşük — Stratejik karardan çok SOC aracı; satıcı şartları doğrulanmadı. |
| Doğrulama | 2026-12-02 |

### insidebnb — `legal_review`

| Alan | Değer |
|---|---|
| Sağlayıcı | Üçüncü taraf: insidebnb |
| Katalog kategorisi / türü | Dev Tools / Listeleme (dış sağlayıcı) |
| Veri | InsideBnB provides data for business intelligence on short-term rentals.Get Airbnb listings details, rooms, prices, availability, reviews and more using listing IDs, geo coordinates or “market”. |
| Etkilenebilecek sektörler | tourism, construction_realestate |
| Üretebileceği sinyal | Kısa dönem kiralama talebi |
| Ücretsiz kota | Marketplace sayfasında belirtilmemiş |
| Güncellik / geçmiş | Belirtilmemiş |
| Kapsam | Seçili şehirler |
| Ticari kullanım | Marketplace'te plan yok; satıcının kendi sitesi ve şartları geçerli; doğrulanmadı. |
| Saklama / önbellek / müşteriye gösterim | Satıcı şartlarına tabi; doğrulanmadı. |
| Yeniden dağıtım / atıf | Satıcı şartlarına tabi; doğrulanmadı. |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/insidebnb-api, https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use |
| ABYS önceliği | düşük — Veri kaynağı/kazıma koşulları ve satıcı şartları belirsiz. |
| Doğrulama | 2026-12-02 |

### Exchangerate.host — `free_test_only`

| Alan | Değer |
|---|---|
| Sağlayıcı | APILayer |
| Katalog kategorisi / türü | Currency / Listeleme (dış sağlayıcı) |
| Veri | Real-time current and historical foreign exchange & crypto rates data solution. |
| Etkilenebilecek sektörler | finance_insurance |
| Üretebileceği sinyal | Kur riski |
| Ücretsiz kota | Ürün sitesinde 100 istek/ay |
| Güncellik / geçmiş | Günlük (ücretsiz) |
| Kapsam | 170+ döviz + kripto |
| Ticari kullanım | Ücretsiz plan SaaS §16 'Freeware': yalnızca test/değerlendirme; ticari kullanım ücretli abonelik ister. |
| Saklama / önbellek / müşteriye gösterim | APILayer SaaS sözleşmesi; ücretsiz planda müşteriye gösterim ticari kullanım sayılır → izinli değil. |
| Yeniden dağıtım / atıf | Belirtilmemiş (ücretli sözleşme kapsamında değerlendirilmeli). |
| Anahtar / entegrasyon | Sağlayıcının kendi anahtar/hesabı |
| Bağlantılar | https://marketplace.apilayer.com/exchangerate_host-api?utm_source=apilayermarketplace&utm_medium=featured, https://exchangerate.host/product, https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM |
| ABYS önceliği | düşük — Mevcut FX modülüyle örtüşür; ücretsiz 100 istek/ay. |
| Doğrulama | 2026-12-02 |

## Tüm 178 API (tarama kaydı)

Her satırda statü ve gerekçe vardır; ilgisiz bulunanlar da gerekçesiyle kayıtlıdır. Ayrıntılı alanlar (veri, ticari kullanım, saklama, yeniden dağıtım, entegrasyon, bağlantılar) JSON kaydında her API için tutulur.

| # | API | Sağlayıcı | Kategori | Tür | Ücretsiz kota | Statü | Öncelik | Gerekçe | Sayfa |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | Image Upload API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/image_upload-api) |
| 2 | The Odds API | The Odds API | Sports | barındırılan | 500 istek/gün | `not_relevant` | yok | Spor verisi; ABYS sektör kararlarıyla ilgisiz. | [link](https://marketplace.apilayer.com/odds-api) |
| 3 | Site-Shot API | Site-Shot | Photos / Pictures | barındırılan | 20 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/siteshot-api) |
| 4 | Temporary Mail API | PrivatixLtd | Dev Tools | barındırılan | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/temp_mail-api) |
| 5 | uNoGS API | uNoGS | Scraping | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/unogs-api) |
| 6 | TheRundown API | TheRundown | Sports | barındırılan | 750 istek/gün | `not_relevant` | yok | Spor verisi; ABYS sektör kararlarıyla ilgisiz. | [link](https://marketplace.apilayer.com/therundown-api) |
| 7 | Spoonacular API | Üçüncü taraf satıcı (LLC; APILayer ticari ajan) | Food | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/spoonacular-api) |
| 8 | World News API | Üçüncü taraf satıcı (LLC; APILayer ticari ajan) | News | barındırılan | 1,500 istek/gün | `legal_review` | orta | Üçüncü taraf satıcı (Marketplace §3.1(a) satıcı şartları); satıcının ticari/saklama şartları doğrulanmadı. | [link](https://marketplace.apilayer.com/world_news-api) |
| 9 | Bank Data API | APILayer | Banking | barındırılan | 100 istek/gün | `not_relevant` | yok | Doğrulama (IBAN/BIN/VAT) aracı; operasyonel, dış istihbarat değil. | [link](https://marketplace.apilayer.com/bank_data-api) |
| 10 | Tax Data API | APILayer | Banking | barındırılan | 100 istek/gün | `not_relevant` | yok | Doğrulama (IBAN/BIN/VAT) aracı; operasyonel, dış istihbarat değil. | [link](https://marketplace.apilayer.com/tax_data-api) |
| 11 | Checkiday - National Holiday API | Westy92 LLC | Business | barındırılan | 100 istek/gün | `legal_review` | orta | Satıcı Westy92 LLC şartları doğrulanmadı. | [link](https://marketplace.apilayer.com/checkiday-api) |
| 12 | Number Verification API | APILayer | Marketing | barındırılan | 100 istek/gün | `not_relevant` | yok | Pazarlama/doğrulama aracı; dış istihbarat sinyali üretmez. | [link](https://marketplace.apilayer.com/number_verification-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 13 | Fixer API | APILayer | Currency | barındırılan | 100 istek/gün | `free_test_only` | düşük | ABYS'de TCMB/Frankfurter otomatik kur yönlendirmesi zaten var; ticari kullanım ücretli plan ister. | [link](https://marketplace.apilayer.com/fixer-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 14 | Exchange Rates Data API | APILayer | Currency | barındırılan | 100 istek/gün | `free_test_only` | düşük | Mevcut FX modülüyle örtüşür; ücretsiz plan yalnızca değerlendirme. | [link](https://marketplace.apilayer.com/exchangerates_data-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 15 | Currency Data API | APILayer | Currency | barındırılan | 100 istek/gün | `free_test_only` | düşük | Mevcut FX modülüyle örtüşür. | [link](https://marketplace.apilayer.com/currency_data-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 16 | Finance News API | APILayer | News | barındırılan | 100 istek/gün | `free_test_only` | orta | GDELT'e ek finans odaklı haber; ticari kullanım ücretli. | [link](https://marketplace.apilayer.com/financelayer-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 17 | App Store API | APILayer | Scraping | barındırılan | 100 istek/gün | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/app_store-api) |
| 18 | 404 Watch API | APILayer | Scraping | barındırılan | 100 istek/gün | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/404_watch-api) |
| 19 | Advanced Scraper API | APILayer | Scraping | barındırılan | 100 istek/gün | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/adv_scraper-api) |
| 20 | Paraphraser API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/paraphraser-api) |
| 21 | User Agent API | APILayer | Dev Tools | barındırılan | 10,000 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/user_agent-api) |
| 22 | IP to Location API | APILayer | Geolocation | barındırılan | 10,000 istek/gün | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/ip_to_location-api) |
| 23 | Google Search Results API | APILayer | Scraping | barındırılan | 100 istek/gün | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/google_search-api) |
| 24 | Meta Tags API | APILayer | Scraping | barındırılan | 100 istek/gün | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/meta_tags-api) |
| 25 | Text to Emotion API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/text_to_emotion-api) |
| 26 | Smart Image Cropping API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/smart_crop-api) |
| 27 | Domain Name Discovery API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/domain_discovery-api) |
| 28 | Cron Job Monitoring API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/cron_monitoring-api) |
| 29 | Social Media Assets Generator API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/social_asset-api) |
| 30 | Web page to PDF API | APILayer | Business | barındırılan | 100 istek/gün | `not_relevant` | yok | İş aracı; dış ortam sinyali üretmez. | [link](https://marketplace.apilayer.com/url_to_pdf-api) |
| 31 | Image Optimizer API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/image_optimizer-api) |
| 32 | Form API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/form_api-api) |
| 33 | Image to Text API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/image_to_text-api) |
| 34 | Image Labeling API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/image_labeling-api) |
| 35 | Disposable Email Detection API | APILayer | Marketing | barındırılan | 100 istek/gün | `not_relevant` | yok | Pazarlama/doğrulama aracı; dış istihbarat sinyali üretmez. | [link](https://marketplace.apilayer.com/disposable_email-api) |
| 36 | Resume Parser API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/resume_parser-api) |
| 37 | Email Verification API | APILayer | Marketing | barındırılan | 100 istek/gün | `not_relevant` | yok | Pazarlama/doğrulama aracı; dış istihbarat sinyali üretmez. | [link](https://marketplace.apilayer.com/email_verification-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 38 | DNS Lookup API | EcoStack Technology OÜ | Dev Tools | barındırılan | 600 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/dns_lookup-api) |
| 39 | Face Pixelizer API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/face_pixelizer-api) |
| 40 | BIN Checker API | APILayer | Banking | barındırılan | 100 istek/gün | `not_relevant` | yok | Doğrulama (IBAN/BIN/VAT) aracı; operasyonel, dış istihbarat değil. | [link](https://marketplace.apilayer.com/bincheck-api) |
| 41 | Minor Detection API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/minor_detection-api) |
| 42 | Violence Detection API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/violence_detection-api) |
| 43 | Nudity Detection API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/nudity_detection-api) |
| 44 | Image Quality Assessment API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/image_quality-api) |
| 45 | Spam Check API | APILayer | Marketing | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Pazarlama/doğrulama aracı; dış istihbarat sinyali üretmez. | [link](https://marketplace.apilayer.com/spamchecker-api) |
| 46 | Geography API | APILayer | Geolocation | barındırılan | 30,000 istek/gün | `free_test_only` | düşük | Coğrafya eşlemesi için yardımcı; sinyal üretmez. | [link](https://marketplace.apilayer.com/geo-api) |
| 47 | Skills API | APILayer | Business | barındırılan | 3,000 istek/gün | `not_relevant` | yok | İş aracı; dış ortam sinyali üretmez. | [link](https://marketplace.apilayer.com/skills-api) |
| 48 | Bad Words API | APILayer | Dev Tools | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/bad_words-api) |
| 49 | Reachability API | APILayer | Geolocation | barındırılan | 3,000 istek/gün | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/reachability-api) |
| 50 | URL Shortener API | APILayer | Dev Tools | barındırılan | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/short_url-api) |
| 51 | Keyword Extraction API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/keyword-api) |
| 52 | In Memory DB API | APILayer | Dev Tools | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/mem_db-api) |
| 53 | Sentiment Analysis API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/sentiment-api) |
| 54 | Spell Checker API | APILayer | Dev Tools | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/spell-api) |
| 55 | "Did you Mean This?" API | APILayer | Dev Tools | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/dymt-api) |
| 56 | NLP API | APILayer | Dev Tools | barındırılan | 100 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/nlp-api) |
| 57 | Vault API | APILayer | Security | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Operasyonel güvenlik aracı; stratejik karar sinyali sınırlı. | [link](https://marketplace.apilayer.com/vault-api) |
| 58 | Screenshot API | APILayer | Photos / Pictures | barındırılan | 100 istek/gün | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/screenshot-api) |
| 59 | Scraper API (Lite Edition) | APILayer | Scraping | barındırılan | 1,500 istek/gün | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/scraper-api) |
| 60 | Whois API | APILayer | Dev Tools | barındırılan | 3,000 istek/gün | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/whois-api) |
| 61 | Transport for London Unified API | Üçüncü taraf: Transport for London Unified | Transport | listeleme | Marketplace sayfasında belirtilmemiş | `legal_review` | düşük | Yalnızca Londra; TfL açık veri lisansı bu taramada doğrulanmadı. | [link](https://marketplace.apilayer.com/transport_for_london_unified-api) |
| 62 | TAGGUN Receipt OCR Scanning API | Üçüncü taraf: TAGGUN Receipt OCR Scanning | OCR | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/taggun_receipt_ocr_scanning-api) |
| 63 | SwaggerHub Registry API | Üçüncü taraf: SwaggerHub Registry | Utilities and Energy | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/swaggerhub_registry-api) |
| 64 | Swagger Generator | Üçüncü taraf: Swagger Generator | Utilities and Energy | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/swagger_generator-api) |
| 65 | Snyk API | Üçüncü taraf: Snyk | Open Source | listeleme | Marketplace sayfasında belirtilmemiş | `paid` | düşük | API erişimi Snyk ücretli planlarındadır; OSV.dev ücretsiz-ticari alternatif olarak entegre. | [link](https://marketplace.apilayer.com/snyk-api) |
| 66 | sms77.io API | Üçüncü taraf: sms77.io | SMS | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Mesajlaşma altyapısı. | [link](https://marketplace.apilayer.com/sms77_io-api) |
| 67 | smart-me | Üçüncü taraf: smart-me | IoT | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/smart_me-api) |
| 68 | Shutterstock API Explorer | Üçüncü taraf: Shutterstock | Images | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Görsel kütüphane. | [link](https://marketplace.apilayer.com/shutterstock_explorer-api) |
| 69 | Shorten.REST API Documentation | Üçüncü taraf: Shorten.REST | URL Shortener | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/shorten_rest-api) |
| 70 | SalesLoft Platform | Üçüncü taraf: SalesLoft Platform | Sales | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/salesloft_platform-api) |
| 71 | Twilio Email Activity | Üçüncü taraf: Twilio Email Activity | Email | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | E-posta altyapısı. | [link](https://marketplace.apilayer.com/twilio_email_activity-api) |
| 72 | Sakari | Üçüncü taraf: Sakari | SMS | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Mesajlaşma altyapısı. | [link](https://marketplace.apilayer.com/sakari-api) |
| 73 | Runscope API | Üçüncü taraf: Runscope | Monitoring | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/runscope-api) |
| 74 | Rev AI Speech-To-Text API | Üçüncü taraf: Rev AI Speech-To-Text | Speech to Text | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/rev_ai-api) |
| 75 | Patchman-engine API | Üçüncü taraf: Patchman-engine | Open Source | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Yazılım/altyapı aracı. | [link](https://marketplace.apilayer.com/redhat_patchman_engine-api) |
| 76 | RedHat Catalog Inventory | Üçüncü taraf: RedHat Catalog Inventory | Open Source | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Yazılım/altyapı aracı. | [link](https://marketplace.apilayer.com/redhat_catalog_inventory-api) |
| 77 | redirection.io | Üçüncü taraf: redirection.io | SEO APIs | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/redirection_io-api) |
| 78 | Random Lovecraft | Üçüncü taraf: Random Lovecraft | Text and Literature | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/random_lovecraft-api) |
| 79 | They Said So Quotes API | Üçüncü taraf: They Said So Quotes | Quotes and Text Data | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/they_said_so_quotes-api) |
| 80 | Beanstream Payments | Üçüncü taraf: Beanstream Payments | Payment Gateway | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/beanstream_payments-api) |
| 81 | CIS Automotive API | Üçüncü taraf: CIS Automotive | Vehicle | listeleme | Marketplace sayfasında belirtilmemiş | `legal_review` | orta | Yalnızca ABD; satıcı şartları ve fiyatlandırma doğrulanmadı. | [link](https://marketplace.apilayer.com/cis_automotive-api) |
| 82 | ART19 Content API | Üçüncü taraf: ART19 Content | Audio and Podcasting | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/art19_content-api) |
| 83 | PowerTools Developer | Üçüncü taraf: PowerTools Developer | Utilities and Energy | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/powertools_developer-api) |
| 84 | APIMATIC API Transformer | Üçüncü taraf: APIMATIC | Conversion APIs | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/apimatic_transformer-api) |
| 85 | Swagger API2Cart | Üçüncü taraf: Swagger API2Cart | Integration | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/swagger2cart-api) |
| 86 | Apacta | Üçüncü taraf: Apacta | Accounting | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/apacta-api) |
| 87 | Adobe Experience Manager (AEM) API | Üçüncü taraf: Adobe Experience Manager (AEM) | Blogging / Content | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | İçerik yönetimi aracı. | [link](https://marketplace.apilayer.com/adobe_experience_manager_(aem)-api) |
| 88 | 1Password Connect | Üçüncü taraf: 1Password Connect | Authentication | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Kimlik/parola aracı. | [link](https://marketplace.apilayer.com/1password_connect-api) |
| 89 | 1Password Events API | Üçüncü taraf: 1Password Events | Authentication | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Kimlik/parola aracı. | [link](https://marketplace.apilayer.com/1password_events-api) |
| 90 | ContentDepot | Üçüncü taraf: ContentDepot | Blogging / Content | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | İçerik yönetimi aracı. | [link](https://marketplace.apilayer.com/contentdepot-api) |
| 91 | Probely Developers | Üçüncü taraf: Probely | Web Apps | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/probely_developers-api) |
| 92 | Portfolio Optimizer | Üçüncü taraf: Portfolio Optimizer | 93 | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/portfolio_optimizer-api) |
| 93 | Greip API | Üçüncü taraf: Greip | Software | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Yazılım aracı. | [link](https://marketplace.apilayer.com/greip-api) |
| 94 | BeezUP Merchant API | Üçüncü taraf: BeezUP Merchant | Marketplace Management | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/beezup_merchant-api) |
| 95 | BC Laws | Üçüncü taraf: BC Laws | 91 | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/bc_laws-api) |
| 96 | Bandsintown API | Üçüncü taraf: Bandsintown | Events | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/bandsintown-api) |
| 97 | balldontlie | Üçüncü taraf: balldontlie | Basket Ball | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/balldontlie-api) |
| 98 | Avaza API Documentation | Üçüncü taraf: Avaza | Jira | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Proje yönetimi aracı. | [link](https://marketplace.apilayer.com/avaza_documentation-api) |
| 99 | Asana | Üçüncü taraf: Asana | Jira | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Proje yönetimi aracı. | [link](https://marketplace.apilayer.com/asana-api) |
| 100 | AppVeyor REST API | Üçüncü taraf: AppVeyor REST | Webhooks | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Entegrasyon altyapısı. | [link](https://marketplace.apilayer.com/appveyor_rest-api) |
| 101 | App Center Client | Üçüncü taraf: App Center Client | Webhooks | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Entegrasyon altyapısı. | [link](https://marketplace.apilayer.com/app_center_client-api) |
| 102 | ApiDapp | Üçüncü taraf: ApiDapp | NFT | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/apidapp-api) |
| 103 | api.video | Üçüncü taraf: api.video | Videos | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Video altyapısı. | [link](https://marketplace.apilayer.com/api_video-api) |
| 104 | Anchore Engine API Server | Üçüncü taraf: Anchore Engine | Software | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Yazılım aracı. | [link](https://marketplace.apilayer.com/anchore_engine_server-api) |
| 105 | Airbyte Configuration API | Üçüncü taraf: Airbyte Configuration | Webhooks | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Entegrasyon altyapısı. | [link](https://marketplace.apilayer.com/airbyte_configuration-api) |
| 106 | Ably Control API | Üçüncü taraf: Ably Control | SMS | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Mesajlaşma altyapısı. | [link](https://marketplace.apilayer.com/ably_control-api) |
| 107 | Ably Platform API | Üçüncü taraf: Ably Platform | SMS | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Mesajlaşma altyapısı. | [link](https://marketplace.apilayer.com/ably_platform-api) |
| 108 | The Blue Alliance API v3 | Üçüncü taraf: The Blue Alliance | Robotics | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/the_blue_alliance-api) |
| 109 | The SMS Works API | Üçüncü taraf: The SMS Works | SMS | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Mesajlaşma altyapısı. | [link](https://marketplace.apilayer.com/the_sms_works-api) |
| 110 | Traccar | Üçüncü taraf: Traccar | Open Source | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Yazılım/altyapı aracı. | [link](https://marketplace.apilayer.com/traccar-api) |
| 111 | Vercel API | Üçüncü taraf: Vercel | Web Tools APIs | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/vercel-api) |
| 112 | Version Eye API | Üçüncü taraf: Version Eye | Open Source | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Yazılım/altyapı aracı. | [link](https://marketplace.apilayer.com/version_eye-api) |
| 113 | The Water Linked Underwater GPS API | Üçüncü taraf: The Water Linked Underwater GPS | GPS | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/the_water_linked_underwater_gps-api) |
| 114 | YNAB API | Üçüncü taraf: YNAB | Finance | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/ynab-api) |
| 115 | WebScraping.AI | Üçüncü taraf: WebScraping.AI | Web Scraping | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/webscraping_ai-api) |
| 116 | Filestack | Üçüncü taraf: Filestack | Business | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | İş aracı; dış ortam sinyali üretmez. | [link](https://marketplace.apilayer.com/filestack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 117 | Aviationstack | APILayer | Geolocation | listeleme | Ürün sitesinde 100 istek (ticari olmayan) | `free_test_only` | yüksek (lisans çözülürse) | Havacılık senaryosu için değerli; ücretsiz plan sayfada açıkça 'Non-Commercial Use'. | [link](https://marketplace.apilayer.com/aviationstack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 118 | Code Detection API | APILayer | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/codedetection-api) |
| 119 | Coinlayer | APILayer | Finance | listeleme | Ürün sitesinde 100 istek/ay | `free_test_only` | düşük | Kurumların çoğu için düşük karar değeri. | [link](https://marketplace.apilayer.com/coinlayer-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 120 | IPapi | APILayer | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/ipapi-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 121 | IPstack | APILayer | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/ipstack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 122 | Languagelayer | APILayer | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/languagelayer-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 123 | Marketstack | APILayer | Finance | listeleme | Ürün sitesinde 100 istek/ay | `free_test_only` | orta | Gün sonu veri (ücretsiz 100 istek/ay, 1 yıl geçmiş); ticari kullanım ücretli. | [link](https://marketplace.apilayer.com/marketstack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 124 | Mediastack | APILayer | News | listeleme | Ürün sitesinde 100 istek/ay | `free_test_only` | orta | Ücretsiz planda gecikmeli haber; GDELT ücretsiz-ticari alternatif olarak kullanımda. | [link](https://marketplace.apilayer.com/mediastack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 125 | Pdflayer | APILayer | Files | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/pdflayer-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 126 | positionstack | APILayer | Geolocation | listeleme | Ürün sitesinde 100 istek (ticari olmayan) | `free_test_only` | düşük | Kurum lokasyonlarını koordinata çevirmek için yararlı; ücretsiz plan 'Non-Commercial Use'. | [link](https://marketplace.apilayer.com/positionstack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 127 | Scrapestack | APILayer | Scraping | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/scrapestack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 128 | Screenshotlayer | APILayer | Images | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Görsel kütüphane. | [link](https://marketplace.apilayer.com/screenshotlayer-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 129 | Serpstack | APILayer | Scraping | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/serpstack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 130 | Userstack | APILayer | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/userstack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 131 | Vatlayer | APILayer | Finance | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/vatlayer-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 132 | Weatherstack | APILayer | Geolocation | listeleme | Ürün sitesinde 100 istek/ay | `free_test_only` | düşük | WeatherAPI (ticari ücretsiz katman) zaten entegre. | [link](https://marketplace.apilayer.com/weatherstack-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 133 | Zenscrape | APILayer | Scraping | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/zenscrape-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 134 | Zenserp | APILayer | Scraping | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Kazıma aracı; veri kaynağı değil ve hedef sitelerin şartları risklidir. | [link](https://marketplace.apilayer.com/zenserp-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 135 | ELLIO: Threat Intel Extended IP lookup | Üçüncü taraf: ELLIO: Threat Intel Extended IP lookup | Security | listeleme | Marketplace sayfasında belirtilmemiş | `legal_review` | düşük | Stratejik karardan çok SOC aracı; satıcı şartları doğrulanmadı. | [link](https://marketplace.apilayer.com/ellio_threat_intel_extended_ip_lookup-api) |
| 136 | Text2Color | Üçüncü taraf: Text2Color | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/text2color-api) |
| 137 | Remote Jobs API Feed | Üçüncü taraf: Remote Jobs | Business | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | İş aracı; dış ortam sinyali üretmez. | [link](https://marketplace.apilayer.com/remote_jobs_api_feed-api) |
| 138 | TextLink | Üçüncü taraf: TextLink | Marketing | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Pazarlama/doğrulama aracı; dış istihbarat sinyali üretmez. | [link](https://marketplace.apilayer.com/textlink-api) |
| 139 | Trivium | Üçüncü taraf: Trivium | Banking | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Doğrulama (IBAN/BIN/VAT) aracı; operasyonel, dış istihbarat değil. | [link](https://marketplace.apilayer.com/trivium-api) |
| 140 | Humor, Memes, and Jokes | Üçüncü taraf: Humor, Memes, and Jokes | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/humor_memes_and_jokes-api) |
| 141 | Big Book API | Üçüncü taraf: Big Book | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/big_book-api) |
| 142 | Receive Email | Üçüncü taraf: Receive Email | Marketing | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Pazarlama/doğrulama aracı; dış istihbarat sinyali üretmez. | [link](https://marketplace.apilayer.com/receive_email-api) |
| 143 | Street Route Cloud API | Üçüncü taraf: Street Route Cloud | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/street_route_cloud-api) |
| 144 | Pika Image Generation API | Üçüncü taraf: Pika Image Generation | Photos / Pictures | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Görsel işleme aracı; karar sinyali üretmez. | [link](https://marketplace.apilayer.com/pika-api) |
| 145 | Linkly Custom URL Shortener | Üçüncü taraf: Linkly Custom URL Shortener | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/linkly-api) |
| 146 | LinkShrink: Keep your links short and secure | Üçüncü taraf: LinkShrink: Keep your links short and secure | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/linkshrink-api) |
| 147 | WhatsApp Number Validator | Üçüncü taraf: WhatsApp Number Validator | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/whatsapp_number_validator-api) |
| 148 | Instagram - Instagapi | Üçüncü taraf: Instagram - Instagapi | Social Media | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/instagapi-api) |
| 149 | Endato - Person Search | Üçüncü taraf: Endato - Person Search | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/endato_person_search-api) |
| 150 | Endato - Business Search | Üçüncü taraf: Endato - Business Search | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/endato_business_search-api) |
| 151 | Endato - Email ID | Üçüncü taraf: Endato - Email ID | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/endato_email_id-api) |
| 152 | Endato - Address Autocomplete | Üçüncü taraf: Endato - Address Autocomplete | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/endato_address_autocomplete-api) |
| 153 | Endato - Caller ID | Üçüncü taraf: Endato - Caller ID | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/endato_caller_id-api) |
| 154 | Endato - ID Verification | Üçüncü taraf: Endato - ID Verification | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/endato_id_verification-api) |
| 155 | Endato - Contact Enrich | Üçüncü taraf: Endato - Contact Enrich | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/endato_contact_enrich-api) |
| 156 | Demographic Append API | Üçüncü taraf: Demographic Append | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/demographic_append-api) |
| 157 | Data Extraction API | Üçüncü taraf: Data Extraction | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/data_extraction-api) |
| 158 | OneCompiler APIs | Üçüncü taraf: OneCompiler | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/onecompiler_apis-api) |
| 159 | Blocklist API | Üçüncü taraf: Blocklist | Security | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Operasyonel güvenlik aracı; stratejik karar sinyali sınırlı. | [link](https://marketplace.apilayer.com/blocklist-api) |
| 160 | Genderize | Üçüncü taraf: Genderize | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/genderize-api) |
| 161 | Any YouTube Channel Top 10 Videos API | Üçüncü taraf: Any YouTube Channel Top 10 Videos | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/top_10_videos-api) |
| 162 | Gravity API | Üçüncü taraf: Gravity | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/gravity_api-api) |
| 163 | Geomag API | Üçüncü taraf: Geomag | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/geomag-api) |
| 164 | WhoisJson API | Üçüncü taraf: WhoisJson | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/whoisjson-api) |
| 165 | Sheet2db API | Üçüncü taraf: Sheet2db | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/sheet2db-api) |
| 166 | withoutBG | Üçüncü taraf: withoutBG | AI/ML | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/withoutbg-api) |
| 167 | Noise Destroyer | Üçüncü taraf: Noise Destroyer | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/noise_destroyer-api) |
| 168 | PhilSMS / SMS API Gateway Philippines | Üçüncü taraf: PhilSMS / SMS | Marketing | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Pazarlama/doğrulama aracı; dış istihbarat sinyali üretmez. | [link](https://marketplace.apilayer.com/philsms-api) |
| 169 | ClipCafe | Üçüncü taraf: ClipCafe | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/clipcafe-api) |
| 170 | Svix Webhooks | Üçüncü taraf: Svix Webhooks | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/svix_webhooks-api) |
| 171 | HTML/PDF to ZPL Converter API | Üçüncü taraf: HTML/PDF to ZPL Converter | Business | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | İş aracı; dış ortam sinyali üretmez. | [link](https://marketplace.apilayer.com/html_pdf_to_zpl_converter-api) |
| 172 | Presentation API | Üçüncü taraf: Presentation | AI/ML | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Konu ABYS'nin sektörel karar istihbaratıyla ilgisiz. | [link](https://marketplace.apilayer.com/presentation-api) |
| 173 | IPXplorer | Üçüncü taraf: IPXplorer | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/ipxplorer-api) |
| 174 | insidebnb | Üçüncü taraf: insidebnb | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `legal_review` | düşük | Veri kaynağı/kazıma koşulları ve satıcı şartları belirsiz. | [link](https://marketplace.apilayer.com/insidebnb-api) |
| 175 | Google Search API | Üçüncü taraf: Google Search | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/autom-api) |
| 176 | Userparser | Üçüncü taraf: Userparser | Geolocation | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | IP/konum aracı; sektörel risk sinyali üretmez. | [link](https://marketplace.apilayer.com/userparser-api) |
| 177 | Exchangerate.host | APILayer | Currency | listeleme | Ürün sitesinde 100 istek/ay | `free_test_only` | düşük | Mevcut FX modülüyle örtüşür; ücretsiz 100 istek/ay. | [link](https://marketplace.apilayer.com/exchangerate_host-api?utm_source=apilayermarketplace&utm_medium=featured) |
| 178 | Translate Plus | Üçüncü taraf: Translate Plus | Dev Tools | listeleme | Marketplace sayfasında belirtilmemiş | `not_relevant` | yok | Geliştirici aracı; dış ortam/sektör sinyali üretmez. | [link](https://marketplace.apilayer.com/translate_plus-api) |

## Kanıt

- APILayer Marketplace Terms of Use: https://www.ideracorp.com/Legal/APILayer/Marketplace-Terms-of-Use (§1.2, §3.1(a), §8.1)
- APILayer Master SaaS Subscription Agreement (§16 Freeware): https://www.ideracorp.com/~/media/IderaInc/Files/APILayer/Apilayer%20Master%20Software%20as%20a%20Service%20Subscription%20Agreement%20SaaS%20082523ns%20FORM
- Ürün sayfaları: https://aviationstack.com/product, https://positionstack.com/product, https://marketstack.com/product, https://mediastack.com/product, https://weatherstack.com/product, https://fixer.io/product, https://coinlayer.com/product, https://exchangerate.host/product

## Açık riskler

- Üçüncü taraf satıcı şartları tek tek okunmadı (legal_review). İlgili 6 kaynak için satın alma/izin öncesi satıcı şartları hukukça incelenmelidir.
- Sağlayıcı adı bazı barındırılan kartlarda sayfadan ayrıştırılamadı ("Belirlenemedi"); bunların tümü `not_relevant` sınıfındadır.
- Ücretsiz kota değerleri marketplace sayfasından alınmıştır ve sağlayıcı tarafından değiştirilebilir.
