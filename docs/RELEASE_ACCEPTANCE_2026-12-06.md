# ABYS V1 — 2026-12-06 Kabul ve Release Durumu

## Kapsam ve kaynak kimliği

- Kontrol edilen depo: `/Users/sametozcan/ABYS-V3`
- Dal: `feat/ask-sector-context`
- Ürün kaynak commit'i: `8cc8fb64eafdb5aa3a32ce8ff267578e31d9220c`; release dokümanı commit'i: `73d8027c6f6a8d27202e1b774526da662b1addc6` (`feat/ask-sector-context`, PR #1 açık).
- GitHub PR CI, PR merge commit'i `749a0810f0fcadaac356921bfce8546ad6fd60d7` üzerinde 2026-12-05'te başarıyla tamamlandı. Windows push ve PR installer workflow'ları da başarıyla tamamlandı. `main`e merge ve üretime deploy yapılmadı.
- Bu kayıt, yerel/izole doğrulamaları belgeler; üretim release onayı değildir.

## 2026-12-06 doğrulama sonuçları

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Vitest tam süit | 3.180 geçti, 16 atlandı, 0 başarısız | 244 test dosyası geçti, 2 atlandı; 246 test dosyası / 3.196 test; 279,72 sn; root metadata/error-boundary i18n ve webhook AES-256-GCM storage/config testleri dahil |
| TypeScript | Başarılı | `npx tsc --noEmit`, exit 0 |
| ESLint | Başarılı | `npm run lint`, tüm repo, exit 0 |
| Production dependency audit | 0 bulgu | `npm audit --omit=dev`, exit 0 |
| Diff kontrolü | Temiz | `git diff --check`, exit 0 |
| Next production build | Başarılı | Next.js 16.4.6 Turbopack; son kaynak kopyası; TypeScript dahil; 134/134 rota üretildi; build ID `9nGkkstJxpBKPEWzu1jqF` |
| Dashboard Chrome smoke | 77/77 geçti | Gerçek Chrome, geçici PGlite DB, sentetik CEO; 22 dashboard rotası, TR/EN, rol ayrımı, aksiyon filtresi, 6 mobil ekran, menü |
| Dış bağlam Chrome smoke | 19/19 geçti | Sentetik data_admin içe alımı, 403 inceleme sınırı, CEO kabul ve karar vakasına bağlama, lisans/atıf soyu |
| SOAP form Chrome smoke | 39/39 geçti | Form doğrulaması, TR/EN, gizli sırın gösterilmemesi, yazma reddi, mobil görünüm; gerçek SOAP vendor çağrısı yapılmadı |

### Atlanan testlerin nedeni

- Migration 18 organizasyon hiyerarşisi testleri açık insan onayı gerektiriyor. Onay bayrağı açılmadı ve migration uygulanmadı.
- 5 EVREN canlı testi gerçek sağlayıcı çağrısı ve kota kullanımı gerektiriyor. Canlı çağrı/kredi harcaması yapılmadı.
- 1 PostgreSQL-özel sağlık testi, PGlite tabanlı standart süitte koşulmadı; PGlite karşılığı geçti. Yönetilen PostgreSQL staging kabulü ayrıca gereklidir.

## Çalışan yerel uygulamanın durumu

- `http://127.0.0.1:3100/api/health`: HTTP 200, DB up, schemaReady true.
- Ancak health yanıtı çalışan build commit'ini `e636bce` olarak bildirdi; güncel test edilen kaynak HEAD'i `aa5d50e165b8cd43e74ed85b1ab989fa8b7ad6a5`.
- Dolayısıyla 3100 güncel kaynak ağacını çalıştırmıyor. Kullanıcı verisini korumak için 3100/3101/3102/3103/3200 servisleri yeniden başlatılmadı veya değiştirilmedi.
- İzole production build ve Chrome testleri geçici `/private/tmp` kopyaları ile geçici PGlite veritabanlarında yapıldı. Gerçek ERP/CRM uç noktalarına veya canlı dış kaynak URL'lerine bağlanılmadı.

## Üretim release için açık kapılar

Bunlar yalnızca yerel kod değişikliği ve test çalıştırmasıyla kapatılamaz:

1. **PR/üretim release:** kod değişiklikleri kontrollü commit/push ile `feat/ask-sector-context` dalına gönderildi; PR #1 açık, CI ve Windows artifact kontrolleri başarılı. Merge ve kontrollü production deploy için insan release kararı bekleniyor; Claude/Ruflo/MCP yerel çalışma artifaktları commit'e alınmadı.
2. **Üretim veritabanı:** yönetilen PostgreSQL staging erişimi; TLS, migration, rollback, backup/restore kabulü. Migration 18 için açık insan kararı.
3. **Gerçek entegrasyon:** müşteri ERP/CRM vendor endpoint ve least-privilege kimlik bilgileriyle okuma/mapping/senkron/tenant izolasyonu kabulü.
4. **EVREN:** üretim API anahtarı, güncel maliyet/kota, veri bölgesi ve müşteri verisi aktarım politikasının onayı; canlı sağlayıcı smoke'u.
5. **Dış istihbarat:** her kaynağın lisans, saklama, atıf ve ticari kullanım şartlarının hukuk/iş sahibi tarafından onayı; canlı adaptör biçim doğrulaması.
6. **Güvenlik ve operasyon:** SSO/tenant, penetrasyon testi, secrets manager, domain/TLS, monitoring/alerting, yedekleme ve incident/restore runbook'u, kapasite testi.
7. **İşlem onayı:** dört-göz (hazırlayan ≠ onaylayan) kuralı ve gerçek dış sisteme yazma senaryoları için insan kararı ve vendor kabulü.
8. **Windows masaüstü:** Push ve PR Windows runner'ları başarılı; Next.js/TypeScript build'i ve 134/134 rota üretimi geçti, NSIS `.exe` oluşturuldu, SHA-256 doğrulandı ve Actions artifact yüklendi. PR artifact `15960086062`, dosya SHA-256 `df272251905cbc7b04365dddaf5e185bf3e42d061947cf9bf2b5c4b13e65dfc8`, 260,914,361 byte. EXE imzasızdır; gerçek Windows kullanıcı oturumunda kurulum/SmartScreen kabul testi ve Authenticode code-signing sertifikası açık. Üretim dependency audit'i 0 bulgu; tam geliştirme ağacında Electron Builder/app-builder-lib zincirinden 11 Moderate bulgu var. npm düzeltmesi `electron-builder@25.1.0`'a major downgrade önerdiğinden 26.x paketleme zinciri körlemesine düşürülmedi.
9. **Ticari SaaS:** tenant provisioning, plan/entitlement, lisans, faturalama, kullanım kotası ve destek yaşam döngüsü ürün kararıyla tamamlanmalı.

## Kapanış ölçütü

ABYS V1 ancak güncel kaynak release edilmiş, gerçek hedef ortamda deploy edilmiş, dağıtılan commit parmak izi doğrulanmış, staging/production veritabanı ve rollback kabul edilmiş, en az bir gerçek vendor bağlantısı doğrulanmış, EVREN ve veri lisansları onaylanmış, güvenlik/operasyon ve ticari release sign-off tamamlanmış olduğunda üretime hazır olarak işaretlenebilir.

**2026-12-06 sonucu:** Yerel yazılım kalite kapıları ve seçili Chrome kabul senaryoları başarılıdır. Ürün henüz üretime alınmış değildir; yukarıdaki dış bağımlılıklar ve release kararları açıktır.

## Ek kabul sonuçları

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Rol × tenant Chrome kabulü | 188/188 geçti | Güncel production build; iki ayrı sentetik PGlite kurumu × dokuz rol, ayrı kimliği doğrulanmış oturumlar; CRUD izin matrisi, tenant marker izolasyonu, password hash redaksiyonu, TR→EN→TR login locale, 10 dashboard sayfası; 0 dış ağ isteği ve 0 beklenmeyen HTTP/JS hatası |
| Bağlı veri → karar → sonuç Chrome kabulü | 12/12 geçti | Yeni sentetik tenant; data_admin üç dosya/ERP konnektörüyle müşteri-fatura-tahsilat verisi içe aktardı; CEO dosya yüklemeden alacak riski analiz etti; karar ve aksiyon oluşturdu; yeni tahsilat senkronunda otomatik sonuç ölçümü 1/1; Komuta Merkezi başlangıç/sonuç oranını ve ölçülmüş sonucu gösterdi |
| İlk kullanım / Sektörel İstihbarat Chrome kabulü | 14/14 geçti | Sektör odağı olmayan sentetik CEO; ilk kullanım kartı ve sihirbaz, kaynaklı 30 saniye özeti, en fazla 5 sorun, etiketli örnek veri, sentetik CSV ile deterministik NRW hesabı, karar ve vadeli aksiyon, dashboard güncellemesi, 390 px mobil taşma yok |
| Genel API smoke | 86/86 geçti | Oturum/login, denetim zinciri, veri kalitesi, anonim/yetkili RBAC, CSV dışa aktarımları, 20 kolonlu forecast provenance başlığı, sayfa/API sağlık kontrolleri; eski 16 kolonlu smoke beklentisi gerçek 20 kolonlu API sözleşmesine güncellendi ve tekrar 86/86 geçti |
| SOAP form Chrome kabulü | 39/39 geçti | TR/EN form doğrulaması, sır değerinin arayüzde/gövde içinde görünmemesi, yazma işlemlerinin reddi, mobil görünüm; gerçek SOAP vendor çağrısı yapılmadı |
| Kök metadata TR/EN | 6/6 hedefli test + runtime PASS | `abys_lang=en` ile `<html lang="en">` ve İngilizce meta description; `tr` ile Türkçe HTML/meta; her ikisinde `noindex,nofollow` korundu |
| Sektör paketi kapsamı | 12 paket / 10 uzmanlaşmış sektör | Dört temel + beş sektör + üç genişletilmiş paket; ürün kataloğundaki 10 uzmanlaşmış sektörün hepsinin eşleşmesi mevcut testlerle doğrulandı. `other` sessizce bir pakete atanmıyor; manuel sınıflandırma/inceleme istiyor. Ham alanlar, aynı kayıt/toplulaştırma sözleşmesini karşılamadan hesaplanabilir KPI sayılmıyor. `tests/industry-discovery.test.ts` ve `tests/sector-packs.test.ts` tam süitte geçti |

| Migration 18 hierarchy (disposable PGlite) | 10/10 geçti | `ABYS_MIGRATION_18_APPROVED=true` yalnızca `tests/organizations.test.ts` sürecine verildi; test kendi random temp DB'sini oluşturdu; canlı DB/migration 18 değişmedi |
| PostgreSQL health backend (ephemeral PG 17.12) | 5/5 geçti, 1 PGlite-only test atlandı | Yeni `/private/tmp` local Postgres cluster; `ABYS_ALLOW_TEST_POSTGRES=1` ve loopback URI yalnızca test sürecine; smoke token 409, DB health, schema/migration state; cluster test sonunda silindi |

Böylece tam Vitest koşusundaki 16 koşullu atlamadan 11'i ayrı ve uygun izole ortamda çalıştırıldı (10 Migration 18 + 1 Postgres-specific); tek kalan atlanan grup 5 gerçek EVREN sağlayıcı testidir. Canlı EVREN kimliği/kota olmadan bu testler çalıştırılmadı.

## Windows masaüstü ve webhook sır güvenliği

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Windows SQL Server build isolation / NSIS artifact | Push ve PR workflow'ları başarılı; Next.js/TypeScript build, 134/134 rota, NSIS EXE, SHA-256 ve Actions artifact upload geçti | PR run [47584260738](https://github.com/sametfrei/ABYS-V3/actions/runs/47584260738), artifact `15960086062` (14 gün saklama; bitiş 2026-12-19). Dosya `ABYS-Desktop-Setup-1.0.0-x64.exe`, 260,914,361 byte; EXE SHA-256 `df272251905cbc7b04365dddaf5e185bf3e42d061947cf9bf2b5c4b13e65dfc8`. Artifact ZIP SHA-256 `28fa60cdeed4c64bf077ee8ea79f9a6c78552d2153a3fe7682b694a511c62be2`. Push run [47584187896](https://github.com/sametfrei/ABYS-V3/actions/runs/47584187896) ve branch artifact `15959674297` de başarılı. Kurulum EXE imzasız; gerçek Windows kurulum/SmartScreen testi ve code-signing sertifikası ayrıca açık |
| Webhook secret storage | 28/28 PGlite + 28/28 PostgreSQL 17.12 | AES-256-GCM envelope, Migration 8 legacy plaintext lazy-upgrade, yanlış/eksik master key fail-closed, key rotasyonu, v1/v2, replay/idempotency, secret view/rotation audit; her iki test koşusunda da ephemeral DB kullanıldı ve silindi |
| GitHub PR CI | Başarılı | [Run 47584260733](https://github.com/sametfrei/ABYS-V3/actions/runs/47584260733), merge commit `749a0810f0fcadaac356921bfce8546ad6fd60d7`; Vitest 3.180 passed / 16 skipped / 0 failed (244 files passed, 2 skipped, 508.91 s); `tests/market-pulse-auth.test.ts` worker timeout warning sonrası ayrı retry 10/10 passed; Migration 18 isolated 10/10; `npm audit --omit=dev` 0 vulnerabilities; Next standalone production build 134/134 routes |

| Sonraki kabul kapıları | Açık | Yönetilen PostgreSQL/staging ve backup/restore/rollback kabulü; gerçek veride Migration 18 için operatör kararı; EVREN canlı R2 (8192 token için ayrı bütçe/onay), gerçek ERP/vendor kimlik bilgileri ve least-privilege bağlantı kabulü; dış istihbarat lisans/atıf onayı; Windows gerçek kurulum smoke ve code-signing sertifikası; SSO/domain/TLS/monitoring/pentest; dört-göz onay politikasının insan kararı ve implementation; SaaS provisioning/entitlement/billing kararı |

## SOAP sayfalama / WS-Security / WSDL keşfi (2026-12-06, akşam)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Tam Vitest | PASS — 3.387 geçti, 16 atlandı | 251 dosya geçti / 2 atlandı; `tsc`, ESLint, `npm audit --omit=dev`, `git diff --check` exit 0 |
| İzole production build | PASS | Next.js 16.4.6, BUILD_EXIT=0, 158 rota satırı (`/api/connectors/wsdl` dahil); yerel build, deploy değil |
| SOAP form Chrome kabulü | PASS — 72/72 | Atılabilir PGlite, sentetik data_admin, dinamik loopback port; sayfalama, WSSE oluşturma, WSDL seçim/null `recordsPath` geçişi, TR/EN, 390px, sayfa hatası 0, dış istek 0. **Olumlu WSDL yanıtı `page.route` ile taklit edildi (MOCKED)** |
| Gerçek SOAP/WSS/WSDL sunucusu | NOT RUN / BLOCKED | Uç nokta ve kimlik sağlanmadı; canlı çağrı yapılmadı |

## V1 boşluk denetimi + requireSession i18n (2026-12-06, gece)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| API yetki taraması | PASS (kod okuma) | 125 rota: 119 oturum+izin, 6 bilinçli açık rota; imzalı webhook uçları; OIDC state/PKCE/nonce |
| Kiracı SQL taraması | PASS (kod okuma) | 66 org_id tablosu; filtresiz 3 sorgu bilinçli (kurulum tavanı, zamanlayıcı, org_id ile başlayan dinamik WHERE) |
| Tam Vitest | PASS — 3.392 geçti, 16 atlandı | 252 dosya geçti / 2 atlandı; `tsc`, ESLint, diff-check exit 0 |
| `npm audit --omit=dev` | PASS — 0 | Üretim bağımlılıkları |
| Tam `npm audit` | FAIL — 11 moderate (exit 1) | Yalnız geliştirme `electron-builder` 26.x zinciri (`glob`/`minimatch`); güvenli uyumlu düzeltme yok (npm önerisi major düşürme). Kabul kararı gerekli |
| İzole production build | PASS | BUILD_EXIT=0, 158 rota satırı; yerel build, deploy değil |
| API hata i18n | Kısmi | `requireSession` düzeltildi; 53 sabit Türkçe `error:` satırı ve yalnızca-Türkçe `permissionError` çağrıları açık |

## API hata metinleri TR/EN (2026-12-06, gece — ikinci artım)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Yetki reddi i18n | PASS | 120 çağrı → `permissionDenied`; rotalarda yalnızca-Türkçe `permissionError` 0 (statik test) |
| Sabit `error:` metinleri | PASS | 111 → `apiErrorText` (75 yeni anahtar + `api.auth.sessionRequired`); kalan 0 (statik test); 5 makine kodu bilinçli |
| Hız sınırı / `parseBody` | PASS | 12 rota + `enforceAiRate` (6), `parseBody` (44 rota) TR/EN; durum kodu ve `Retry-After` korunur |
| Hedefli test | PASS — 16/16 | `tests/api-error-i18n.test.ts`: 401/403/400/404/413/429, eksik/geçersiz çerez → TR, bağlam dışı → TR |
| Tam Vitest | PASS — 3.408 geçti, 16 atlandı | 253 dosya geçti / 2 atlandı; `tsc`, ESLint, diff-check exit 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Geliştirme `electron-builder` zinciri; değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 158 rota satırı; yerel build, deploy değil |
| Kalan API metni istisnaları | AÇIK | 33 `err.message` geçişi (`src/lib` fırlatma noktaları), zod özel mesajları (24 + 7), webhook makine mesajları |

## Kalan API hata istisnaları (2026-12-06, gece — üçüncü artım)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| `err.message` geçişleri | PASS | 33 orijinal + 9 sonradan bulunan + NDJSON/SSE/Bitrix senkron kanalları: bilinen mesaj katalogdan TR/EN (186 TR + 30 EN kaynaklı şablon), bilinmeyen → sabit yerelleştirilmiş yedek + yalnızca sunucu günlüğü |
| Zod özel mesajları | PASS (gerekçeli istisna hariç) | Rotalarda 24 + `route-schemas` 12 `parseBody`/`localizedServerText` ile TR/EN; yerleşik zod mesajları istek dilinde; `validation.ts` 7'nin 1'i (source) yerelleşir, 6 olay şeması mesajı API anahtarlı ağ geçidi sözleşmesinde kalır |
| Sızıntı testi | PASS | SQL/yığın/yol/sır/sağlayıcı yanıtı istemciye gitmez (birim + gerçek NDJSON akışı) |
| Statik envanter | PASS | İstisna listesi dışında ham `err.message`/`X instanceof Error ? X.message` yanıtı yok; sabit Türkçe `new Response` yok |
| Hedefli test | PASS — 38/38 | `api-error-public-text` 17, `api-error-i18n` 16, `require-session-i18n` 5 (yeni dosya + mevcut) |
| Tam Vitest | PASS — 3.425 geçti, 16 atlandı | 254 dosya geçti / 2 atlandı; `tsc`, ESLint, diff-check exit 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Geliştirme `electron-builder` zinciri; değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 158 rota satırı; yerel build, deploy değil |
| Kalan istisnalar | AÇIK (gerekçeli) | İmzalı webhook `verdict.message` + 2 tekrar mesajı, Bitrix24 olay webhook'u, konnektör çalıştırma teşhisi ×2 (maskeli), yönetici AI testi teşhisi (maskeli), integration events `reason` ×4, Ask `synthesisNote` |

## Güvenlik takibi: hata teşhisi sızıntıları (2026-12-06, gece — dördüncü artım)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| `8b214ce` CI | PASS | PR CI 47669154840 Validate success (GHCR skipped); Windows NSIS 47669154858 + 47669151088 success |
| Güvenli günlük | PASS | 9 günlük noktası `logSafeServerError`: yalnızca sınıf/kod/kapsam/yedek anahtar/korelasyon kimliği; ham mesaj/yığın/nesne yok (statik tarama `src/app/api` + `src/lib`) |
| Bitrix24 metinleri | PASS | Kaynakta katalog metni/doğrulanmış kod/"bilinmeyen hata"; status `lastError`, test ve sync yanıtları TR/EN; eski ham kayıt → sabit yedek; alan biçimleri korunur |
| Konnektör çalıştırma geçmişi | PASS | Yazım + okumada maskeleme (300 karakter, yığın yok); metin yalnız `ingest_data`, diğer rollerde `null`; `failureKind` korunur |
| Yönetici AI testi | PASS | Teşhis yalnız `manage_users` (maskeli, 240); diğer rollere sabit metin |
| Statik envanter | PASS | Yanıt özellikleri (`error`/`lastError`/`reason`/`detail`/`message`/`issue`) + 7 kanıtlı istisna (ölü istisna yok) |
| Hedefli test | PASS — 70/70 | `api-error-safe-diagnostics` 9, `api-error-public-text` 18, `api-error-i18n` 16, `require-session-i18n` 5, `decision-cases-validation` 22 |
| Tam Vitest | PASS — 3.435 geçti, 16 atlandı | 255 dosya geçti / 2 atlandı; `tsc` 0, ESLint 0 hata/0 uyarı, diff-check 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Geliştirme `electron-builder` zinciri; değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 158 rota satırı; yerel build, deploy değil |

## Ürün dilimi: kurum onay yönetişimi — dört göz (2026-12-06)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Politika kalıcılığı + denetim | PASS | Migration 61 `governance_policies`, varsayılan kapalı; değişiklik önce/sonra denetim kaydı; kiracı izolasyonu |
| Yürütme hazırlığı dört göz | PASS | Açıkken hazırlayan onaylayamaz (409 `four_eyes_required`, kayıt değişmez); başka yetkili onaylar; denetimde `preparedById`/`fourEyes` |
| KPI tanım onayı dört göz | PASS | Açıkken revizyon yazarı onaylayamaz (409); başka onaylayıcı onaylar |
| Politika API | PASS | GET `view_decisions` (+`canEdit`), PUT `manage_users`; katı şema; 401/403/400 TR/EN |
| Arayüz | PASS (build) / NOT RUN (tarayıcı) | Ayarlar "Onay yönetişimi" bölümü; aksiyon panelinde kural notu ve kendi hazırlığında onay gizli |
| Hedefli test | PASS — 9/9 | `tests/governance-four-eyes.test.ts` |
| Tam Vitest | PASS — 3.444 geçti, 16 atlandı | 256 dosya / 2 atlandı (ilk koşu: health şema sürümü 60→61 beklentisi güncellendi) |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 hata, 0 uyarı / 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Geliştirme `electron-builder` zinciri; değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 159 rota satırı; yerel build, deploy değil |
| İnsan kabulü | AÇIK | Gerçek ikinci kullanıcıyla kurum içi dört göz kabulü |

## Takip: KPI ekranı dört göz bilgilendirmesi (2026-12-06)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| API alanları | PASS | `capabilities.fourEyesKpiApproval`, tanım başına `latestRevisionByCurrentUser` (kurum kapsamlı; başka kullanıcı kimliği yok) |
| Ekran davranışı | PASS (yardımcı + build) / NOT RUN (tarayıcı) | Kural açık + kendi revizyonu: düğme yerine TR/EN açıklama; diğer onaylayıcılar ve kural kapalı: değişmedi |
| Yetkili sunucu engeli | PASS | Yazarın API onayı kural açıkken 409 |
| Hedefli test | PASS — 326/326 (18 dosya) | `governance-four-eyes` 12 dahil |
| Tam Vitest | Koşulmadı | Değişiklik dar; önceki sonuç `598168d` için |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 hata, 0 uyarı / 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 159 rota satırı |
| CI `261540b` | PASS | Validate 47670748247 success; NSIS 47670748263 + 47670741464 success |
| CI `7623804` | Bekliyor | Kayıt anında in_progress |

## Ürün dilimi: karar sonrası gözden geçirme takvimi (2026-12-06)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Planlama + kalıcılık + denetim | PASS | Migration 62 (ekleme); `decision_review_scheduled/cleared` önce/sonra; değişmeyen kayıtta denetim yok |
| Kovalar ve tamamlanma | PASS | Gecikmiş / 7 gün içinde / ileride; planlama sonrası sonuç kaydı tamamlar |
| Yetki ve kiracı izolasyonu | PASS | GET `view_decisions`, PUT `record_decision`; başka kurum kararı 404; `orgId` alanı reddi |
| Doğrulama TR/EN | PASS | Geçersiz gün / geçmiş / >5 yıl / şema hataları 400 |
| Hedefli test | PASS — 6/6 | `tests/decision-reviews.test.ts`; ayrıca LA ve Tokyo saat dilimlerinde 6/6 |
| Tam Vitest | PASS — 3.453 geçti, 16 atlandı | 257 dosya / 2 atlandı (bu dilimin çalışma ağacında) |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 hata, 0 uyarı / 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 160 rota satırı |
| İzole tarayıcı E2E | PASS — 8/8 | Sentetik PGlite, loopback dinamik port, production `next start`, Chrome; TR/EN, salt-okunur rol |
| CI `427d005` | PASS | Validate 47672961942; NSIS 47672958127 + 47672961943 |
| CI `7623804` | Kısmi | Validate + bir NSIS cancelled (yerini sonraki push aldı); bir NSIS success |
| Bu dilimin CI'ı | Bekliyor | Push sonrası doğrulanacak |

## Ürün dilimi: yönetici öncelik kuyruğu (2026-12-06)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Kural tabanlı puanlama | PASS | `rules_v1`; faktör açıklaması, üst sınır 100, kararlı sıra; AI yok (arayüzde belirtilir) |
| Kalıcı veriden kuyruk | PASS | Vaka, bağlanmamış sinyal, vadeli aksiyon, gözden geçirme, onaylar; hariç tutma kuralları |
| Rol + dört göz süzmesi | PASS | Onaylar yalnız yetkili role; dört göz açıkken kendi kalemi gizli |
| Kiracı izolasyonu | PASS | İki yönlü; `?orgId=` yok sayılır |
| Hedefli test | PASS — 8/8 | `tests/priorities.test.ts` |
| Tam Vitest | PASS — 3.461 geçti, 16 atlandı | 258 dosya / 2 atlandı |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 hata, 0 uyarı / 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 162 rota satırı |
| İzole tarayıcı E2E | PASS — 9/9 | Sentetik PGlite, loopback dinamik port, production `next start`, Chrome, TR/EN, analist rolü |
| CI `2aafa12` | Kısmi | NSIS ×2 success; Validate kayıt anında in_progress |
| Bu dilimin CI'ı | Bekliyor | Push sonrası doğrulanacak |

## Ürün dilimi: karar vakası sahipliği ve karar son tarihi (2026-12-06)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Atama + kalıcılık + denetim | PASS | Migration 63 (ekleme); `decision_case_assigned/unassigned` önce/sonra |
| İş kuralları | PASS | Sahip: aktif, karar yetkili, aynı kurum; yalnız açık vaka; sahipsiz son tarih yok |
| Yetki ve kiracı izolasyonu | PASS | GET `view_decisions`, PUT `record_decision`; başka kurum 404 |
| Doğrulama TR/EN | PASS | 400 (8 durum), 409 kapalı vaka |
| Öncelikler entegrasyonu | PASS | `rules_v2`: size atandı +10, son tarih geçti +20 / yaklaşıyor +10 |
| Hedefli test | PASS — 15/15 | `case-assignment` 7 + `priorities` 8 |
| Tam Vitest | PASS — 3.468 geçti, 16 atlandı | 259 dosya / 2 atlandı; `organizations.test.ts` fork sonlandırma uyarısı (başarısız test yok) |
| Yerleşim düzeltmesi sonrası ilgili testler | PASS — 513/513 | 36 dosya |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 hata, 0 uyarı / 0 |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 163 rota satırı |
| İzole tarayıcı E2E | PASS — 9/9 | Sentetik PGlite, loopback dinamik port, Chrome; CEO/müdür/analist, TR/EN |
| CI `2aafa12` | PASS | Validate 47674629460; NSIS ×2 |
| CI `1d20142` | Kısmi | NSIS ×2 success; Validate kayıt anında in_progress |
| Bu dilimin CI'ı | Bekliyor | Push sonrası doğrulanacak |

## Dar takip: öncelik açıklaması faktör toplamı = puan (2026-12-06)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Faktör toplamı = puan, puan ≤ 100 | PASS | En büyük kalan yöntemiyle orantılı ölçekleme; sıra korunur; `rawScore` ve arayüz notu |
| Ham 110 regresyon testi | PASS | Puan 100, faktörler [50,14,9,9,18] = 100 |
| ≤100 kalemler değişmez | PASS | Tüm türlerde toplam = puan |
| Hedefli test | PASS — 18/18 | `priorities` 11 + `case-assignment` 7 |
| i18n testleri | PASS — 119/119 | 17 dosya |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 hata, 0 uyarı / 0 |
| Tam Vitest / build / E2E | Bilinçli olarak koşulmadı | Dar, saf puanlama değişikliği; önceki sonuçlar `8c172e3` için |
| CI `1d20142` | PASS | Validate 47675873644; NSIS ×2 |
| CI `8c172e3` | Bekliyor | Kayıt anında sonuç yok |

## Ürün dilimi: aksiyon engelleri (2026-12-06, kısmi doğrulama)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Hedefli test | PASS — 27 geçti, 1 atlandı | action-blockers + priorities + case-assignment + health |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 hata, 0 uyarı / 0 |
| Tam Vitest / audit / build / E2E | NOT RUN | Kullanım sınırı; sonraki oturumda koşulmalı |
| CI `8c172e3` | Cancelled | Sonraki push ile yerini aldı |
| CI `3a8b96a` ve bu dilim | Bekliyor | Doğrulanmadı |

## Aksiyon engelleri: doğrulamanın tamamlanması (2026-12-06)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Tam Vitest | PASS — 3.475 geçti, 16 atlandı | 260 dosya / 2 atlandı; `organizations.test.ts` fork sonlandırma uyarısı (başarısız test yok) |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate | Değişmedi |
| İzole production build | PASS | BUILD_EXIT=0, 164 rota satırı |
| İzole tarayıcı E2E | PASS — 8/8 | Sentetik PGlite, loopback dinamik port, Chrome; CEO/analist, TR/EN |
| CI `6bab5ac` | PASS | Validate 47678169900; NSIS 47678169955 + 47678164062 |
| CI `3a8b96a` | Cancelled (yerini `6bab5ac` aldı) | NSIS 47677639114 success |

## Karar Merkezi sahiplik filtresi + engel kapanışı + bozuk kayıt sertleştirmesi (2026-12-06, commit edilmedi)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| Hedefli + ilgili testler | PASS — 382 test / 27 dosya | aksiyon, engel, öncelik, vaka atama |
| Tam Vitest | PASS — 3.480 geçti, 16 atlandı | 260 dosya / 2 atlandı |
| `tsc` / ESLint / diff-check | PASS | 0 / 0 / 0 |
| İzole tarayıcı E2E | PASS — 7/7 | Sahip rozeti, "Bana atananlar", EN, engel otomatik kapanışı, `{}` payload dayanıklılığı |
| CI | Koşmadı | Commit/push yapılmadı |

## Dört göz kabulü, Ask/deterministik düzeltmeleri, eval ve son kapılar (2026-12-06, commit edilmedi)

| Kapı | Sonuç | Kapsam |
|---|---:|---|
| `npm run verify` (tsc + ESLint) | PASS — 0 | |
| Tam Vitest | PASS — 3.483 geçti, 16 atlandı | 261 dosya / 2 atlandı |
| `npm audit --omit=dev` | PASS — 0 | |
| Tam `npm audit` | FAIL — 11 moderate → BLOCKED (gerekçeli) | Geliştirme paketleme zinciri; yayınlanmış düzeltme yok, override major kırılma, npm önerisi major düşürme |
| İzole production build | PASS | BUILD_EXIT=0 |
| Eval (deterministik, izole, oturumlu) | PASS — 176/176 | 11 senaryo; gerçek LLM kalitesi ölçülmedi |
| Tarayıcı kabulü | PASS — 48/48 | Engel, sahiplik, dört göz, öncelikler, atama, gözden geçirme |
| SOAP form tarayıcı kabulü | PASS — 72/72 | Yerel sahte WSDL; canlı SOAP BLOCKED |
| `release:check` smoke / sürüm parmak izi | BLOCKED | Üretim `BASE_URL`/`DEPLOY_EXPECT` yok |
| Gerçek kullanıcı kabulü, EVREN üretim, gerçek ERP | BLOCKED | Dış erişim gerekli |
| CI | Koşmadı | Commit/push yapılmadı |

## Son kapanış — yerel release adayı (RC) (2026-12-07, commit edilmedi)

**Durum:** yerel olarak doğrulanabilir tüm kriterler geçti → release candidate. Üretim release'i değildir.

| Kapı | Sonuç |
|---|---:|
| `npm run verify` (tsc + ESLint) | PASS — 0 |
| `npm run lint` | PASS — 0 |
| Tam Vitest | PASS — 3.483 geçti, 16 atlandı, 0 başarısız |
| İzole production build | PASS — BUILD_EXIT=0, 164 rota |
| `npm audit --omit=dev` | PASS — 0 bulgu |
| Tam `npm audit` | BLOCKED — 11 moderate, `electron-builder@26.18.1` geliştirme zinciri; güvenli kırılmayan düzeltme yok |
| Eval (deterministik) | PASS — 176/176 |
| SOAP form tarayıcı kabulü | PASS — 72/72 |
| Tarayıcı E2E | PASS — engel 8/8, sahiplik 7/7, dört göz 7/7, öncelikler 9/9, atama 9/9, gözden geçirme 8/8 |
| `git diff --check` | PASS — 0 |
| Migration 18 | BLOCKED — açık insan onayı gerekli |
| Gerçek ERP SOAP/WSDL, EVREN üretim kimlik bilgisi | BLOCKED — dış erişim |
| Canlı kullanıcı kabulü | BLOCKED — gerçek kullanıcı gerekli |
| Üretim smoke / sürüm parmak izi / dağıtım / CI | BLOCKED — üretim hedefi yok; commit/push yapılmadı |

## Migration 18 provası, `db:migrate` onarımı, EVREN sır maskeleme (2026-12-07)

| Kapı | Sonuç |
|---|---:|
| `npm run verify` / `npm run lint` | PASS — 0 / 0 |
| Tam Vitest (`--maxWorkers=2`) | PASS — 3.490 geçti, 16 atlandı, 0 başarısız |
| Hedefli: migration aracı, Migration 18 kapısı, health, runtime guard, EVREN/sağlayıcı/kapı | PASS — 59 geçti, 1 atlandı |
| Migration 18 — canlı DB | Önceden uygulanmış; tekrar çalıştırılmadı |
| Migration 18 — izole prova | PASS — onaysız bekler, onaylı uygulanır, geri dönüş doğrulandı |
| Canlı yedek kopyasında 57–64 provası | PASS — 56→64, 70/70 tablo satırı korundu, geri yükleme checksum eşleşti |
| Canlı DB'ye 57–64 | PASS — 2026-12-07 kullanıcı onayıyla uygulandı (P11), 64/64 |
| `npm audit --omit=dev` | PASS — 0 |
| Tam `npm audit` | BLOCKED — 11 moderate (değişmedi) |
| İzole production build | PASS |
| Global `ABYS_MIGRATION_18_APPROVED=true` tam paket | Başarılı sayılmadı — exit 143, 3 ortama bağlı kapı testi |
| Gerçek ERP/EVREN/MKK kimlik bilgileri, canlı kullanıcı kabulü | BLOCKED — dış erişim |

## P11 — yerel canlı 3100 geçişi (2026-12-07, kullanıcı onaylı)

| Kapı | Sonuç |
|---|---:|
| Hedef | Yerel PGlite `.data/abys-db`; uzak/üretim DB yok |
| `zsh -n` / kuru çalıştırma | PASS — 0 / 0 |
| Soğuk yedek + manifest + geri yükleme provası | PASS — 1.368 dosya, 60.670.047 bayt, manifest eşleşti |
| `.next` geri dönüş kopyası | PASS — 2.639 dosya |
| `a693f01` build (SHA gömülü) | PASS — BUILD_ID `lvbFtBFjcPp2_WAL7IuDa` |
| Migration 57–64 | PASS — 56 → 64/64; 70/70 tablo satırı korundu |
| Migration 60 UPDATE etkilenen satır | 0 |
| Health | PASS — ok, db up, 64/64, commit `a693f01` |
| Korumalı uç noktalar oturumsuz | PASS — 7/7 → 401 |
| Canlı oturumsuz tarayıcı smoke | PASS — 10/10 |
| Kesinti | 24 sn (geçiş) + ~52 sn (araç çağrısı kesildi, DB değişmeden eski build geri başlatıldı) |
| Canlı oturumlu ekranlar | Doğrulanmadı — gerçek kullanıcı parolası yok (izole E2E 48/48) |
| `schema_migrations` yeni satır / yeni tablo | 8 (57–64) / 5 |
| İzole canlı-kopya E2E (3197, canlı DB'ye yazmadan; QA kullanıcıları yalnız kopyada, rastgele parola) | PASS — tarayıcı 48/48: engeller 8/8, bana atananlar 7/7, dört göz 7/7, öncelikler 9/9, sahip ataması 9/9, incelemeler 8/8, login 14/14, smoke:e2e 86/86, smoke:browser 77/77 |
| verify / lint / audit prod / audit full | 0 / 0 / 0 / 1 (BLOCKED — electron-builder dev zinciri) |
| CI `a693f01` / `f164401` | PASS — "Validate application" ve "Build and verify Windows NSIS installer" ikisi de success (2026-12-07, GitHub herkese açık check-runs API'si, kimliksiz) |

Dış engeller ayrıdır ve değişmedi: gerçek ERP SOAP/WSDL erişimi, EVREN gerçek kimlik bilgisi, gerçek kullanıcı kabulü, üretim dağıtımı.
