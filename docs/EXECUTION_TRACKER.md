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
| Sektör paketleri | PARTIAL (kapsam bilinçli) | Paket: finance/manufacturing/retail (+technology); diğer 7 ürün sektörü taslak profil yolunda |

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
