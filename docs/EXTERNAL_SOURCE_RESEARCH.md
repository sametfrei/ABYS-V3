# Sektörel dış istihbarat — APILayer dışı kaynak taraması

Doğrulama tarihi: **2026-12-02**. Bu doküman, APILayer taramasını ([`APILAYER_CATALOG.md`](APILAYER_CATALOG.md)) tamamlar.
Uygulanmış kaynakların çalışma durumu ve lisans kapısı [`EXTERNAL_DATA_SOURCES.md`](EXTERNAL_DATA_SOURCES.md) ile
`src/lib/external/catalog.ts` içindedir. Burada yalnızca **alan kapsamı** ve **henüz entegre edilmemiş** adaylar vardır.
Listelenen aday hiçbir kaynak çalışan entegrasyon değildir. Hesap açılmadı, ödeme yapılmadı, canlı çağrı yapılmadı.

## 1. Uygulanmış kaynakların yeniden doğrulanması (2026-12-02)

| Kaynak | Adaptör | Deterministik test | Canlı doğrulama |
|---|---|---|---|
| GDELT, World Bank, WeatherAPI | var | `tests/external-intel.test.ts` | yapılmadı (anahtar yok / GDELT 429) |
| USGS, EONET, GDACS, CISA KEV, NVD, OSV, Eurostat, EIA, FAOSTAT, TED, EUR-Lex, Comtrade, WTO | var | `tests/external-global.test.ts` + `tests/external-adapter-matrix.test.ts` (her biri için ayrıştırma, bozuk veri, kota, önbellek, 429/geri çekilme, zaman aşımı, 5xx, lisans, sektör eşlemesi, kurum izolasyonu) | yapılmadı |
| TCMB, Frankfurter (ECB) | kur modülü | `tests/fx.test.ts` | yapılmadı |

Statü notu: 2026-12-02 tarihinde çalışma ağacında, başka bir oturuma ait ve henüz commit edilmemiş bir değişiklik var.
Bu değişiklik EONET, GDACS, Comtrade ve WTO'yu `internal_only` (tek iç kurum + açık izin listesi) statüsüne, WeatherAPI'yi
ise `review_required`'a alıyor. Commit edilene kadar `main`'deki statüler `EXTERNAL_DATA_SOURCES.md` içinde yazılı olandır.

## 2. Alan kapsamı

| Alan | Uygulanmış (adaptör) | Boşluk / aday |
|---|---|---|
| Tarım, gıda | FAOSTAT (yıllık üretim), EONET/WeatherAPI (kuraklık/hava), EUR-Lex (tarım-gıda mevzuatı) | aylık tahıl/gübre fiyatı → World Bank Pink Sheet (aşağıda) |
| Enerji | EIA (Brent, WTI, jet yakıtı, dizel, Henry Hub), EUR-Lex (enerji mevzuatı) | Avrupa elektrik yükü/akış → ENTSO-E (legal_review) |
| Emtia, metal | Eurostat ÜFE (dolaylı), EUR-Lex anti-damping (çelik/alüminyum) | aylık metal fiyatları → World Bank Pink Sheet |
| Sanayi üretimi, üretici fiyatları | Eurostat (sanayi/inşaat üretimi, ÜFE) | OECD öncü göstergeler (aday) |
| Dış ticaret, gümrük, yaptırım | EUR-Lex (yaptırım, tarife, ticaret savunması), Comtrade/WTO (kısıtlı), World Bank ticaret/GSYH | — |
| Lojistik, liman, boğaz | GDELT (rota kesintisi haberleri), USGS/GDACS/EONET (afet) | liman/boğaz geçiş verisi → IMF PortWatch (izin gerekir) |
| Havacılık | EIA jet yakıtı, GDELT çatışma, EUR-Lex havacılık, WeatherAPI | uçuş durumu: aviationstack ücretsiz planı ticari olmayan; OpenSky engelli → **açık boşluk** |
| Otomotiv | Eurostat üretim/ÜFE, EUR-Lex taşıt ve anti-damping, TED (taşıt ihaleleri) | — |
| Finans, kur, kredi | TCMB/Frankfurter, World Bank enflasyon | ECB Data Portal faiz/kredi (aday) |
| Jeopolitik risk, afet | GDELT (doğrulanmamış), USGS, GDACS, EONET | ReliefWeb (legal_review), ACLED (engelli) |
| Siber güvenlik | CISA KEV, NVD, OSV | — |
| Mevzuat, kamu ihaleleri | EUR-Lex, TED | ulusal mevzuat kaynakları (ülke bazında, kapsam dışı) |
| Sağlık, ilaç, kritik tedarik | EUR-Lex (ilaç/tıbbi cihaz mevzuatı) | ilaç kıtlıkları → openFDA (aşağıda) |
| Turizm, tüketici talebi | World Bank, Eurostat HICP, Checkiday (APILayer, legal_review) | Eurostat turizm veri setleri (mevcut Eurostat lisansı kapsamında, adaptör serisi eklenmedi) |

