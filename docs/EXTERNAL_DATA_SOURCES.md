# Dış veri kaynakları (hava, haber, makro)

Durum: kod + test (`tests/external-intel.test.ts`, 22 test). Canlı sağlayıcıyla uçtan uca doğrulama için gerçek
`WEATHERAPI_API_KEY` ve ağ erişimi gerekir; bu ortamda GDELT 429 döndürdüğü için gerçek yanıt biçimi canlıda doğrulanmadı.

## İlke

Dış veri **karar bağlamıdır**: risk göstergesi, senaryo girdisi, tahmin bağlamı. Deterministik tahmin motoru
(`src/lib/forecasting.ts`) dış veriden bağımsız temel tahmini üretir; dış veri **sayısal tahmine girmez**
(`/api/forecast` yanıtındaki `externalContext.numericForecastAffected` her zaman `false`). Sayısal bir model
ancak geriye dönük test (backtest) edildikten sonra ağırlık alabilir; şu an böyle bir model yoktur.
Gözlemler **otomatik kabul edilmez**: mevcut `external_context_*` tablolarına *aday* olarak girer; kabul/red ve
vaka bağlama mevcut insan inceleme akışındadır (`approve_external_context`). Dış kaynaklar kapalı/erişilemezken
ABYS çalışır; ağ hataları karar/tahmin motorlarına yayılmaz (`syncExternalProvider` hiçbir zaman fırlatmaz).

## Kaynaklar

| Sağlayıcı | Anahtar | Veri | Kanıt düzeyi | Önbellek / hız |
|---|---|---|---|---|
| WeatherAPI.com `forecast.json` | `WEATHERAPI_API_KEY` (yalnızca sunucu env) | anlık + günlük/saatlik tahmin + uyarılar; eşik aşımı → risk gözlemi | `forecast`, `official_alert` | önbellek 60 dk (anlık ≤60 dk, tahmin ≤24 sa sınırının sıkısı) |
| GDELT DOC 2.0 | yok | 10 kategori haber başlığı + metaveri (metin kopyalanmaz) | `unverified_headline` (güven ≤0,5) | seri istek, küresel ≥6 sn aralık (DB-atomik), 6 sa önbellek, 429 geri çekilme |
| World Bank Indicators v2 | yok | enflasyon, GSYH büyümesi, işsizlik, ihracat/ithalat/ticaret (YILLIK) | `official_statistic` | 7 gün önbellek; veri dönemi (yıl) ve `lastupdated` saklanır |

ACLED entegre **edilmemiştir** (AI/gömme kullanımı yazılı ön izin gerektirir). Open-Meteo ücretsiz API'si
ticari kullanım için kullanılmaz.

## Lisans ve atıf

Her kaynağın lisans kimliği, atıf metni ve şartlar bağlantısı `SOURCE_LICENSES` (`src/lib/external/types.ts`) içindedir
ve her gözlemle birlikte saklanır; arayüz bunları gösterir. Uyarı: WeatherAPI şartları önbellek/saklama sınırı koyar;
değiştirilemez kanıt gözlemlerinin bu sınırla uyumu **operatör/hukuk tarafından doğrulanmalıdır** (bkz. `LICENSE_NOTES`).
Gözlemlerde yalnızca özet/başlık ve kaynak bağlantısı tutulur.

## Yapılandırma (kuruma özel; sabit şehir yoktur)

`/dashboard/external-sources` ve `PUT /api/external-intel/settings` (`ingest_data` izni): hava için lokasyonlar
(şehir veya enlem,boylam; ≤5), GDELT için kategori ve izlenen bölgeler, World Bank için ülke kodları. Lokasyon/ülke
yoksa sağlayıcı "yapılandırılmamış" görünür; veri uydurulmaz. Anahtar yalnızca `.env.example`'daki boş yer tutucudur;
gerçek değer koda/loga/API yanıtına girmez (yanıtlarda yalnızca "anahtar var/yok").

## Yenileme

- Yetkili kullanıcı: `POST /api/external-intel/refresh` (`ingest_data`, kurum başına hız sınırı). Sayfa açılışı dış API çağırmaz.
- Otomatik: `POST /api/connectors/scheduler/run` ve süreç içi zamanlayıcı (`ABYS_INPROCESS_SCHEDULER=1`) zamanı gelen
  kaynakları DB'de atomik talep eder (çoklu örnekte çift çalışma yok). Sonsuz polling yoktur.
- Hata sınıfları: `not_configured`, `invalid_config`, `auth`, `quota`, `rate_limited`, `timeout`, `network`, `bad_content`
  (HTTP 200 + düz metin gövde JSON diye ayrıştırılmaz). 429 sonrası geri çekilme süresinde yeni istek yapılmaz.

## API

| Uç | İzin | Açıklama |
|---|---|---|
| `GET /api/external-intel/status` | `view_decisions` | sağlayıcı durumu, son başarı/veri zamanı, kota, lisans, eksik yapılandırma |
| `GET /api/external-intel/highlights` | `view_decisions` | en fazla 5 gelişme (sektör ilgisi, güven, güncellik, kategori çeşitliliği ≤2) |
| `GET /api/external-intel/weather` | `view_decisions` | saklanan hava gözlemleri (önbellek okuma; bayat işaretli) |
| `GET/PUT /api/external-intel/settings` | görüntüle / `ingest_data` | kurum yapılandırması |
| `POST /api/external-intel/refresh` | `ingest_data` | kontrollü yenileme |

Tüm uçlar `org_id`'yi oturumdan alır. Veri modeli: Migration 55 (`external_source_settings`, `external_sync_runs`,
`external_api_cache`, `external_api_state`); gözlemler Migration 43 tablolarındadır.

## Bilinen sınırlar

- GDELT canlı JSON biçimi bu ortamda doğrulanamadı (429); ayrıştırıcı belgelenmiş biçime ve fikstürlere göre yazıldı.
- Olay coğrafyası başlıktan sözlükle çıkarılır ve "belirsiz/çıkarım" olarak işaretlenir; yayıncı ülkesi olay ülkesi değildir.
- World Bank verisi yıllıktır ve yayın gecikmesi vardır.
- Hava bir tahmindir; tek başına güvenlik kararı kaynağı olamaz (arayüz bunu belirtir).
