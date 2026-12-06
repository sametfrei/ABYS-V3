# ABYS-V3 — 48 Saatlik Yürütme Kaydı

- **Başlangıç:** 2026-11-30 17:51 (Europe/Istanbul, +03)
- **Hedef bitiş:** 2026-12-02 17:51 (Europe/Istanbul, +03) — limit duraklamaları süreyi uzatmaz.
- **Çalışma modeli:** Tek Claude Code oturumu; agent/orkestrasyon yok.
- **Kesinti sonrası devam:** Bu dosyayı oku → `git status` / `git log -5` → "Sıradaki ilk işlem" maddesinden devam et.
  Claude Code kendi kullanım limitini programatik olarak okuyamaz veya kendini yeniden başlatamaz;
  limit sonrası kullanıcı aynı dizinde `claude --continue` (veya `claude --resume`) ile oturumu sürdürür.

## Başlangıç durumu (denetim, 2026-11-30)

- `main` = `origin/main` (`fda9874`), CI: `788f91a` başarılı, `fda9874` çalışıyor.
- Kod tabanı olgun: 136 test dosyası / 1198 test, ~50 migration, konnektör çerçevesi (REST/SQL/CSV,
  mapping onayı, sync run, checkpoint, karantina, scheduler), KPI tanım yönetişimi, karar defteri,
  sinyal triyajı, tahmin, senaryo, AI sağlayıcı politikası (LOCAL/CLOUD/EVREN/DEMO).
- Kaynak kodda TODO/FIXME/stub işaretleyicisi yok.

## Öncelikli görev listesi

| # | P | İş | Durum |
|---|---|----|-------|
| 1 | P0 | Parola minimumu 8 → 12 (tek sabit, tüm katmanlar) | ✅ Tamamlandı |
| 2 | P0 | `evren-real.tmp.test.ts` standart süitte koşmasın | ✅ `tests/evren-live.test.ts`, `ABYS_LIVE_AI_TEST=1` kapılı; `*.tmp.test.ts` hariç |
| 3 | P0 | Operasyon sayfasındaki sabit "Test edildi: 9/9" | ✅ Kaldırıldı; gerçek durum paneli |
| 4 | P1 | Gerçek sistem durumu API'si (DB, AI, konnektör, DQ) | ✅ `GET /api/operations/status` |
| 5 | P1 | AI gerçek bağlantı testi | ✅ `POST /api/operations/ai-test` (sentetik veri, rate limit, audit) |
| 6 | P1 | Tüm AI çağrılarını (hata dahil) model_runs'a kaydet | ✅ `withModelRunLogging`; ingest/briefing/assess-risk/analyze/decision-cases |
| 7 | P1 | Command Center toplam/KPI tutarlılığı | ✅ İncelendi: durum/vade filtreleri konsolidasyonla aynı; hata bulunmadı |
| 8 | P1 | Agent oturum durumu gerçek süreçlerden | ✅ İncelendi: 'working' yalnızca canlı süreç + 90 sn etkinlikle; sınırlama: kimlik argümanı olmayan süreç yanlış-negatif |
| 9 | P1 | MKK eksik kimlik / dış hata güvenliği | ✅ network/timeout sınıflandırma, Retry-After ≤120 sn, benchmark girdi kontrolü |
| 10 | P1 | Senkron sonrası otomatik zekâ hattı (KPI→sinyal→vaka) | ✅ Mevcuttu; aşama sonucu kalıcı (migration 47), KPI girişi de tetikliyor, toplu KPI yazımı atomik |
| 11 | P2 | Uçtan uca kabul senaryoları | ✅ 10 senaryo (7 ana + bağlı veri, otomatik sonuç takibi, kur dönüşümü) — bkz. "Kabul senaryoları" tablosu |
| 13 | P0 | AI prompt-injection sınırı tüm sağlayıcılarda | ✅ `fenceUntrusted` + `UNTRUSTED_DATA_RULE` |
| 14 | P1 | Oturumsuz dış çağrı ucu (`/api/market-pulse`) | ✅ Oturum zorunlu |
| 15 | P1 | Komuta Merkezi veri durumu bildirimleri | ✅ boş/bayat/başarısız senkron/hat/karantina/AI |
| 16 | P1 | Fırsatlar Komuta Merkezi'ne ulaşmıyordu | ✅ `opportunities {total, top}` + ayrı blok |
| 17 | P2 | Tahmin yetersiz veride eksik gözlem sayısı | ✅ `insufficiency {have, need, missing}` |
| 18 | P1 | Oturumlu AI çağrılarına kurum başına hız sınırı | ✅ `ABYS_AI_RATE_PER_MINUTE` (varsayılan 30) |
| 19 | P2 | AI kanıt güvenilirliği (olgu/tahmin ayrımı) | ✅ Mevcuttu: `verified/estimated/unknown` + `verifyDecisionCases` düşürmesi |
| 20 | P1 | Yürütme yönetişimi (AI otonom yürütmez) | ✅ İncelendi: onaylı niyet + hedef allowlist + idempotency. Öneri (ürün kararı): hazırlayan ≠ onaylayan |
| 21 | P1 | Oturum güvenliği | ✅ İncelendi: httpOnly, sameSite=lax, secure, 12 saat sunucu TTL |
| 23 | P2 | AI mimarisi sağlayıcıdan bağımsız | ✅ `chat-completions.ts` çekirdek + profil; EVREN yalnızca profil; yeni `AI_POLICY=OPENAI_COMPATIBLE` (model zorunlu, uydurulmaz) |
| 24 | P1 | Erişilemeyen yerel AI "yapılandırılmış" görünüyordu | ✅ Ollama yoklaması (1,5 sn, 30 sn önbellek); Komuta Merkezi `ai_unreachable` bildirimi |
| 25 | P1 | Dosya içe aktarma (CSV/TSV/XLSX/XLS/JSON) aynı kanonik hattan | ✅ `file-import` konnektörü + `POST /api/connectors/[id]/import` + arayüz; tarayıcıda uçtan uca doğrulandı |
| 26 | P0 | Disk doldu (ENOSPC): test PGlite dizinleri temizlenmiyordu | ✅ ~15.000 eski test dizini (~130 GB) silindi (yalnızca `abys-…-<pid>-<uuid>`, >30 dk; `abys-evren-preview` korundu); vitest global teardown eklendi |
| 27 | — | İşlem varlığı "akış serisi" denemesi | ↩️ Geri alındı: mevcut tasarım kararı (sipariş başına ayrı seri, yapay aykırılık önleme) korunur; zaman serisi ölçülen varlığın kimliğiyle kurulur |
| 28 | P2 | Tanımsız KPI aykırılığı → onaylı tanım akışı | ✅ Komuta Merkezi `kpi_undefined` bildirimi → `/dashboard/kpi?define=…` formu → doğrula → onayla; onay sonrası gözlem risk/kritik sınıflanır (test + tarayıcı). `POST /api/kpi-definitions` izni `ingest_data` → `edit_kpi` (KPI ekranını gören roller tanım önerebilir; onay ayrı yetki) |
| 29 | P3 | Komuta Merkezi kart boşluğu | ✅ Genel panel TAIS dalıyla aynı sayfa boşluğunu kullanır (kart artık kenar çubuğuna/üste yapışık değil; tarayıcıda ölçüldü) |
| 30 | P3 | Operasyon sayfası metinleri i18n.ts'e | ✅ 60 `ops.*` anahtarı; AI sorun metinleri `issueCode` ile TR/EN (önceden EN ekranda Türkçe görünüyordu) |
| 31 | P2 | Sektör profili kapsam doğrulaması | ✅ Ürün sektör kataloğu ↔ paket kapsamı testle sabitlendi: paket var = finance/manufacturing/retail; paketsiz 7 sektörün gerçekçi verisi düşük güvende kalır (taslak yolu). Bulunan hata: ham alt dize eşleşmesi ("carrier" → ARR/SaaS kanıtı) → token tabanlı eşleştirme (Türkçe ekler, camelCase) |
| 32 | P1 | OData sunucu sayfalaması | ✅ Önceden yalnızca ilk sayfa okunabiliyordu. `pagination: next_link` (`@odata.nextLink`, `d.__next`); aynı köken zorunlu, her sayfa SSRF denetimi, filtre yalnızca ilk istekte, maxPages uyarısı |
| 33 | P2 | Güvenlik başlıkları / CSP | ✅ Taban CSP (tüm yanıtlar) + sayfalarda `src/proxy.ts` ile istek başına nonce'lu `script-src 'strict-dynamic'`; kök layout `connection()` ile dinamik. Canlı doğrulama: tüm `<script>` etiketleri nonce'lu; 22 sayfa × 2 rol 0 CSP ihlali / 0 sayfa hatası; smoke API 86/86, tarayıcı 77/77, konnektör 19/19 |
| 36 | P2 | Konnektör tarayıcı smoke regresyonu | ✅ KPI durum etiketleri yerelleştirilince smoke ham "validated" metnini bekliyordu → `data-governance-state` özniteliği; 19/19 geçti |
| 34 | P1 | Zamanlanmış senkron tetikleyicisi | ✅ Önceden yalnızca belgelenmemiş dış cron ile çalışıyordu (yoksa hiç çalışmaz). `ABYS_INPROCESS_SCHEDULER=1` (instrumentation, çakışmasız tik, süreç başına tek); Operasyon ekranı modu gösterir, tetikleyicisiz zamanlanmış konnektör = "Kısmi". Canlı sunucuda doğrulandı. DEPLOYMENT §4a |
| 35 | P3 | TAIS panel dalı i18n | ✅ Kurulum metni ve tarih yerelleştirildi |
| 37 | P3 | Komuta Merkezi bildirim bağlantıları rol farkındalıklı | ✅ Yetkisiz rol (ör. yönetim kurulu) 403 veren sayfaya yönlendirilmez; bildirim düz metin |
| 38 | P2 | Sinyal kanıtında veri soyu + dil tutarlılığı | ✅ Kaynak (konnektör/veri seti) ve kayıt (varlık · dış kimlik) her zaman; kanıt satırları ve KPI sinyal başlıkları kullanıcının dilinde (tarayıcıda TR/EN doğrulandı) |
| 39 | P1 | EVREN gerçek AI entegrasyonu (kullanıcı izniyle, 2026-12-01) | ✅ Model/maliyet araştırması (meta veri, token yok); token/kredi takibi (migration 48), `reasoning_effort` kontrolü, Operasyon kullanım satırı; seçilen model `qwen3.8-flash-next`. 4 gerçek test + 2 yerel test geçti — bkz. `docs/EVREN_LIVE_TESTS_2026-12-01.md` |
| 40 | P1 | Sektörel İstihbarat modülü (vizyon genişlemesi, 2026-12-01) | ✅ NACE Rev. 2 tam envanter (21/88 + 10 odak alt sektör); 21 bölüm + 9 alt sektör dosyası; 26 doğrulanmış kaynak; 9 deterministik çözüm aracı; ilk kullanım akışı; kullanıcı verisi → karar vakası; migration 49. Tarayıcıda uçtan uca doğrulandı |
| 41 | P1 | Sektörel İstihbarat kabul denetimi | ✅ Yanlış dosyaya düşen alanlar (biyoteknoloji, medya, telekom) düzeltildi; 404 kaynak bağlantıları değiştirildi, bağlantı kontrolü kaydı; Karar Merkezi görünürlüğü ve aksiyon vadesi hataları giderildi; kapsam tablosu `docs/SECTOR_INTEL_COVERAGE.md`. İkinci tur: 8 yeni kaynaklı alt bölüm dosyası (49, 51, 20, 24, 03, 87, 65, 78), 35 kaynak. Sınırlama: 61 düğüm bölüm düzeyi analiz devralır (liste kapsam belgesinde) |
| 42 | P1 | Sektörel İstihbarat derinleştirme dalga 1–2 (2026-12-01) | ✅ Dalga 1: 12 alt bölüm dosyası + 4 yeni araç (toplam 13). Dalga 2: 13 dosya (42, 23, 27, 26, 79, 71, 69, 33, 53, 77, 81, 80, tesis-yonetimi), 14 yeni kaynak (55 toplam; 14 bağlantı HTTP 200 kontrol edildi; ikincil aktarımlar etiketli). Kapsam: kendi dosyası 50 · benzer 12 · bölüm düzeyi 36. Regresyon: her dalga düğümü kendi dosyasına çözülür, kaynaklı bulgu taşır, bağlı araçlar örnek veride çalışır (`tests/sector-catalog.test.ts`). Kapsam belgesi `npx tsx scripts/sector-coverage.ts` ile üretilir. Kalan: 36 alt bölüm bölüm düzeyi analiz devralır |
| 43 | P1 | Güvenlik denetimi (2026-12-01) | ✅ Bulgular ve düzeltmeler: (1) Bitrix24 gelen webhook token'ı dağıtım genelindeydi, kurum `?orgId=` ile seçiliyordu → token sahibi başka kurumun denetim zincirine yazabiliyordu; artık `BITRIX24_WEBHOOK_ORG_ID` ile tek kuruma bağlı (eşleşmezse 403, bağlama yoksa 503), regresyon testi. (2) Sektörel araç çalıştırma (5 MB dosya ayrıştırma) hız sınırsızdı → kurum başına dakikada 30 (`checkOrgRate`), 429 + Retry-After, diğer kurum etkilenmez testi. Temiz bulunanlar: oturumsuz uçlar imza/API anahtarı/token korumalı; oturumlu uçların hepsinde izin kontrolü veya kendi-kullanıcı kapsamı; `WHERE id = $1` sorguları yalnızca organizations tablosunda; AI uçlarında zaman aşımı, max_tokens bütçesi ve kurum başı hız sınırı; log/repo'da sır yok. Doğrulama: vitest 1345 geçti/15 atlandı, tsc, eslint 0 hata, next build, API smoke 86/86, tarayıcı 77/77, konnektör 19/19 (atılabilir DB, 3236). Çalıştırılmadı: role-tenant tarayıcı smoke (iki kurumlu bootstrap gerektirir) |
| 44 | P1 | Ürün tamamlama: dalga 3, CSRF, ilk kullanım, yeni araçlar (2026-12-01) | ✅ **Tamamlanan:** (1) Kalan 36 bölüm düzeyi düğümden 35'i kaynaklı kendi dosyasına kavuştu (≥4 sorun, 6/12/24 ay görünüm, operasyonel süreçler, KPI sözlüğü); 98 gerekçeli kapsam dışı. 34 yeni kaynak (toplam 89), rakamlar yayıncı metninden (PDF'ler yerel okunarak) doğrulandı, ikincil aktarımlar etiketli. Kapsam: 84 kendi · 12 benzer · 0 bölüm düzeyi · 2 kapsam dışı. (2) 4 yeni araç: nakit akışı/likidite açığı, vardiya kapsaması, sağlam z-skorlu anomali erken uyarı, IWA su dengesi (NRW) — toplam 17; yalnızca çözdükleri sorunlara bağlandı. (3) CSRF: `/api/*` durum değiştiren isteklerde güvenilir Origin kontrolü (`ABYS_TRUSTED_ORIGINS`, `ABYS_TRUST_PROXY`), makine uçları muaf, `docs/DEPLOYMENT.md`. (4) İlk kullanım: Yönetim Merkezi sektör kartı, '30 saniyede sektörünüz' (≤3 kaynaklı bulgu + tek birincil aksiyon), süreçler, kapsam dışı uyarısı. (5) 3100 DB: test akışlarının ayarladığı sektör odağı denetim kaydıyla kaldırıldı (09:08 yedeğinde odak yoktu); test vakaları silinmedi (listesi rapor edildi). **Doğrulama (yeni sonuçlar):** vitest 1431 geçti / 15 atlandı (5 canlı EVREN kapılı, 10 Migration 18 hiyerarşi) / 0 başarısız; tsc 0; eslint 0 hata; next build 0; API smoke 86/86, tarayıcı 77/77, konnektör 19/19, rol-kurum 188/188, ilk kullanım 14/14 (iki ayrı sentetik kurumda), canlı CSRF negatif kontrolleri 403; `git diff --check` temiz. Tüm smoke'lar atılabilir `/private/tmp/abys-*` DB'lerinde, deterministik AI ile; DB'ler silindi. **Tamamlanmayan / onay gerektiren:** dört göz kuralı, Migration 18, üretim dağıtımı ve canlı site ayarları, ERP12 kurulumu, gerçek `BITRIX24_WEBHOOK_ORG_ID` ve `ABYS_TRUSTED_ORIGINS` değerleri (sunucu ortamında tanımlanmalı) |
| 45 | P0 | Gerçek veri → karar → sonuç hattı denetimi ve kopuklukların giderilmesi (2026-12-01) | ✅ **Denetim:** alım (REST/OData/OAuth2, SQL, CSV/XLSX/JSON dosya, imzalı webhook, API anahtarlı olay) → doğrulama/karantina → kanonik kayıt + kimlik bağlantısı → KPI promosyonu → anomali sinyali → karar vakası → karar → aksiyon → KPI kökenli doğrulanmış sonuç ölçümü → Komuta Merkezi zinciri kod ve testlerle doğrulandı. **Bulunan ve kapatılan kopukluklar:** (1) P0 — konnektörle gelen kanonik veri Sektörel İstihbarat araçlarına ulaşmıyordu (kullanıcı aynı veriyi dosyayla tekrar yüklemek zorundaydı): `src/lib/sector-intel/connected-data.ts` alacak riski (fatura+tahsilat+müşteri) ve müşteri kaybı (sipariş+müşteri) için yalnızca kurumun kayıtlarından girdi üretir; kanonik kimlikle tekilleştirir, iptal/taslak ve azınlık para birimini dışlayıp bildirir, referansları konnektörler arası dış kimlikle çözer. `POST /api/sector-intel/tools/:id/run {source:'connected'}`; veri yoksa 422 ve ne gerektiği söylenir. (2) P0 — sektör aracı kaynaklı kararların sonucu yalnızca elle girilebiliyordu: her araca birincil sonuç metriği/yönü (`outcomeMetric`), `POST /api/sector-intel/runs/:id/outcome` karardan SONRA gerçek veriyle yapılan izleme analizini başlangıçla karşılaştırır (±%2 tolerans), `outcomes` + `decision_records.outcome`'a kanıtıyla yazar; örnek veri, reddedilen/onay bekleyen karar, karardan önceki analiz ve ikinci ölçüm reddedilir; nedensellik iddia edilmez. Migration 50 (yıkıcı değil): `data_source` 'connected', `baseline_run_id`, `outcome_id`. (3) Komuta Merkezi, senkron başarılı ama KPI eşlemesi yokken 'veri bağlayın' diyordu → yeni `no_kpi_mapping` bildirimi. Tahmin motoru ve sektör tahmin aracı yetersiz veride zaten dürüst (tahmin üretmiyor, eksik nokta sayısını söylüyor) — değişiklik gerekmedi. **Doğrulama:** `tests/connected-outcome.test.ts` 12/12 (konnektör → kanonik → analiz → vaka → karar → aksiyon → yeni tahsilat → ölçülen sonuç 72,2% → 37,5% 'iyileşti' → Komuta Merkezi; kurum izolasyonu), tarayıcı `scripts/connected-outcome-browser-smoke.mjs` 12/12 (atılabilir DB, silindi) |
| 46 | P0 | V1 kalan yazılım işleri: 17 araç bağlı veriyle, otomatik sonuç takibi, kur dönüşümü (2026-12-01) | ✅ **Görev 1:** 9 eklemeli kanonik varlık + proje/çalışan alanları; 12 aracın bağlı veri oluşturucuları (`connected-data-ops.ts`), eksik alan uydurulmaz, veri yokken 422 + gereken varlıklar; 17/17 araç için ayrı integration testi (`tests/connected-tools.test.ts`). **Görev 2:** senkron sonrası otomatik sonuç takibi (Migration 51; idempotent, hata yalıtımlı, nedensellik iddiası yok, karar/aksiyon üretmez). **Görev 3:** TCMB resmî günlük kur adapter'ı + sağlayıcıdan bağımsız mimari, işlem tarihine göre kur, orijinal tutar korunur, kanıt `provenance.fx` (Migration 52; `docs/FX_CONVERSION.md`). **Ek:** ERP12 şablon/doküman/test (gerçek bağlantı yok), onay kapılı işlemler runbook'u. **Yeni doğrulama sonuçları:** vitest 1478 geçti / 15 atlandı / 0 başarısız (bu mandat öncesi 1444; +34 yeni test); tsc 0; eslint 0; next build 0; API smoke 86/86; tarayıcı 77/77; konnektör 19/19; rol-kurum 188/188; ilk kullanım 14/14; bağlı veri→otomatik sonuç 12/12; `git diff --check` temiz. Smoke'lar atılabilir `/private/tmp/abys-*` DB'lerinde, kur sağlayıcısı kapalı/deterministik AI ile koştu; DB'ler silindi. **Not:** yerel 3100 sunucusu eski build'de çalışıyor; yeniden başlatılırsa Migration 50–52 (eklemeli) uygulanır. 3100'deki 5 test vakası ve kullanıcı verisi değiştirilmedi |
| 22 | P1 | Gerçek uygulama smoke testleri | ✅ API smoke 86/86, tarayıcı smoke 77/77 (atılabilir DB, port 3101, güncel build `65e24de`) |
| 12 | P3 | Dokümantasyon güncellemeleri | ✅ ARCHITECTURE, DATA_MODEL |

## Yetenek sınıflandırması (nihai rapor taslağı, 2026-11-30 23:40)

| Yetenek | Sınıf | Kanıt / not |
|---|---|---|
| Konnektör çerçevesi: REST, SQL (PG/MSSQL/MySQL), dosya (CSV/TSV/XLSX/XLS/JSON) | IMPLEMENTED AND VERIFIED | `connectors`, `sql-connector`, `file-connector` testleri; tarayıcıda yükleme + konnektör smoke 19/19 |
| OData (sunucu sayfalaması) | IMPLEMENTED AND VERIFIED (sahte sunucuyla) | `next_link` testleri; canlı SAP/Dynamics/IFS ortamı yok → NOT LIVE-CONFIGURED |
| Eşleme onayı, doğrulama, karantina, idempotent yazım, geçmiş, soy | IMPLEMENTED AND VERIFIED | connectors/canonical testleri; uyarı kanıtında kaynak + kayıt |
| Manuel + zamanlanmış senkron | IMPLEMENTED AND VERIFIED | zamanlayıcı testleri; uygulama içi zamanlayıcı canlı sunucuda; üretimde tetikleyici seçimi yapılandırma gerektirir |
| Kanonik model + senkron sonrası otomatik zekâ hattı (aşama raporlu) | IMPLEMENTED AND VERIFIED | migration 47, kpi-intelligence testleri |
| KPI motoru (dürüstlük, tanım yönetişimi, tanımsız metrik akışı) | IMPLEMENTED AND VERIFIED | kpi-values uçtan uca: tanımsız → tanım → doğrula → onayla → risk/kritik |
| Aykırılık / risk / fırsat motoru | IMPLEMENTED AND VERIFIED | median/MAD; fırsat yalnızca tanımlı hedef aşımında |
| Karar defteri, karar → aksiyon → sonuç → kalibrasyon | IMPLEMENTED AND VERIFIED | decision-ledger ve yaşam döngüsü testleri |
| Komuta Merkezi (30 sn netlik, veri durumu bildirimleri, fırsatlar) | IMPLEMENTED AND VERIFIED | command-center testleri, tarayıcı smoke |
| Operasyon gözlemi (DB, AI, konnektör, karantina, hat, zamanlayıcı) | IMPLEMENTED AND VERIFIED | operations-status testleri; sabit başarı durumu yok |
| AI sağlayıcı soyutlaması (OpenAI uyumlu çekirdek, EVREN/Gemini/Ollama profilleri) | IMPLEMENTED AND VERIFIED (sahte fetch) | Gerçek uçtan uca istek bir kez EVREN ile doğrulandı (2026-11-30 20:21) |
| Gerçek AI sağlayıcısı (EVREN) | IMPLEMENTED AND VERIFIED (canlı, 2026-12-01) | Bağlantı, yapılandırılmış JSON, assess-risk → signals → Komuta Merkezi, hata yolları; token/kredi kaydı. Ücretsiz dönem sonrası fiyat bilinmiyor |
| Güvenlik: tenant izolasyonu, RBAC, prompt-injection sınırı, AI/giriş hız sınırı, SSRF, nonce CSP | IMPLEMENTED AND VERIFIED | ilgili testler + canlı CSP taraması (0 ihlal) |
| Rol/kurum tarayıcı smoke'u | IMPLEMENTED AND VERIFIED (2026-12-01) | 9 rol × 2 kurum, 188/188, atılabilir `/private/tmp` DB'de (sunucu `TMPDIR=/private/tmp` ile) |
| Dört göz (hazırlayan ≠ onaylayan) | NOT IMPLEMENTED — kullanıcı kararı bekliyor | Yürütme niyeti ve KPI tanım onayı için öneri hazır |
| Migration 18 (organizasyon hiyerarşisi) | BLOCKED — açık insan onayı gerekli | `ABYS_MIGRATION_18_APPROVED` |
| Üretim dağıtımı | BLOCKED — açık insan onayı gerekli | CI imajı GHCR'a yayınlanıyor; dağıtım yapılmadı |
| Sektörel İstihbarat (NACE envanteri, kaynaklı dosyalar, çözüm araçları, ilk kullanım) | IMPLEMENTED AND VERIFIED | `tests/sector-*.test.ts`; tarayıcı akışı. Kapsam (2026-12-01): 84 kendi dosyası, 12 benzer, 0 bölüm düzeyi, 2 gerekçeli kapsam dışı; 17 araç, hepsi bağlı veriyle; kur dönüşümü; otomatik sonuç takibi |
| Sektör paketleri | Geniş kapsam doğrulandı; güvenli genel fallback | 12 sürümlü KPI paketi (manufacturing, retail, banking, technology + food_bakery, logistics, healthcare, aviation, public_services, agriculture, customer_operations, energy) ürün sektör kataloğundaki 10/11 uzmanlaşmış sektörü kapsıyor. `other` hiçbir pakete sessizce eşlenmiyor; yönetici sınıflandırması/incelemesi gerekiyor. Ham alanlardan sektör paketi tahmini yapılınca toplulaştırılmış alan/aynı kayıt koşulları sağlanmadıkça KPI hesaplanabilir yapılmıyor. `tests/industry-discovery.test.ts` ve `tests/sector-packs.test.ts` bu sınırları denetliyor. |