## 3. Yeni adaylar (entegre değil)

| Kaynak | Statü | Kanıt | Erişim | ABYS değeri | Not |
|---|---|---|---|---|---|
| openFDA — Drug Shortages (`/drug/shortages.json`) | `commercial_free` | https://open.fda.gov/terms | anahtarsız 240/dk ve 1.000/gün; ücretsiz anahtarla 120.000/gün (üçüncü taraf bildirimi) | Sağlık/ilaç kritik tedarik riski (ABD) | CC0 1.0. Bazı alanlar istisnadır ve belgede işaretlidir. API kendi feragatiyle sonuçların doğrulanmamış olduğunu belirtir. **Bir sonraki adaptör için 1. aday.** |
| World Bank Commodity Price Data (Pink Sheet) | `commercial_free` (WB veri seti şartları, varsayılan CC BY 4.0) | https://www.worldbank.org/ext/en/legal/terms-conditions/datasets | aylık Excel/PDF (API değil) | Metal, enerji, tahıl, gübre aylık fiyatları → otomotiv, inşaat, tarım senaryoları | Veri kataloğundaki kayıt adaptör öncesi teyit edilmeli. XLSX ayrıştırma gerekir. |
| ENTSO-E Transparency Platform | `legal_review` | https://transparencyplatform.zendesk.com/hc/en-us/articles/40921911218961-Legal-Terms-and-Conditions | e-postayla alınan ücretsiz jeton; 400 istek/dk | Avrupa elektrik yükü, sınır ötesi akış, kapasite | Yalnızca ENTSO-E'nin yayımladığı serbest yeniden kullanım listesindeki veriler CC BY 4.0'dır. Liste dışı veriler sahibinin iznine tabidir. Hangi veri setinin kullanılacağı listeye göre seçilmelidir. |
| IMF PortWatch | `business_license_required` | https://www.imf.org/external/terms.htm ; https://portwatch.imf.org/datasets/fa9a5800b0ee4855af8b2944ab1e07af_0/about | ArcGIS FeatureServer, haftalık | Liman çağrıları ve 28 boğaz geçişi → lojistik senaryosu | IMF şartları ticari yeniden kullanım için copyright@imf.org'dan izin ister. Alttaki AIS verisi üçüncü taraf lisansına tabi olabilir. |
| OECD Data API | aday (`legal_review`) | https://www.oecd.org/en/about/terms-conditions.html | anonim SDMX, ~60 istek/saat | öncü göstergeler | `catalog.ts` kaydı var; resmî metin adaptör öncesi doğrudan okunmalı |
| ECB Data Portal | aday (`legal_review`) | https://data.ecb.europa.eu/ | anonim | faiz/kredi koşulları | `catalog.ts` kaydı var |
| NOAA NWS API | aday (`legal_review`) | https://www.weather.gov/documentation/services-web-api | anonim (User-Agent) | ABD resmî hava uyarıları | `catalog.ts` kaydı var |
| ReliefWeb | `legal_review` | https://apidoc.reliefweb.int/ | uygulama adı, 1.000/gün | insani kriz bağlamı | içerik lisansı kaynak bazında |

Bu taramada **araştırılmayan** alanlar (bilinçli olarak açık bırakıldı): ülke bazlı ulusal istatistik ofisleri (TÜİK dahil),
ücretli emtia/navlun platformları (ör. Drewry), deniz AIS sağlayıcıları ve ulusal mevzuat yayın kaynakları. Bunlar ayrı bir
lisans incelemesi gerektirir.

## 4. Önerilen sıra

1. openFDA Drug Shortages: ücretsiz, resmî CC0, küçük veri seti, doğrudan sağlık/ilaç tedarik sinyali.
2. World Bank Pink Sheet: metal/gübre/tahıl fiyatlarıyla otomotiv, inşaat ve tarım senaryolarındaki "girdi fiyatı" yuvasını resmî veriyle doldurur.
3. ENTSO-E: yalnızca serbest yeniden kullanım listesindeki veri setleriyle.
4. IMF PortWatch: yalnızca IMF yazılı izniyle.

Bu adaylar eklenirken `src/lib/external/types.ts` ve `catalog.ts` değişecek. Bu dosyalarda başka bir oturumun commit edilmemiş
değişikliği bulunduğundan, eşzamanlı düzenleme ve karışık commit olmaması için adaptörler bu turda **eklenmedi**.
