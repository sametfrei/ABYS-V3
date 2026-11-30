# EVREN canlı sağlayıcı testleri — 2026-12-01 (Europe/Istanbul)

Kullanıcının açık izniyle, kredi tasarrufu kurallarıyla yapıldı. Yalnızca sentetik veri gönderildi;
API anahtarı hiçbir çıktıya, loga, commit'e veya bu belgeye yazılmadı (repo, git geçmişi, `.data` ve
test logları anahtar için tarandı: 0 eşleşme).

## Model ve maliyet araştırması (token harcamayan meta veri çağrıları)

- `GET /v1/models`: 15 model. Metin sohbet modelleri: `qwen3.8-flash-next`, `deepseek-v4.1-flash`,
  `glm-5.3`, `gemma-4-31b`, `auto`.
- **Fiyat:** API tüm modeller için `prompt_token_price: 0`, `completion_token_price: 0`, `currency: CR`,
  `free_until: 2026-12-01` döndürüyor. **Ücretsiz dönem sonrası fiyat API'de yok; tahmin edilmedi.**
- `GET /v1/quota?model=…`: hesap düzeyinde ve modelden bağımsız — günlük 15.000.000 token, 5 dakikada
  2.500.000 token, model başına eşzamanlı 2 istek. Kredi bakiyesi uç noktası yok (`/v1/usage`, `/v1/credits`,
  `/v1/balance` … 404); kredi bilgisi her yanıtın `usage.evren` alanında geliyor.
- Eleme: `auto` (yönlendirici, `response_format` yok, altta hangi model belirsiz) ve `gemma-4-31b`
  (düşünme sınırlanamıyor, `reasoning_effort` yok) uygun değil.
- **Seçim: `qwen3.8-flash-next`, `reasoning_effort: low`.** Fiyatlar eşit (0) ve sonrası bilinmediği için
  ölçüt token tüketimi ve kalite; EVREN'in hafif katmanı. Yeterli olduğu için alternatif modelle ek
  (kredi harcayan) karşılaştırma yapılmadı.

## Testler

| # | Test | Tür | Sonuç | Token (girdi / çıktı, düşünme) | Kredi | Süre |
|---|------|-----|-------|------|------|------|
| 1 | Bağlantı: "Yalnızca TAMAM yaz" | **Gerçek API** (doğrudan) | ✅ HTTP 200, "TAMAM", yanıtlayan `qwen/qwen3.8-flash-next` | 53 / 48 (42) | 0,0000 CR; kalan 1149,9701 | 22,4 sn |
| 2 | Yapılandırılmış çıktı: sentetik haftalık KPI → brifing JSON | **Gerçek API**, ABYS sağlayıcı çekirdeği (sistem talimatı, `json_schema` strict, efor low) | ✅ Şemaya uygun JSON; sayılar doğru (410.000 → 395.000 = 15.000 TL); "sentetik test verisi" ibaresi korundu | 1084 / 790 (635) | 0 CR; kalan 1149,9701 | 105,4 sn |
| 3 | ABYS entegrasyonu: oturumlu `POST /api/assess-risk` (data_admin, sentetik perakende verisi) | **Gerçek API**, gerçek uygulama yolu (atılabilir DB) | ✅ 4 değerlendirme (3 kritik, 1 uyarı) `signals` tablosuna yazıldı (2 → 6); `model_runs` geçerli koşu + token/kredi; Operasyon "Çalışıyor"; Komuta Merkezi aynı sinyalleri gösteriyor. Hesaplar doğru (%36 devir düşüşü, 4,25×, %1,75, ~2,5×) | 1249 / 1378 (771) | 0 CR; kalan 1149,9701 | ~123 sn |
| 4a | Geçersiz model (`abys-gecersiz-model`) → uygulama AI testi | **Gerçek API** (çıkarım öncesi ret) | ✅ EVREN HTTP 404 "model bulunamadı"; uygulama 502; `model_runs` geçersiz koşu; Operasyon "Kısmi"; sinyal yazılmadı; token tüketimi yok | 0 | — | 157 ms |
| 4b | Anahtar yok (yapılandırılmamış) | Yerel (API çağrısı yok) | ✅ `/api/operations/ai-test` 409 `not_configured`; Operasyon ve Komuta Merkezi "yapılandırılmadı" | — | — | — |
| 4c | Geçersiz (JSON olmayan) model yanıtı | Deterministik yerel test (`tests/ai-usage.test.ts`) | ✅ Hata fırlatılır, koşu geçersiz kaydedilir, kullanım yine saklanır, anahtar kayda girmez | — | — | — |

**Toplam gerçek tüketim:** 4 çıkarım isteği (1 tanesi çıkarım öncesi reddedildi) — 2.386 girdi + 2.216 çıktı
(1.448 düşünme) = **4.602 token**; **kredi: 0 CR** (ücretsiz dönem). Kalan bakiye (yanıtta bildirilen):
1149,9701 CR. Aynı test tekrarlanmadı; otomatik yeniden deneme yapılmadı.

## Gözlemler

- Gecikme yüksek (22–123 sn), düşük eforda bile. Sağlayıcı tarafı; ABYS akış (NDJSON ping) ve 300 sn
  zaman aşımıyla bunu tolere ediyor. Yönetici akışında deterministik hat (KPI → sinyal) AI'dan bağımsız.
- Düşünme token'ları çıktı token'larının %53–89'u. `reasoning_effort` artık profil bazında gönderiliyor
  (önceden gönderilmiyordu → sağlayıcı varsayılanı).
- Ücretsiz dönem bugün bitiyor; sonraki fiyatlandırma API'den okunamadı. Operasyon ekranı her koşuda
  bildirilen kredi tüketimini ve kalan bakiyeyi gösterir.