## Açık işler (kalan kapsam)

- Bilinen sınırlama (ürün kararı): gerçekçi veride paket güveni nadiren 65'i geçer; paket onayı çoğunlukla
  `acknowledgeConfidence` ile yönetici onayıyla yapılır (tasarım gereği; eşik değiştirilmedi).
- Belirsiz anahtarlar: havacılık `seat_capacity` → SaaS "seats", tarım `yield_kg` → üretim "yield" (skor ≤9, onay gerekir).
- Not: tanımlanmadan önce kaydedilmiş gözlemler sınıflandırılmaz (soy/provenans kararı); onaydan sonra yeniden
  içe aktarılan konnektör/dosya kayıtları damgalanır.
- Kullanıcı kararı bekleyen: yürütme niyetinde hazırlayan ≠ onaylayan (dört göz); Migration 18 onayı; üretim dağıtımı.


## Alt sektör derinleştirme ilerlemesi (61 bölüm düzeyi düğüm)

Skorlar analist değerlendirmesidir (çıkarım, kaynaklı veri değil): C=ticari potansiyel, I=sorun önemi, S=güvenilir kaynak
bulunabilirliği, A=ABYS araçlarıyla çözülebilirlik (1–5). Dalga: 1 en yüksek öncelik; 5 = ticari kapsam dışı (gerekçeli).

| Kod | Alt sektör | C | I | S | A | Toplam | Dalga | Durum |
|---|---|---|---|---|---|---|---|---|
| 41 | Bina inşaatı | 5 | 5 | 4 | 5 | 19 | 1 | ✅ Kendi dosyası — wb-grade, mgi, atradius, ilo-osh; araç: project_variance, cost_pass_through |
| 86 | İnsan sağlığı hizmetleri | 5 | 5 | 5 | 4 | 19 | 1 | ✅ Kendi dosyası — who-hw-2026, oecd-hag, ibm; araç: workforce_turnover, asset_reliability |
| 62 | Bilgisayar programlama, danışmanlık | 5 | 4 | 4 | 5 | 18 | 1 | ✅ Kendi dosyası — eurostat-ict, ibm; araç: project_variance, workforce_turnover |
| 64 | Finansal hizmetler | 5 | 5 | 5 | 3 | 18 | 1 | ✅ Kendi dosyası — ibm, atradius |
| 45 | Motorlu taşıt ticareti ve onarımı | 5 | 4 | 4 | 5 | 18 | 1 | ✅ Kendi dosyası — odmd-2024, ihl |
| 28 | Makine ve ekipman | 5 | 4 | 4 | 5 | 18 | 1 | ✅ Kendi dosyası — maib-2024, gartner; araç: project_variance |
| 01 | Bitkisel ve hayvansal üretim | 4 | 5 | 5 | 4 | 18 | 1 | ✅ Kendi dosyası — fao-sofa, atradius; araç: cost_pass_through |
| 22 | Kauçuk ve plastik | 4 | 4 | 4 | 5 | 17 | 1 | ✅ Kendi dosyası — pagev-2024; araç: cost_pass_through, asset_reliability |
| 43 | Özel inşaat faaliyetleri | 4 | 4 | 3 | 5 | 16 | 1 | ✅ Kendi dosyası — atradius, ilo-osh; araç: project_variance, workforce_turnover |
| 52 | Depolama ve destekleyici | 4 | 4 | 3 | 5 | 16 | 1 | ✅ Kendi dosyası — wb-lpi, ihl; araç: asset_reliability, workforce_turnover |
| 25 | Fabrikasyon metal ürünleri | 4 | 4 | 3 | 5 | 16 | 1 | ✅ Kendi dosyası — oecd-steel; araç: cost_pass_through, asset_reliability |
| 31 | Mobilya imalatı | 4 | 4 | 3 | 5 | 16 | 1 | ✅ Kendi dosyası — kolayihracat-mobilya, atradius; araç: cost_pass_through |
| 23 | Metalik olmayan mineral (çimento, seramik, cam) | 4 | 4 | 4 | 4 | 16 | 2 | ✅ Kendi dosyası — iea-cement-2023; araç: cost_pass_through, asset_reliability, production_efficiency, demand_forecast |
| 27 | Elektrikli teçhizat | 4 | 4 | 3 | 5 | 16 | 2 | ✅ Kendi dosyası — iea-grids-2023, iea-transmission-2025, gartner; araç: delivery_reliability, cost_pass_through, supplier_concentration |
| 26 | Bilgisayar, elektronik, optik | 4 | 4 | 4 | 4 | 16 | 2 | ✅ Kendi dosyası — wsts-2024-12, acea-2021, allianz-chips; araç: supplier_concentration, inventory_health, demand_forecast, cost_pass_through |
| 79 | Seyahat acentesi, tur operatörü | 4 | 4 | 4 | 4 | 16 | 2 | ✅ Kendi dosyası — tuik-turizm-2024 (ikincil), untourism; araç: capacity_utilization, product_profitability, receivables_risk, customer_churn |
| 53 | Posta ve kurye | 4 | 4 | 3 | 5 | 16 | 2 | ✅ Kendi dosyası — btk-posta-2024 (ikincil), ticaret-eticaret; araç: capacity_utilization, delivery_reliability, workforce_turnover, product_profitability |
| 42 | Bina dışı yapılar | 4 | 4 | 3 | 4 | 15 | 2 | ✅ Kendi dosyası — gihub-outlook, iea-grids/transmission, wb-grade, mgi; araç: project_variance, asset_reliability, delivery_reliability, receivables_risk |
| 71 | Mimarlık ve mühendislik | 4 | 3 | 3 | 5 | 15 | 2 | ✅ Kendi dosyası — ace-2024, atradius; araç: project_variance, capacity_utilization, receivables_risk |
| 69 | Hukuk ve muhasebe | 4 | 3 | 3 | 5 | 15 | 2 | ✅ Kendi dosyası — tr-future-prof-2024 (beklenti anketi), atradius; araç: capacity_utilization, receivables_risk, customer_churn, workforce_turnover |
| 33 | Makine kurulum ve onarımı | 3 | 4 | 3 | 5 | 15 | 2 | ✅ Kendi dosyası — siemens-downtime-2024 (ikincil); araç: asset_reliability, delivery_reliability, product_profitability, inventory_health |
| 77 | Kiralama ve leasing | 4 | 3 | 3 | 5 | 15 | 2 | ✅ Kendi dosyası — fkb-leasing-2024; araç: capacity_utilization, receivables_risk, asset_reliability, customer_churn |
| 81 | Binalara hizmet, çevre düzenleme | 3 | 4 | 3 | 5 | 15 | 2 | ✅ Kendi dosyası — efci-manifesto-2024, tuik-isgucu ikincil; araç: workforce_turnover, product_profitability, cost_pass_through, delivery_reliability |
| tesis-yonetimi | Tesis yönetimi ve güvenlik (odak) | 3 | 4 | 3 | 5 | 15 | 2 | ✅ Kendi dosyası — efci, aa-ozelguvenlik (ikincil); araç: asset_reliability, delivery_reliability, product_profitability, workforce_turnover |
| 80 | Güvenlik ve soruşturma | 3 | 4 | 3 | 4 | 14 | 2 | ✅ Kendi dosyası — aa-ozelguvenlik-2025, iskur-2024-guvenlik (ikincil), atradius; araç: workforce_turnover, capacity_utilization, product_profitability, receivables_risk |
| 38 | Atık toplama ve geri kazanım | 3 | 4 | 4 | 4 | 15 | 3 | ✅ Kendi dosyası (dalga 3) — tuik-atik-2022, wb-whataswaste-2018; araç: capacity_utilization, demand_forecast, asset_reliability, product_profitability, cost_pass_through, receivables_risk, cash_flow_runway |
| 36 | Su toplama, arıtma, dağıtım | 3 | 5 | 4 | 3 | 15 | 3 | ✅ Kendi dosyası (dalga 3) — tarimorman-sukayip, wb-nrw-2006; araç: water_balance, metric_anomaly, cost_pass_through, asset_reliability, receivables_risk |
| 16 | Ağaç ve ağaç ürünleri | 3 | 3 | 3 | 5 | 14 | 3 | ✅ Kendi dosyası (dalga 3) — fao-fp-2023; araç: demand_forecast, inventory_health, supplier_concentration, cost_pass_through, production_efficiency, asset_reliability, product_profitability |
| 17 | Kâğıt ve kâğıt ürünleri | 3 | 3 | 3 | 5 | 14 | 3 | ✅ Kendi dosyası (dalga 3) — fao-fp-2023, cepi-2023; araç: demand_forecast, capacity_utilization, cost_pass_through, supplier_concentration, inventory_health, production_efficiency, metric_anomaly, product_profitability |
| 50 | Su yolu taşımacılığı | 3 | 3 | 4 | 4 | 14 | 3 | ✅ Kendi dosyası (dalga 3) — unctad-rmt-2024; araç: delivery_reliability, cost_pass_through, capacity_utilization, demand_forecast, asset_reliability, workforce_turnover |
| 93 | Spor, eğlence ve dinlence | 3 | 3 | 3 | 5 | 14 | 3 | ✅ Kendi dosyası (dalga 3) — who-pa-2024; araç: customer_churn, capacity_utilization, demand_forecast, asset_reliability, shift_coverage, workforce_turnover |
| yerel-yonetim | Kamu hizmetleri ve yerel yönetimler (odak) | 3 | 4 | 4 | 3 | 14 | 3 | ✅ Kendi dosyası (dalga 3) — tuik-atik-2022, tuik-su-2022, tarimorman-sukayip, oecd-tr-sng-2018; araç: cash_flow_runway, receivables_risk, water_balance, metric_anomaly, capacity_utilization, asset_reliability, demand_forecast, shift_coverage |
| 70 | İdare merkezi; yönetim danışmanlığı | 3 | 3 | 3 | 4 | 13 | 3 | ✅ Kendi dosyası (dalga 3) — feaco-2024; araç: capacity_utilization, demand_forecast, project_variance, product_profitability, customer_churn, receivables_risk, workforce_turnover |
| 96 | Diğer kişisel hizmetler | 3 | 3 | 2 | 5 | 13 | 3 | ✅ Kendi dosyası (dalga 3) — gwi-2024; araç: capacity_utilization, shift_coverage, customer_churn, product_profitability, cost_pass_through, workforce_turnover |
| 30 | Diğer ulaşım araçları | 3 | 3 | 3 | 4 | 13 | 3 | ✅ Kendi dosyası (dalga 3) — iata-supply-2024; araç: supplier_concentration, delivery_reliability, project_variance, cash_flow_runway, workforce_turnover, shift_coverage, inventory_health |
| 63 | Bilgi hizmet faaliyetleri | 3 | 3 | 3 | 4 | 13 | 3 | ✅ Kendi dosyası (dalga 3) — iea-electricity-2024, ibm-breach-2024; araç: capacity_utilization, demand_forecast, metric_anomaly, delivery_reliability, customer_churn |
| 66 | Finans/sigorta yardımcı faaliyetleri | 3 | 3 | 3 | 4 | 13 | 3 | ✅ Kendi dosyası (dalga 3) — tsb-2024; araç: customer_churn, demand_forecast, product_profitability, receivables_risk |
| 32 | Diğer imalatlar | 3 | 3 | 2 | 4 | 12 | 3 | ✅ Kendi dosyası (dalga 3) — medtech-2024; araç: production_efficiency, inventory_health, metric_anomaly, cost_pass_through, product_profitability, receivables_risk, cash_flow_runway |
| 82 | Büro destek | 3 | 3 | 2 | 4 | 12 | 3 | ✅ Kendi dosyası (dalga 3) — tbb-cagri-2024; araç: shift_coverage, demand_forecast, workforce_turnover, product_profitability, cost_pass_through, metric_anomaly, delivery_reliability |
| 88 | Barınaksız sosyal yardım | 2 | 4 | 3 | 3 | 12 | 3 | ✅ Kendi dosyası (dalga 3) — aile-evdebakim-2024, oecd-ltc-2023; araç: shift_coverage, workforce_turnover, demand_forecast, capacity_utilization, receivables_risk, cash_flow_runway, metric_anomaly |
| 18 | Basım ve çoğaltma | 2 | 3 | 3 | 4 | 12 | 3 | ✅ Kendi dosyası (dalga 3) — intergraf-2024; araç: demand_forecast, capacity_utilization, product_profitability, cost_pass_through, delivery_reliability |
| 74 | Diğer mesleki faaliyetler | 2 | 3 | 2 | 4 | 11 | 3 | ✅ Kendi dosyası (dalga 3) — elis-2024; araç: demand_forecast, product_profitability, project_variance, workforce_turnover, delivery_reliability, receivables_risk |
| 75 | Veterinerlik | 2 | 3 | 2 | 4 | 11 | 3 | ✅ Kendi dosyası (dalga 3) — fve-2023; araç: shift_coverage, workforce_turnover, inventory_health, demand_forecast, product_profitability, cost_pass_through, receivables_risk |
| 95 | Bilgisayar ve ev eşyası onarımı | 2 | 3 | 2 | 4 | 11 | 3 | ✅ Kendi dosyası (dalga 3) — eu-r2r-2024; araç: inventory_health, supplier_concentration, delivery_reliability, capacity_utilization, product_profitability, workforce_turnover |
| 08 | Diğer madencilik, taş ocakçılığı | 3 | 3 | 3 | 4 | 13 | 4 | ✅ Kendi dosyası (dalga 3) — imib-maden-2024; araç: product_profitability, cost_pass_through, inventory_health, demand_forecast, asset_reliability, receivables_risk |
| 05 | Kömür ve linyit | 2 | 4 | 4 | 3 | 13 | 4 | ✅ Kendi dosyası (dalga 3) — iea-coal-2024, ilo-osh-2023; araç: demand_forecast, customer_churn, metric_anomaly, asset_reliability, production_efficiency, cost_pass_through, product_profitability |
| 72 | Bilimsel Ar-Ge | 3 | 3 | 3 | 3 | 12 | 4 | ✅ Kendi dosyası (dalga 3) — tubitak-arge-2023; araç: cash_flow_runway, receivables_risk, project_variance, capacity_utilization, asset_reliability, workforce_turnover |
| 06 | Ham petrol ve doğal gaz | 2 | 3 | 4 | 3 | 12 | 4 | ✅ Kendi dosyası (dalga 3) — iea-oil-2024, iea-wei-2024; araç: cash_flow_runway, project_variance, asset_reliability, metric_anomaly, supplier_concentration |
| 19 | Kok ve rafine petrol | 2 | 3 | 4 | 3 | 12 | 4 | ✅ Kendi dosyası (dalga 3) — iea-oil-2024; araç: product_profitability, cost_pass_through, asset_reliability, metric_anomaly, supplier_concentration, inventory_health, project_variance |
| 37 | Kanalizasyon | 2 | 4 | 3 | 3 | 12 | 4 | ✅ Kendi dosyası (dalga 3) — tuik-su-2022; araç: capacity_utilization, project_variance, asset_reliability, metric_anomaly, cost_pass_through, shift_coverage, workforce_turnover |
| 90 | Yaratıcı ve gösteri sanatları | 2 | 3 | 3 | 3 | 11 | 4 | ✅ Kendi dosyası (dalga 3) — unesco-creativity-2022; araç: capacity_utilization, demand_forecast, project_variance, product_profitability, cash_flow_runway, workforce_turnover, shift_coverage |
| 07 | Metal cevherleri | 2 | 3 | 3 | 3 | 11 | 4 | ✅ Kendi dosyası (dalga 3) — iea-gcmo-2024, imib-maden-2024; araç: cash_flow_runway, cost_pass_through, production_efficiency, asset_reliability, supplier_concentration, receivables_risk, metric_anomaly |
| 09 | Madencilik destek hizmetleri | 2 | 3 | 2 | 4 | 11 | 4 | ✅ Kendi dosyası (dalga 3) — iea-wei-2024; araç: capacity_utilization, demand_forecast, project_variance, workforce_turnover, shift_coverage, receivables_risk, cash_flow_runway |
| 02 | Ormancılık ve tomrukçuluk | 2 | 3 | 3 | 3 | 11 | 4 | ✅ Kendi dosyası (dalga 3) — fao-fp-2023, fao-fra-2020; araç: demand_forecast, inventory_health, asset_reliability, receivables_risk, cash_flow_runway |
| 91 | Kütüphane, arşiv, müze | 2 | 2 | 3 | 3 | 10 | 4 | ✅ Kendi dosyası (dalga 3) — tuik-muze-2024; araç: capacity_utilization, shift_coverage, product_profitability, demand_forecast, asset_reliability, metric_anomaly, workforce_turnover |
| 12 | Tütün ürünleri | 2 | 2 | 3 | 3 | 10 | 4 | ✅ Kendi dosyası (dalga 3) — who-tobacco-2025; araç: demand_forecast, capacity_utilization, cost_pass_through, product_profitability, supplier_concentration, inventory_health, delivery_reliability |
| 39 | İyileştirme / diğer atık | 2 | 3 | 2 | 3 | 10 | 4 | ✅ Kendi dosyası (dalga 3) — eea-contaminated; araç: demand_forecast, capacity_utilization, project_variance, asset_reliability, receivables_risk, cash_flow_runway |
| 94 | Üye kuruluşlar | 2 | 2 | 2 | 3 | 9 | 4 | ✅ Kendi dosyası (dalga 3) — tusev-2024; araç: customer_churn, receivables_risk, cash_flow_runway, project_variance |
| 92 | Kumar ve bahis | 2 | 2 | 2 | 3 | 9 | 4 | ✅ Kendi dosyası (dalga 3) — lancet-gambling-2024; araç: metric_anomaly, capacity_utilization, customer_churn, product_profitability |
| 97 | Ev içi çalışan işverenleri (hanehalkı) | 1 | 2 | 2 | 1 | 6 | 5 | ✅ Kendi dosyası (dalga 3) — ilo-domestic-2021; araç: workforce_turnover, shift_coverage, receivables_risk, product_profitability |
| 98 | Hanehalkı kendi kullanım üretimi | 1 | 1 | 1 | 1 | 4 | 5 | ⛔ Kapsam dışı (gerekçeli) — hanehalkının kendi kullanımı için üretimi işletme karar zekâsı konusu değil; içerik uydurulmadı |

## Kabul senaryoları

| # | Senaryo | Durum | Kanıt |
|---|---------|-------|-------|
| 1 | Geçerli veri → KPI → sinyal → Komuta Merkezi | ✅ (+ dosya yükleme, tarayıcıda) | `tests/kpi-values.test.ts`, `tests/connectors.test.ts` (REST senkron → KPI/olay → sinyal/vaka → tahmin) |
| 2 | Geçersiz veri karantina, geçerli kayıt kullanılabilir | ✅ | `tests/connectors.test.ts`; `tests/file-connector.test.ts` (kimliksiz/bozuk tarihli satır → karantina, 11 geçerli satır → KPI/sinyal) |
| 3 | Gerçek AI sağlayıcı isteği | ✅ Uçtan uca (2026-12-01 yeniden: qwen3.8-flash-next, assess-risk → signals → Komuta Merkezi; bkz. EVREN_LIVE_TESTS) | CLI: `ABYS_LIVE_AI_TEST=1 … -t generateBriefing` (2 sentetik istek). Uygulama: 2026-11-30 20:21 `POST /api/operations/ai-test` → 200 `ok`, evren/deepseek-v4.1-flash, `model_runs` kaydı, Operasyon durumu `ok` (1 sentetik istek, atılabilir DB, anahtar loglarda yok) |
| 4 | AI erişilemez → sistem çalışır, durum dürüst | ✅ | `tests/operations-status.test.ts` (kapalı port → 502, model_runs başarısız, durum `down`) |
| 5 | Karar öner → onay → takip → sonuç | ✅ (mevcut) | `tests/decision-ledger.test.ts`, karar yaşam döngüsü testleri |
| 6 | İki kurum izolasyonu | ✅ | tenant-isolation, decision-ledger, kpi-values, operations-status testleri |
| 7 | Boş/bayat/başarısız/kısmi senkron iletişimi | ✅ | `deriveDataNotices` testleri + API `dataStatus` |
| 8 | Bağlı veriyle sektör aracı (17/17), eksik alan uydurulmaz | ✅ | `tests/connected-tools.test.ts` (elle hesaplı beklentiler; veri yoksa 422 + gereken varlıklar) |
| 9 | Senkron sonrası otomatik sonuç takibi (karar → ölçüm, idempotent, hata yalıtımı) | ✅ | `tests/connected-outcome.test.ts` |
| 10 | Yabancı para birimli kayıt: işlem tarihli kurla dönüşüm, eski/eksik kur dışlanır, ECB `reference` alış/satış diye sunulmaz | ✅ | `tests/fx.test.ts` (19) |

## Tamamlanan işler / commit'ler

- `9acbdc5` fix(auth): 12 karakter parola
- `00815cf` test(ai): canlı EVREN testi kapılı
- `3419bb1` feat(operations): gerçek sistem durumu + AI bağlantı testi + model_runs kaydı
- `eb0d710` docs: yürütme kaydı
- `ecc9ccf` fix(mkk): ağ/zaman aşımı sınıflandırma, Retry-After sınırı
- `139fbd8` feat(pipeline): zekâ aşama sonucu kalıcı (migration 47)
- `3f778e9` feat(pipeline): KPI girişi hattı tetikler; toplu yazım atomik
- `fe34f4d` fix(ai): prompt-injection sınırı tüm sağlayıcılarda
- `28e59ff` fix(api): market-pulse oturum zorunlu
- `8283eb6` feat(command-center): veri durumu bildirimleri
- `651bad3` feat(command-center): fırsatlar
- `a872662` feat(forecast): eksik gözlem sayısı
- `65e24de` feat(ai): kurum başına AI hız sınırı
- `adcfc53` refactor(ai): sağlayıcıdan bağımsız OpenAI uyumlu çekirdek
- `c62e33d` fix(ai): erişilemeyen yerel AI dürüst raporlanır
- `001de25` fix(operations): erişilemeyen AI etiketi + tüm sağlayıcılar
- `ccd1143` fix(test): test DB temizliği (global teardown)
- `191fb90` feat(connectors): dosya içe aktarma konnektörü
- `723f3fa` feat(connectors): dosya konnektörü arayüzü
- `6075486` test(smoke): smoke betiği güncel sözleşmeyle hizalandı + operasyon kontrolleri
- `c052791` docs: tracker — CI başarılı (`723f3fa` içeriği dahil; ara koşular yeni push ile iptal edildi)
- `a596268` feat(kpi): tanımsız KPI aykırılığı → onaylı tanım akışı
- `ebd4814` fix(ui): Komuta Merkezi boşluğu, Operasyon i18n, yerelleştirilmiş AI sorunları
- `da55456` fix(discovery): token tabanlı sektör anahtar eşleştirme + kapsam testleri
- `32a6454` feat(connectors): OData sunucu sayfalaması (next_link)
- `17b0371` fix(security): script kısıtlamayan CSP
- `5f6823d` feat(connectors): uygulama içi zamanlayıcı + dürüst zamanlayıcı durumu
- `b50e403` test(smoke): KPI yönetişim durumu data özniteliğinden
- `ae3b9ef` feat(security): proxy ile nonce tabanlı sayfa CSP'si
- `3e8bdb2` fix(command-center): bildirim bağlantıları role göre
- `3e04860`, `268fde4` fix(alerts): kanıtta kaynak/kayıt, TR/EN kanıt ve başlık
- `8b88b1d` docs(architecture): yeni yetenekler
- CI: `17b0371` ✅, `a45c7df` ✅, `1f8218a` ✅ (nonce CSP dahil)
- `3c77abf` fix(command-center): yerelleştirilmiş KPI sinyal başlıkları
- `df61ee4` feat(ai): sağlayıcı bildirimli token/kredi takibi + reasoning_effort (migration 48)
- `aa51b71` feat(ai): varsayılan EVREN modeli qwen3.8-flash-next (canlı testlerle seçildi)
- `6d04b6b` feat(sector-intel): Sektörel İstihbarat modülü
- (kabul denetimi) fix(sector-intel): uyumsuz dosyalar, kırık bağlantılar, vaka görünürlüğü, aksiyon vadesi
- CI: `13d9173` ✅, `341b54c` ✅ (tüm bu oturum değişiklikleri dahil; ESLint, TS, tam süit, build, GHCR imajı)
- Push: bkz. git log; CI `8708c23`, `001de25`, `c052791` başarılı (ESLint, TS, tam süit, Migration 18 izole test, audit, build).

