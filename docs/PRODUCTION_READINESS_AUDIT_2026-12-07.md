# ABYS — Bağımsız tamamlanmışlık ve eksik denetimi (2026-12-07)

Kapsam: `feat/ask-sector-context`; denetim başlangıcı `f164401`. Kaynak koddan, testlerden, yapılandırmadan, canlı yerel ortamdan ve GitHub'ın herkese açık API'sinden derlendi; önceki durum raporları kanıt sayılmadı.

Etiketler: **DONE** (kod + test kanıtı var) · **PARTIAL** (çalışıyor, kanıtlı bir boşluk var) · **MISSING** (yok) · **BLOCKED** (dış girdi gerekiyor).

## 1. Ürün kapsamı

| Alan | Durum | Kanıt | Boşluk |
|---|---|---|---|
| Kimlik doğrulama, oturum | DONE | `src/lib/auth/core.ts` (scrypt, 12 sa TTL, oturum satırı), `api/auth/{login,logout,sessions,password,oidc}`; `tests/api-auth`, `sessions-api`, `password-*`, `oidc*` | Gerçek IdP ile OIDC denenmedi (BLOCKED: IdP kaydı) |
| Roller ve izinler | DONE | `src/lib/auth/permissions.ts` (`hasPermission`), 130 API rotasından 124'ü oturum/izin korumalı; açık kalan 6'sı bilerek açık (health, login, logout, OIDC start/callback, API anahtarlı `integration/events`) | — |
| Tenant izolasyonu | DONE | `org_id` oturumdan gelir; `tests/tenant-isolation.test.ts`, `role-tenant-browser-smoke.mjs` | Çok kiracılı gerçek PostgreSQL'de RLS kanıtı yok (yönetilen PG kurulmadı) |
| Karar merkezi | DONE | `dashboard/decisions`, `api/decision-cases`, sahip/“bana atananlar”; izole E2E 7/7 + 9/9 | — |
| Aksiyonlar ve engeller | DONE | `api/actions`, `ActionBlockerPanel`, otomatik engel kapatma; `tests/action-blockers` + E2E 8/8 | — |
| Dört göz | DONE | `src/lib/four-eyes.ts`, `tests/governance-four-eyes.test.ts`, E2E 7/7 | — |
| KPI, tahmin, senaryo | DONE | `kpi*`, `forecasting.ts`, `forecast-calibration.ts`, snapshot ve saklama; 26 KPI + 8 tahmin + 7 senaryo test dosyası | — |
| Model yaşam döngüsü (ML) | PARTIAL | `scripts/ml/train_kpi_forecaster.py` deneysel; CI'da birim testli | Model kaydı, terfi ve geri alma yok; ürün TS tahmin motorunu kullanıyor. Eğitim için gerçek veri ve onay gerekiyor |
| Ask / LLM / EVREN | PARTIAL | `src/lib/ai/*` kapı, bütçe, sayı disiplini, deterministik sağlayıcı; eval 176/176; bu denetimde bütçe çift sayım hatası düzeltildi | Gerçek EVREN anahtarı ve kredisiyle canlı kabul yok (BLOCKED) |
| SOAP/WSDL bağlayıcı | PARTIAL | `soap-adapter.ts`, 10 test dosyası, SOAP E2E 72/72 (yerel sahte uç nokta) | Gerçek ERP WSDL/uç nokta/kimlik bilgisi yok (BLOCKED) |
| REST/SQL/dosya içe aktarma | DONE | `rest-adapter.ts`, `sql-connector`, `file-connector`, `parse-table`; `tests/connectors`, `source-readonly` | Gerçek müşteri kaynağı denenmedi |
| Dışa aktarma (CSV) | DONE | aksiyon, denetim, karar defteri, veri kalitesi CSV'leri; 4 test dosyası | — |
| Veri kalitesi ve yönetişim | DONE | `api/data-quality`, `governance`, karantina; 4 + 4 test dosyası | — |
| Denetim kaydı | DONE | `audit-chain.test.ts` (zincir bütünlüğü), `audit-export` | — |
| i18n (TR/EN) | DONE | `src/lib/i18n.ts` sözlüğü, `server-messages`/`server-text-i18n`; 17 test dosyası | — |
| Boş, yükleniyor ve hata durumları | PARTIAL | `src/app/error.tsx`, `not-found.tsx`, sayfa içi boş durumlar; bu denetimde kök düzen sınırı `src/app/global-error.tsx` eklendi (TR/EN, teknik ayrıntı göstermez) | `489a105`: `src/app/dashboard/loading.tsx` rota geçişlerini kapsıyor; Raporlar sayfasında yükleniyor / yeniden denemeli hata / boş durumları ayrıldı (başarısız istek artık "rapor yok" gibi görünmüyor). `c7c114e`: Uyarılar ve küresel sektör istihbaratı sayfalarında da başarısız yükleme boş liste gibi gösterilmiyor (yükleniyor / yeniden denemeli hata / boş; başarısız yüklemede eski veriler temizleniyor; maruziyet okunamazsa form gizleniyor). `da5e8b8`: istihbarat sayfasında ana yükleme hatasında eski sonuçlar temizleniyor. Aynı desen (saf yükleyici + şekil doğrulaması + yükleniyor / `role="alert"` ve yeniden dene / yalnız geçerli başarılı yanıtta boş durum; iptal güvenli efektler) şu sayfalara genişletildi: `98dccbb` Kararlar (başarısız yükleme "açık vaka yok" göstermiyor, analiz aracı kendiliğinden açılmıyor, eski kalibrasyon temizleniyor) ve KPI (metrikler, tanımlar ve noktalar bağımsız; tanımlar ilk yüklemede "tanım yok" göstermiyor); `61fb2c2` Sektörel İstihbarat (kod değişince eski sektör görünümü temizleniyor; 500/ağ hatası artık sessiz değil); `4a9c049` Denetim günlüğü (satır doğrulaması `audit_events` şemasıyla eşleşiyor; limit değişimi efekt içinde sıfırlanıyor); `1cb655e` Organizasyon (konsolidasyon hatası artık "0 açık karar / 0 geciken" olarak gösterilmiyor; 401/403/503 ayrı mesaj); `5e51197` Tahmin erken uyarıları (başarısız `/api/anomalies` artık "uyarı yok" gibi görünmüyor). `841aa4a` ve `e3c61ac` (ayrı oturumda commit'lendi): Danışmanlar listesi ve zaman çizelgesi aynı desene geçti. Kalan: `decision-ledger`'da alanı eksik 200 gövdesi boş liste sayılıyor; `discovery` ikincil panelleri ve `data-quality` metrik filtresi sessizce boş kalıyor; tahmin sayfasında snapshot/saklama yüklemeleri hatayı yutuyor; tarayıcıda doğrulanmadı |
| Onboarding ve ayarlar | DONE | `/setup` (tek seferlik token), `/onboarding`, `dashboard/settings`; `first-use-browser-smoke` | — |
| Masaüstü (Electron/NSIS) | PARTIAL | `desktop/main.cjs`, `desktop-package.test.ts`; Windows CI NSIS kurulum dosyası `a693f01` ve `f164401` için başarılı | Kod imzalama yapılandırılmadı: kurulum dosyası imzasız (BLOCKED: sertifika) |
| Erişilebilirlik | PARTIAL | Bileşenlerin bir kısmında `aria-*` ve etiketler var. `489a105`: advisors ve decisions modalları `role="dialog"`, `aria-modal`, başlık etiketi; advisors Escape ile kapanıyor; mağaza tablosu etiketli `region`; `jsx-a11y` etkileşim/odak kuralları ESLint'te zorunlu (`tests/a11y-lint-rules.test.ts`) | `da5e8b8`: iki modalda odak yönetimi (`useDialogFocus`: açılışta ilk kontrole odak, Tab/Shift+Tab tuzağı, Escape, kapanışta açan öğeye dönüş); karar mantığı saf birim testli (`tests/dialog-focus.test.ts`). Eksik: tarayıcıda odak doğrulaması yapılmadı (deneme masaüstü güvenlik kontrollerine takıldı); otomatik axe testi yok (açık devDependency gerekir); ekran okuyucu doğrulaması yok |
| Duyarlı tasarım | PARTIAL | `browser-smoke.mjs` görünüm alanı denetimleri | Mobil kırılım kabul ölçütü yok |
| Performans | MISSING | — | Yük testi, performans bütçesi ve Web Vitals hedefi yok |

## 2. Güvenlik ve operasyon

| Konu | Durum | Kanıt / boşluk |
|---|---|---|
| Sır sızıntısı ve log maskeleme | DONE | `redactSecrets` (sağlayıcı hata gövdeleri, SOAP, Bitrix, external), `api-error-safe-diagnostics.test.ts` |
| CSRF | DONE | `src/proxy.ts` + `src/lib/security/csrf.ts` (Origin denetimi), `csrf.test.ts` |
| Oran sınırlama | PARTIAL | `src/lib/rate-limit.ts`: giriş, API anahtarı, AI. **Süreç içi bellek**: birden çok örnekte veya yeniden başlatmada sayaç paylaşılmaz/sıfırlanır |
| Oturum çerezi | DONE | `authCookieIsSecure`: üretimde Secure, httpOnly; masaüstü loopback'te bilinçli istisna |
| RBAC | DONE | `permissions.ts`, `api-auth.test.ts` |
| PGlite ve yönetilen PostgreSQL | PARTIAL | Adaptör ve sözleşme testleri var; **yönetilen PostgreSQL'e hiç bağlanılmadı** |
| Migration ve geri alma | DONE (yerel) | `npm run db:migrate`, onay kapısı (18); 57–64 canlı yerelde uygulandı. Migration'lar ileri yönlü ve additive; geri alma yedekten yapılır |
| Yedek ve geri yükleme | DONE (PGlite) / BLOCKED (yönetilen PG) | Bu denetimde `npm run db:backup` eklendi (0700/0600, manifest, ön kontrol, geri dönüş); yönetilen PG için sağlayıcı PITR gerekiyor |
| Veri saklama | PARTIAL | Tahmin snapshot saklaması ve süresi dolan oturum temizliği var; denetim kaydı ve model_runs için saklama politikası yok (hukuki karar gerekiyor) |
| Gözlemlenebilirlik ve uyarılar | MISSING | `/api/health` ve yapılandırılmış konsol logları dışında metrik, uyarı ve izleme yok |
| SLO | MISSING | Tanımlı hizmet hedefi yok |
| CI | DONE | `ci-release.yml` (lint, tsc, tam Vitest, M18 izole, prod audit, build; bu denetimde tam ağaç audit eklendi), `desktop-windows.yml` (NSIS) |
| Bağımlılık denetimi | DONE | Prod audit 0; tam audit 11 orta → 0 (bu denetimde, bkz. §4) |
| SBOM ve imza | PARTIAL | GHCR imajında `provenance: true`, `sbom: true` (yalnız main push); masaüstü kurulum dosyası imzasız |
| Üretim ortamı doğrulaması | PARTIAL | `scripts/verify-deploy.mjs` (commit + health), `release-check.sh`; açılışta zorunlu env'leri reddeden bir ön kontrol yok (webhook anahtarı uç noktada fail-closed 503) |
| Sürüm, dağıtım ve geri alma | PARTIAL | Docker runbook'u ve imaj geri alma (`docs/DEPLOYMENT.md` §6). Üretim ortamı yok; dağıtım hiç yapılmadı |

**Yanlış güven varsayımları**
1. Oran sınırlamanın dağıtık olduğu varsayılmamalı: sayaçlar süreç içinde tutuluyor.
2. `ABYS_TRUST_PROXY=1`, güvenilmeyen bir proxy arkasında `X-Forwarded-For` sahteciliğine açık; yalnız kontrollü ters proxy arkasında açılmalı.
3. PostgreSQL desteği yalnız sözleşme testleriyle doğrulandı; gerçek TLS, havuz ve geri yükleme kanıtı yok.
4. Masaüstü kurulum dosyası imzasız; SmartScreen uyarısı ve dosyanın değiştirilmesi riski var.
5. `docker-compose.yml`'deki `ollama/ollama:latest` sabitlenmemiş (sürüm seçimi açık). 11434 portu tüm arayüzlere açıktı; bu denetimde yalnız `127.0.0.1`'e bağlandı (Ollama'da kimlik doğrulaması yok).
6. Canlı 3100'de oturum gerektiren ekranlar gerçek kullanıcıyla doğrulanmadı (izole E2E 48/48 var).

## 3. Bu denetimde yapılan değişiklikler

| Değişiklik | Dosyalar | Kanıt |
|---|---|---|
| Oturumsuz AI bütçesinin yük altında çift sayılması düzeltildi (kuyruk sonrası yeniden denetim sayacı büyütmüyor) | `src/lib/ai/gate.ts`, `tests/ai-gate.test.ts` | Yeni test eski kodda kırmızı, düzeltmeyle yeşil; AI testleri 112/112 |
| Paket KPI eşleştirmesi tek sözleşmeye bağlandı (`packKpiForDefinition`); `definitionDirection` artık `packDefinitionEnglish` ile aynı sürüm denetimini kullanıyor | `src/lib/industry/packs.ts`, `src/lib/ai/ask-kpi-evidence.ts`, `tests/ask-kpi-comparison.test.ts` | 158/158 |
| PGlite yedek, doğrulama ve geri yükleme aracı | `scripts/db-backup.ts`, `tests/db-backup-script.test.ts`, `package.json` (`db:backup`), `docs/DEPLOYMENT.md` §6a | `npm run db:backup` üzerinden 6 test: kullanım hataları; 0700/0600 izinler; geri yükleme; bozuk yedekte DB'nin değişmemesi; içte sembolik bağlantılı dosya/dizin; bağlantı olan yedek kökü; bağlantı veya sarkan bağlantı olan `ABYS_DB_DIR` kökü (hedefin içeriği ve izin bitleri değişmiyor, yedek oluşmuyor) |
| Doğrulayıcılara güncel paket KPI'larının İngilizce adı takma ad olarak verildi (`/api/ask`, `/api/assess-risk`, `/api/decision-cases`) | `src/lib/ai/definition-labels.ts`, `src/lib/ai/number-claims.ts`, üç rota, `tests/definition-labels.test.ts`, `tests/number-claims.test.ts` | Takma ad yalnız `packDefinitionEnglish` sözleşmesiyle verilir (elle oluşturulan, eski sürüm, adı değişmiş veya bilinmeyen paket: yok). Doğrudan TR adlar yetkili. Başka KPI'nın küratörlü eş anlamlısıyla ya da başka KPI'nın takma adıyla çakışan ifade bu bağlamda hiçbir KPI'ya bağlanmaz. Çapraz KPI değeri reddedilir. Sayı/tanım testleri 33/33 |
| Tam audit 11 orta → 0 | `package.json` overrides, `package-lock.json`, `tools/npm-stubs/electron-builder-squirrel-windows`, `Dockerfile` | Temiz `npm ci` 0, tam audit 0, prod audit 0, build 0; Windows NSIS kanıtı push sonrası CI'dan |
| CI'ya tam ağaç audit adımı (`--audit-level=high`) | `.github/workflows/ci-release.yml` | Push sonrası CI |
| Kök düzen hata sınırı | `src/app/global-error.tsx` | tsc 0, eslint 0, build |
| Ollama portu yalnız loopback | `docker-compose.yml` | YAML ayrıştırması (`127.0.0.1:11434:11434`); CI `docker compose config --quiet`. Docker yerelde olmadığı için kapsayıcı çalıştırılmadı |

## 4. Tam audit 11 orta — kök neden ve çözüm

- **Zincir 1:** `electron-builder` → `app-builder-lib@26.18.1` → `@electron/asar@3.4.1` → `glob@7` (kaçış/`ignore` açıkları) ve `minimatch@10.2.6`; `@electron/universal@2.0.3` → `minimatch@9`.
- **Zincir 2:** `app-builder-lib` eş bağımlılığı `electron-builder-squirrel-windows` → `electron-winstaller` → `temp` → `rimraf@2` → `glob@7`.
- `npm audit fix --force`'un önerdiği `electron-builder@25.1.0` bir major düşüş olduğu için reddedildi.
- **Çözüm:**
  - `app-builder-lib` kapsamında `@electron/asar@4.3.4`, `@electron/universal@3.0.6` ve `minimatch@^10 → 11.0.10`. app-builder-lib asar'ı `dynamicImport` ile yüklüyor ve kullandığı `createPackageFromStreams`/`statFile` API'si 4.x'te aynı.
  - `@typescript-eslint/typescript-estree` için `minimatch@^11 → 11.0.10`.
  - Kullanılmayan Squirrel.Windows hedefi için yerel stub paketi (`win.target` yalnız `nsis`; Squirrel istenirse açık hata verir).
  - `@electron/windows-sign` yalnız `electron-winstaller`'ın isteğe bağlı bağımlılığıydı; NSIS imzalama app-builder-lib'in kendi `windowsSignToolManager`'ını kullanıyor.
- **Üretim çalışma zamanına etkisi:** yok. Bunların hepsi geliştirme ve paketleme aracı; `npm audit --omit=dev` zaten 0'dı.

## 5. Üretim engelleri — kapanış planı

| # | Engel | Sahibi | Gereken girdi | Kanıt / test | Kabul ölçütü |
|---|---|---|---|---|---|
| 1 | Gerçek ERP SOAP/WSDL | Müşteri BT + ABYS entegrasyon | Test ortamı WSDL URL'si, WS-Security kimlik bilgisi (secret store), örnek veri sözleşmesi, IP izin listesi | `soap-*` sözleşme testleri + canlı salt-okuma senkronu, karantina raporu | ≥1 tam senkron, sıfır şema hatası, tekrar çalıştırmada idempotent, kimlik bilgisi log'da yok |
| 2 | EVREN canlı | Ürün sahibi + EVREN hesabı | Üretim anahtarı, kredi bütçesi, model adı, veri işleme onayı | `tests/evren-http-contract` + `EVREN_LIVE_TESTS` koşusu, eval 176 | Canlı eval ≥ yerel eşik; bütçe kapısı reddi doğrulandı; anahtar log'da yok |
| 3 | Yönetilen PostgreSQL | Altyapı sahibi | Sağlayıcı, bölge, TLS sertifika zinciri, PITR penceresi, bağlantı secret'ı | Staging'de `db:migrate --apply`, havuz tükenmesi testi, PITR geri yükleme provası | 64/64 şema; geri yükleme provası başarılı; RLS/tenant testleri staging'de yeşil |
| 4 | Üretim dağıtımı | Altyapı sahibi | Host/kümeleme, alan adı, TLS, ters proxy, `ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY`, `ABYS_BOOTSTRAP_TOKEN` | `verify-deploy.mjs --expect=<sha>`, `release-check.sh` BASE_URL ile | Health ok + commit eşleşmesi; smoke testleri yeşil; geri alma provası yapıldı |
| 5 | Gerçek kullanıcı kabulü | Müşteri iş birimi | Test kullanıcıları ve rıza, kabul senaryoları | Oturumlu E2E'lerin staging'de gerçek hesaplarla koşusu | Senaryoların hepsi imzalı kabul |
| 6 | Masaüstü kod imzalama | Ürün sahibi | Authenticode (EV/OV) sertifikası veya Azure Trusted Signing hesabı | Windows CI imzalı NSIS + `signtool verify` | İmza doğrulanıyor; SmartScreen uyarısı yok |
| 7 | Gözlemlenebilirlik ve SLO | Altyapı sahibi | İzleme platformu seçimi, nöbet/uyarı kanalı | Health/latency/hata oranı panoları, sentetik izleme | SLO tanımlı (ör. %99,5 erişilebilirlik); uyarı provası |
| 8 | Veri saklama politikası | Hukuk / KVKK sorumlusu | Denetim kaydı, AI çağrı kaydı ve oturum saklama süreleri | Saklama işinin testi | Yazılı politika + otomatik temizlik testi |
| 9 | Dağıtık oran sınırlama | ABYS mimari (altyapıya bağlı) | Çok örnekli dağıtım kararı ve paylaşılan depo (ör. Redis) | Çok örnekli yük testi | Örnekler arasında tutarlı limit |
| 10 | Güvenlik onayı | Güvenlik sorumlusu | Sızma testi kapsamı ve onayı | Pentest raporu | Kritik/yüksek bulgu yok |

## 6. CI kanıtı (GitHub herkese açık API, kimliksiz)

| Commit | Validate application | Windows NSIS installer |
|---|---|---|
| `a693f01` | success | success |
| `f164401` | success | success |
| `5e51197` (tahmin erken uyarı yükleme durumu) ve `841aa4a`/`e3c61ac` (danışmanlar) | push sonrası koşu — bu tabloya henüz işlenmedi | — |
| `1cb655e` (organizasyon konsolidasyonu: sahte sıfır yok) | success — run 47764294575 (`pull_request`): Validate + **PR Docker imaj derleme ve smoke testi** success | success — run 47764294586 (`pull_request`) ve 47764284909 (`push`) |
| `4a9c049` (denetim günlüğü yükleme ve satır doğrulaması) | sonucu kaydedilmedi: koşu `1cb655e` push'u ile yarıda kalmış olabilir; kimliksiz API oran sınırı nedeniyle doğrulanamadı. İçeriği `1cb655e` koşusunda doğrulandı | aynı |
| `61fb2c2` (sektörel istihbarat yükleme durumları) | success — run 47761582080 (`pull_request`): Validate + PR Docker imaj derleme ve smoke testi success | success — run 47761582003 (`pull_request`) ve 47761576279 (`push`) |
| `98dccbb` (kararlar ve KPI yükleme durumları) | success — run 47759430308 (`pull_request`): Validate + PR Docker imaj derleme ve smoke testi success | success — run 47759430302 (`pull_request`) ve 47759426023 (`push`) |
| `0af0943` (PR imaj smoke testinde açılışta migration) | success — run 47755415017 (`pull_request`): Validate + **Docker imajı ilk kez CI'da derlendi ve smoke testten geçti** | success — run 47755414900 (`pull_request`) |
| `85d38f0` (yalnız PR'da çalışan Docker imaj derleme + smoke işi eklendi) | **failure** — run 47721102051: Validate success, imaj derlemesi success; smoke testi başarısız (boş DB dizininde varsayılan `auto` migration modunda `/api/health` sürekli 503 `db: missing`). Yerelde yeniden üretildi; `0af0943` ile düzeltildi | — |
| `da5e8b8` (diyalog odak yönetimi; istihbarat sayfasında eski verinin temizlenmesi) | success — run 47718810574 (`pull_request`) | success — run 47718810536 (`pull_request`) ve 47718806892 (`push`) |
| `c7c114e` (uyarılar ve istihbarat sayfalarında yükleme/hata/boş ayrımı) | success — run 47717907577 (`pull_request`) | success — run 47717907593 (`pull_request`) ve 47717902553 (`push`) |
| `489a105` (erişilebilirlik ve rapor yükleme durumları) | success — run 47715907325 (`pull_request`): tam Vitest, Migration 18, prod ve tam bağımlılık audit'leri, standalone build | success — run 47715907313 (`pull_request`) ve 47715902960 (`push`): kurulum derleme, SHA-256 doğrulama, yükleme |
| `fbdc4a6` (bu turun 6 commit'i; yeni lock ve override'lar) | success — run 47712881203 (`pull_request`), adım 13 "Full dependency audit" dahil tüm adımlar başarılı | success — run 47712881120 (`pull_request`) ve 47712874852 (`push`); kurulum, NSIS derleme, SHA-256 doğrulama ve yükleme adımları başarılı |

`fbdc4a6`, `489a105`, `c7c114e` ve `da5e8b8` için "Publish versioned image to GHCR" işi **atlandı** (yalnız main'e push'ta koşuyor) ve Docker imajı o commit'lerde CI'da derlenmedi. `85d38f0` ile yalnız aynı depodan gelen PR'larda koşan, GHCR'ye giriş/push yapmayan bir imaj işi eklendi (`push: false`, `load: true`, etiket `abys-v3:ci`, GHA önbelleği; geçici konteynerde health/şema/SHA/`/login`/`/setup`/bootstrap kontrolleri). `0af0943`'ten itibaren imaj her PR commit'inde derleniyor ve smoke testten geçiyor (Dockerfile ve `tools/npm-stubs` `COPY` satırı dahil). GHCR yayın işi hâlâ yalnız main push'ta koşuyor ve hiç çalıştırılmadı.

**Dağıtım başlangıç modu düzeltildi (commit 21eaad0 ve takip eden Compose düzeltmesi):** PR imajı ile GHCR yayın smoke testleri `ABYS_MIGRATION_MODE=startup` kullanır; Compose da bu modu varsayılan yapar. Böylece boş volume'da normal migration'lar uygulama açılırken çalışır; health endpoint salt-okunur kalır. Migration 18'in açık onay kapısı ve `schemaReady=true` healthcheck şartı bilerek korunur: onay bekleyen yeni veritabanı operatör onayı verilene kadar `unhealthy` görünür. Compose varsayılanı ve yönergeleri takip eden PR CI koşusunda doğrulanacak; yerel makinede Docker bulunmadığından yerel Compose runtime testi yapılmadı.

## 7. Son doğrulama (bu turun commit'lerinin içeriği; commit öncesi çalışma ağacında koşuldu)

Tam paketler, temiz `npm ci` ile kurulmuş izole bir kopyada (`final-x/repo`) koştu. Kopyanın `src`, `tests`, `scripts`, `tools`, lock, Dockerfile, compose ve CI workflow'u çalışan ağaçla birebir aynı. Canlı 3100 DB'sine dokunulmadı; build ayrı, geçici bir PGlite dizini kullandı.

| Geçit | Ortam | Sonuç |
|---|---|---|
| Tam Vitest (`--maxWorkers=2`) | `AI_AGENT` ayarlı; DB değişkenleri ve `ABYS_MIGRATION_18_APPROVED` kaldırılmış | exit 0 — 265 dosya geçti / 2 atlandı; 3.508 test geçti / 16 atlandı |
| Tam Vitest (`--maxWorkers=2`) | `AI_AGENT`, `DATABASE_URL`, `ABYS_DATABASE_URL`, `ABYS_MIGRATION_18_APPROVED` kaldırılmış | exit 0 — 265 dosya geçti / 2 atlandı; 3.508 test geçti / 16 atlandı |
| `tests/ai-gate.test.ts` | izole kopya, `AI_AGENT` yok | exit 0 — 1 dosya, 18/18 |
| `npm run build` | izole kopya, geçici DB | exit 0 |
| `npm ci` | izole kopya, yeni lock | exit 0 |
| `npm run verify` / `npm run lint` / `git diff --check` | ana çalışma ağacı | 0 / 0 / 0 |
| `npm audit` (tam) / `npm audit --omit=dev` | ana çalışma ağacı | 0 / 0 |
| Hedefli testler (sayı/tanım, AI, KPI, ask/risk/vaka, yedek, migration) | ana çalışma ağacı | 18 dosya, 293/293 |
| Yedek + migration betik testleri | ana çalışma ağacı | 2 dosya, 8/8 |

ABYS kodu `AI_AGENT`'ı okumuyor (yalnız Vitest'in `std-env`'i); iki tam koşunun sayıları aynı.

**Doğrulanmamış olanlar**
- ~~**Docker imaj derlemesi**~~ — `0af0943`'ten itibaren PR CI'ında derleniyor ve smoke testten geçiyor (§6). GHCR'ye yayın ve imzalı/SBOM'lu main imajı hâlâ doğrulanmadı (yalnız main push).

Yeni override'lar ve lock ile Windows NSIS paketlemesi push'tan sonra doğrulandı (§6, `fbdc4a6`).

**`489a105` sonrası:** erişilebilirlik ve rapor yükleme dilimi CI'da doğrulandı (§6). Erişilebilirlik ve yükleniyor/hata durumları **PARTIAL** kalıyor (§1). Docker/GHCR imaj derlemesi bu dalda hâlâ doğrulanmadı.

**`c7c114e` ve `da5e8b8` sonrası:** yükleme/hata ayrımı Uyarılar ve istihbarat sayfalarına, odak yönetimi iki modala genişletildi; CI'da doğrulandı (§6). Erişilebilirlik **PARTIAL** kalıyor (tarayıcıda odak doğrulaması yapılmadı). Docker/GHCR imaj derlemesi bu dalda hâlâ doğrulanmadı.

**`85d38f0` → `5e51197` sonrası:** PR Docker imaj derleme + smoke işi eklendi ve düzeltildi; altı panel sayfasında (Kararlar, KPI, Sektörel İstihbarat, Denetim, Organizasyon, Tahmin erken uyarıları) başarısız veya bozuk yanıt artık boş liste ya da sıfır olarak gösterilmiyor. Her dilim commit öncesi son birleşik ağaçta izole production build (exit 0) ve tam Vitest (exit 0; son koşu 275+ dosya, 3.573+ test geçti) ile doğrulandı. Boş/yükleniyor/hata durumları ve erişilebilirlik **PARTIAL** kalıyor (kalan sayfalar §1; tarayıcıda doğrulanmadı).

Bu bölüm üretim sürümü onayı değildir. §5'teki **10** dış engel açık (BLOCKED).


## 7 Aralık 2026 — sessiz hata durumları ve son kabul kanıtı

Bu devam turunda dört ekrandaki sessiz/yanıltıcı boş durumlar sertleştirildi:

- Karar Defteri: HTTP 200 gövdesinde `summary` veya `entries` eksik/bozuksa artık boş kayıt gösterilmez; hata durumu gösterilir.
- Keşif: kanonik kayıt, dijital ikiz veya konnektör kaynağı servisleri başarısızsa ilgili panel boş veri gibi gösterilmez; açık hata durumu gösterilir.
- Veri Kalitesi: KPI etiket filtresi yüklenemez veya yanıt şekli bozuksa filtre bağımlılığı kullanıcıya görünür biçimde bildirilir.
- Tahmin: snapshot ve saklama politikası yüklemeleri HTTP/şema hatalarını artık yutmaz; panel hata durumunu gösterir.

Doğrulama kanıtı:
- `npm run verify`: TypeScript ve ESLint başarılı.
- `npm test -- --maxWorkers=2`: 277 test dosyası geçti, 2 dosya atlandı; 3.599 test geçti, 17 test atlandı; başarısız test yok. Atlananlar: gerçek EVREN canlı testleri (5) ve onay kapılı organizasyon testleri (10), ayrıca test paketindeki diğer skip'ler.
- İzole production build: Next.js 16.4.6, TypeScript başarılı, 140 statik sayfa üretildi, exit 0.
- İzole tarayıcı hata-durumu kabulü: 4/4 (bozuk Karar Defteri 200 yanıtı; Veri Kalitesi KPI filtre servisi 503; Keşif ikincil servisleri 503; Tahmin sayfası tarayıcı hatası yok).
- `git diff --check`: başarılı.

Kapsam sınırı: Bu kanıtlar yerel release adayı doğrulamasıdır; üretim dağıtımı, gerçek müşteri ERP/WSDL, gerçek EVREN üretim hesabı/kredisi, yönetilen PostgreSQL, imzalı Windows kurulum ve gerçek kullanıcı kabulünün yerine geçmez. Bu işlemler için dış sistem erişimi, kimlik bilgisi, sertifika veya müşteri kabulü gerekir. Üretim veritabanına ve mevcut 3100 servisine dokunulmadı; test sunucusu kapatıldı.


## 7 Aralık 2026 — üretim açılış yapılandırma kapısı

Bu devam turunda, ilk AI isteğine kadar gizli kalabilen açık yapılandırma hatalarını
üretim sunucusunun başlangıcına taşıdım:

- `src/lib/startup-preflight.ts`: seçilen AI politikasını ve zorunlu Gemini/EVREN/OpenAI uyumlu ayarlarını doğrular; eski `AI_PROVIDER=gemini` seçimini de dikkate alır.
- OIDC dört değişkeninin ya birlikte ya da hiç tanımlanmamasını sağlar; issuer ve callback URL'lerinin mutlak HTTP(S) adresi olmasını ve URL içine kullanıcı bilgisi gömülmemesini denetler.
- Migration modu yazım hatalarını (yanlışlıkla varsayılan `auto`'ya düşmeyi) reddeder.
- Verilmiş webhook şifreleme anahtarının 64 hex karakter olduğunu ve bootstrap token'ın en az 32 karakter olduğunu doğrular.
- `src/instrumentation.ts` bu kapıyı yalnızca üretim Node.js sunucusu açılırken, migration öncesinde çağırır. Hata mesajları sır değerlerini içermez. Geliştirme/test ve build aşaması etkilenmez.

Kanıt:
- Yeni açılış kapısı testleri: 10/10 başarılı.
- `npm run verify`: TypeScript + ESLint başarılı.
- İzole production build (çalışan 3100 örneğine ve ana DB'ye dokunmadan): Next.js 16.4.6 derlemesi, TypeScript ve 140 statik sayfa başarılı; 157 rota derleme çıktısında mevcut.
- Bu turda `git diff --check` tekrar çalıştırıldı.

Bu değişiklik gerçek EVREN hesabı, WSDL, yönetilen PostgreSQL, üretim sunucusu/alan adı,
imzalı masaüstü sertifikası veya gerçek kullanıcı kabulü yerine geçmez. Bu dış engeller
önceki §5'teki gibi açık kalır. Bu yerel değişiklik commit edilmedi ve push edilmedi.


## 7 Aralık 2026 — nihai yerel doğrulama ve canlı EVREN kabulü

Ek üretim korumaları:
- `CLOUD_ALLOWED` için Gemini anahtarı da zorunlu hale getirildi; uzak AI ve OIDC uçları üretimde HTTPS kullanmak zorunda (HTTP yalnızca loopback için).
- Üretimde deterministik demo AI açıkça `ABYS_ALLOW_DEMO_AI=1` verilmeden başlatılamaz.
- Veritabanı backend yazım hatası sessiz PGlite fallback'ına yol açmaz; PostgreSQL seçildiyse geçerli bağlantı ve TLS doğrulaması zorunludur.

Doğrulama:
- Tam Vitest: 278 dosya geçti / 2 dosya atlandı; 3.614 test geçti / 17 test atlandı; sıfır başarısızlık (280 dosya, 3.631 test).
- Startup preflight: 15/15; Türkçe hard-constraint kabul eşleştiricisi: 3/3; ortak son hedefli koşu 18/18.
- `npm run verify` (önceki doğrulama) ve son değişikliklerden sonra `npx tsc --noEmit`, ilgili ESLint dosyaları ve `git diff --check`: başarılı.
- Güncel izole üretim derlemesi: Next.js 16.4.6, TypeScript başarılı, 140/140 statik sayfa üretildi, 157 rota listelendi, exit 0.
- Canlı EVREN `/v1/models`: HTTP 200, 15 model; DeepSeek ve Qwen chat modelleri mevcut.
- Sentetik veriyle beş canlı sağlayıcı fonksiyonunun beşi de geçti: `generateBriefing`, `generateDailyBriefing`, `extractData`, `assessRisk`, `analyzeDecisionCases`. Son fonksiyonun ilk çalıştırmasında kabul testi Türkçe olumsuz cümleyi yanlışlıkla yasak eylem saydı; test eşleştiricisi olumsuzluğu cümle bazında ayırt edecek şekilde düzeltildi ve canlı çağrı yeniden geçerek tamamlandı.
- Canlı karar vakasında yeni borçlanma seçeneği `feasible=false`; iki uygulanabilir seçenek tahsilat ve ödeme takvimi görüşmesiyle sınırlı. Personel çıkarma veya vardiya durdurma uygulanabilir öneri olarak sunulmadı.
- EVREN sağlayıcısının raporladığı sekiz çağrı maliyeti toplamı yaklaşık 0,0515 kredi. Bu gerçek sağlayıcı kullanım ölçümüdür; test girdilerinin tamamı sentetiktir.

Kalan kapsam sınırı: Bu sonuçlar kod, üretim derlemesi ve EVREN API kabulünü doğrular; gerçek müşteri WSDL/ERP bağlantısı, yönetilen PostgreSQL ve PITR provası, gerçek üretim ortamına dağıtım, müşteri kabulü/pentest, imzalı Windows kurulum sertifikası, izleme/SLO ve hukuki saklama politikası yerine geçmez. Canlı 3100 sunucusu ve üretim DB'si değiştirilmedi. Commit/push yapılmadı.


### 7 Aralık 2026 — Ask R2 canlı EVREN kabulü yeniden denendi ve geçti

Önceden açık kalan üç isimli belge sentezi testi, tek gerçek EVREN çağrısıyla yeniden çalıştırıldı. Uygulama kopyası testin kendi geçici PGlite veritabanını kullandı; yalnızca sentetik satış KPI'ları ve sentetik dokümanlar yer aldı.

- Test: `ABYS_LIVE_ASK_R2_TEST=1`, `ABYS_LIVE_ASK_R2_CREDIT_CAP=0.05`; tek çağrı, eşzamanlılık 1, 8.192 token bütçesi, `deepseek-v4.1-flash`, reasoning `low`.
- Sonuç: **PASS** — HTTP 200, `synthesis=llm`, `synthesisProvider=evren`, dolu nihai yanıt.
- İstenen üç belge başlığı kaynak listesinde doğrulandı; yanıt kaynakları ve ifade kaynakları boş değil.
- Model koşusu kaydında tam bir çağrı, `output_valid=true` ve gerçek ücret sınırın altında.
- Gerçek sağlayıcı akış tanısı: 3.429 prompt token, 3.595 completion token (3.140 reasoning), 151.417 ms, **0,0202 CR**.
- 0,05 CR test üst sınırı aşılmadı. Bu sonuç canlı sağlayıcıyla ölçüldü; gerçek müşteri verisi kullanılmadı.

Bu sonuç, 5 Aralık notundaki R2 belirsizliğini günceller: belge erişimi ve canlı LLM sentezi artık tek seferlik kontrollü kabulde doğrulandı. Tüm müşteri sistemlerinin/ERP uçlarının entegrasyonunu veya üretim ortamına dağıtımı kanıtlamaz.
