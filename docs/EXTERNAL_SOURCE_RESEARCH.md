# Sektörel dış istihbarat — APILayer dışı kaynak taraması

Doğrulama tarihi: **2026-12-02**. Bu doküman APILayer taramasını (APILAYER_CATALOG.md) tamamlar.
Uygulanmış kaynakların lisans/çalışma durumu EXTERNAL_DATA_SOURCES.md ve src/lib/external/catalog.ts içindedir.
openFDA ve World Bank Pink Sheet adayları bu taramadan sonra adaptör kazandı; Pink Sheet üçüncü taraf seri hakları
nedeniyle hukuki inceleme kapısında kalır.

## 1. Uygulanmış kaynakların yeniden doğrulanması (2026-12-02)

| Kaynak | Adaptör | Deterministik test | Canlı doğrulama |
|---|---|---|---|
| GDELT, World Bank, WeatherAPI | var | tests/external-intel.test.ts | GDELT: HTTP 429; WeatherAPI anahtarsız denenmedi |
| USGS, EONET, GDACS, CISA KEV, NVD, OSV, Eurostat, EIA, FAOSTAT, TED, EUR-Lex, Comtrade, WTO | var | tests/external-global.test.ts + tests/external-adapter-matrix.test.ts | GDACS 8 olay, TED 5 ilan, EUR-Lex 5 kayıt, NVD anahtarsız 1 CVE; EONET HTTP 500 |
| openFDA, World Bank Pink Sheet | var | tests/external-global.test.ts + tests/external-adapter-matrix.test.ts | openFDA filtre toplamı 450 kayıt; canlı adapter 449 tekil gözlem aldı; Pink Sheet XLSX canlı adapter 3 seri aldı |
| TCMB, Frankfurter (ECB) | kur modülü | tests/fx.test.ts | canlı FX yenilemesi bu çalışmada yapılmadı |

İç-kullanım statüleri ayrı commit'te tamamlandı: EONET, GDACS, Comtrade ve WTO tek iç kurum + açık allowlist
gerektirir; WeatherAPI retention/expiry düzenlemesine kadar review_required kalır. Pink Sheet de üçüncü taraf
seri hakları nedeniyle provider-level ve per-series operatör onayına tabidir.

## 2. Alan kapsamı

| Alan | Uygulanmış (adaptör) | Boşluk / aday |
|---|---|---|
| Tarım, gıda | FAOSTAT (yıllık üretim), EONET/WeatherAPI (kuraklık/hava), EUR-Lex (tarım-gıda mevzuatı) | aylık tahıl/gübre fiyatı → Pink Sheet (üçüncü taraf seri lisansı nedeniyle sınırlı) |
| Enerji | EIA (Brent, WTI, jet yakıtı, dizel, Henry Hub), EUR-Lex (enerji mevzuatı) | Avrupa elektrik yükü/akış → ENTSO-E (legal_review) |
| Emtia, metal | Eurostat ÜFE (dolaylı), EUR-Lex anti-damping (çelik/alüminyum) | aylık metal fiyatları → Pink Sheet (üçüncü taraf seriler için ayrı yazılı izin gerekir) |
| Sanayi üretimi, üretici fiyatları | Eurostat (sanayi/inşaat üretimi, ÜFE) | OECD öncü göstergeler (aday) |
| Dış ticaret, gümrük, yaptırım | EUR-Lex (yaptırım, tarife, ticaret savunması), Comtrade/WTO (kısıtlı), World Bank ticaret/GSYH | — |
| Lojistik, liman, boğaz | GDELT (rota kesintisi haberleri), USGS/GDACS/EONET (afet) | liman/boğaz geçiş verisi → IMF PortWatch (izin gerekir) |
| Havacılık | EIA jet yakıtı, GDELT çatışma, EUR-Lex havacılık, WeatherAPI | uçuş durumu: aviationstack ücretsiz planı ticari olmayan; OpenSky engelli → **açık boşluk** |
| Otomotiv | Eurostat üretim/ÜFE, EUR-Lex taşıt ve anti-damping, TED (taşıt ihaleleri) | — |
| Finans, kur, kredi | TCMB/Frankfurter, World Bank enflasyon | ECB Data Portal faiz/kredi (aday) |
| Jeopolitik risk, afet | GDELT (doğrulanmamış), USGS, GDACS, EONET | ReliefWeb (legal_review), ACLED (engelli) |
| Siber güvenlik | CISA KEV, NVD, OSV | — |
| Mevzuat, kamu ihaleleri | EUR-Lex, TED | ulusal mevzuat kaynakları (ülke bazında, kapsam dışı) |
| Sağlık, ilaç, kritik tedarik | EUR-Lex (ilaç/tıbbi cihaz mevzuatı), openFDA (ABD aktif ilaç kıtlıkları) | ülke bazlı ulusal ilaç kıtlığı veri setleri (aday) |
| Turizm, tüketici talebi | World Bank, Eurostat HICP, Checkiday (APILayer, legal_review) | Eurostat turizm veri setleri (mevcut Eurostat lisansı kapsamında, adaptör serisi eklenmedi) |