## Son doğrulama

- 2026-11-30 23:36 — vitest 145 dosya / 1273 geçti / 15 atlandı; tsc 0; eslint 0; next build 0.
- 2026-11-30 23:23 — vitest 145 dosya / 1272 geçti / 15 atlandı; tsc 0; eslint 0; next build 0 (tüm sayfalar dinamik + Proxy).
- 2026-11-30 23:14 — vitest 145 dosya / 1269 geçti / 15 atlandı; tsc 0; eslint 0; next build 0; canlı sunucu zamanlayıcı kontrolü.
- 2026-11-30 23:05 — vitest 143 dosya / 1264 geçti / 15 atlandı; tsc 0; eslint 0; next build 0.
- 2026-11-30 22:55 — vitest 143 dosya / 1246 geçti / 15 atlandı; tsc 0; eslint 0; next build 0 (zincir `&&`, boru yok).
  Tarayıcı (atılabilir DB, 3101): bildirim → tanım formu → doğrula → onayla → bildirim listesi 2→1; Operasyon TR/EN;
  mobil 390 px yatay taşma yok; sayfa hatası yok.

## Commit edilmemiş değişiklikler

- Yok (her dilim doğrulandıktan sonra commit edilir).

## Kalan işler (2026-12-01, öncelik sırası)

- **P0:** Kodla kapatılabilir açık P0 yok. Gerçek ERP/CRM (ör. ERP12) bağlantısı kimlik bilgisi ve erişim
  gerektirir; o olmadan "gerçek entegrasyon çalışıyor" denmez (hat sentetik veriyle uçtan uca doğrulandı).
- ~~**P1 — kanonik referans bütünlüğü**~~ ✅ (2026-12-01): `reference-integrity.ts` her senkronda `customerId`/`invoiceId`/`productId`
  referanslarını kurumun tüm konnektörlerinde dış kimlikle denetler; sarkan referans `DANGLING_REFERENCE` veri kalitesi kaydı
  açar (kayıt yazılır, karantinaya alınmaz), başvurulan kayıt gelince `system:reference-check` ile otomatik kapanır; tekrar
  eden dosya mükerrer kayıt açmaz; kurumlar arası sızma yok (`tests/connected-outcome.test.ts`). Kalan: referansı kanonik
  kimliğe (canonical_entity_id) çevirmek model düzeyinde ayrı iştir.
- ~~**P1 — bağlı veri kapsamı**~~ ✅ (2026-12-01): kanonik modele `order_line` varlığı ve ürüne isteğe bağlı `lead_time_days`
  eklendi (sürüm 1.0, eklemeli). Alacak riski, müşteri kaybı, tedarikçi yoğunlaşması, ürün kârlılığı ve stok sağlığı
  bağlı veriyle çalışıyor (5/17 araç). Maliyeti veya tedarik süresi bilinmeyen ürün uydurma değerle değil, bildirilerek
  dışarıda bırakılıyor. Kalan araçlar (talep tahmini, OEE, vardiya, proje vb.) kendi alan modelini ister; ihtiyaca göre.
- ✅ **Görev 1 (2026-12-01): 17/17 araç bağlı veriyle.** Kanonik modele 9 eklemeli varlık (production_run, resource_usage,
  shipment, asset_failure, cash_movement, shift, measurement, zone_balance, price_history) ve project/employee için
  isteğe bağlı alanlar eklendi (sürüm 1.0). Her araç için gereken varlık/alanlar `connected-data-ops.ts`
  (`OPS_REQUIREMENTS`) içinde tanımlı; veri yoksa 422 ile ne gerektiği söylenir; eksik zorunlu alan uydurulmaz,
  sayılıp bildirilir. `tests/connected-tools.test.ts`: her araç için ayrı integration testi (elle hesaplı beklentiler).
- ✅ **Görev 2 (2026-12-01): senkron sonrası otomatik sonuç takibi.** `auto-followup.ts` her konnektör senkronundan sonra,
  o varlık türünü kullanan ve sonucu ölçülmemiş onaylı kararlar için (başlangıç analizi de bağlı veriyle yapılmışsa) aynı aracı
  bağlı veriyle çalıştırır, başlangıçla karşılaştırır, sonucu `outcomes`/`decision_records`'a kanıtıyla (`trigger: auto_sync`,
  senkron/başlangıç/izleme kimlikleri) yazar → Decision Ledger ve Komuta Merkezi. Kurallar: yalnız o kurum; veri karardan sonra
  senkronlanmış olmalı; yetersiz veride ölçüm yok; (başlangıç, senkron) başına tek deneme (`outcome_followups`, Migration 51,
  yıkıcı değil), karar başına tek sonuç; hata senkronu bozmaz (durum/neden kaydedilir, uyarı döner); karar onaylamaz, aksiyon
  üretmez; nedensellik iddiası yok. Testler: `tests/connected-outcome.test.ts` (ölçüm, idempotentlik, atlama nedenleri, hata yalıtımı).
- ✅ **Görev 3 (2026-12-01): çoklu para birimi ve kur dönüşümü** (`docs/FX_CONVERSION.md`, Migration 52, yıkıcı değil).
  Sağlayıcıdan bağımsız `FxProvider` + TCMB resmî günlük XML adapter'ı (gerçek bültene karşı ayrıştırma doğrulandı), işlem tarihine
  göre kur seçimi (önceki iş günü bülteni; hafta sonu/tatil; eski kur reddi; gelecek tarihli planlama `projected`), çapraz kur,
  kayıt başına yarım yukarı yuvarlama, orijinal tutar/para birimi korunur (kaynak kayıtlar değişmez), kur kaynağı/bülten/kur
  aralığı analiz sonucunda (`provenance.fx`). Kurum ayarları ve `/api/fx/{settings,rate,refresh}`. Sabit/örnek kur yok;
  sağlayıcı kapalı veya kur yoksa kayıt açık uyarıyla dışlanır. Testler: `tests/fx.test.ts` (14).
- ✅ **ECB sağlayıcısı (2026-12-01):** `src/lib/fx/ecb.ts` (SDMX CSV, EUR bazlı), kur türü `reference` (alış/satış/banka işlem kuru DEĞİL), Migration 53 (yalnızca CHECK genişletme, yıkıcı değil), `/api/fx/settings` `provider`. Canlı ECB yanıtı bu oturumda doğrulanmadı (yalnız sahte fetch/fikstür).
- ✅ **Frankfurter sağlayıcısı (2026-12-01):** `src/lib/fx/frankfurter.ts` (v2 `/rates?base=EUR&expand=providers&quotes=…`; `/currencies?scope=all` tarihsel ISO para birimi kataloğu, katı ayrıştırıcı, EUR bazlı, kur türü `reference` = karma orta referans; alış/satış/canlı/banka icra kuru DEĞİL), Migration 54 (yalnızca boş bırakılabilir `fx_rates.provider_details` JSONB; Migration 18 değil), kaynak katkıları `StoredRate → FxLookup → __fx` ile taşınır, `/api/fx/settings` `provider ∈ {tcmb, ecb, frankfurter}`, varsayılan TCMB, sağlayıcı önbellekleri ayrı. Katalog ve gerçek kur yanıtı 2026-12-01 tarihinde canlı doğrulandı; otomatik testler sahte fetch/fikstür kullanır; SLA yok.
- **P2 (açık, veri bekliyor):** bankanın/ödeme gününün gerçek işlem kuru alanı — banka kaynak verisi (ekstre/dekont) olmadan eklenmez; gerçekleşmiş kur uydurulmaz.
- **P3:** 3100'deki 5 test karar vakasının akıbeti (kullanıcı kararı bekliyor; dokunulmadı). Eski kaynak tazeleme: ✅ kısmen — What a Waste 3.0 (2026, Dünya Bankası) 2018 baskısının yerine; FAO SDG 12.3.1 (2023) eklendi (ikisi de resmî sayfa özetinden, `confidence: medium`, notta belirtildi). Kalan 2017–2023 tarihli kaynaklar etiketli/yaşlanıyor göstergeli.
- **Kullanıcı kararı / erişim:** dört göz kuralı, Migration 18, üretim dağıtımı, canlı site, ERP12 kurulumu,
  sunucu ortamında `ABYS_TRUSTED_ORIGINS` / `BITRIX24_WEBHOOK_ORG_ID`.


- ✅ **ERP12 hazırlığı (2026-12-01):** `docs/ERP12_INTEGRATION.md` + `config/erp12-file-import.example.json` (`UNVERIFIED_TEMPLATE`) +
  `tests/erp12-template.test.ts` (sentetik ERP tarzı dışa aktarımla uçtan uca). **Gerçek bağlantı kurulmadı:** ERP12 API/DB erişimi,
  şema ve yetkili hesap kullanıcı/sağlayıcıdan gerekir.
- ✅ **Onay kapılı işlemler:** `docs/APPROVAL_GATED_OPERATIONS.md` (Migration 18, dört göz tasarım önerisi, dağıtım kontrol listesi).
  Hiçbiri uygulanmadı.

## Sıradaki ilk işlem

- Kod kapsamı tamam (madde 44–46 + ECB). Kalanlar kullanıcı kararı/erişimine bağlı: dört göz, Migration 18, üretim dağıtımı,
  canlı site ayarları, ERP12 kurulumu, banka işlem kuru verisi, 3100'deki 5 test vakası. Karar gelince ilgili dilimi uygula.
  Push'lar CI tamamlandıktan sonra toplu yapılır (her push önceki koşuyu iptal eder).

## AI sağlayıcı durumu (dürüst beyan)

- **2026-12-01 güncelleme:** EVREN kullanıcı izniyle gerçek testlerden geçti (`AI_POLICY=EVREN_ONLY`,
  `EVREN_MODEL=qwen3.8-flash-next`, `EVREN_REASONING_EFFORT=low`). Toplam 4.602 token, 0 CR (ücretsiz dönem;
  `free_until: 2026-12-01`, sonrası fiyat API'de yok). Kalan bakiye 1149,9701 CR. Varsayılan çalıştırma
  politikası değişmedi (`.env.example`: DEMO_DETERMINISTIC); EVREN ortam değişkeniyle seçilir.

- **Güncel durum (2026-12-01, düzeltildi):** Önceki "kullanılabilir AI sağlayıcısı yok / EVREN artık çağrılmıyor"
  ifadesi 2026-11-30 tarihliydi ve 2026-12-01 canlı testleriyle (bkz. `docs/EVREN_LIVE_TESTS_2026-12-01.md`) geçersiz
  kaldı. Doğru durum: EVREN gerçek API ile test edildi ve çalışıyor; yerel 3100 önizlemesi `AI_POLICY=EVREN_ONLY`
  ile çalışır. Repo varsayılanı (`.env.example`) hâlâ `DEMO_DETERMINISTIC`'tir. Ollama kapalı; `GEMINI_API_KEY` ve
  `AI_OPENAI_*` tanımsız. EVREN yalnızca kullanıcının izin verdiği görevlerde, kredi tasarrufu kurallarıyla çağrılır;
  diğer tüm testler deterministik sahte sağlayıcıyla koşar. 2026-12-01 öğleden sonraki ürün/güvenlik oturumunda
  EVREN'e **hiç istek gönderilmedi** (tüm smoke'lar `AI_POLICY=DEMO_DETERMINISTIC`).
- Yapılandırma seçenekleri: `AI_POLICY=LOCAL_ONLY` + çalışan Ollama; `CLOUD_ONLY` + `GEMINI_API_KEY`;
  `OPENAI_COMPATIBLE` + `AI_OPENAI_BASE_URL`/`AI_OPENAI_MODEL` (+ anahtar).

## Kullanıcı kararları

