# Çoklu para birimi ve kur dönüşümü

Sektörel İstihbarat araçları bağlı veriyle çalışırken yabancı para birimli kayıtlar artık dışlanmaz; kurumun
baz para birimine **işlem tarihindeki resmî kurla** dönüştürülür. Kaynak kayıtlar hiçbir zaman değiştirilmez.

## Kaynak
- Varsayılan sağlayıcı: **T.C. Merkez Bankası günlük döviz kurları** — `https://www.tcmb.gov.tr/kurlar/YYYYMM/DDMMYYYY.xml`
  (resmî, API anahtarı gerektirmez). Hafta sonu ve resmî tatilde dosya yoktur (HTTP 404 → "bülten yok").
- Mimari sağlayıcıdan bağımsızdır: `FxProvider` arayüzü (`src/lib/fx/types.ts`). Yeni sağlayıcı = `fetchBulletin(date)` uygulaması.
- `ABYS_FX_PROVIDER=none` kuru kapatır (hava boşluklu kurulum, testler). Kapalıyken yabancı para birimli kayıtlar
  "kur bulunamadı" notuyla dışlanır; **hiçbir sabit/örnek kur kullanılmaz**.

## Kurum ayarları (`/api/fx/settings`, tablo `fx_settings`)
| Ayar | Varsayılan | Anlamı |
|---|---|---|
| `baseCurrency` | TRY | Analizlerin dönüştürüldüğü para birimi |
| `rateType` | `forex_buying` | TCMB döviz alış (alternatif: döviz satış) |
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

## Bilinen sınırlar
- Tek sağlayıcı (TCMB) uygulandı; çapraz kurlar TRY üzerinden hesaplanır (TCMB'nin çapraz kur sütunları kullanılmaz).
- Resmî tatil takvimi tutulmaz; tatil, bültenin yokluğundan (404) anlaşılır.
- Bankalarla yapılan gerçek işlem kuru bülten kurundan farklı olabilir; bu bir muhasebe/vergi kuru değil, analiz kuru bilgisidir.