## 3. Yeni adaylar ve uygulanan adaptörler

| Kaynak | Kod statüsü | Kanıt | Erişim | ABYS değeri | Not |
|---|---|---|---|---|---|
| openFDA — Drug Shortages (/drug/shortages.json) | commercial_free, adaptör var | https://open.fda.gov/terms | anahtarsız 240/dk ve 1.000/gün/IP; ücretsiz anahtarla 120.000/gün | Sağlık/ilaç kritik tedarik riski (ABD) | Varsayılan CC0 1.0; yalnızca Current + Unavailable/Limited Availability kayıtları. Canlı HTTP 200 ve parser doğrulandı. FDA feragat metni korunur; tıbbi karar için kullanılmaz. |
| World Bank Commodity Price Data (Pink Sheet) | legal_review, adaptör var | https://www.worldbank.org/ext/en/legal/terms-conditions/datasets | aylık XLSX, API anahtarı yok | Ham petrol/çay USD fiyat serileri, doğal gaz fiyat endeksi ve izinli diğer aylık seriler | Genel veri şartı varsayılan CC BY 4.0; Description sayfasındaki üçüncü taraf kaynaklı seriler ayrı izin isteyebilir. Varsayılan yalnızca WB tek kaynak görünen üç seri. Diğer seriler provider + series allowlist kapısında. |
| ENTSO-E Transparency Platform | legal_review | https://transparencyplatform.zendesk.com/hc/en-us/articles/40921911218961-Legal-Terms-and-Conditions | e-postayla alınan ücretsiz jeton; 400 istek/dk | Avrupa elektrik yükü, sınır ötesi akış, kapasite | Yalnızca ENTSO-E serbest yeniden kullanım listesindeki veri setleri CC BY 4.0'dır. Liste dışı veriler sahibinin iznine tabidir. |

## 4. Önerilen sıra

1. openFDA Drug Shortages: adaptör eklendi; varsayılan CC0, anahtarsız canlı JSON ve parser doğrulandı.
2. World Bank Pink Sheet: XLSX adaptörü eklendi; üçüncü taraf kaynaklı seriler için seri bazında izin kapısı var.
3. ENTSO-E: yalnızca serbest yeniden kullanım listesindeki veri setleriyle; lisans incelemesi sürüyor.
4. IMF PortWatch: yalnızca IMF yazılı izniyle; AIS alttaki hakları ayrıca kontrol edilmeli.

Kalan tarama adayları henüz entegre değildir. Pink Sheet dosya yolu yıl bazında sürümlüdür; yeni takvim yılında
resmî landing sayfasından yeni bağlantı doğrulanmalıdır.