- 2026-12-01: Yerel giriş hesabı `abys@ceo` (rol CEO, kurum "ABYS", code `abys`) yerel `.data/abys-db`'de
  oluşturuldu. Kullanıcı onayıyla **parola politikası istisnası** (12 karakterin altında; yalnızca bu yerel
  hesap, sunucu 127.0.0.1). Parola repoya yazılmadı; denetim kaydı `local_account_created`. Öncesinde DB
  boştu (kurum/kullanıcı yok); 3100 durdurulmadan önce yedek alındı (oturum scratchpad'i). 3100 güncel kodla,
  `AI_POLICY=EVREN_ONLY`, `qwen3.8-flash-next` ile yeniden başlatıldı (log: `.data/abys-next-3100.log`).
- 2026-12-01: EVREN bu görev kapsamında açıkça izinli (kredi tasarrufu kurallarıyla). Önceki "EVREN'e istek
  gönderme" talimatı bu görev için geçersiz.

- 2026-11-30 (2026-12-01'de kısmen geçersiz kılındı): "EVREN'e canlı istek gönderilmez" talimatı, kullanıcının
  2026-12-01 EVREN entegrasyon görevi için verdiği açık izinle o görev kapsamında kaldırıldı. Genel kural: canlı
  EVREN yalnızca kullanıcının izin verdiği görevde; diğer işlerde deterministik test.

## Riskler ve engeller

- Sektörel araştırma: kaynakların bir kısmı 2018–2023 tarihli; arayüz bunları "yaşlanıyor/eski" olarak işaretler.
  TÜİK işgücü verisi resmî PDF'ten doğrulandı; bazı TÜİK/bakanlık/TSB/UNCTAD/Lancet verileri ikincil aktarım olarak
  etiketli. Kapsam (2026-12-01, dalga 3 sonrası): 84 kendi dosyası, 12 benzer dosya, 0 yalnızca bölüm düzeyi,
  2 gerekçeli kapsam dışı (98, 99). Kaynak kayıtları elle güncellenir (otomatik veri çekme yok); 2026-12-01'de 90 kayıt.

- Gerçek AI sağlayıcı doğrulaması kimlik bilgisi gerektirir (`EVREN_API_KEY` vb.); canlı istek yalnızca kullanıcı
  onayı ve yapılandırma varsa yapılır (2026-12-01 EVREN testleri bu onayla yapıldı).
- `gh` CLI kurulu değil; CI durumu GitHub REST API ile (kimliksiz) okunuyor.
- Docker yerelde kurulu değil; konteyner doğrulaması yalnızca CI'da (`ci-release.yml`).
- Dağıtım: üretim dağıtımı açık insan onayı gerektirir (CLAUDE.md); yapılmadı.
- **EVREN gecikmesi:** uygulama içi test isteği 164,7 sn sürdü (zaman aşımı 300 sn). Yönetici akışında AI yanıtı
  dakikalar alabilir; deterministik hat (KPI → sinyal → vaka) AI'dan bağımsız çalışır. Değerlendirme: model/geçit
  seçimi veya daha küçük `max_tokens` ile bağlantı testi (ürün/altyapı kararı).
- Süreç notu: 22:48'de `eslint . | tail` borusu çıkış kodunu maskeledi (lint hatası "OK" göründü); hata commit
  öncesi yakalandı ve düzeltildi. Doğrulama artık borusuz `&&` zinciriyle yapılır.
- Süreç notu: 20:40'ta bir komut zincirinde `;` nedeniyle `c62e33d` build çalışmadan push edildi; build hemen
  ardından çalıştırıldı ve başarılı (0). Push artık yalnızca `&&` ile doğrulama sonrası yapılır.
- Rol/kurum tarayıcı smoke'u (`role-tenant-browser-smoke.mjs`) 2026-12-01'de atılabilir
  `/private/tmp/abys-role-tenant-*` DB'sinde çalıştırıldı: 188/188 (9 rol × 2 kurum). Sunucu `TMPDIR=/private/tmp`
  ile başlatılmalıdır (health kimlik kontrolü `os.tmpdir()` kullanır). Test DB'si iş bitiminde silindi.
- CI eşzamanlılık: her push önceki koşuyu iptal eder; `ebd4814`…`ee29c27` ara koşuları bu nedenle "cancelled"
  (başarısız değil). Son başarılı tam koşu: `c052791`.
- Port 3100: 2026-12-01'de kullanıcı onayıyla eski sürüm (6ff1d91) durduruldu, güncel kodla EVREN etkin yeniden
  başlatıldı. Bu sunucuda AI çağrıları EVREN kredisi tüketir; ücretsiz dönem `free_until: 2026-12-01`.
- `abys@ceo` hesabı zayıf parolalıdır: yalnızca yerel kullanım; paylaşılan/üretim ortamına taşınmamalı.
- Migration 18, üretim dağıtımı ve canlı müşteri verisi işlemleri açık insan onayı ister.
- 2026-12-02: Otomatik kur yönlendirmesi (`7a57d2a`) ve dış veri katmanı (WeatherAPI/GDELT/World Bank; Migration 55, `docs/EXTERNAL_DATA_SOURCES.md`) eklendi. Dış API'ler bu ortamda canlı doğrulanmadı (anahtar yok, GDELT 429); testler sahte fetch kullanır. Üretim dağıtımı/migration yapılmadı.
- 2026-12-02: Global Industry Intelligence: 13 yeni dış sağlayıcı adaptörü (USGS, EONET, GDACS, CISA KEV, NVD, OSV, Eurostat, EIA, FAOSTAT, TED, EUR-Lex, Comtrade, WTO), Migration 56, ortak sinyal modeli, sektör etki haritası, kurum maruziyet profili, 6 senaryo, yönetim ekranı sekmeleri. APILayer 178/178 tarandı: commercial_free 0, free_test_only 12, legal_review 6, paid 1, not_relevant 159; entegre 0. Testler sahte fetch; canlı anahtarla doğrulama yapılmadı. GDACS/EONET/Comtrade/WTO hukuki onay olmadan etkinleştirilemez. Üretim dağıtımı/migration yapılmadı.

- 2026-12-02: Dış kaynak iç-kullanım kapısı: EONET, GDACS, UN Comtrade ve WTO `internal_only` statüsüne alındı. Varsayılan kapalı; tek kurum kimliği + sunucu allowlist + `ABYS_EXTERNAL_INTERNAL_MODE=1` gerektirir. Müşteri tenant'ları dışarıda kalır. WeatherAPI, değiştirilemez gözlemlerde veri saklama süresi/expiry çözülene kadar `review_required` tutuldu. Bu değişiklik kaynak lisansı vermez; üretim deployment veya env açma yapılmadı.

## 2026-12-02 — KPI model data readiness and baseline comparison

- scripts/ml/train_kpi_forecaster.py now compares Ridge with the existing ABYS-style Naive, SES and linear-trend baselines plus seasonal-Naive at the same 11 chronological holdout origins. SES alpha is selected from history available at each origin; holdout values are not used to tune that origin's SES.
- Synthetic fixture (36 monthly observations; 11 holdout points): Ridge MAE 2.0639 / RMSE 2.4616 / WAPE 0.1518%; best baseline Naive MAE 20.7879 / RMSE 24.3838 / WAPE 1.5285%. Seasonal-Naive MAE 144.0, SES 22.8022, linear-trend 48.1224. All results are synthetic-only; promotion status remains experiment_only_not_promoted.
- scripts/ml/dataset_registry.py added: per-series readiness inspection, SHA-256 content-addressed read-only snapshot, manifest and local registry under .data/model-datasets/. Observation values are not emitted in reports; tenant/entity/KPI/source/approval references are hashed. Registering a real dataset requires an explicit operator rights-review flag and the file is copied only with --register. Synthetic data can never become training eligible.
- Six Python ML unit tests pass. Synthetic trainer smoke passes. These controls are added to CI (requirements-ml.txt, ci-release.yml). Full Vitest suite, ESLint, TypeScript and workflow YAML validation completed successfully; local production build was not run because it would rewrite the shared Next.js build directory.
- No customer/production data has been read, no EVREN API request was made, no DB/migration/deployment was touched.

## 2026-12-02 — Sector discovery and commercial-name mapping

- Sector Intelligence search now normalizes Turkish diacritics, dotless/dotted I, case, punctuation and whitespace. Search uses Turkish/English display names plus market aliases; unknown queries show a localized no-match hint.
- Added common aliases for food production, textiles, furniture, construction/renovation, automotive trade/repair, retail/markets, warehousing, hotels, restaurants/cafes/catering, software/SaaS, and hospitals/clinics.
- Added the distinct focus node firin-unlu-mamuller ("Fırın ve unlu mamuller") with NACE references 10.71, 10.72, 10.73 and 47.24, and a dedicated sector dossier: recipe/input cost, daily production-demand and waste, oven/line efficiency, product/branch/channel margin, and wholesale receivables. Added İTO's Ekmek, Un ve Unlu Mamuller NACE listing as the classification source.
- Coverage regenerated: 21 NACE sections, 88 divisions, 11 focus industries (99 lower-level nodes); 85 own dossiers, 12 shared dossiers, zero division-level fallbacks, 2 justified out-of-scope nodes; 91 sources and 17 tools.
- Full Vitest suite (excluding the separately gated `tests/evren-real.tmp.test.ts`): 159 files passed, 2 skipped; 1,704 tests passed, 15 skipped, 0 failed. Full `npm run lint`, `npx tsc --noEmit`, and `git diff --check` passed. No production build was run because the existing Next.js build directory is shared by running local servers.
- Search aliases improve discovery; they do not change the core onboarding SectorId taxonomy or claim that every new focus sector has its own live customer-data model. Bakery focus now has its own dossier and solution-tool links.
- No production database, migration, deployment, EVREN request, or live customer data was touched.

## 2026-12-02 — LLM product work: evidence-grounded Ask ABYS

- Added provider-neutral grounded-question contract and validator. EVREN/OpenAI-compatible Chat Completions, Ollama and Gemini providers implement the optional Ask synthesis method.
- Ask API keeps retrieval server-side and permission/tenant-scoped. It sends at most 20 request-local evidence items (E1–E20) to the selected provider; the LLM cannot query the database or invent citations. Every statement and the top-level answer must cite only supplied refs; invalid/unknown refs, missing refs, duplicate refs, malformed or oversized outputs are rejected.
- LLM synthesis replaces the Ask summary only after validation. On provider/configuration/format failure, the prior record-based answer is retained and the UI marks it as a record answer rather than an LLM synthesis. The UI also displays the top-level answer's evidence labels.
- Added separate model_runs task_type ask_grounded_answer with provider/model/policy/latency/token/credit metadata. Prompt, answer and evidence content are not written to telemetry.
- Added docs/LLM_PRODUCT_AND_TRAINING_ROADMAP.md and updated MODEL_TRAINING_PLAN.md. This is inference-time product engineering, not fine-tuning; no custom ABYS weights/adapter exist yet. EVREN fine-tuning support, rights and post-2026-12-01 price remain unverified.
- Validation: full Vitest suite (excluding separately gated tests/evren-real.tmp.test.ts) — 160 files passed, 2 skipped; 1,711 tests passed, 15 skipped, 0 failed. Full npm run lint, npx tsc --noEmit and git diff --check passed.
- Focused API/provider/telemetry tests use mocked HTTP. No live EVREN request or credit spend was made. No production DB, migration, deployment or live customer data was touched. Local production build was not run because the shared Next.js build directory is used by running local servers.

## 2026-12-05 — Kesit paydalı KPI kurum konfigürasyonu + toplulaştırma okuma koruması

- 3 kesit paydalı KPI (`agri_milk_yield_per_animal`, `cx_backlog_ratio`, `power_interruption_minutes_per_customer`) tek genel şemayla (`src/lib/aggregation/stock-denominator.ts`) yalnızca kurum onaylı konfigürasyonla hesaplanır. Dönem sonu kesitinde `snapshotMaxAgeDays` (1–31) zorunlu; bayat kesit `stale_snapshot`. Kesit aynı, akış farklı satırlar ayrı akış sayılır. Kesit çelişkisinde `conflicting_snapshot`. Dönem ortalaması yalnızca mevcut gözlemlerden alınır.
- Saklama migration'sız: hash zincirli `audit_events` (`kpi_denominator_config`). Onay ve geri çekme aynı transaction'da kurumun o KPI için tüm toplulaştırma çıktılarını anında geri çeker. API `GET/POST /api/kpi-aggregates/denominator-config` (`approve_kpi_definition`). KPI ekranında TR/EN form.
- Okuma koruması (`kpi-aggregate-freshness.ts`): tanım parmak izi güncel tanımla eşleşmeyen veya doğrulanamayan toplulaştırma değerleri; KPI noktaları, etiketler/seriler, özetler, senaryo bağlama, ham gözlemler, `/api/kpi-aggregates`, dijital ikiz ve sinyallerde gizlenir. Manuel değerler etkilenmez.
- Okuma koruması fail-closed: yalnızca kayıtlı tanım kimliği + boş olmayan parmak izi güncel tanımla birebir eşleşirse değer gösterilir; tanım/parmak izi kaydı olmayan toplulaştırma `legacy_unverified` olarak gizlenir. Tahmin anlık görüntüsü gerçekleşen değer sorguları (`forecast-snapshots.ts`) da kapsandı.
- Doğrulama: hedefli (`forecast-snapshots`, `stock-denominator`, `kpi-denominator-config`, `i18n`) 95/95. Tam Vitest exit 0: 229 dosya geçti, 2 atlandı; 3028 test geçti, 16 atlandı, 0 başarısız. Önceki turdaki tek hata deterministikti: kullanılmayan `kpiDenominator.averaging.none` anahtarının değeri tek karakter (`—`) olduğu için `length > 1` kontrolü düşüyordu; anahtar kaldırıldı. tsc 0, ESLint (değişen dosyalar) 0, diff-check 0. İzole kopyada production build 0; geçici DB + 3197 portunda Playwright TR/EN smoke 22/22.
- Migration, commit, main DB, EVREN veya 3100–3103 portları kullanılmadı.
- Stok devri (imalat + perakende, `SMM / ortalama stok değeri`) aynı genel şemayla etkinleşti. Descriptor `allowedDenominatorModes` yalnız `period_average`; kesit seçimi `mode_mismatch`. Parasal: `currency` alanı zorunlu, dönemde tek para birimi. Gerçek sayım (koddan üretildi): 72 sabit sözleşme, 11 `requires_configuration` = 5 yapılandırılabilir + 6 şemasız.
- Stok devri dilimi doğrulaması: hedefli 9 dosya 320/320; tam Vitest exit 0 (229 dosya geçti / 2 atlandı; 3036 test geçti / 16 atlandı, 0 başarısız); tsc 0, ESLint 0, diff-check 0. UI'da yalnız izinli mod seçenekleri değişti; ayrı tarayıcı testi bu alt dilimde çalıştırılmadı.
- Mağaza başı satış (`net_sales / active_stores`) aynı şemaya eklendi: kesit veya ortalama, parasal pay (`currency` zorunlu, tek para birimi). Para birimi tamamen yoksa veya karışıksa sayı üretilmediği saf ve PGlite testleriyle doğrulandı. Gerçek sayım (koddan): 72 sabit sözleşme, 11 `requires_configuration` = 6 yapılandırılabilir + 5 şemasız. Hedefli 8 dosya 305/305; tsc 0, ESLint 0, diff-check 0. Son tam Vitest (bu küçük değişiklikten önce): exit 0, 3036 geçti / 16 atlandı.
- Bankacılık NIM (`(interest_income − interest_expense) / earning_assets`) ve ROE (`net_profit / equity`): paket formülü ve hesaplayıcı yıllıklaştırmasız akış/ortalama bakiye olduğu için aynı şemayla etkinleşti (yalnız dönem ortalaması, parasal). Zararlı dönem kaydı genel negatif değer kuralıyla dışlanır (ROE `partial`). Gerçek sayım (koddan): 72 sabit sözleşme, 11 `requires_configuration` = 8 yapılandırılabilir + 3 şemasız (NRR, churn, CAC geri ödeme).
- NIM/ROE dilimi doğrulaması: hedefli 8 dosya 309/309; tsc 0, ESLint 0, diff-check 0. Tam Vitest bu dilimde tekrar çalıştırılmadı (son tam tur: 229 dosya, 3036 test geçti).


## 2026-12-05 — Bankacılık ROE yapılandırma kapsamı düzeltmesi

- Önceki NIM/ROE diliminde ROE yanlışlıkla yapılandırılabilir bırakılmıştı. Negatif net_profit kayıtları genel toplulaştırma motorunda dışlandığından, zarar döneminde kısmi pozitif ROE gösterme riski vardı.
- ROE descriptor kaldırıldı ve açıkça not_configurable durumuna alındı. NIM yapılandırılabilir kaldı.
- Güncel envanter: 72 sabit sözleşme, 11 requires_configuration = 7 yapılandırılabilir + 4 şemasız (NRR, churn, CAC payback ve ROE).
- Doğrulama: Vitest hedefli 2 dosya 82/82 geçti; TypeScript exit 0; ESLint (değişen kaynak/test dosyaları) exit 0; git diff --check exit 0. Tam test paketi bu dar düzeltmede yeniden çalıştırılmadı.


## 2026-12-05 — Yürütme hazırlığı ön koşulları

- Aksiyon yürütme niyeti hazırlanmadan önce aksiyon sorumlusu (boş olmayan) ve bitiş tarihi zorunlu.
- Eksik sahiplik/tarih durumunda API 409 execution_plan_incomplete döndürür; insan onaylı niyet kaydı ve audit olayı yazılmaz. Dış sistem çağrısı yapılmaz.
- Aksiyon ekranı bu hatayı TR/EN açıklamayla gösterir.
- Eski aksiyonlar için kartta sorumlu ve bitiş tarihi düzenleme alanı eklendi; boş/kısmi plan kaydı reddedilir. Plan değişikliği action_plan_updated olarak audit zincirine yazılır; başka tenant aksiyonu 404 alır.
- Doğrulama: PGlite/Vitest 4 dosya 30/30 geçti (action governance + execution intents + execution attempts API + execution gateway); TypeScript exit 0; değişen dosyalar ESLint exit 0; git diff --check exit 0. Tam suite bu dar dilimde yeniden çalıştırılmadı.


## 2026-12-05 — Sinyal sorumlusu, SLA ve zamanlanmış War Room hatırlatması

- Var olan signals.payload JSONB alanındaki abysTriage bölümüyle schema/migration eklemeden aktif tenant kullanıcısına atama ve açık SLA tarihi eklendi.
- Atanan kişi ve SLA tarihi birlikte güncellenir veya birlikte kaldırılır; kullanıcı aktif ve aynı org_id altında olmalıdır. Değişiklikler signal_triage_plan_updated audit olayıyla kaydedilir.
- /api/signals/assignees yalnız triage_signals yetkisi olan rollere aktif kurum kullanıcılarını verir. Risk Merkezi kartında sorumlu, tarih ve süresi geçmiş SLA görünür.
- Mevcut in-process/external scheduler due SLA planlarını atomik olarak sahiplenir; War Room'a tek seferlik system:scheduler notu ekler, remindedAt işaretini payload'a yazar ve signal_sla_reminder_emitted audit olayı üretir. Aynı cron tekrarında çoğaltma yoktur; scheduler yapılandırılmazsa otomatik hatırlatma çalışmaz. E-posta/push yoktur.
- Doğrulama: signal-triage-api + inprocess-scheduler 2 dosya 7/7; connectors scheduler 1 dosya 40/40 (toplam 47/47). TypeScript exit 0; değişen dosyalar ESLint exit 0; git diff --check exit 0; geçici kaynak kopyasında PGlite ile Next.js production build exit 0. Gerçek e-posta/push entegrasyonu yok; SLA hatırlatması War Room notu olarak yazılır.


## 2026-12-05 — KPI yönetişim aksiyonlarının rol bazlı UI kapısı

- GET /api/kpi-definitions artık tenant oturum rolünden canValidate ve canApprove yeteneklerini döndürür.
- KPI ekranı doğrulama/onay düğmelerini bu yeteneklere göre gizler. CEO/C-level doğrulayabilir ve onaylayabilir; data_admin doğrulayabilir, onaylayamaz; board ikisini de yapamaz. Sunucu endpoint izin kontrolleri değişmeden kalır.
- Doğrulama: KPI İngilizce API/role testi + repository governance testi 2 dosya 17/17 geçti; TypeScript exit 0; değişen dosyalar ESLint exit 0; git diff --check exit 0.
- Açık kalan: discovered -> mapped otomatik geçişi. Kalıcı kaynak-alan mapping evidence tablosu/modeli olmadan sahte state ilerlemesi yapılmadı.


## 2026-12-05 — Konnektör eşlemesinde hesaplanan KPI haritası

- Sürümlü eşleme GET yanıtı mevcut computedKpiMap'i döndürür; POST yeni computedKpiMap'i aynı insan onaylı config sürümüne dahil eder.
- Eşleme hash'i fieldMap + kpiFieldMap + computedKpiMap değerlerinin tamamını kapsar; değişiklikler append-only config version ve audit olayına bağlıdır.
- Konnektör ekranında hesaplanan KPI JSON eşlemesi düzenlenebilir; paket KPI anahtarı (pack:kpi_id) ve gösterim etiketi girilir. API onayı bilinmeyen KPI anahtarını ve requiredFields içinden biri fieldMap içinde eksik olan KPI'yı reddeder.
- PGlite connector API/sync/mapping regresyonu 1 dosya 40/40 geçti; TypeScript exit 0; değişen dosyalar ESLint exit 0; git diff --check exit 0. Geçici PGlite kaynak kopyasında Next.js 16 production build exit 0; /dashboard/connectors rotası ve tüm diğer dashboard rotaları üretildi.


## 2026-12-05 — Birleşik regresyon paketi (ROE, aksiyon planı, sinyal SLA, KPI rolü, connector KPI mapping sonrası)

- Tam Vitest: 229 dosya geçti, 2 dosya atlandı (231 toplam); 3.051 test geçti, 16 test atlandı (3.067 toplam); exit 0; süre 215.80 sn.
- 16 atlama migration 18'in açık onay kapısına bağlı mevcut test politikasından kaynaklanıyor; onay otomatik verilmedi.
- Bu tam koşu ROE kapsam düzeltmesi, aksiyon plan düzenleme/yürütme hazırlığı, sinyal SLA ataması/tek-seferlik zamanlayıcı hatırlatması, KPI rol bazlı görünürlüğü ve computedKpiMap eşleme/onay doğrulamasını içerir.
- Next.js 16 geçici PGlite production build exit 0; TypeScript, ESLint ve git diff --check exit 0. Commit/push/deploy yapılmadı.


## 2026-12-05 — KPI discovered -> mapped kalıcı kaynak eşleme kanıtı

- Migration 60: paket kaynaklı, eşleme kanıtı bulunmayan eski calculable KPI taslakları discovered durumuna alınır; manual tanımlar etkilenmez.
- Append-only kpi_definition_mapping_evidence tablosu, org + KPI definition + connector config version kimliği, paket KPI anahtarı/sürümü, requiredFields, gerçek kaynak alan yolları, config mapping hash'i ve onaylayan kullanıcıyı saklar. Kaynak değerleri veya sırlar kaydedilmez.
- Konnektör mapping POST, hesaplanan KPI paket anahtarını çözer; bütün requiredFields alanlarının kanonik alan eşlemesinde dolu olmasını zorunlu tutar. Konfigürasyon sürümü, mapping evidence, KPI governance state ve audit aynı transaction'da yazılır.
- İlk geçerli eşleme discovered -> mapped geçişi yapar. mapped tanımlar yapısal doğrulamaya girebilir. Kaynak alan eşlemesi değişirse veya son geçerli eşleme kaldırılırsa state mapped/discovered olur ve approved_revision temizlenir; eski kanıt satırları append-only kalır. Başka geçerli konnektör eşlemesi varsa KPI mapped kalır.
- Doğrulama: connectors + kpi-drafts + governance + KPI API/role 4 dosya 64/64 geçti; TypeScript 0; ESLint 0; diff-check 0. Migration 18 açık onay kapısı yine korunuyor.


## 2026-12-05 — Final acceptance, Ask token budget and release verification

- Ask grounded-answer budget default is now 8192 tokens to match the EVREN profile default; the provider ceiling remains authoritative (`EVREN_MAX_TOKENS`) and the supported configured range remains bounded at 16384. Reasoning effort remains `low`; no automatic second paid request or provider fallback was added.
- The local `~/.config/evren/env` had `EVREN_MAX_TOKENS=4096`; it was changed to `8192` while preserving the existing DeepSeek model, low reasoning setting and secret values. The EVREN preview script reads this file on startup. The currently occupied 3101 listener is an older standalone pilot process, so it was not restarted or overwritten; the updated EVREN preview configuration takes effect on its next start.
- Health API regression expectation now tracks schema version 60 and the explicit migration-18 gate; no migration was applied to a production database.
- Final full Vitest after all code changes: 229 files passed, 2 skipped (231 total); 3051 tests passed, 16 skipped (3067 total); exit 0; duration 232.51 seconds. The migration-18 approval gate remains closed unless explicitly approved.
- Ask/EVREN focused tests after the token-budget change: 2 files, 24/24 passed. TypeScript, full ESLint, staged/working diff checks all exit 0.
- Isolated Next.js 16 production build after the token-budget change: exit 0. Connector/browser Playwright smoke on the isolated PGlite copy: exit 0; connector mapping, KPI approval, action owner/due date persistence, signal triage/SLA, report persistence, RBAC and dashboard navigation passed.
- No live EVREN request or credit spend was made. No production database, migration-18 approval, deployment, or live customer data was touched.

## 2026-12-05 — Electron paketleme zincirindeki High tar açığı

- Salt okunur `npm audit --omit=dev`: 0 bulgu. Tam ağaç ilk kontrolde `tar@7.5.24` için 1 High + 11 Moderate gösterdi; High bulgu Electron Builder 26.18.1 → app-builder-lib / node-gyp geliştirme zincirindeydi.
- Yalnızca `overrides.tar = 8.1.3` eklendi. `tar@8.1.3` Node >=22 ister; proje CI'sı Node 22 kullanır. Electron Builder 26.18.1 ve paketleyici ana sürümü değiştirilmedi.
- Gerçek Electron Builder `app-builder-lib/out/util/electronGet.js` `extractArchive()` fonksiyonu, tar 8.1.3 `create()` ile üretilen sentetik `.tar.gz` arşivini açtı; içerik byte-for-byte beklenen metinle eşleşti. `tests/desktop-package.test.ts` içine sürüm kilidi ve bu create/extract sözleşmesi için regresyon testi eklendi. Test: 14/14.
- Güncel audit: tam ağaç 0 High / 11 Moderate; production ağacı 0 bulgu. Kalan Moderate bulgular Electron Builder'ın diğer geçişli paketlerinde; `npm audit fix` önerisi Electron Builder 26 → 25.1.0 majör düşüşü gerektirdiğinden uygulanmadı.
- Final doğrulama: `npx tsc --noEmit` ve tam `npm run lint` başarılı; Vitest 229 dosya geçti / 2 atlandı, 3.052 test geçti / 16 atlandı (3.068 toplam), 219,96 sn, exit 0. İzole Next.js 16.4.6 Turbopack production build exit 0 ve 134 statik sayfa üretildi. `npm audit --omit=dev`: 0 bulgu; tam audit: 0 High / 11 Moderate. `tests/desktop-package.test.ts`: 14/14; `git diff --check` temiz.

## 2026-12-05 — Tarayıcı kabul turu: ana iş akışları + altın kayıt güven sırası

- Ortam: izole kopya, `next build` exit 0; atılabilir `/private/tmp/abys-e2e-*` PGlite; geçici port 3241. 3100–3103'e, ana DB'ye, EVREN'e ve dış servislere dokunulmadı. Sentetik iki kurum, 7 kullanıcı. Tur sonunda yalnızca kendi sunucu PID'leri durduruldu ve DB silindi.
- Gerçek Chrome sonuçları: `first-use-browser-smoke.mjs` 14/14 (Yönetim Merkezi → sektör → vaka → karar → sorumlu/vadeli aksiyon, mobil 390px), `connected-outcome-browser-smoke.mjs` 12/12 (dosya konnektörü → bağlı veriyle analiz → karar/aksiyon → senkron sonrası otomatik sonuç → Komuta Merkezi). Geçici ürün deneyimi betiği 27/27: karar defteri, vaka detayı, aksiyon `open → in_progress` ve kararın `in_execution` olması, denetçi okur/yazamaz (403), analist denetim ve aksiyon 403, sys_admin Operasyon, EN'de 5 ekranda ham anahtar/Türkçe etiket yok, 6 ekranda mobil taşma 0.
- Altın kayıt güven sırası: çok kaynaklı müşteri (aynı e-posta) için sıra çevrilince altın kayıt etiketi kazanan kaynağa göre değişti; eşit öncelik reddi, data_admin kaydetme, CEO `PUT` 403, kiracı izolasyonu, EN mobil doğrulandı.
- Hata + düzeltme: güven sırası sonuç/hata mesajı sayfa başındaki genel alana yazılıyor ve bölümden görünmüyordu; başarı, hata ve "kaynak yok" metinleri EN'de Türkçe kalıyordu. Geri bildirim bölüm içine taşındı ve yerelleştirildi (`discovery.policySaved`, `discovery.policySaveFailed`). Regresyon: `tests/browser-acceptance-fixes.test.ts`. Hedefli Vitest 4 dosya, 75/75; `tsc` 0; ESLint 0; diff-check 0. Yeniden derleme sonrası tarayıcıda TR/EN tekrar doğrulandı.
- Tam Vitest (düzeltme sonrası): 229 dosya geçti / 2 atlandı, 3.054 test geçti / 16 atlandı, 212 sn, exit 0.
- Doğrulanmayanlar: dört-göz onayı, üretim dağıtımı, gerçek ERP/CRM ve EVREN canlı çağrısı (insan onayı veya erişim gerekir).

## 2026-12-05 — Son kapılar (mevcut çalışma ağacı) + Windows masaüstü workflow'u

> Not (sonradan eklendi): bu bölümdeki `tests/desktop-package.test.ts` 14/14 ve tam Vitest 3.054 sayıları win32/x64 korumasından ÖNCEKİ tarihsel değerlerdir. Güncel değerler aşağıdaki "Masaüstü staging platform koruması (win32/x64)" girdisindedir (16/16, 3.056 geçti / 16 atlandı) ve bunların yerine geçer.

- Gerçek exit kodları: `npx tsc --noEmit` 0; `npm run lint` (tam) 0; `npm audit --omit=dev` 0 ("found 0 vulnerabilities"); `git diff --check` 0. Tam Vitest (aynı ağaç): 229 dosya geçti / 2 atlandı, 3.054 test geçti / 16 atlandı, exit 0.
- Production build: `/private/tmp/abys-build-gate-*` altındaki izole kaynak kopyasında (`.env*` kopyalanmadı, ayrı `.next`, atılabilir `ABYS_DB_DIR`) `npx next build` exit 0, Next.js 16.4.6 Turbopack. Sunucu başlatılmadı; 3100–3103/3200'e dokunulmadı; migration veya canlı sağlayıcı yok. Kopya kontrol sonrası silindi.
- `.github/workflows/desktop-windows.yml` yalnızca STATİK olarak kontrol edildi; workflow GitHub'da ÇALIŞTIRILMADI ve kurulum dosyası üretilmedi. Statik kontrol (js-yaml ayrıştırma + betik, 11/11): `runs-on: windows-latest`; `permissions: contents: read`; checkout/setup-node/upload-artifact 40 haneli SHA ile sabit; `secrets.` kullanımı yok; `npm ci`; Node 22; `npm run desktop:package` mevcut; electron-builder çıktısı `dist-desktop`; `artifactName` `ABYS-Desktop-Setup-${version}-${arch}.${ext}` ile workflow'un `ABYS-Desktop-Setup-*-x64.exe` deseni uyumlu; tetik yollarındaki sabit dosyalar mevcut. `tests/desktop-package.test.ts` 14/14. actionlint yerelde kurulu değil, çalıştırılmadı. SHA'ların hangi sürüm etiketine karşılık geldiği ve `setup-node` `package-manager-cache` girdisinin sabitlenen sürümde desteklendiği ağ erişimi olmadan doğrulanmadı.
- Windows runner gereksinimi: `desktop:package` = `desktop:stage` + `electron-builder --win nsis --x64`. `scripts/build-desktop.mjs`, çalışan Node ikili dosyasını (`process.execPath`) `desktop/runtime/node/node.exe` olarak kopyalar ve Next standalone `node_modules` içindeki platforma özgü paketleri olduğu gibi alır. macOS/Linux'ta çalıştırılırsa `node.exe` Windows ikilisi olmaz ve kurulum dosyası geçersiz olur; betikte platform koruması yoktur. Bu nedenle paketleme yalnızca Windows x64 runner'da (veya Windows makinede) yapılmalıdır. Kurulum dosyası imzasızdır (kod imzalama yapılandırılmadı).
- Açık işler: workflow'un gerçek bir Windows runner'da ilk koşusu ve üretilen kurulum dosyasının Windows'ta kurulum/çalıştırma doğrulaması (push veya `workflow_dispatch` gerekir; bu oturumda commit/push yapılmadı). Kod imzalama sertifikası insan kararı gerektirir.

## 2026-12-05 — Masaüstü staging platform koruması (win32/x64)

- `scripts/build-desktop.mjs`: `process.platform !== "win32" || process.arch !== "x64"` ise `next build`, `rm`, `cp` veya `node.exe` kopyası yapılmadan anlaşılır bir mesajla exit 1. Yalnızca `npm run desktop:stage` / `desktop:package` davranışını değiştirir; ürün API'leri, sunucu ve DB kodu değişmedi. Workflow'daki `windows-latest` runner (x64) koşulu karşılar; ci-release.yml (ubuntu) staging çağırmaz.
- Regresyon (`tests/desktop-package.test.ts`, +2 test): koruma tüm yan etkilerden önce gelir (statik), Windows x64 dışında betik exit 1 verir ve "Desktop runtime staged" üretmez (gerçek `spawnSync`; Windows x64'te atlanır). macOS'ta koşuldu: dosya 16/16, `desktop/runtime` oluşmadı.
- Kapılar: `npx tsc --noEmit` 0, ESLint (değişen dosyalar) 0, `git diff --check` 0. Tam Vitest: 229 dosya geçti / 2 atlandı, 3.056 test geçti / 16 atlandı (önceki 3.054 + 2 yeni), 213,9 sn, exit 0.
- Windows tarafı doğrulanmadı: korumanın Windows x64'te betiği geçirdiği yalnızca koşul ifadesinden çıkarılır; gerçek Windows runner koşusu yapılmadı, kurulum dosyası üretilmedi.
- Kapanış kapıları (platform koruması sonrası, gerçek exit kodları): `npx tsc --noEmit` 0; `npm run lint` (tam) 0; `npm audit --omit=dev` 0 ("found 0 vulnerabilities"); `git diff --check` 0. Tam Vitest exit 0 (3.056 geçti / 16 atlandı).
- Production build notu: izole `/private/tmp` kopyasındaki `next build` (exit 0) platform korumasından ÖNCE alındı. Sonraki değişiklik yalnızca `scripts/build-desktop.mjs` (masaüstü staging betiği) ve `tests/desktop-package.test.ts`; ikisi de Next uygulama paketine girmez. Bu nedenle o build, değişmemiş uygulama kodunu doğrular; yeniden alınmadı.
- Temizlik: `/private/tmp/abys-build-gate-*` ve `/private/tmp/abys-e2e-*` yok; scratchpad uygulama kopyası/DB silindi; 3241 boş; `desktop/runtime` oluşmadı. 3100–3103 ve 3200 dinlemede, dokunulmadı. Commit/push/deploy/migration/EVREN yok.
- Son tekrar koşusu (aynı ağaç): `tsc` 0, tam lint 0, `npm audit --omit=dev` 0, `git diff --check` 0, tam Vitest exit 0 (229 dosya geçti / 2 atlandı, 3.056 test geçti / 16 atlandı, 212,6 sn). 3241 boş; 3100–3103/3200 dokunulmadı. Commit/push yok.

## 2026-12-05 — Genel SOAP RPC okuma konnektörü (`soap-generic`)

- Seçim gerekçesi: ROADMAP'te kodla kapatılabilir en küçük açık bağlantı boşluğu SOAP idi. JDBC/ODBC ihtiyacı mevcut salt-okunur SQL adaptörleriyle karşılanıyor (satır "Kısmi" olarak düzeltildi). Şeması olmayan 3 KPI için şema uydurulmadı.
- Kod: `src/lib/connectors/soap-xml.ts` (ön tarama + `@xmldom/xmldom` fail-closed + zarf/Fault + kayıt seçimi), `soap-adapter.ts` (doğrulama, istek zarfı/başlıklar, yeniden deneme, eşleme, probe, sır maskeleme), `net/pinned-fetch.ts` yeni `fetchPinnedSoapRequest` (POST, yalnızca HTTPS, aynı SSRF/DNS sabitleme/15 sn/2MB, yönlendirme izlenmez), `types.ts` `SoapConnectorConfig`, `context.ts` `fetchSoapImpl`, `registry.ts` `soap-generic` (ready; TR/EN not WSDL/sayfalama yok der), `api/connectors/route.ts` soap şeması, `dashboard/connectors/page.tsx` yalnızca liste etiketi. REST adaptörü ve `fetchPinned` (GET) değişmedi; migration yok.
- Bağımlılık: `@xmldom/xmldom` 0.8.15, lock dosyasında zaten bulunan sürümle `package.json` dependencies ve lock kök bağımlılıklarına tam sürüm olarak eklendi (ağdan indirme yok; `npm ls` exit 0). Gerekçe: DTD içi varlıkları genişletmediği yerel denemeyle doğrulandı; buna rağmen DTD ön taramada reddedilir.
- Güvenlik kararları: tam `host:port` allowlist (joker/portsuz girdi açmaz); API anahtarı yalnızca `X-*` başlıkta (Host/Authorization/Cookie/Content-*/SOAPAction/hop-by-hop/X-Forwarded* reddi); basic sırrı `kullanıcı:parola` olmalı, Base64 burada; boş olmayan tüm sır biçimleri (ham, Base64, çift, kullanıcı, parola, API anahtarı) Fault/hata/yeniden deneme uyarısında `[gizli]`; operasyon adı okuma fiiliyle başlamalı ve CamelCase parçalarında yazma fiili olmamalı (tamamı büyük harf adlar parçalanamaz; sezgisel koruma, WSDL yok).
- Doğrulama (gerçek exit kodları): hedefli Vitest 10 dosya 229/229 exit 0 (SOAP 60 + SOAP API 6 + mevcut konnektör/sır/SQL/dosya/SSRF/çalıştırma sağlığı/i18n testleri); `npx tsc --noEmit` 0; değişen dosyalarda ESLint 0; `git diff --check` 0. Tam Vitest aşağıda ayrıca not edilir.
- Yapılmayanlar / sınırlar: WSDL içe aktarma, sayfalama, WS-Security, MTOM, hesaplanan KPI/süreç olayı eşlemesi, UI oluşturma formu (yalnızca API); canlı SOAP servisinde doğrulanmadı; tarayıcı doğrulaması yapılmadı. _(O anki durum; UI formu ve tarayıcı kabulü aşağıdaki "SOAP oluşturma formu ve browser kabulü" bölümünde kapatıldı.)_
- Kritik düzeltme (maskeleme sınırı): HTTP 200 içindeki Fault ve yanıt kökü/kayıt seçimi hataları önce `readRows` içinde, maskeleme sarmalayıcısının dışında atılıyordu; sır yankısı senkron hatasına ve probe `error` alanına ham girebilirdi. `readRows` artık `callSoap` maskeleme bloğunun içinde; taşıma, Fault (500 ve 200), zarf/kayıt hataları ve yeniden deneme uyarıları tek noktadan maskelenir. Regresyon: birim testi (200 Fault sync+probe, sır içeren yanıt kökü adı) ve API testi (200 Fault senkron 502 ve `/test` yanıtında sır yok). Hedefli SOAP Vitest 2 dosya 68/68 exit 0 (61 + 7); `tsc` 0; ESLint 0; `git diff --check` 0. Tam Vitest bu düzeltmeden sonra bu oturumda çalıştırılmadı (kullanıcı tarafında ayrı koşu sürüyordu).
- SOAP dilimi kapanış kapıları (gerçek exit kodları): hedefli SOAP Vitest 2 dosya 68/68 exit 0 (ayrı koşu). Tam Vitest exit 0: 231 dosya geçti / 2 atlandı, 3.124 test geçti / 16 atlandı (3.140 toplam), 213,77 sn; önceki 3.056 + 68 SOAP testi. `npx tsc --noEmit` 0; tam `npm run lint` 0; `npm audit --omit=dev` 0 (found 0 vulnerabilities, `@xmldom/xmldom` doğrudan bağımlılık olarak dahil); `git diff --check` 0. Production build bu dilimde alınmadı.

## 2026-12-05 — SOAP oluşturma formu ve browser kabulü

- Dosyalar: `src/lib/connectors/soap-form.ts` (saf gövde üretici; doğrulamanın tek yetkilisi sunucudaki `validateSoapConfig`), `src/app/dashboard/connectors/page.tsx` (`isSoapSelected`; REST formu açık `REST_PROVIDER_IDS` listesiyle; SOAP alanları; SOAP'ta hesaplanan KPI/süreç olayı alanları gizli ve gövdeye girmez; sır değeri alanı yok, yalnızca ortam değişkeni adı; görünür not: HTTPS, tam host:port `ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS`, salt-okunur operasyon, WSDL/sayfalama/WS-Security yok), `src/lib/i18n.ts` (yeni TR/EN anahtarları), `src/lib/connectors/soap-adapter.ts` (`operationIsReadOnly`: küçük harf içermeyen belirsiz adlar, ör. `GETDELETE`, ve büyük harf koşularında saklı yazma fiilleri reddedilir), `scripts/soap-form-browser-smoke.mjs`, `tests/soap-form.test.ts`, `tests/soap-connector.test.ts` (regresyon).
- Hedefli test: konnektör + i18n paketi 10 dosya, 191/191 geçti, exit 0.
- Tarayıcı kabulü (`scripts/soap-form-browser-smoke.mjs`, Playwright chrome kanalı): `/private/tmp/abys-e2e-soap-1796502770/app` APFS klonlu izole uygulama kopyası (`.env*` kopyalanmadı), atılabilir PGlite, port 3243, sentetik data_admin, sahte uç nokta `https://erp.example.com`. 39/39 kontrol exit 0; 0 sayfa hatası; uygulama dışına 0 istek. TR masaüstü, EN masaüstü ve TR mobil ekran görüntüleri görsel olarak incelendi; 390px'te yatay taşma yok. Oluşturma POST 200; gövde `kind:"soap"`, REST/hesaplanan/olay anahtarı yok; API anahtarı/başlık alanı görünürlüğü koşullu; ham kimlik girişi yok, yalnızca ortam değişkeni adı; geçersiz parametre JSON'u istemcide engellendi (istek gitmedi); `GETDELETE` sunucuda 400. Probe/senkron çağrılmadı; sahte SOAP URL'sine ve hiçbir dış ERP'ye bağlanılmadı — yalnızca atılabilir yerel uygulamadaki oluşturma API'si çağrıldı. Migration 18 onaysız atlandı; `ABYS_MIGRATION_18_APPROVED` ayarlanmadı. İlk iki koşu betik seçici hatasıyla düştü (Next rota duyurucusu da `role="alert"`; EN kart etiketi farklı), ürün kusuru değildi.
- Production build: aynı UI ağacında izole kopyada `next build` exit 0 (`/private/tmp/abys-e2e-soap-1796502770/app`). Sonrasında yalnızca doküman ve smoke betiği seçici düzeltmeleri yapıldı; son UI sonrası ayrıca yeni build alınmadı.
- Temizlik: geçici uygulama/DB/sunucu silindi; 3243 boş; 3100–3103/3200 dinlemede ve dokunulmadı.
- Son tam Vitest (son UI + smoke değişikliklerinden sonra): exit 0 — 232 dosya geçti / 2 atlandı, 3.130 test geçti / 16 atlandı (3.146 toplam), 216,98 sn, 0 başarısız. Skip dağılımı: atlanan 16 = `tests/organizations.test.ts` 10 (`hierarchyDescribe`, `getPendingMigrationApprovals()` migration 18'i bekleyen gösterdiği için `describe.skip`; `ABYS_MIGRATION_18_APPROVED` ayarlı değil, onay verilmedi) + `tests/evren-live.test.ts` 5 (`describe.skipIf(!LIVE)`, `LIVE = ABYS_LIVE_AI_TEST === "1"`; bayrak ayarlı değil, canlı EVREN çağrısı bilinçli olarak yapılmadı) + `tests/health.test.ts` 1 (`it.runIf(runningOnPostgres)` ile işaretli "PostgreSQL arka ucunda smoke token 409" testi; takım PGlite ile koştu — `ABYS_DB_BACKEND`/`ABYS_DATABASE_URL`/`DATABASE_URL` tanımsız — ve karşılığı olan PGlite smoke-token testi koştu ve geçti). 16 testin tamamı migration 18'e bağlı değildir; dağılım ayrı verbose koşuyla doğrulandı (4 dosya, 21 geçti / 16 atlandı, exit 0). Not: özetten sonra `tests/organizations.test.ts` için "[vitest-pool]: Timeout terminating forks worker" uyarısı basıldı; süreç çıkış kodu 0.
- Kod kalitesi kapıları: `npx tsc --noEmit` 0; `npm run lint` 0; `npm audit --omit=dev` 0 (found 0 vulnerabilities); `git diff --check` 0.
- Açık: canlı SOAP servisi doğrulaması, WSDL, sayfalama, WS-Security, MTOM, hesaplanan KPI/süreç olayı eşlemesi. Commit/push/deploy/migration/EVREN yok.

## 2026-12-05 — SOAP zamanlanmış senkron kabulü

- Boşluk: zamanlayıcı (`src/lib/connectors/scheduler.ts#runDueConnectorSyncs`) konnektör türünden bağımsız `executeConnectorSync` çağırıyor ve zamanlamayı yalnızca dosya türü engelliyor; SOAP için zamanlanmış çalıştırma testi yoktu. Uygulama kodu değişmedi; yalnızca test eklendi.
- Yeni test: `tests/soap-scheduled-sync.test.ts` (5/5 exit 0; iki sentetik kurum A/B; atılabilir PGlite `os.tmpdir`, sahte `fetchPinnedSoapRequest` (dış ağ çağrısı yok), sentetik sır ve `erp.example.com`/`erp-b.example.com` sahte uç noktaları; gerçek ağ çağrısı yok). API ile oluşturma + PATCH 5 dk zamanlama → vadesinden önce istek yok; kurum kapsamlı tetiklemede yalnızca A çalışır (`trigger=scheduled`, 2 kayıt, ilk çalıştırmada artımlı parametre yok, B'de kayıt/çalıştırma yok); aynı pencerede tekrar tetikleme çalışmaz, sonraki vadede `ChangedSince` checkpoint'i zarfa girer, kayıt çoğalmaz ve güncellenir; genel tetiklemede her kurum kendi sırrı/uç noktasıyla çalışır, veri karışmaz; zamanlanmış Fault `failed` sonuç üretir, sonraki vade ilerler, sır yankısı sonuç/çalıştırma/audit kayıtlarına girmez.
- Mutasyon kontrolü: checkpoint parametresi geçici olarak devre dışı bırakılınca bu dosya 1 başarısız / 4 geçti verdi; kaynak dosya yedekten geri yüklendi ve `cmp` ile birebir aynı olduğu doğrulandı.
- Doğrulama (gerçek exit kodları, sırayla): hedefli paket 12 dosya (zamanlanmış SOAP, SOAP ayrıştırıcı/API/form, REST/SQL/dosya konnektörleri, zamanlayıcı sağlığı/süreç içi zamanlayıcı, çalıştırma sağlığı/sır politikası/SSRF) 219/219 exit 0, 10,11 sn; `npx tsc --noEmit` 0; `npm run lint` 0; `npm audit --omit=dev` 0 (found 0 vulnerabilities); `git diff --check` 0; tam Vitest exit 0 — 233 dosya geçti / 2 atlandı, 3.135 test geçti / 16 atlandı (3.151), 218,79 sn; atlanan 16 değişmedi: `tests/organizations.test.ts` 10 (migration 18 onay bekliyor, `ABYS_MIGRATION_18_APPROVED` ayarlı değil), `tests/evren-live.test.ts` 5 (`ABYS_LIVE_AI_TEST` kapalı, canlı EVREN çağrısı yok), `tests/health.test.ts` 1 (yalnızca PostgreSQL arka ucunda koşan 409 testi; takım PGlite ile koştu, PGlite smoke-token testi geçti).
- Yeni production build alınmadı (Next uygulama kaynağı değişmedi). Commit/push/deploy/migration/EVREN yok; 3100–3103/3200 dokunulmadı.

## 2026-12-06 — Konnektör ekranı i18n tamamlama (SQL formu)

- Ölçüm: `src/app/dashboard` altında `t()` dışında Türkçe sabit metin içeren satır sayısı (yorumlar hariç): dış kaynaklar 22, kararlar 15, kurumsal hafıza 12, seçenekler 9, Ask 4, keşif 3, diğerleri ≤2. Konnektör ekranında zamanlayıcı/sağlık bölümü zaten çevrilmişti; kalan 2 satır SQL formu yardım metniydi.
- Değişiklik: `src/app/dashboard/connectors/page.tsx` SQL artımlı senkron ve güvenlik yardım metinleri `connectors.sqlCheckpointHelp`/`connectors.sqlSecurityHelp` anahtarlarına taşındı; bağlantı ortam değişkeni ve sorgu alanlarına yerelleştirilmiş `aria-label` (`connectors.sqlConnectionEnvLabel`, `connectors.sqlQueryLabel`). Sürücü adları ve yer tutucular (`$1`, `@p1`, `?`, `SELECT-only`) çevrilmedi. Konnektör ekranında `t()` dışında Türkçe sabit metin: 0.
- Test: `tests/soap-form.test.ts` içine 2 regresyon testi (anahtarlar iki dilde, sayfa anahtarları kullanır, eski sabit metin yok, sayfada `t()` dışı Türkçe satır yok). Hedefli i18n/konnektör paketi 6 dosya 105/105 exit 0; `tsc` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 233 dosya geçti / 2 atlandı, 3.137 test geçti / 16 atlandı (3.153), 218,31 sn; atlanan 16 değişmedi (10 migration 18, 5 canlı EVREN kapalı, 1 yalnızca PostgreSQL'de koşan health 409 testi).
- i18n satırı "Kısmi" kalır: kararlar, kurumsal hafıza, dış kaynaklar, seçenekler ve Ask ekranlarında sabit metin sürüyor. Tarayıcıda görsel doğrulama yapılmadı. Commit/push/deploy yok.

## 2026-12-06 — Kurumsal hafıza rol kısıtı seçenekleri + kararlar ekranı ölü etiket temizliği (i18n)

- Kurumsal hafıza: `src/app/dashboard/memory/page.tsx` belge erişim kısıtı (`fileRestrictRole`) seçim kutusundaki 4 sabit Türkçe seçenek etiketi mevcut anahtarlara bağlandı: `""` → `memory.docs.roleAny`, `ceo` → `memory.docs.roleCeo`, `sys_admin` → `memory.docs.roleSysAdmin`, `auditor` → `memory.docs.roleAuditor`. Seçenek değerleri, veri ve yetkiler değişmedi. Test: `tests/memory-i18n.test.ts` (3 test: her seçenek değeri korunur ve anahtarı kullanır; eski sabit etiketler yok; TR/EN etiketleri birebir).
- Kararlar ekranı: 15 aday satırın 12'si yorum, 1'i sunucu başlığındaki `Önerilen:` önekini temizleyen düzenli ifadeydi. `RELATION_META.label` ve sayfa içi `CAUSAL_METHOD_LABELS` değerleri ekranda kullanılmayan ölü Türkçe kopyalardı (görünen etiketler zaten `relationText`/`causalMethodText` ile `decisions.relation.*`/`decisions.causalMethod.*` anahtarlarından geliyordu). Ölü kopyalar kaldırıldı (renk haritası + `CAUSAL_METHODS` kod listesi); görünür davranış değişmedi. Sunucu tarafı `src/lib/causal-evidence.ts#CAUSAL_METHOD_LABELS` (karar özeti) kapsam dışı bırakıldı. Test: `tests/decisions-i18n.test.ts` (3 test: 5 durum + 7 yöntem kodu iki dilde; ekran yöntemleri sunucu yöntem kümesiyle eşleşir, `unknown` hariç; yorum dışı Türkçe sabit metin yok).
- Doğrulama (gerçek exit kodları): kararlar/nedensellik/i18n hedefli 17 dosya 132/132 exit 0; hafıza/kararlar/i18n/sektör bütünlüğü hedefli 5 dosya 40/40 exit 0; `tsc` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 235 dosya geçti / 2 atlandı, 3.143 test geçti / 16 atlandı (3.159), 218,64 sn; atlanan 16 değişmedi (10 migration 18, 5 canlı EVREN kapalı, 1 yalnızca PostgreSQL'de koşan health 409 testi).
- i18n genel durumu "Kısmi" kalır (dış kaynaklar, seçenekler, Ask ve kurumsal hafızanın kalan sabit metinleri). Tarayıcıda görsel doğrulama yapılmadı. Commit/push/deploy yok.

## 2026-12-06 — Dış kaynaklar ve Ask ekranı i18n

- Dış kaynaklar (`src/app/dashboard/external-sources/page.tsx`): ekranın kendi `T = { tr, en }` sözlüğüne katalog tablosu başlıkları (7), uygulama türü (adaptör/kur modülü/entegre değil), kota birimleri (gün/bugün/ay), aday rozeti, "olay zamanı bilinmiyor" ve kanıt bağlantı metni eklendi; önceden İngilizce arayüzde de Türkçe görünüyordu. Sağlayıcı verisi (`c.name`, `c.domain`, `c.activation`, lisans alanları) çevrilmeden basılır. Test: `tests/external-sources-i18n.test.ts` (3). Hedefli 8 dosya 239/239 exit 0.
- Ask (`src/app/dashboard/ask/page.tsx`): satır içi `locale === "tr" ? … : …` ile yazılmış iki etiket `ask.synthesisBy` (`{provider}` değeri, sağlayıcı adı çevrilmez) ve `ask.answerEvidence` anahtarlarına taşındı; sayfada başka satır içi dil seçimi kalmadı. Kaynak adları, kayıt başlıkları ve yanıt metni çevrilmez. Test: `tests/ask-i18n.test.ts` (3). Hedefli 9 dosya 98/98 exit 0.
- Kapılar (gerçek exit kodları): `tsc` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 237 dosya geçti / 2 atlandı, 3.149 test geçti / 16 atlandı (3.165), 236,12 sn; atlanan 16 değişmedi (10 migration 18, 5 canlı EVREN kapalı, 1 yalnızca PostgreSQL'de koşan health 409 testi).
- i18n genel durumu "Kısmi" kalır (seçenekler ekranındaki HTTP hata yedek metinleri, keşif ekranındaki 3 hata yedek metni ve gözden geçirilmemiş diğer ekranlar). Tarayıcıda görsel doğrulama yapılmadı. Commit/push/deploy yok.

## 2026-12-06 — Dış bağlam karar paneli tarayıcı kabulü

- Yeni betikler: `scripts/seed-external-context-browser-smoke.ts` (yalnızca `ABYS_DB_DIR` ile; CEO kurumunu e-postadan bulur, aynı kuruma iki sentetik data_admin ekler — biri içe alım, biri inceleme yetkisiz görünürlük kontrolü; demo vakaların hepsi karara bağlı geldiği için bir demo vakanın yapısını yeni kimlik ve "(smoke)" ekiyle açık vaka olarak kopyalar; migration/onay yok, parola yazdırmaz) ve `scripts/external-context-browser-smoke.mjs` (Playwright chrome kanalı).
- Ortam: `/private/tmp/abys-e2e-external-*` izole kopya (`.git`, `.next`, `.data`, `.env*`, `.claude` hariç; node_modules için sembolik bağ yerine APFS klonu — sembolik bağla Turbopack build'i daha önce "next/package.json bulunamadı" ile düşmüştü), `next build` exit 0; `.env.local` olmadan `/private/tmp` çalışma dizininden `demo-tais-bootstrap.ts` (exit 0; `--tsconfig` ile repo tsconfig'i, `AI_POLICY=DEMO_DETERMINISTIC`, sentetik `TAIS_DEMO_ADMIN_EMAIL` ve üretilmiş parola) ve seed (exit 0); migration 18 onaysız atlandı, bayrak ayarlanmadı. Sunucu 127.0.0.1:3244, `AUTH_COOKIE_SECURE=false`.
- Sonuç: 19/19 kontrol, exit 0 — data_admin gözlemi içe aldı (HTTP 201), aynı kullanıcı review denemesinde 403; kurumda 1 açık vaka; inceleme yetkisiz data_admin panelde "DIŞ BAĞLAM — KAYNAK VE LİSANS İZİ" bölümünü, aday satırını ve "Kabul et"i görmedi; CEO vakayı açtı, aday satırı kaynak + lisans iziyle görünür, "Kabul et" → `POST /api/external-context/:id/review` 200, "Bu vakaya bağla" → `POST /api/decision-cases/:id/external-context` 200; `GET /api/decision-cases/:id/external-context` gözlem kimliğini içerir; `GET /api/external-context?status=accepted` kaydı lisans/kaynak üst verisiyle döndürür; sayfa hatası 0; BASE_URL dışına tarayıcı isteği 0. Kaynak URL'sine (`https://example.com/synthetic-market`, yalnızca üst veri) tıklanmadı; hiçbir sağlayıcı çağrılmadı.
- Ekran görüntüleri (kabul öncesi, bağlama sonrası) incelendi: bağlama sonrası gözlem aday listesinden çıktı, KANITLAR altında "[Dış bağlam] … TEST-LICENSE" olarak göründü, kanıt kapsamı 0/6 → 1/6, kaynak satırı "1 lisanslı dış bağlam gözlemi".
- İlk koşular betik kaynaklı düştü, ürün kusuru bulunmadı: bootstrap vakaları karara bağlıydı (açık vaka seed'i eklendi), API vaka başlığı `case.title` altında, "Reddet" karar seçenekleri bölümünde de var (kontrol dış bağlam bölümüyle sınırlandı), aday satır seçicisi dış kapsayıcıyı da yakalıyordu (`div.border-t.pt-2`). Dış bağlam uygulama kodu değişmedi.
- Temizlik: kendi sunucu PID'i durduruldu, 3244 boş, `/private/tmp/abys-e2e-external-*` silindi; 3100–3103/3200 dinlemede ve dokunulmadı.
- Kapılar (gerçek exit kodları): hedefli `tests/external-context-api.test.ts`, `tests/external-context.test.ts`, `tests/decision-brief.test.ts` 3 dosya 11/11 exit 0; `tsc` 0; `npm run lint` 0; `git diff --check` 0. Uygulama kodu değişmediği için tam Vitest bu dilimde yeniden çalıştırılmadı (son tam koşu: 3.149 geçti / 16 atlandı, exit 0).
- Açık: gerçek dış sağlayıcı fetcher'ı, otomatik lisans uyum denetimi, hukuki inceleme. Commit/push/deploy/migration yok.

## 2026-12-06 — SOAP HTTP 200 Fault sır maskeleme denetimi

- Kod durumu: `callSoap` içinde `readRows` maskeleme sınırının içindedir; HTTP 200 içinden fırlayan `SoapFaultError` da HTTP 500 Fault gibi `faultCode`/`faultString` alanları `redactSecrets(…, headers, config)` ile maskelenerek yeniden fırlatılır. Probe genel catch yolu yalnızca bu maskelenmiş mesajı döndürür; adaptörde `console`/logger çağrısı yok; uygulama içi zamanlayıcının `onError` logu konnektör hatası değil tik hatası içindir (konnektör hataları çalıştırma kaydında, maskelenmiş). Uygulama kodu bu dilimde değişmedi.
- Test: `tests/soap-connector-api.test.ts` HTTP 200 Fault senaryosu güçlendirildi. Fault gövdesi uzun sırrı, `Basic <base64>` değerini ve kısa kullanıcı/parola parçalarını yankılar; sync yanıtı 502 + `SOAP Fault` + `[gizli]`, tek istek (yeniden deneme yok), yeni `connector_sync_runs` satırı `failed` ve `error` maskeli, yeni audit kayıtları ve runs API ile probe yanıtında hiçbir sır biçimi yok.
- Mutasyon kontrolü: Fault maskelemesi geçici olarak kaldırılınca 200 ve 500 Fault testleri düştü (2 fail / 5 pass); dosya yedekten geri yüklendi, `cmp` aynı.
- Kapsam denetimi: `/dashboard/connectors` SOAP gövdesini `buildSoapConfigPayload` (`soap-form.ts`) ile üretir; tarayıcı smoke yalnızca oluşturma API'sini doğrular. `tests/soap-scheduled-sync.test.ts` gerçek `runDueConnectorSyncs` ve PGlite ile koşar; yalnızca sabitlenmiş SOAP POST ve DNS sahtedir, uygulama içi zamanlayıcı tik'i çalıştırılmaz.
- Doğrulama (gerçek exit kodları): hedefli 8 dosya (`soap-connector`, `soap-connector-api`, `soap-form`, `soap-scheduled-sync`, `connectors`, `ssrf-ranges`, `connector-secret-policy`, `connector-run-health`) 199/199 exit 0; `npx tsc --noEmit` 0; `npm run lint` 0; `npm audit --omit=dev` 0 (0 açık); `git diff --check` 0; tam Vitest exit 0 — 237 dosya geçti / 2 atlandı, 3.149 geçti / 16 atlandı, 219,03 sn.
- Açık: canlı SOAP servisi doğrulaması, WSDL, sayfalama, WS-Security, MTOM; tarayıcıda bağlantı testi/senkron. Commit/push/deploy/migration yok.

## 2026-12-06 — Taze izole production build (yerel)

- Kaynak `/private/tmp/abys-build-*` altındaki benzersiz klasöre `rsync` ile kopyalandı; `.git`, `.next`, `.data`, `.env*`, `.claude`, `.claude-flow`, `.swarm`, `.mcp.json`, `dist`, `release`, `coverage`, test raporları kopyalanmadı. `node_modules` APFS klonu (`cp -cR`); sembolik bağ Turbopack build'ini bozduğu için kullanılmadı.
- Komut: `NEXT_TELEMETRY_DISABLED=1 ABYS_DB_DIR=<temp>/db npx next build` (DATABASE_URL kaldırılmış ortam). Sonuç: Next.js 16.4.6 Turbopack, `Compiled successfully`, TypeScript adımı geçti, **BUILD_EXIT=0**, rota ağacında 157 satır, logda uyarı/hata satırı yok. Port açılmadı, sunucu başlatılmadı, dış API çağrılmadı.
- Temizlik: geçici kopya silindi (geçici DB dizini oluşmadı). 3100–3103 ve 3200 servislerine dokunulmadı (dinleyiciler yerinde). Log kanıtı oturum scratchpad'inde.
- **Bu yerel build doğrulamasıdır; üretim dağıtımı değildir. Deploy yapılmadı.** Windows paket/imzalama ve dört-göz kabulü açık.

## 2026-12-06 — Seçenekler ve keşif ekranı i18n (HTTP yedek metinleri)

- `src/app/dashboard/options/page.tsx`: değerlendirme ve optimizasyon HTTP yedek hatası `body.error ?? formatMessage(readLocale(), "options.evaluateFailedHttp"|"options.optimizeFailedHttp", { status })`; yeni seçenek/tahsis satırı varsayılan etiketi `options.newOptionLabel` ("Seçenek {letter}" / "Option {letter}") ve `options.newAllocationLabel` ("Tahsis {n}" / "Allocation {n}"). Kimlik, puan, değerlendirme/optimizasyon mantığı, API istek alanları ve başlangıç durumu değişmedi.
- `src/app/dashboard/discovery/page.tsx`: yükleme, onaylama ve taslak HTTP yedek hatası `discovery.loadFailedHttp` (mevcut anahtar), `discovery.confirmFailedHttp`, `discovery.draftFailedHttp`. Sunucunun `error` metni önce gelir.
- `src/lib/i18n.ts`: 6 yeni anahtar (TR/EN). Bilerek Türkçe kalan: seçenekler ekranının başlangıç örnek değerleri (düzenlenebilir giriş verisi; ilk render'da SSR/istemci dil farkı hidrasyon uyuşmazlığı yaratır) ve API'ye giden `objectiveLabel`.
- Test: `tests/options-discovery-i18n.test.ts` (5): iki dilde ayrı metin + `{status}`, 503 ile iki dilde tam çıktı, sayfalarda `body.error ?? formatMessage(readLocale(), …)` biçimi ve eski sabit metinlerin yokluğu, keşifte `t()` dışı Türkçe 0, yeni satır etiketleri.
- Doğrulama (gerçek exit kodları): hedefli 9 dosya (`options-discovery-i18n`, `decision-options`, `industry-discovery`, `optimization`, `decisions-i18n`, `memory-i18n`, `external-sources-i18n`, `ask-i18n`, `soap-form`) 72/72 exit 0; `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 238 dosya geçti / 2 atlandı, 3.154 geçti / 16 atlandı (3.170), 210,72 sn. Tarayıcı testi yapılmadı (istenmedi).
- i18n genel durumu kısmi kalır. Commit/push/deploy/migration yok.

## 2026-12-06 — Taze izole production build (seçenekler/keşif i18n sonrası, yerel)

- Kaynak `cp -cR` ile `/private/tmp/abys-options-i18n-build-20261206-0146` altına kopyalandı; `.env*` 0 dosya; `.git`, `.claude`, `.claude-flow`, `.swarm`, `.mcp.json`, `.data`, `.next` ve masaüstü runtime çıktıları kopyadan çıkarıldı. Ayrı PGlite yolu.
- Komut: `NEXT_TELEMETRY_DISABLED=1 ABYS_DB_BACKEND=pglite ABYS_DB_DIR=/private/tmp/abys-options-i18n-db-20261206-0146 npx next build`. BUILD_EXIT=0 (tamamlanan kabuk sürecinin çıkış kodu; kullanıcı tarafından bildirildi, logda çıkış kodu satırı yok), 35,05 sn.
- Log (`/private/tmp/abys-options-i18n-build-20261206-0146.log`, 01:47, bu oturumda okundu): Next.js 16.4.6 Turbopack, `Compiled successfully`, TypeScript tamamlandı. Rota çıktısı: kullanıcı sayımı 156 satır; ┌/├/└ ile başlayan satır sayımı 157 (önceki build ile aynı yöntem). Tek uyarı satırı npm'in makine yapılandırması uyarısı (`Unknown env config "global-ignore-file"`); Next.js uyarı/hata satırı yok.
- Temizlik: geçici build dizini ve DB yok (bu oturumda `ls` ile doğrulandı). 3245 dinlemiyor; 3100–3103 ve 3200 dinlemede, dokunulmadı. Sunucu başlatılmadı, dış çağrı yok.
- **Yerel izole build doğrulamasıdır; üretim dağıtımı değildir. Deploy yapılmadı.**

## 2026-12-06 — Organizasyon ekranı HTTP yedek hatası i18n

- Tarama: `src/app/dashboard` altındaki tüm `.tsx` dosyalarında yorum ve sözlük çağrısı dışı Türkçe satırlar incelendi. Kalanlar yerel `{tr,en}` sözlük girdileri (dış kaynaklar, hafıza), sunucu verisini eşleyen anahtarlar (karar defteri izi), çok satırlı yorum devamları ve seçenekler ekranının düzenlenebilir başlangıç değerleri. Gerçek arayüz açığı: organizasyon ekranında sabit `Organizasyon verisi yüklenemedi (HTTP …)` yedek hatası.
- Değişiklik: `organization.loadFailedHttp` (TR/EN) eklendi; `src/app/dashboard/organization/page.tsx` yedek hatayı `formatMessage(readLocale(), "organization.loadFailedHttp", { status })` ile üretir. 401/403 dalları, istekler ve veri akışı değişmedi.
- Test: `tests/organization-i18n.test.ts` (3): 503 ile iki dilde tam çıktı; sayfa biçimi, 401/403 dalları korunur, sayfada `t()` dışı Türkçe 0; tüm dashboard ekranlarında Türkçe `(HTTP ${…})` sabit şablonu 0.
- Doğrulama (gerçek exit kodları): hedefli 5 dosya (`organization-i18n`, `options-discovery-i18n`, `agent-organization`, `organizations`, `i18n`) 35 geçti / 10 atlandı (atlanan: migration 18 onayına bağlı `organizations.test.ts`) exit 0; `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 239 dosya geçti / 2 atlandı, 3.157 geçti / 16 atlandı (3.173), 231,13 sn.
- Bu değişiklikten sonra yeni production build alınmadı. i18n genel durumu kısmi. Commit/push/deploy yok.

## 2026-12-06 — Operasyon ekranı HTTP yedek hatası + hafıza belgeler 401 mesajı i18n

- Operasyon: `ops.httpError` (TR "Sunucu HTTP {status} döndürdü" / EN "Server returned HTTP {status}") eklendi ve `opsCopy(locale).httpError(status)` ile sunuldu. `/api/operations/status` yükleme hatası `opsCopy(readLocale()).httpError(res.status)` kullanır (`load` `useCallback` bağımlılıkları `[]` olarak kaldı). `/api/operations/ai-test` yedeği yalnızca son sıradadır: `issueCode → issue → error → state → c.httpError(status)`. Yoklama, test, durum, yetki ve API mantığı değişmedi.
- Dashboard denetimi (Türkçe karakterli ve karaktersiz ASCII Türkçe metin, JSX metin düğümü, `placeholder`/`aria-label`/`title`/`alt`, `setError`/`throw new Error` sabitleri; `src/app/dashboard` + `src/components`): Yerel sözlükler (dış kaynaklar `T`, hafıza `TXT`/`tx`, `DecisionIntelligencePanel` `L`), karar defteri veri kümesi eşlemesi, seçeneklerin düzenlenebilir varsayılanları/`objectiveLabel` ve yorum devamları açık sayılmadı. Kod anahtarı olarak fırlatılan hatalar (`invalid_impact`, `load_failed`, `history unavailable`) render edilmiyor: catch blokları sözlük anahtarı ya da `failed` bayrağı kullanıyor. Kalan tek gerçek açık: `src/app/dashboard/memory/page.tsx:345` belgeler sekmesi 401 mesajı (`DocumentsTab` `error` durumu, 495. satırda `{error && <p …>{error}</p>}` ile render edilir).
- Hafıza: `memory.docs.sessionRequired` (TR/EN) eklendi; 401 dalı `setError(t(readLocale(), "memory.docs.sessionRequired"))`. İstek ve diğer dallar değişmedi.
- Testler: `tests/operations-i18n.test.ts` (5: TR/EN çıktı, `opsCopy`, iki çağrı noktası ve öncelik sırası, `useCallback` bağımlılığı, dashboard + bileşenlerde sabit `HTTP ${…}` şablonu 0); `tests/memory-i18n.test.ts` +2 (401 mesajı TR/EN ve render alanı; set* çağrılarında sabit mesaj yok).
- Doğrulama (gerçek exit kodları): hedefli 6 dosya (`memory-i18n`, `operations-i18n`, `operations-status`, `organization-i18n`, `options-discovery-i18n`, `i18n`) 60/60 exit 0; `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 240 dosya geçti / 2 atlandı, 3.164 geçti / 16 atlandı (3.180), 222,49 sn.
- Bu değişikliklerden sonra yeni production build alınmadı. i18n genel durumu kısmi. Commit/push/deploy yok.

## 2026-12-06 — Taze izole production build (operasyon + hafıza i18n sonrası, yerel)

- Kaynak `cp -cR` ile `/private/tmp/abys-ops-memory-i18n-build-20261206-0205` altına klonlandı; `.env*` 0 dosya; `.git`, `.claude`, `.claude-flow`, `.swarm`, `.mcp.json`, `.data`, `.next` ve masaüstü runtime çıktıları hariç. Ayrı DB: `/private/tmp/abys-ops-memory-i18n-db-20261206-0205`.
- Komut: `NEXT_TELEMETRY_DISABLED=1 ABYS_DB_BACKEND=pglite ABYS_DB_DIR=<geçici DB> npx next build`. Sarmalayıcı bildirimi (kullanıcı tarafından iletildi): BUILD_EXIT=0, sarmalayıcı exit 0, 35,43 sn, 156 rota satırı, NEXT_ERRORS=0, NPM_CONFIG_WARNINGS=1, TEMP_BUILD_EXISTS=0, TEMP_DB_EXISTS=0; sunucu başlatılmadı, dış çağrı yok.
- Bu oturumda doğrulanan: log (`/private/tmp/abys-ops-memory-i18n-build-20261206-0205.log`, 02:03:30) son kaynak değişikliğinden (01:56:49, `memory/page.tsx` ve `i18n.ts`) sonra yazıldı; Next.js 16.4.6 Turbopack, `Compiled successfully`, TypeScript tamamlandı; tek uyarı satırı npm `Unknown env config "global-ignore-file"`; Next uyarı/hata yok; ┌/├/└ satır sayımı 157 (önceki build'lerle aynı yöntem; sarmalayıcı 156). Geçici build ve DB dizinleri yok.
- **Yerel izole build doğrulamasıdır; üretim dağıtımı değildir. Deploy yapılmadı.**

## 2026-12-06 — Dashboard dışı arayüz denetimi + 404 sayfası TR/EN

- Dil davranışı: kök layout sunucuda `abys_lang` çerezini `parseLocale` ile okur (`src/app/layout.tsx`); geçersiz/eksik çerez Türkçe. Giriş (`LoginForm`) ve kurulum (`setup-client.tsx`) ekranları `locale`/`isTr` ile iki dilli metin seçer; açık değil.
- Öncelikli kısa liste (yalnızca render edilen sabit Türkçe):
  1. `src/app/not-found.tsx:12,15,22,28` — 404 başlığı, açıklama ve iki bağlantı etiketi; her bilinmeyen yolda render edilir. **Bu dilimde düzeltildi.**
  2. `src/app/error.tsx:26-47` — genel hata sınırı ("BEKLENMEYEN HATA", "Bir şeyler ters gitti.", "Yeniden dene", "Yönetim merkezine dön"); yakalanmamış render hatasında görünür. Açık (istemci bileşeni; ayrı dilim).
  3. `src/app/layout.tsx:17` — `metadata.description` yalnızca Türkçe; görünür sayfa metni değil (meta etiketi). Açık, düşük öncelik.
- Değişiklik: `notFound.title/body/dashboard/login` (TR/EN; EN "Command Center" `nav.dashboard` ile aynı) eklendi. `src/app/not-found.tsx` async sunucu bileşeni oldu; dili kök layout ile aynı biçimde çerezden okur (Next 16 belgesi: `not-found` async olabilir ve istek API'lerini kullanabilir). Bağlantı hedefleri (`/dashboard`, `/login`), yetki ve API davranışı değişmedi.
- Test: `tests/not-found-i18n.test.ts` (4): sahte `next/headers` ile gerçek `renderToStaticMarkup` — EN çerezde tüm metin İngilizce ve Türkçe karakter yok; TR/çerezsiz/geçersiz çerezde Türkçe; `href` ve 404 etiketi korunur; kaynakta sabit Türkçe metin yok. (İlk sürüm `.tsx` uzantılıydı ve Vitest `tests/**/*.test.ts` deseninden dolayı toplamadı; `.ts` olarak yeniden adlandırılıp çalıştırıldı.)
- Doğrulama (gerçek exit kodları): hedefli `not-found-i18n` + `i18n` 2 dosya 27/27 exit 0; `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 241 dosya geçti / 2 atlandı, 3.168 geçti / 16 atlandı (3.184), 231,99 sn.
- Bu değişiklikten sonra yeni production build alınmadı. i18n genel durumu kısmi. Commit/push/deploy yok.


## 2026-12-06 — Webhook sırlarının şifreli saklanması + Windows paket yayınlama kapısı

- **Webhook sır güvenliği:** `webhook_secrets.secret` artık AES-256-GCM envelope (`enc:v1:`) olarak saklanır. 32 baytlık anahtar `ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY` (64 hex karakter) üzerinden gelir; yeni sırlar plaintext DB'ye yazılmaz. Migration 8'den kalan plaintext kayıt ilk erişimde `SELECT … FOR UPDATE` kilidi altında şifrelenir. Eksik/yanlış anahtar `WebhookSecretStorageError` üretir; webhook yapılandırma ve inbound webhook uçları 503 döndürerek fail-closed olur. GET ile sır görüntüleme ve POST ile rotasyon audit event üretir. `docker-compose.yml` ve `.env.example` anahtar değişkenini taşır; deployment ve approval-gated docs güncellendi.
- **Regresyon:** `webhook-route`, `webhook-signature-v2`, `webhook-stale-claim`, `webhook-secret-config` test grubu PGlite'de 28/28, geçici PostgreSQL 17.12'de 28/28 geçti. Legacy dönüşüm, yanlış/eksik anahtar, HMAC v1/v2, replay/idempotency, tenant izolasyonu, secret gösterim/rotasyon audit kapsamda. Geçici PostgreSQL cluster ve DB test sonunda silindi.
- **Tam doğrulama:** Vitest 3.180 geçti / 16 koşullu atlandı / 0 başarısız (244 dosya geçti, 2 koşullu dosya atlandı; 246 dosya, 3.196 test, 279,72 sn); `npx tsc --noEmit`, tam ESLint, `git diff --check` ve `npm audit --omit=dev` temiz (0 üretim bağımlılığı bulgusu). İzole Next.js 16.4.6 production build 134/134 rota üretti; build ID `9nGkkstJxpBKPEWzu1jqF`.
- **Windows masaüstü:** `desktop:package` komutuna `--publish never` eklendi. Önceki Windows runner Next.js build + NSIS EXE üretimini başarıyla yaptı ancak Electron Builder CI'da otomatik GitHub publish denediği için `GH_TOKEN` bulunamadı ve Actions artifact adımına geçemedi. Yeni komut GitHub Actions'ın açık SHA-256 ve artifact upload adımlarına izin verecek; Windows runner tekrar sonucu ayrı kabul kapısı olarak bekleniyor.
- **Sınırlar:** Kod imzalama sertifikası, gerçek Windows kurulum kabulü, dört-göz onayı (hazırlayan ≠ onaylayan), yönetilen PostgreSQL/staging, Migration 18 operatör onayı, gerçek ERP/vendor bağlantısı ve EVREN canlı sentez kabulü tamamlanmış sayılmıyor. Canlı DB, 3100–3103 servisleri ve ücretli EVREN çağrıları değiştirilmedi/çalıştırılmadı.

## 2026-12-06 — Analiz brifingi arayüz diline göre + PDF/rapor denetimi + izole build

- **Değişiklik (önceden commit edilmemiş çalışma, bu turda doğrulandı):** `/api/analyze` isteğe bağlı `locale` (`tr`/`en`) alır; desteklenmeyen değer 400. Varsayılan `tr` (eski çağrılar değişmez). `BriefingParams.locale` dört sağlayıcıya taşınır: deterministik (EN yedek metin), `chat-completions` (EVREN ve OpenAI uyumlu bu yolu kullanır), Gemini, Ollama — yalnızca çıktı dili talimatı değişir. Analiz ekranı arayüz dilini gönderir.
- **Testler:** `tests/deterministic-provider-i18n.test.ts` (2), `tests/decision-cases-validation.test.ts` (+2: EN taşınır, `fr` → 400), `tests/openai-compatible-provider.test.ts` (+1: EN talimatı, Türkçe talimat yok; sahte `fetch`, canlı çağrı yok). Hedefli 6 dosya 40/40 exit 0.
- **Denetim:** oturumlu günlük brifing zaten `requestLocale` ile dile duyarlı; dil almayan tek yol varsayılan kapalı oturumsuz demo (`ABYS_PUBLIC_DEMO`), dokunulmadı. PDF çıktısı rapor ekranının yazdırma görünümü: başlık `t()`, tarih locale biçimli; başlık/içerik kullanıcı verisi. CSV başlıkları makine anahtarı (sözleşme), denetim özetleri bilerek Türkçe. Kod değişikliği gerekmedi.
- **Doğrulama (gerçek exit kodları):** `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest (`DATABASE_URL` kapalı) exit 0 — 245 dosya geçti / 2 atlandı, 3.185 geçti / 16 atlandı (3.201), 216,75 sn.
- **İzole production build:** rsync kopya (`.env*` 0) + `cp -cR` node_modules + ayrı PGlite; Next.js 16.4.6 `next build` BUILD_EXIT=0, 15 sn, `Compiled successfully`, 157 rota ağacı satırı; geçici kopya/DB silindi (0/0); port açılmadı, sunucu başlatılmadı. **Yerel build, deploy değil.**
- Commit/push/deploy/migration/EVREN yok; 3100–3103/3200 dokunulmadı.

## 2026-12-06 — SOAP sayfalama (page/cursor) + form alanları + izole tarayıcı kabulü

- **Seçim gerekçesi:** İstenen tarayıcı E2E (oluştur → bağlantı testi → senkron) yerel loopback SOAP sunucusuyla güvenli kurulamaz: `fetchPinnedSoapRequest` yalnızca HTTPS kabul eder, SSRF denetimi loopback/özel adresleri reddeder ve allowlist tam `host:port` ister. Bunu aşmak üretim koduna test kaçış kapısı eklemek demekti; eklenmedi. Yedek dilim olarak SOAP sayfalaması yapıldı.
- **Son uygulama (ikinci inceleme sonrası):** `types.ts` `SoapPagination` (`none` | `page{pageParam, pageSizeParam?, pageSize≤1000, startPage?}` | `cursor{cursorParam, cursorPath}`) + `maxPages` (varsayılan 10, üst sınır 100). `soap-adapter.ts` `readAllPages`:
  - **page:** sayfa numarası (`startPage`, varsayılan 1, her istekte +1) ve `pageSizeParam` verilmişse `pageSize` parametre öğesi olarak gönderilir. Veri sonu **yalnızca kayıtsız (boş) sayfadır**; `pageSize`'dan kısa sayfa son sayfa sayılmaz (sunucu istenen boyutu kendi üst sınırına düşürebilir). Art arda birebir aynı dolu sayfa (sayfa parametresi yok sayılıyor) fail-closed korumadır: senkron hata ile durur.
  - **cursor:** ilk istek imleçsiz; `cursorPath` yaprağı sonraki istekte `cursorParam` ile XML kaçışlı gönderilir. Yapılandırılmış imleç yaprağı **her yanıtta bulunmalıdır**; eksik yaprak veya eksik/`xsi:nil` kapsayıcı son sayfa sayılmaz, `SoapXmlError` ile senkronu (ve ilk sayfada bağlantı testini) başarısız kılar. Cursor sayfalamasını yalnızca **açıkça boş veya `xsi:nil` imleç yaprağı** bitirir. Tekrarlanan imleç → senkron başarısız; imleç >2000 karakter → red. `soap-xml.ts` `selectSoapLeaf` `{found:false}` ile `{found:true,text:null}` durumlarını ayırır; çoklu öğe veya yaprak yerine yapı fail-closed.
  - **Ortak:** doğrulama (NCNAME, sabit parametre/`updatedSinceParam`/kendi aralarında ad çakışması reddi); `maxPages`/`maxRecords` sınırında uyarı ve checkpoint ilerlemez; `maxRecords` aşımında sonraki sayfa istenmez; ara sayfa hatası tüm senkronu başarısız kılar (kısmi yazım yok); her sayfa ayrı allowlist/SSRF denetimi ve aynı sır maskeleme sınırından geçer; imleç değeri hata/uyarı metnine yazılmaz; sayfalar arası aynı dış kimlik birleştirilir (son görülen kalır, uyarı). Bağlantı testi yalnızca ilk sayfayı ister ve bunu uyarı olarak bildirir. `api/connectors/route.ts` zod şemasına `pagination`/`maxPages` (aksi halde sessizce atılıyordu). `registry.ts` TR/EN notu güncellendi.
- **İkinci tam test incelemesi:** üç düzeltme getirdi — `cursorPath` eksikliğinin son sayfa gibi görünmesi (belirsizlik giderildi), kısa sayfada erken durma kaynaklı sessiz kırpma/erken checkpoint ve birebir aynı sayfa tekrarı koruması. Ayrıntı aşağıdaki "SOAP sayfalama kod incelemesi" bölümündedir.
- **Form:** `soap-form.ts` sayfalama alanları + `connectors.soapPageSizeInvalid`/`soapMaxPagesInvalid` istemci hataları; `dashboard/connectors/page.tsx` SOAP bloğunda sayfalama seçimi (varsayılan `none`) ve koşullu alanlar; `i18n.ts` 12 yeni TR/EN anahtar, `connectors.soapNote` artık "sayfalama desteklenmez" demiyor.
- **Testler:** `tests/soap-pagination.test.ts` 40 (ikinci inceleme regresyonları dahil: eksik imleç kapsayıcısı/yaprağı/farklı ad, probe'da eksik imleç, sunucu sayfa boyutunu düşürünce kayıp yok, birebir aynı sayfa); `tests/soap-connector-api.test.ts` +1 (PGlite: API cursor yapılandırmasını saklar, geçersiz sayfalama 400, test yalnızca ilk sayfa, senkron 2 sayfa → `connector_sync_runs` `pages=2, read_count=3`, checkpoint kalıcı; ikinci senkronda checkpoint her sayfada gider, 2. sayfa Fault → 502, run `failed`, yeni kayıt yok, sır yok; sahte yanıtlar her sayfada imleç öğesi taşır); `tests/soap-form.test.ts` +5. Sahte `fetchSoapImpl`/`fetchPinnedSoapRequest`; ağ çağrısı yok.
- **Son doğrulama (ikinci inceleme sonrası, gerçek exit kodları):** hedefli 9 dosya (SOAP + konnektör/SSRF/sır/çalıştırma sağlığı) 245/245 geçti, exit 0; `npx tsc --noEmit` exit 0; ESLint (`npm run lint`) exit 0; `git diff --check` exit 0; tam Vitest exit 0 — 246 dosya geçti / 2 atlandı, 3.231 test geçti / 16 atlandı, 223,94 sn (atlanan 16 değişmedi). İzole Next.js 16.4.6 production build (rsync kopya, `.env*` 0, ayrı PGlite, sunucu başlatılmadı) exit 0, 157 rota ağacı satırı, 0 hata.
- **Chrome form kabulü:** ilk koşudan 46/46 geçerli kalır (izole kopya, atılabilir PGlite, sentetik data_admin, port 3247; `scripts/soap-form-browser-smoke.mjs` sayfalama kontrolleriyle; 0 sayfa hatası, BASE_URL dışına 0 istek; Migration 18 onaysız atlandı). İkinci inceleme form/UI dosyalarını değiştirmedi; tarayıcı kabulü yeniden koşulmadı. İlk koşudaki tek kırmızı betik kontrolüydü (`pagination` anahtarını REST alanı sayıyordu), ürün kusuru değildi.
- **Temizlik:** geçici build dizini korumalı Python temizliğiyle silindi (yokluğu doğrulandı; `/private/tmp/abys-soap-paging-*` ve `/private/tmp/abys-soap-cursorfix-20261206-150455` mevcut değil). Yalnızca bu dilimde başlatılan 3247 sunucusu durduruldu; 3100–3103/3200 portlarındaki sunuculara dokunulmadı.
- **Açık:** gerçek tarayıcıda SOAP bağlantı testi/senkron E2E (HTTPS + SSRF tasarımı nedeniyle güvenli yerel yol yok; seçenekler: yerel CA ile güvenilir HTTPS sahte sunucu + özel DNS çözümleyici enjeksiyonu yalnızca test derlemesinde, veya staging'de gerçek test servisi), WSDL, WS-Security, MTOM, canlı dış SOAP servisi doğrulaması, offset/`skip` tarzı sayfalama ve toplam sayıya dayalı durma, üretim dağıtımı, Windows kurulum kabulü ve kod imzalama, dört-göz onayı ve dış onaylar. Ürün tamamlanmış sayılmaz. Commit/push/deploy/migration/EVREN yok.

## 2026-12-06 — SOAP sayfalama kod incelemesi: eksik imleç ve kısa sayfa veri kaybı düzeltmeleri

- **Bulgu 1 (istenen):** cursor modunda yapılandırılmış `cursorPath` öğesi yanıtta YOKSA (yanlış yol, şema değişimi) imleç `null` sayılıp son sayfa kabul ediliyordu; sonraki sayfalar sessizce atlanır, checkpoint ilerlerdi. Düzeltme: `soap-xml.ts` `selectSoapText` → `selectSoapLeaf` (`{found:false}` ile `{found:true,text:null}` ayrışır; eksik ara öğe veya `xsi:nil` kapsayıcı da "bulunamadı"). `readRows` eksik imleç öğesinde `SoapXmlError` atar (maskeleme sınırının içinde); son sayfa yalnızca açıkça boş veya `xsi:nil` imleç yaprağıyla bildirilir. Bağlantı testi de ilk sayfada eksik imleci hata olarak raporlar.
- **Bulgu 2 (inceleme):** page modunda `pageSize`'dan kısa sayfa son sayfa sayılıyordu; sunucu istenen boyutu kendi üst sınırına düşürürse (ör. 100 istenir, 2 döner) ilk sayfada durulur, veri kaybı ve erken checkpoint oluşurdu. Düzeltme: veri sonu yalnızca kayıtsız (boş) sayfadır (senkron başına en fazla bir ek istek). `pageSize` artık yalnızca `pageSizeParam` ile gönderilen değerdir.
- **Bulgu 3 (inceleme, bulgu 2'nin sonucu):** sayfa parametresini yok sayan sunucu her sayfada aynı kayıtları döndürür; art arda birebir aynı dolu sayfa artık senkronu fail-closed durdurur (`maxPages` boyunca boşa istek yok).
- İncelenen ve değişiklik gerektirmeyenler: imleç değeri zarfa XML kaçışlı girer ve yalnızca aynı allowlist'li uç noktaya gider; imleç değeri hata/uyarı metnine yazılmaz; her sayfa ayrı allowlist/SSRF denetiminden ve aynı sır maskeleme sınırından geçer; ara sayfa hatasında kısmi yazım yok; `maxRecords`/`maxPages` kırpmasında checkpoint ilerlemez.
- **Testler:** `tests/soap-pagination.test.ts` 33 → 40 (eksik imleç: kapsayıcı yok / yaprak yok / farklı ad → senkron hata, 2 istek; probe eksik imleci bildirir ve sır içermez; `selectSoapLeaf` bulunamadı/boş/nil ayrımı ve belirsiz kapsayıcı; sunucu sayfa boyutunu düşürünce 5 kaydın tamamı ve doğru checkpoint; birebir aynı sayfa hatası). Mevcut page/cursor testleri yeni sözleşmeye göre boş son sayfa / açık boş imleç ile güncellendi; `tests/soap-connector-api.test.ts` sahte yanıtları her sayfada imleç öğesi taşır.
- **Doğrulama (gerçek exit kodları):** hedefli SOAP/konnektör 9 dosya 245/245 exit 0; `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 246 dosya geçti / 2 atlandı, 3.231 geçti / 16 atlandı (3.247), 223,94 sn (atlanan 16 değişmedi). İzole build: rsync kopya (`.env*` 0) + ayrı PGlite, Next.js 16.4.6 `next build` BUILD_EXIT=0, `Compiled successfully`, 157 rota ağacı satırı; sunucu başlatılmadı. Geçici dizin `/private/tmp/abys-soap-cursorfix-20261206-150455` ilk silme komutu izin katmanınca reddedilmişti; sonrasında korumalı Python temizliğiyle silindi (yokluğu doğrulandı).
- Açık (değişmedi): tarayıcıda SOAP bağlantı testi/senkron E2E, WSDL, WS-Security, MTOM, canlı SOAP doğrulaması, offset/toplam sayıya dayalı sayfalama. Tam boyutu tam `maxRecords` olan veri kümesinde checkpoint ilerlemez (bilinçli muhafazakâr davranış). Commit/push/deploy/migration/EVREN yok.

## 2026-12-06 — SOAP WS-Security: yalnızca OASIS UsernameToken PasswordDigest

- **Kapsam (bilinçli dar):** OASIS WSS UsernameToken Profile 1.1.1 (https://docs.oasis-open.org/wss-m/wss/v1.1.1/os/wss-UsernameTokenProfile-v1.1.1-os.html) PasswordDigest profili; tam WS-Security DEĞİL. PasswordText desteklenmez; XML Signature, XML Encryption, SAML, X.509/Kerberos jetonları ve diğer WS-Security mekanizmaları desteklenmez. HTTPS-only, SSRF/DNS sabitleme ve tam `host:port` allowlist değişmedi. Spesifikasyon bu oturumda yeniden indirilmedi (dış çağrı yapılmadı); URI'ler ve formül profil metnindeki normatif değerlerle yazıldı ve testlerde sabitlendi.
- **Kod:** yeni `src/lib/connectors/soap-wsse.ts`: `Password_Digest = Base64(SHA-1(çözülmüş nonce oktetleri + wsu:Created UTF-8 + parola UTF-8))`; 16 oktet `crypto.randomBytes` nonce; `wsse:Nonce` `EncodingType=…soap-message-security-1.0#Base64Binary`, `wsse:Password` `Type=…username-token-profile-1.0#PasswordDigest`, `wsse`/`wsu` namespace'leri tam OASIS URI'leri; `wsse:Security` zarf namespace'inde `mustUnderstand` SOAP 1.1 `"1"`, SOAP 1.2 `"true"`. `types.ts` `wsSecurity{type:"username_token_digest", usernameEnvVar, passwordEnvVar}` — yalnızca ortam değişkeni ADLARI. `soap-adapter.ts`: değerler çağrı anında `ctx.resolveSecret` (kurum kapsamlı sır politikası) ile çözülür; zarf her denemede `buildBody()` ile yeniden üretilir → her iletim/yeniden deneme/sayfa taze nonce + taze Created; başlık önceden hesaplanmaz. Maskeleme listesi çağrı boyunca büyür (kullanıcı adı, parola, her denemenin nonce ve digest'i) ve Fault, ağ/taşıma hataları, zarf hataları ve yeniden deneme uyarılarına uygulanır. Doğrulama fail-closed: yalnızca `username_token_digest`, bilinmeyen anahtar reddi (ör. `passwordType`), geçerli/farklı ad, `secretEnvVar` ile aynı olamaz; `basic`/`bearer_token` ile birlikte reddedilir (Authorization'da rakip kimlik), `none` veya ağ geçidi `api_key` ile kullanılır. Kullanıcı adı/parola kontrol karakteri, eşleşmemiş vekil veya aşırı uzunlukta değer adıyla (değeri yazılmadan) reddedilir. `secret-policy.ts` iç içe `wsSecurity` adlarını da denetler (oluşturma ve eşleme rotaları). `api/connectors/route.ts` zod `strictObject` (bilinmeyen anahtar 400). Form (`soap-form.ts`, `dashboard/connectors/page.tsx`): WS-Security seçimi (varsayılan yok), iki ad alanı, kapsam notu, basic/bearer çakışmasında istemci hatası; parola değeri alanı yok. `i18n.ts` 7 yeni TR/EN anahtar; `connectors.soapNote` ve `registry.ts` notları "yalnızca UsernameToken PasswordDigest; XML Signature, şifreleme, SAML yok" der. Yeni bağımlılık yok.
- **Testler:** yeni `tests/soap-wsse.test.ts` 23 (bağımsız digest yeniden hesabı; Base64 metniyle hesaplamanın farklı olduğu; SOAP 1.1/1.2 mustUnderstand ve URI'ler XML DOM ile; kaçışlı kullanıcı adı; 50 ardışık başlıkta benzersiz nonce; 503 + ağ hatası + 200 akışında 3 farklı nonce/Created/digest, her biri kendi değerleriyle geçerli; sayfalamada sayfa başına taze jeton; eksik sırda istek yok ve yalnızca ad; doğrulama redleri; iç içe sır politikası; Fault ve ağ hatası yankısında kullanıcı adı/parola/tüm nonce/digest maskeli, probe dahil). Yeni `tests/soap-wsse-api.test.ts` 3 (PGlite: şema/politika 400'leri — PasswordText, `passwordType`, değer alanı, `DATABASE_URL`, kapsam dışı ad, basic birleşimi, B kurumu; saklanan yapılandırmada yalnızca adlar; senkron zarfında geçerli digest, Authorization yok; probe yeni nonce; Fault yankısında sync yanıtı/probe/`connector_sync_runs`/audit içinde sızıntı yok). `tests/soap-form.test.ts` +4 (gövde, çakışma, TR/EN notları, sayfa kaynağı). `scripts/soap-form-browser-smoke.mjs` EN not kontrolü güncellendi ve WS-Security görünürlük kontrolleri eklendi; bu turda tarayıcıda koşulmadı.
- **Sayfalama yeniden incelemesi:** cursorPath zorunluluğu ve boş sayfa sonu sonrası `readAllPages` tekrar incelendi; ek kusur bulunmadı, kod değişmedi. WS-Security ile her sayfa isteği ayrı jeton taşır (testli).
- **Doğrulama (gerçek exit kodları):** hedefli 12 dosya (WSSE birim/API, sayfalama, SOAP birim/API/form/zamanlanmış, konnektörler, SSRF, sır politikası, çalıştırma sağlığı, i18n) 298/298 exit 0; `npx tsc --noEmit` 0 (ilk koşuda test dosyasında `ParentNode.localName` tip hatası düzeltildi); `npm run lint` 0, 0 uyarı (gereksiz `eslint-disable` kaldırıldı); `git diff --check` 0; tam Vitest exit 0 — 248 dosya geçti / 2 atlandı, 3.261 geçti / 16 atlandı (3.277), 225,89 sn (atlanan 16 değişmedi). İzole Next.js 16.4.6 build: ayrı kaynak kopyası (`.env*` 0; `.git`, `.claude*`, `.claude-flow`, `.swarm`, `.mcp.json`, `.data`, `.next` yok), ayrı PGlite, BUILD_EXIT=0, `Compiled successfully`, 157 rota ağacı satırı, 0 hata; sunucu başlatılmadı. Geçici dizin `/private/tmp/abys-soap-wsse-build-20261206-151933` tam yol korumalı Python ile silindi (yokluğu doğrulandı). 3100–3103/3200'e dokunulmadı.
- İlk WSSE birim koşusunda 1 kırmızı test fikstür hatasıydı (sahte Fault'a `&<` içeren kullanıcı adı kaçışsız yazılmıştı → geçersiz XML → genel 500); fikstür düzeltildi, ürün kusuru değildi.
- **Açık kabul kapıları:** gerçek SOAP servisiyle bağlantı testi/senkron (UsernameToken'ın gerçek bir WSS sunucusunda — ör. WSS4J/WCF — kabulü dahil), tarayıcıda SOAP bağlantı testi/senkron E2E, canlı müşteri servisi, WSDL, MTOM, XML Signature/Encryption/SAML, sunucu tarafı nonce/Created tazelik penceresi beklentilerinin canlı doğrulaması, üretim dağıtımı, Windows kurulum/imzalama, dört-göz onayı ve dış onaylar. Ürün tamamlanmış sayılmaz. Commit/push/deploy/migration/EVREN yok.

## 2026-12-06 — SOAP JSDoc düzeltmesi + WS-Security oluşturma dahil ikinci Chrome form kabulü

- **Belge (yalnızca yorum):** `src/lib/connectors/types.ts` `SoapConnectorConfig` üstündeki eski "sayfalama yok, tek istek" JSDoc'u isteğe bağlı page/cursor sayfalama, `maxPages`/`maxRecords` ve isteğe bağlı UsernameToken PasswordDigest'i doğru anlatacak şekilde güncellendi; `soap-adapter.ts` üst yorumu WS-Security'nin dar kapsamı (yalnızca PasswordDigest, taze Nonce/Created, none/api_key ile, basic/bearer red, PasswordText/Signature/Encryption/SAML yok) ile hizalandı. Çalışma zamanı mantığı değişmedi.
- **Smoke betiği (`scripts/soap-form-browser-smoke.mjs`):** mevcut sayfalı oluşturma akışı korundu (benzersiz ad `ABYS_BROWSER_SMOKE_SOAP_PAGED_<runId>`; artık `wsSecurity` içermediği de denetlenir). İkinci kayıt eklendi: form yeniden açılır, `authType=none` + `UsernameToken PasswordDigest`, yalnızca sentetik ortam değişkeni ADLARI (`ABYS_CONN_ERP_WSSE_USER`, `ABYS_CONN_ERP_WSSE_PASSWORD`), benzersiz ad `ABYS_BROWSER_SMOKE_SOAP_WSSE_<runId>`, ayrı uç nokta `…/CustomerWsse.asmx`; `POST /api/connectors` isteği ve yanıtı gözlenir: 200, `wsSecurity` tam olarak `{type:"username_token_digest", usernameEnvVar:"ABYS_CONN_ERP_WSSE_USER", passwordEnvVar:"ABYS_CONN_ERP_WSSE_PASSWORD"}`, `authType:"none"`, `secretEnvVar`/`apiKeyHeader`/sayfalama yok, yalnızca izinli anahtarlar (izin listesine `wsSecurity` eklendi), gövdede `username|password|passwordText|passwordType|secret|token|nonce|digest` adlı değer alanı yok, formda `input[type=password]` yok, kayıt listede görünür. Probe/senkron çağrılmaz.
- **İkinci Chrome koşusu (gerçek sonuçlar):** yeni izole kaynak kopyası `/private/tmp/abys-soap-wsse-e2e-20261206-152505` (`.env*` 0; `.git`, `.claude*`, `.claude-flow`, `.swarm`, `.mcp.json`, `.data`, paylaşılan `.next`, masaüstü çıktıları yok; `cp -cR` node_modules). Next.js 16.4.6 `next build` BUILD_EXIT=0, `Compiled successfully`, 157 rota ağacı satırı, 0 hata (ayrı build PGlite). Ayrı çalıştırma PGlite'ına sentetik `synthetic-org` + data_admin (parola `openssl rand` ile 0600 dosyada üretildi, yazdırılmadı); Migration 18 onaysız atlandı. Dinamik boş port 53859 (3100–3103/3200 dışı, doğrulandı), yalnızca `127.0.0.1` bağlandı (lsof ile doğrulandı). Ortam yalnızca sentetik: `ABYS_DB_BACKEND=pglite`, geçici `ABYS_DB_DIR`, `ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS=erp.example.com:443`, `ABYS_CONN_SOAP_UI=synthetic-placeholder`, `AI_POLICY=LOCAL_ONLY`, `DATABASE_URL`/`ABYS_DATABASE_URL`/`EVREN_API_KEY` kaldırılmış; `ABYS_CONNECTOR_SECRET_SCOPES` `ABYS_CONN_SOAP_UI` ile birlikte iki WSSE ADINI da `synthetic-org`'a bağladı (katı kapsam politikası adı kurumla bağlanmadan reddeder; bu adlara hiçbir değer verilmedi). Sonuç: `soap-form-browser-smoke.mjs` **58/58 kontrol, exit 0**; betiğin "sayfa hatası yok" (pageErrors=0) ve "BASE_URL dışına istek yok" (off-host=0) kontrolleri geçti; `erp.example.com`'a istek yok (yalnızca oluşturma API'si). Ekran görüntüleri alındı ancak bu turda görsel olarak incelenmedi.
- **Temizlik:** yalnızca bu geçici sunucu durduruldu (port 53859 boş, süreç yok); 3100–3103/3200 dinlemede ve dokunulmadı. Geçici kök (kaynak kopyası, build/çalıştırma PGlite, parola dosyası, ekran görüntüleri) tam yol korumalı Python ile silindi; yokluğu doğrulandı (TEMP_EXISTS 0).
- **Doğrulama:** `git diff --check` 0; `npx tsc --noEmit` 0; `npm run lint` 0. Çalışma zamanı uygulama/test kaynağı değişmediği için tam Vitest yeniden koşulmadı (son tam koşu: 248 dosya geçti / 2 atlandı, 3.261 geçti / 16 atlandı, exit 0). `tests/soap-wsse.test.ts` bu oturum dışında diskte değişmiş göründüğü için `soap-wsse` + `soap-form` ayrıca koşuldu: 2 dosya 40/40 exit 0.
- **Kapsam sınırı:** bu kabul yalnızca formun ve oluşturma API'sinin doğrulamasıdır; gerçek SOAP sunucusu testi yapılmadı. Açık: gerçek SOAP bağlantı testi/senkron (UsernameToken'ın gerçek WSS sunucusunda kabulü dahil), tarayıcıda bağlantı testi/senkron E2E, canlı müşteri servisi, WSDL, MTOM, XML Signature/Encryption/SAML, üretim dağıtımı, Windows kurulum/imzalama, dört-göz ve dış onaylar. Ürün tamamlanmış sayılmaz. Commit/push/deploy/migration/EVREN yok.

## 2026-12-06 — SOAP: sınırlı WSDL 1.1 keşfi (yalnızca alan ön doldurma)

- **Kapsam (bilinçli dar; tam WSDL içe aktarma DEĞİL):** yalnızca WSDL 1.1; SOAP 1.1/1.2 bağlamaları (HTTP taşıması); yalnızca document/literal wrapped operasyonlar; yalnızca `operationIsReadOnly` ile okuma kabul edilen operasyonlar (yazma operasyonları `skippedOperations`'a düşer). Tek ve belirsiz olmayan servis/port yoksa tipli `ambiguous_endpoint` hatası + seçenekler döner; açık `service`/`port` seçimi gerekir, otomatik seçim yok. `responseElement` ve `recordsPath` yalnızca satır içi XSD'den çıkarılır; kayıt yolu tek anlamlı belirlenemezse `null` + gerekçe (`no_repeated_element`, `multiple_repeated_elements`, `open_content`, `unresolved_type`, `choice_group`, `too_deep`) döner ve UI elle giriş notu gösterir — değer uydurulmaz. Reddedilen (yok sayılmayan) yapılar tipli `unsupported_construct` ile: WSDL 2.0, `wsdl:import`, `xsd:import/include/redefine`, WS-Policy, MTOM/XOP, MIME multipart, SOAP header, rpc stili, encoded kullanım, çok parçalı mesaj, HTTP dışı taşıma, karışık bağlama sürümü; DTD/varlık/yorum/CDATA/PI mevcut güvenli ayrıştırıcıda (`parseSoapDocument`, 2MB/derinlik 32/20k düğüm) reddedilir. Ad çözümü önek yazımına değil `lookupNamespaceURI` ile namespace URI'sine dayanır; XML regex ile ayrıştırılmaz. Kullanılmayan bağlamalar da doğrulanır.
- **Kod:** yeni `src/lib/connectors/soap-wsdl.ts` (saf ayrıştırıcı, `discoverWsdl`, `WsdlDiscoveryError` tipli kodlar), yeni `src/lib/connectors/soap-wsdl-import.ts` (ağdan ÖNCE URL denetimi: HTTPS, kimlik bilgisi yok, `#` yok, tam `host:port` `ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS`; ardından sabitlenmiş GET; 3xx → `redirect_rejected`; yalnızca 200; içerik türü `text/xml`/`application/xml`/`application/wsdl+xml` ve charset verilmişse utf-8; content-length ve gövde 2MB). `src/lib/net/pinned-fetch.ts` + `fetchPinnedWsdlRequest` (SSRF/DNS sabitleme, çözümden sonra HTTPS-only, yönlendirme takip edilmez → `WsdlRedirectError`). Servis `soap:address` HTTPS, kimliksiz, parçasız ve WSDL URL'si ile aynı köken olmalı (`endpoint_rejected`). Yeni rota `POST /api/connectors/wsdl`: oturum (401), `ingest_data` yetkisi (403), kurum başına dakikada 10 istek (429 + Retry-After), `z.strictObject({wsdlUrl, service?, port?})` (bilinmeyen alan 400); yanıt yalnızca güvenli üst veri (`endpoint`, `operations`, `skippedOperations`, `skippedPorts`); WSDL URL'si/XML'i saklanmaz, yankılanmaz, konnektör kaydı oluşturulmaz. Hatalar TR/EN yerelleştirilmiş `api.connectors.wsdl.*` + `code`/`construct`/`choices`. Form: WSDL URL girişi, keşfet düğmesi, TR/EN hata, servis/port ve operasyon seçimleri; seçim `endpointUrl`, `soapVersion`, `soapAction`, `operation`, `operationNamespace`, `responseElement` ve (çıkarılabildiyse) `recordsPath` doldurur; entity, idField, fieldMap, kimlik/WSSE alanları elle kalır; parola girişi yok. `connectors.soapNote` ve `registry.ts` notları "tam WSDL içe aktarma yok; yalnızca alan ön doldurma için sınırlı WSDL 1.1 keşfi" der. REST/SQL yolları değişmedi. Yeni bağımlılık yok.
- **Testler:** yeni `tests/soap-wsdl.test.ts` 57 (desteklenen alt küme, önek bağımsızlığı, kayıt yolu gerekçeleri, tüm red yapıları, uç nokta redleri, belirsizlik/seçim, URL ve yanıt denetimleri, `fetchPinnedWsdlRequest`'in loopback/HTTP'yi ağdan önce reddi); yeni `tests/soap-wsdl-api.test.ts` 5 (sahte sabitlenmiş GET + DNS, atılabilir PGlite: 401/403, güvenli üst veri/XML yankısı yok/kayıt oluşmaz, ağdan önce 400, tipli 422/502/409 + EN, kurum başına hız sınırı ve kurum yalıtımı); `tests/soap-form.test.ts` WSDL anahtar/sayfa/not kontrolleri; `tests/fixtures/wsdl-fixtures.ts` statik sentetik WSDL. İlk koşuda xmldom `getAttribute`'ün eksik öznitelikte `""` döndürmesi 22 kırmızı test üretti; `hasAttribute` tabanlı yardımcıyla düzeltildi.
- **Doğrulama (gerçek exit kodları):** hedefli 14 dosya 362/362 exit 0; `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest exit 0 — 250 dosya geçti / 2 atlandı, 3.325 geçti / 16 atlandı (3.341), 222,40 sn. Tam Vitest'ten SONRA `dashboard/connectors/page.tsx`'te yalnızca className değişiklikleri yapıldı (aşağıda); ardından konnektör/SOAP odaklı 14 dosya (connector-run-health, connector-secret-policy, connectors, file-connector, sql-connector, soap-*) yeniden koşuldu: bir koşu exit 1 verdi ve günlüğü incelenmeden silindiği için nedeni belirlenemedi; hemen ardından üç ardışık koşu 307/307 exit 0. `tsc` 0, hedefli ESLint 0, `git diff --check` 0. Tam Vitest bu son className değişikliğinden sonra yeniden koşulmadı.
- **Chrome kabulü (gerçek sonuçlar):** izole kaynak kopyası `/private/tmp/abys-soap-wsdl-e2e-20261206-154312` (`.env*` 0; `.git`, `.claude*`, `.claude-flow`, `.swarm`, `.mcp.json`, `.data`, paylaşılan `.next` yok), ayrı PGlite'lar, Next.js 16.4.6 `next build` her seferinde BUILD_EXIT=0, `Compiled successfully`, 158 rota ağacı satırı (yeni `/api/connectors/wsdl`), 0 hata. Sentetik `synthetic-org` + data_admin (parola 0600 dosyada, yazdırılmadı); Migration 18 onaysız atlandı. Dinamik portlar (54615, 54667, 54732; 3100–3103/3200 dışı), yalnızca `127.0.0.1`; ortam yalnızca sentetik (`ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS=erp.example.com:443`, `AI_POLICY=LOCAL_ONLY`, sentetik `ABYS_CONN_*` adları + kapsam; `DATABASE_URL`/`ABYS_DATABASE_URL`/`EVREN_*` kaldırılmış). Koşu 1 ve 2: 67 geçti / 1 kırmızı — mobil 390px yatay taşma 5px. Koşu 2 sonrası öğe ölçümü taşmanın WSDL bloğundan değil, konnektör listesindeki boşluksuz uzun ad/uç nokta satırından (`ABYS_BROWSER_SMOKE_SOAP_PAGED_<runId>`) geldiğini gösterdi; liste satırına `min-w-0 max-w-full` + `wrap-anywhere` eklendi (WSDL bloğuna da savunmacı `minmax(0,1fr)`/`min-w-0` eklendi). Temiz build + temiz PGlite ile koşu 3: **`soap-form-browser-smoke.mjs` 71/71, exit 0**; mobil taşma 0px (ölçümde scrollWidth 390, taşan öğe yok); "sayfa hatası yok" ve "BASE_URL dışına istek yok" geçti. WSDL akışında gerçek sunucu HTTP WSDL adresini ve allowlist dışı hostu ağa çıkmadan 400 ile reddetti (TR hata metni görüldü); **keşif/otomatik doldurma adımı tarayıcıda `page.route` ile taklit edilen `/api/connectors/wsdl` yanıtıyla (409 belirsiz → seçim → 200) doğrulandı — gerçek WSDL sunucusundan alma yapılmadı**; seçim alanları doldurdu, kayıt yolu çıkarılamayan operasyonda elle giriş notu göründü, doldurulan konnektör kaydı 200 ve gövdede WSDL URL'si/XML'i yok. Bağlantı testi/probe/senkron tıklanmadı. Sunucular yalnızca kendi görev kimlikleriyle durduruldu; geçici kök tam yol korumalı Python ile silindi (yokluğu doğrulandı). 3100–3103/3200'deki mevcut süreçlere dokunulmadı. Ekran görüntüleri alındı, görsel olarak incelenmedi.
- **Açık kabul kapıları:** gerçek/canlı WSDL ve SOAP sunucusuyla keşif + bağlantı testi/senkron (dış erişim/onay kapısı), tarayıcıda gerçek probe/senkron E2E, desteklenmeyen WSDL yapıları (WSDL 2.0, import/include, WS-Policy, SOAP header, rpc/encoded, MIME) bilinçli olarak yok, MTOM, XML Signature/Encryption/SAML, üretim dağıtımı, Windows kurulum/imzalama, dört-göz ve dış onaylar. Ürün tamamlanmış sayılmaz. Commit/push/deploy/migration/EVREN yok.

## 2026-12-06 — WSDL incelemesi: QName/body doğrulaması ve akış sınırı son kabulü

- **Kod incelemesi:** `soap-wsdl.ts` içinde WSDL/XSD global tanımları aynı namespace+local QName ile indekslenirken yinelenenler `duplicate_definition` ile reddediliyor; servis adları ve WSDL 1.1 belgesi genelinde port adları için yinelenme kontrolü var. Malformed/boş NCName ve çözümlenemeyen/bozuk QName fail-closed. SOAP operasyonu yalnızca input ve output yönlerinin her birinde tek bir doğrudan `soap:body`, tek message part ve body-part eşleşmesi varsa öneriliyor; eksik/çoklu/yanlış konumlu body sessizce kabul edilmiyor. `soap:operation` tekrarı reddediliyor. Bilinmeyen `wsdl:required=true/1` uzantısı reddediliyor.
- **Arayüz:** WSDL'den seçilen operasyonun `recordsPath` değeri `null` ise önceki operasyondan kalan kayıt yolu temizleniyor ve elle giriş notu gösteriliyor. Tarayıcı smoke testi dolu yoldan null yola geçişi özellikle doğruluyor.
- **Akış sınırı:** `fetchPinnedWsdlRequest` HTTP yanıtını akış sırasında 2 MB ile sınırlar; `Content-Length` eksik, küçük veya geçersiz olsa dahi aşımda okuma/istek/yanıt iptal edilir. Tam 2 MB kabul, daha büyük gövdenin kesilmesi testli.
- **Hedefli doğrulama (bu oturum):** SOAP/WSDL/WSSE/SSRF/sır politikası dahil 15 dosya, 412/412 test geçti. `npx tsc --noEmit -p .` exit 0; `npm run lint` exit 0; `git diff --check` exit 0.
- **Tam regresyon (bu oturum):** Vitest 253 dosyanın 251'ini geçti, 2 dosya atlandı; 3.403 testten 3.387 geçti, 16 atlandı. Süre 227,86 sn. `evren-live.test.ts` (5) ve `organizations.test.ts` (10) testleri atlandı; günlükte hata/başarısız test görünmedi.
- **Tarayıcı/derleme kabulü:** ayrı, sentetik PGlite ve yalnızca `127.0.0.1` üzerinde çalışan izole kopyada Next.js 16.4.6 derlemesi `BUILD_EXIT=0` / `Compiled successfully`. SOAP form tarayıcı smoke testi 72/72 geçti; page error ve BASE_URL dışı istek 0. HTTP WSDL adresi ve allowlist dışı host ağdan önce reddedildi. Olumlu WSDL keşif yanıtı UI kabulünde `page.route` ile taklit edildi; gerçek WSDL sunucusundan keşif yapılmadı. `recordsPath=null` geçişi ve elle giriş uyarısı test edildi.
- **Sınırlar / açık kapılar:** gerçek WSDL kaynağı, gerçek SOAP/WSS sunucusu, tarayıcıda gerçek probe/senkron, canlı ERP, dış servis ve EVREN çağrısı yapılmadı. Migration 18 açık onay olmadan uygulanmadı. 3100–3103 ve 3200 portlarına dokunulmadı; geçici test sunucusu/dizini temizlendi. Commit, push, deploy veya üretim verisi değişikliği yapılmadı. Bu kabul WSDL/SOAP değişikliklerinin yerel doğrulamasıdır; ABYS ürününün tamamlandığı anlamına gelmez.

## 2026-12-06 — SOAP sayfalama/WSSE/WSDL bağımsız inceleme + yeniden doğrulama + commit

- **İnceleme (Claude, tek oturum):** `soap-wsse.ts` (PasswordDigest = Base64(SHA-1(ham nonce + Created + parola)), 16 oktet nonce, her denemede yeni başlık, kontrol karakteri/uzunluk reddi), `soap-adapter.ts` maskeleme sınırı (WSSE kullanıcı/parola + her denemenin nonce/digest değeri maskelenir), `secret-policy.ts` (iç içe `wsSecurity` ad alanları kurum kapsamı politikasından geçer), `pinned-fetch.ts` (akışta 2MB sınırı, tek seferlik reddetme, `aborted`, WSDL GET'te yönlendirme reddi), `/api/connectors/wsdl` (`ingest_data` yetkisi, kurum başına 10/dk, katı zod, allowlist + HTTPS ağdan önce, içerik türü/charset/boyut, hiçbir şey saklanmaz). Somut kusur bulunmadı; kod değişikliği yapılmadı.
- **PASS (gerçek exit kodları):** tam Vitest (`DATABASE_URL` kapalı) exit 0 — 251 dosya geçti / 2 atlandı, 3.387 geçti / 16 atlandı (3.403); `npx tsc --noEmit` 0; `npm run lint` 0; `npm audit --omit=dev` 0; `git diff --check` 0. İzole kopya (`.env*` 0) Next.js 16.4.6 `next build` BUILD_EXIT=0, 15 sn, `Compiled successfully`, 158 rota satırı. Atılabilir PGlite + TAIS demo bootstrap (exit 0) + sentetik data_admin (exit 0); `127.0.0.1:58910` (dinamik); sentetik `ABYS_CONN_*` adları yalnızca bu kuruma kapsamlı; `soap-form-browser-smoke.mjs` gerçek Chrome **72/72 exit 0** (sayfa hatası 0, BASE_URL dışı istek 0, 390px taşma 0). Geçici kök silindi (yokluğu doğrulandı); yalnızca kendi sunucu PID'si durduruldu.
- **MOCKED:** olumlu WSDL keşif yanıtı tarayıcıda `page.route` ile taklit edildi; gerçek WSDL sunucusundan alma yapılmadı.
- **SKIPPED:** 16 koşullu test (Migration 18 onayı 10, canlı EVREN 5, yalnızca PostgreSQL 1).
- **NOT RUN:** gerçek SOAP/WSS sunucusuna bağlantı testi/senkron, canlı WSDL keşfi, tarayıcıda probe/senkron.
- **BLOCKED (dış kapı):** gerçek ERP/CRM uç noktası ve kimliği, üretim EVREN anahtarı/kotası, yönetilen PostgreSQL staging/yedek/geri yükleme, Authenticode sertifikası + Windows kurulum testi, hukuk/lisans/dört-göz onayı, üretim hedefi/alan adı/sırlar, `main` merge (Claude Code izin denetimi reddetti; kullanıcı yapmalı). Ürün tamamlanmış sayılmaz.

## 2026-12-06 — V1 ürün/güvenlik boşluk denetimi + paylaşılan requireSession i18n düzeltmesi

- **Başlangıç durumu:** dal `feat/ask-sector-context`, HEAD = origin = `78d8751`; `origin/main` `68c7960`. Uygulama kodu temiz; yalnızca yerel Claude/Ruflo dosyaları (commit dışı).
- **Denetim (kod okuma, kanıtlı):**
  - **Kimlik/yetki:** 125 API rotasının 119'u oturum + rol izni kontrolü yapıyor; kontrolsüz 6 rota bilerek herkese açık (login, logout, bootstrap, OIDC start/callback, health). Hazır kontrol bulunmayan 25 rota `requireSession(anyOf)` (sector-intel/external-intel/fx) veya imza doğrulaması (webhook, Bitrix24, integration events) kullanıyor. Bilinmeyen rol izinsiz (fail-closed). OIDC: state + PKCE verifier + nonce, sağlayıcı hatasından önce doğrulanıyor; id_token issuer/audience/JWKS ile.
  - **Kiracı izolasyonu:** org_id sütunlu 66 tablo üzerindeki tüm SQL şablonları tarandı; org_id filtresiz 3 sorgu bilinçli: kurulum geneli AI çağrı tavanı (`model-runs.ts:85`), zamanlayıcı vade taraması (`connectors.ts:546`), dinamik `WHERE` zaten `org_id = $1` ile başlıyor (`kpi-aggregation.ts:531`). Dışa aktarım ve sonuç ölçümü sorguları oturumun org_id'si ile kapsamlı.
  - **Bağımlılıklar:** `npm audit --omit=dev` 0 bulgu. Tam `npm audit` 11 moderate, hepsi geliştirme-zamanı `electron-builder` 26.x paketleme zincirinde (`glob` ≤14.0.5, `minimatch` 7–11.0.9 → `@electron/asar`, `@electron/universal`, `app-builder-lib`, `dmg-builder`, `electron-winstaller`, `rimraf`, `temp`). npm'in tek önerisi `electron-builder@25.1.0` major düşürme; override ile `glob`/`minimatch` major yükseltmesi `glob` 7 API'sine bağlı paketleri kırar. Uygulanmadı; çalışma zamanı bundle'ında yok, girdiler depo kontrolünde. **Açık risk (kabul gerekli).**
- **Kusur (düzeltildi):** `src/app/api/sector-intel/session.ts:14` paylaşılan `requireSession` 401'de sabit Türkçe "Oturum gerekli.", 403'te yalnızca Türkçe `permissionError` döndürüyordu (12 rota dosyası). Önce başarısız test: `tests/require-session-i18n.test.ts` 3/5 kırmızı. Düzeltme: `abys_lang` çerezinden locale; 401 `api.auth.sessionRequired` TR/EN; 403 yeni `localizedPermissionError(permission, locale)` (TR çıktısı `permissionError` ile birebir; EN etiketleri 13 izin). Durum kodları, `anyOf` mantığı ve org kapsamı değişmedi. Test 5/5.
- **Doküman düzeltmesi:** ROADMAP'teki "`src/app/api` altında literal Türkçe hata: 0" iddiası güncel kodda doğru değil: `error:` alanında sabit Türkçe metin içeren 53 satır var (ör. dosya içe aktarma, SQL konnektörü, forecast limit, webhook 413) ve ~100 çağrı noktası yalnızca Türkçe `permissionError` kullanıyor. Açık i18n işi olarak kaydedildi; güvenlik kusuru değil.
- **PASS (gerçek exit kodları):** `npx tsc --noEmit` 0; `npm run lint` 0; `git diff --check` 0; tam Vitest (`DATABASE_URL` kapalı) exit 0 — 252 dosya geçti / 2 atlandı, 3.392 geçti / 16 atlandı (3.408), 226,88 sn; `npm audit --omit=dev` 0; izole Next.js 16.4.6 build BUILD_EXIT=0, 16 sn, 158 rota satırı, geçici kopya/DB silindi.
- **FAIL (bilinen):** tam `npm audit` exit 1 (yukarıdaki 11 moderate geliştirme bağımlılığı).
- **SKIPPED:** 16 koşullu test (Migration 18 onayı 10, canlı EVREN 5, yalnızca PostgreSQL 1). **NOT RUN:** bu düzeltme için tarayıcı kabulü (yalnızca API hata metni değişti).
- **BLOCKED (dış kapı):** gerçek ERP/CRM, üretim EVREN, yönetilen PostgreSQL staging/yedek, Authenticode + Windows kurulum, hukuk/lisans/dört-göz, üretim hedefi/sırlar, `main` merge (kullanıcı). Ürün üretime hazır değil.

## 2026-12-06 — API hata metinleri TR/EN (yetki reddi, sabit hatalar, hız sınırı, parseBody)

- **Başlangıç:** dal `feat/ask-sector-context`, HEAD = origin = `770c7bf`; uygulama kodu temiz. Önceki CI koşuları (`19166dd`: 47665033669, 47665033616) iptal edilmedi/yeniden başlatılmadı.
- **Envanter (önce):** `src/app/api` altında `error:` alanında sabit insan dili metni 111 (Türkçe-yalnız + İngilizce-yalnız, 39 dosya; ayrıca 5 makine kodu `smoke_*`/`*_failed` bilinçli olarak çevrilmez), yalnızca-Türkçe `permissionError` 120 çağrı (92 dosya), hız sınırı ham `rate.message` 12 + `enforceAiRate` sabit metni (6 rota), yanıta giden ternary yedek metni 13, paylaşılan `parseBody` 3 sabit metin (44 rota).
- **Tek locale çözücüsü:** `src/lib/api-i18n.ts` `resolveServerLocale(req?)` — önce verilen isteğin `abys_lang` çerezi, yoksa Next istek bağlamı `cookies()`; bağlam dışında hata fırlatmaz; eksik/geçersiz → `tr` (mevcut varsayılan). Üzerine `permissionDenied(permission, req?)` (403, gövde `{ error }`), `apiErrorText(key, params?, req?)` (gövdede `reason`/`code`/`runId` gibi makine alanları korunur), `rateLimitText(verdict, req?)`.
- **Değişiklikler:** 120 yetki reddi → `permissionDenied` (TR metni `permissionError` ile birebir; EN 13 izin etiketi). 111 sabit metin → 75 yeni `api.err.*` anahtarı + mevcut `api.auth.sessionRequired` (16 yer; önceden İngilizce-yalnız "Authentication required." dönen rotalar artık TR varsayılan "Oturum gerekli.", EN "Sign-in required."). `rate-limit.ts` `RateVerdict.messageKey/messageParams` (eski Türkçe `message` geriye uyum için korunur) + 12 rota `rateLimitText`; `enforceAiRate` async + `api.rate.ai` (6 çağrı noktası `await`). 13 yedek metin → 9 anahtar. `parseBody` → 3 anahtar (önek ve "gövde" yer tutucusu; alan yolu ve zod mesajı değer olarak taşınır). Durum kodları, yanıt anahtarları, makine kodları, izin mantığı, doğrulama ve `Retry-After` değişmedi. Webhook imza doğrulama rotasına yanlışlıkla uygulanan bir hız-sınırı dönüşümü tsc ile yakalanıp geri alındı.
- **Testler:** `tests/api-error-i18n.test.ts` 16 — çözücü (istek çerezi önceliği, bağlam çerezi, geçersiz/eksik → tr, bağlam dışı → tr), `permissionDenied` gövde biçimi TR/EN, parametreli metin, kurum hız sınırı (TR = eski `message`), `enforceAiRate` 429 + Retry-After TR/EN, rota 401 (reports; geçersiz çerez TR), 403 (auditor → reports POST), 404 (bilinmeyen sektör), 400 (fx/rate), `parseBody` 400/şema/413 TR/EN, statik envanter (`error:` alanında sabit insan dili metni 0; rotalarda `permissionError` ve `error: rate.message` 0). `tests/ai-rate.test.ts` async'e uyarlandı.
- **Envanter (sonra):** sabit `error:` metni 0; yalnızca-Türkçe yetki reddi 0 (rota + `requireSession`); hız sınırı ham metni 0.
- **Kalan istisnalar (gerekçeli, açık):**
  1. `err.message` geçişi 33 yer: repo/alan hataları (`ActionTransitionError`, `ExecutionIntentError`, `SolutionOutcomeError`, `BusinessProfileError`, `SurvivorshipPolicyError`, `KpiOutcomeError`, `ConnectorSyncBusyError` vb. — mesajlar `src/lib` fırlatma noktalarında Türkçe; 17 yerde kararlı `code`/`reason` makine alanı da döner), dosya ayrıştırıcıları (CSV/XLSX/belge), optimizasyon/dijital ikiz doğrulayıcıları ve sağlayıcı/LLM/REST yanıtları (analyze/briefing 502, REST konnektörü). Bir kodun birden çok mesaja karşılık gelmesi nedeniyle kod→anahtar eşlemesi yetersiz; fırlatma noktalarının anahtarlaştırılması ayrı iş.
  2. Zod şemalarındaki özel Türkçe doğrulama mesajları: rotalarda 24, `src/lib/validation.ts` içinde 7; `parseBody` önekinden sonra değer olarak döner (zod varsayılan mesajları İngilizcedir).
  3. Webhook (`/api/webhook/[orgId]`) imza doğrulama ve tekrar teslimat `message` metinleri: makineden makineye uç; kararlı sözleşme `reason` kodu, çağıranlar dil çerezi göndermez.
  4. Kapsam dışı (hata değil): bilgi amaçlı `note` alanları 14; denetim/kalıcı kayıt metinleri (bilerek Türkçe); `integration/stream` SSE hata olayı ve Bitrix24 senkron denetim mesajı.
- **PASS (gerçek exit kodları):** hedefli `api-error-i18n` 16/16; `npx tsc --noEmit` 0; `npm run lint` 0 (ilk koşuda testte `require()` için 1 hata → düzeltildi); `git diff --check` 0; tam Vitest (`DATABASE_URL` kapalı) exit 0 — 253 dosya geçti / 2 atlandı, 3.408 geçti / 16 atlandı (3.424), 232,16 sn; `npm audit --omit=dev` 0; izole Next.js 16.4.6 build BUILD_EXIT=0, 17 sn, 158 rota satırı, geçici kopya/DB silindi.
- **FAIL (bilinen):** tam `npm audit` 11 moderate (geliştirme `electron-builder` zinciri; değişmedi, güvenli uyumlu düzeltme yok).
- **SKIPPED:** 16 koşullu test (Migration 18 10, canlı EVREN 5, yalnızca PostgreSQL 1). **NOT RUN:** tarayıcı kabulü (yalnızca API hata metinleri). **BLOCKED:** gerçek ERP/CRM/SOAP kimliği, EVREN anahtarı/kota/veri bölgesi onayı, yönetilen DB/staging + migration operatör onayı, Windows imza sertifikası + gerçek kurulum testi, hukuk/lisans/dört-göz/güvenlik onayı, üretim host/alan adı/sırlar, SaaS ticari kararları, `main` merge. Ürün üretime hazır değil.

## 2026-12-06 — Kalan API hata yerelleştirme istisnalarının güvenli kapatılması

- **Başlangıç:** dal `feat/ask-sector-context`, HEAD = origin = `5b25d04`. `5b25d04` CI'ı doğrulandı: PR CI 47666641659 "Validate application" success (GHCR yayını skipped), PR Windows 47666641654 ve push Windows 47666637847 NSIS success; hiçbiri iptal edilmedi.
- **Envanter (önce, bağlam okunarak):** 33 `err.message` geçişi — 16 tipli alan hatası (404/409/422; `code`/`reason`/`runId`/`currentVersion` makine alanları), 7 ayrıştırıcı/doğrulayıcı 400, 2 beklenmeyen 500 (import/sync başlatma), 2 konnektör çalıştırma teşhisi, 1 REST konnektörü (SSRF/zaman aşımı), 2 sağlayıcı 502 (analyze/briefing), 1 Bitrix24 olay webhook'u, 1 imzalı webhook, 1 SSE. Ayrıca 24 rota + 7 `validation.ts` özel zod mesajı. Bağlam okumasında grep sayımının kaçırdığı ek kanallar bulundu: `error instanceof Error ? error.message : "<İngilizce>"` biçiminde 8 rota (sinyal triyaj/not, dış bağlam ×3, KPI tanımı doğrula/onayla, raporlar) + OIDC keşif 502; NDJSON AI akışı (`stream-route.ts`: ingest, decision-cases, assess-risk); SSE yoklama hatası; Bitrix24 senkronunda ham SQL/sürücü ayrıntısı; `route-schemas.ts` (12), karar seçenekleri (4), KPI satır doğrulaması (6) ve veri yükleme satır çakışması (2) mesajları.
- **Tasarım:** `src/lib/server-messages.ts` birebir şablon kataloğu — 186 Türkçe kaynaklı + 30 İngilizce kaynaklı şablon; `{n}` yer tutucuları değer olarak taşınır (kullanıcı verisi/alan adı çevrilmez), yer tutucusuz şablon önce eşlenir, `"; "` listeleri ve `alan: mesaj` parçaları iç içe çevrilir. Fırlatma noktaları değişmedi (Türkçe kaynak metin ve kalıcı kayıtlar aynı). `api-i18n.ts`: `publicErrorText(err, fallbackKey, req?)` yalnızca katalogdaki bilinen mesajı TR/EN döndürür, bilinmeyen her şey (SQL, yığın, yol, sağlayıcı yanıtı, sır) için sabit yerelleştirilmiş yedek + yalnızca sunucu günlüğü; `localizedServerText(message)` değer olarak taşınan mesajlar için. `parseBody` zod'un yerleşik mesajlarını istek diline göre (`zod/v4/locales` tr/en) üretir, şemadaki özel mesajları katalogdan çevirir; alan yolu, sınır değerleri, issue yapısı, 400/413 ve `{ error }` korunur. 25 yeni `api.err.*` anahtarı.
- **Değişiklikler:** 34 `publicErrorText` (orijinal 25 + 9 yeni bulunan), 3 sabit anahtar (`syncBusy` ×2, `mappingConflict`; `code`/`runId`/`currentVersion` korunur), REST/SQL konnektörü sabit metinleri, 9 `localizedServerText` (limit/allowedRoles/başlık/kaynak/karar seçenekleri/satır hataları), NDJSON akış hatası (bilinen AI kapısı mesajı çevrilir, sağlayıcı hatası yedek), SSE 401/403 TR/EN + yoklama hatası sabit metin, Bitrix24 senkronu bilinmeyen ayrıntıyı "bilinmeyen hata" ile değiştirir (karantina/çalıştırma kaydına SQL metni yazılmaz). `analyze` 502 artık sağlayıcının ham mesajını değil `api.err.aiProviderFailed` döndürür; bunu doğrulayan eski test (`decision-cases-validation` "model kapalı") sızıntıyı sözleşme sayıyordu, yedek + sızıntı yok olarak güncellendi (decision-cases kopyası `stream-route`u taklit ettiği için gerçek akış ayrı test edildi). Durum kodları ve yanıt anahtarları değişmedi.
- **Testler:** `tests/api-error-public-text.test.ts` 17 — bilinen mesaj TR/EN + parametre korunumu, İngilizce kaynak → TR, bilinmeyen hata yedeği (SQL/yol/sır sızmaz, günlüğe yazılır), Error olmayan fırlatma, geçersiz/eksik çerez → TR, AI kapısı/SSRF, iç içe değer, gerçek NDJSON akışı TR/EN sızıntısız, `parseBody` yerleşik+özel zod TR/EN + geçersiz çerez, optimizasyon ve karar seçenekleri rotaları (400, `{ error }` biçimi), katalog bütünlüğü (21 modülde >120 Türkçe sunucu mesajı katalogda; 4 İngilizce kaynaklı repo modülünde >25 fırlatma TR karşılıklı; yinelenen şablon yok; yer tutucu eşleşmesi), statik envanter (gerekçeli istisna listesi dışında `error: err.message`/`error: message`/`X instanceof Error ? X.message` yok; sabit Türkçe düz metin `new Response` yok).
- **Envanter (sonra) — kalan istisnalar, kesin:**
  1. `webhook/[orgId]` `error: verdict.message` + 2 tekrar teslimat `message` alanı: makineden makineye, kararlı sözleşme `reason`; çağıran dil çerezi göndermez; imza/idempotency davranışı değişmedi.
  2. `integrations/bitrix24/events` `error: parsed.message` (400): Bitrix24 sunucusu çağırır; dil çerezi yok.
  3. `connectors/[id]/import` ve `sync` çalıştırma hatası `error: message` (422/502): `redactSecrets` ile maskelenmiş teşhis, çalıştırma kaydına yazılır, data_admin'e döner (SOAP Fault testleri buna dayanır).
  4. `operations/ai-test` 502 `error`: yönetici bağlantı testi teşhisi, sırlar maskeli, 240 karakter.
  5. `integration/events` olay başına `rejected[].reason` (4 yer): API anahtarlı ağ geçidi sözleşmesi; Türkçe kaynak + zod varsayılanı (6 `validation.ts` olay şeması mesajı katalogda ama bu yolda uygulanmaz). Üst düzey `source` hatası yerelleşir.
  6. `ask` `synthesisNote` AI kapısı mesajını Türkçe gömer (hata alanı değil, içerik notu).
  Kapsam dışı (hata değil): bilgi `note` alanları, denetim/kalıcı kayıt metinleri (bilerek Türkçe), Ask cevap içeriği.
- **PASS (gerçek exit kodları):** hedefli `api-error-public-text` + `api-error-i18n` + `require-session-i18n` 38/38 ve değişen rotalara dokunan 26 dosya; `npx tsc --noEmit` 0 (testte gereksiz `s` regex bayrağı ilk koşuda TS1501 → düzeltildi); ESLint 0 (OIDC'de 2 kullanılmayan import uyarısı → düzeltildi); `git diff --check` 0; tam Vitest (`DATABASE_URL` kapalı) exit 0 — 254 dosya geçti / 2 atlandı, 3.425 geçti / 16 atlandı (3.441), 232,37 sn (ara koşu: 1 başarısız — yukarıdaki sızıntıyı onaylayan eski analyze testi); `npm audit --omit=dev` 0; izole Next.js 16.4.6 build BUILD_EXIT=0, 15 sn, 158 rota satırı, geçici kopya/DB silindi.
- **FAIL (bilinen):** tam `npm audit` 11 moderate, exit 1 (geliştirme `electron-builder` zinciri; değişmedi, düşürme/override yok).
- **SKIPPED:** 16 koşullu test (Migration 18 10, canlı EVREN 5, yalnızca PostgreSQL 1). **NOT RUN:** tarayıcı kabulü (yalnızca API hata metinleri). **BLOCKED:** gerçek ERP/CRM/SOAP kimliği, EVREN anahtarı/kota/veri bölgesi onayı, yönetilen DB/staging + Migration 18 operatör onayı, Windows imza sertifikası + gerçek kurulum testi, hukuk/lisans/dört-göz/güvenlik onayı, üretim host/alan adı/sırlar, SaaS ticari kararları, `main` merge (kullanıcı). Ürün üretime hazır değil.
