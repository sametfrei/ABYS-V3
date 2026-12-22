# ABYS Dağıtım Runbook'u

Amaç: "sunucuda yeni sürüm görünmüyor" tartışmasını bitirmek. Her dağıtımda
çalışan commit **kanıtlanır**, tahmin edilmez.

## 1. Sürüm parmak izi (tek doğruluk kaynağı)

Derleme sırasında commit SHA'sı gömülür ve `/api/health` üzerinden okunur:

```bash
curl -s https://SUNUCU/api/health | jq '.build'
# { "commit": "5f4757a…", "builtAt": "2026-11-21T…Z" }
```

- Yerel/`next build`: SHA `git rev-parse HEAD`'den okunur.
- Docker imajı: `.git` imaja kopyalanmaz, SHA `--build-arg GIT_SHA=` ile verilir.

`build.commit` beklenen commit değilse, sunucu o sürümü **çalıştırmıyor**.
Ekranlara bakıp tahmin yürütmeye gerek yok.

Önemli: SHA **derleme anında gömülür**. Çalışan `.next` dizinini `BUILD_SHA=...`
ortam değişkeniyle başlatmak eski SHA'yı değiştirmez; her commit için yeniden
`npm run build` (Docker'da `--build`) gerekir.

Hazır kapı:

```bash
node scripts/verify-deploy.mjs --base=https://SUNUCU --expect=origin
# 0 eşleşti · 1 commit uyuşmuyor · 2 sağlık hatası · 3 kullanım hatası
```

## 2. Veritabanı backend seçimi

Yerel/demo kurulumunda dosya tabanlı PGlite varsayılandır. Üretimde yönetilen PostgreSQL için:

```bash
ABYS_DB_BACKEND=postgres
ABYS_DATABASE_URL=postgresql://ABYS_USER:...@DB_HOST:5432/ABYS_DB
PGSSLMODE=require
ABYS_DB_POOL_MAX=10
ABYS_DB_CONNECT_TIMEOUT_MS=5000
ABYS_DB_IDLE_TIMEOUT_MS=30000
```

- `ABYS_DATABASE_URL` önceliklidir; yoksa `DATABASE_URL` okunur.
- `PGSSLMODE=require` TLS'i zorunlu kılar. Sertifika doğrulamasını kapatmak gerekiyorsa yalnızca sağlayıcının gereksinimi doğrulandıktan sonra `PGSSL_REJECT_UNAUTHORIZED=false` kullanın.
- Pool en az iki bağlantı tutar: migration advisory lock bağlantısı ile migration transaction bağlantısı birbirinden ayrıdır.
- Migration'lar transaction içinde uygulanır; PostgreSQL modunda uygulama örnekleri arası session advisory lock kullanılır.
- **Satır düzeyi güvenlik (kurum ayrımının ikinci katı):** PostgreSQL modunda `org_id` taşıyan her tabloya migration turunun sonunda RLS politikası uygulanır; istek, oturum/API anahtarı/webhook doğrulandığı anda tek kuruma bağlanır. Uygulama kullanıcısı `SUPERUSER` veya `BYPASSRLS` ise üretim sunucusu açılmaz. Kullanıcıyı şöyle oluşturun: `CREATE ROLE abys LOGIN PASSWORD '…' NOSUPERUSER NOBYPASSRLS; CREATE DATABASE abys OWNER abys;`
- Bağlantı doğrudan ya da **oturum modlu** havuz olmalıdır; işlem (transaction) modlu PgBouncer/pooler adresi kullanılmaz (kurum kapsamı ve migration kilidi oturum düzeyindedir).
- RLS kapsamı dışındaki tablolar kuruma ait veri taşımaz (kur bültenleri, dış API önbelleği) veya kurum listesinin kendisidir (`organizations`).
- DB kullanıcısına migration DDL yetkisi ve çalışma zamanı DML yetkisi gerekir. Secret'ı repoya veya loglara koymayın.
- Migration 18 henüz uygulanmamış veritabanlarında `ABYS_MIGRATION_18_APPROVED=true` açık onayı ister. 28 Kasım 2026 itibarıyla Mac üzerindeki `.data/abys-db` yerel veritabanına onaylı migration uygulanmış ve sağlık kontrolünde `schemaReady=true` doğrulanmıştır; uzak production PostgreSQL henüz kurulmamıştır.

**Sınır:** Bu adaptör ve sözleşme testleri eklendi; bu repo çalışmasında canlı/managed PostgreSQL sunucusuna bağlantı yapılmadı. Üretime almadan önce staging PostgreSQL üzerinde migration, rollback, TLS, pool exhaustion ve restore kabul testlerini çalıştırın.

## 3. Docker ile dağıtım (desteklenen yol)

```bash
cd /srv/ABYS-V3            # sunucudaki gerçek checkout
git fetch origin
git checkout main
git reset --keep origin/main   # yerel değişiklik yoksa; YIKICI DEĞİL, önce git status
GIT_SHA=$(git rev-parse HEAD) BUILD_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ) \
  docker compose up -d --build --force-recreate
curl -s http://127.0.0.1:3000/api/health | jq '.build'
```

> **En sık hata:** `docker compose up -d` **imajı yeniden derlemez.**
> Kod güncellenir, eski imaj çalışmaya devam eder. `--build` zorunludur.
> `--force-recreate` olmadan da eski konteyner ayakta kalabilir.

### İnternete açılış (HTTPS)

Uygulama portu yalnızca `127.0.0.1`'e bağlıdır; dışarıya Caddy (HTTPS, otomatik sertifika) açılır. Alan adının A kaydı sunucuyu göstermeli, 80 ve 443 açık olmalıdır. Sunucudaki `.env`:

```bash
ABYS_DOMAIN=abys.ornek.com
ABYS_TRUSTED_ORIGINS=https://abys.ornek.com
ABYS_TRUST_PROXY=1
ABYS_MFA_ENCRYPTION_KEY=   # openssl rand -hex 32 — yedekleyin; kaybolursa kullanıcılar kurtarma koduyla girer
```

```bash
docker compose --profile public up -d --build
```

`ABYS_TRUSTED_ORIGINS` genel bir adres içerdiğinde üretim sunucusu; https olmayan adres, `AUTH_COOKIE_SECURE=false`, eksik `ABYS_TRUST_PROXY` veya eksik MFA anahtarıyla **açılmaz**. HSTS bu durumda kendiliğinden gönderilir.

**İki adımlı doğrulama:** Ayarlar sayfasından açılır. İnternete açık kurulumda `owner` ve `sys_admin` hesapları kurulumu tamamlamadan panele giremez (`ABYS_REQUIRE_ADMIN_MFA=1/0` ile zorlanabilir/kapatılabilir). Telefonunu ve kurtarma kodlarını kaybeden kullanıcıyı başka bir yönetici Ayarlar → Kullanıcılar'dan sıfırlar. Tek yönetici kilitlenirse sunucuda, kimliği doğrulandıktan sonra: `DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE email = '…');` (önce `SET abys.org_scope = '*';`). SSO ile girişte ikinci adım kimlik sağlayıcının sorumluluğundadır.

**Giriş denemesi sınırı** veritabanında tutulur (hesap başına 15 dakikada 5); yeniden başlatma veya birden çok örnek sınırı sıfırlamaz.

### Ters proxy, CSRF ve webhook güvenlik ayarları

| Değişken | Ne zaman | Davranış |
|---|---|---|
| `ABYS_TRUSTED_ORIGINS` | Uygulama bir alan adı / ters proxy arkasındaysa **zorunlu** (ör. `https://abys.ornek.com`) | Durum değiştiren `/api` isteklerinde (POST/PUT/PATCH/DELETE) yalnızca bu origin'ler kabul edilir; Host başlığına bakılmaz. Tanımsızsa yalnızca sunucunun gördüğü `protokol://Host` ile birebir aynı origin kabul edilir; proxy Host'u değiştiriyorsa tarayıcı istekleri **403 `origin_not_trusted`** alır (güvenli tarafta kalır). |
| `ABYS_TRUST_PROXY` | Yalnızca güvenilen proxy `X-Forwarded-*` ekliyorsa `1` | IP hız sınırı ve (liste yoksa) origin hesabı `X-Forwarded-For/Host/Proto` kullanır. Doğrudan yayında `0` kalmalı. |
| `BITRIX24_WEBHOOK_TOKEN` + `BITRIX24_WEBHOOK_ORG_ID` | Bitrix24 giden webhook'u kullanılacaksa ikisi birlikte | Token tek kuruma bağlıdır. `?orgId=` farklıysa **403**, `BITRIX24_WEBHOOK_ORG_ID` tanımsızsa **503** (olay işlenmez). Kurum kimliği `organizations.id` değeridir; gerçek değer yalnızca sunucu ortamına yazılır, repoya girmez. |
| `ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY` | Gelen ABYS webhook'u etkinleştirilmeden önce zorunlu | AES-256-GCM için 32 bayt (64 hex karakter) anahtar. `openssl rand -hex 32` ile bir kez üretin, secret manager'da saklayıp yedekleyin. `webhook_secrets.secret` yeni kayıtlar için `enc:v1:` envelope olarak şifrelenir; eski düz metin kayıt ilk kullanımda şifrelenir. Anahtar yoksa/yanlışsa webhook yapılandırma ve alım uçları **503** ile fail-closed olur. Anahtar kaybedilirse kayıtlı sırlar çözülemez; anahtarı değiştirmeden önce kontrollü yeniden şifreleme/rotasyon gerekir. |

Makine uçları (`/api/webhook/<orgId>`, `/api/integration/events`,
`/api/integrations/bitrix24/events`) çerez kullanmaz; imza / API anahtarı /
uygulama token'ı ile doğrulandıkları için Origin kontrolünden muaftır.
Tarayıcı dışı istemciler (curl, sunucu-sunucu) Origin göndermediğinde kabul
edilir; tarayıcı `Sec-Fetch-Site: cross-site|same-site` gönderirse reddedilir.

### Docker Compose: kalıcı DB ve migration kabulü

`docker-compose.yml`, aşağıdaki değişkenleri `abys` konteynerine aktarır:

- PGlite varsayılanı için `ABYS_DB_BACKEND` boş bırakılır; veriler `abys-data` volume'unda kalır.
- Yönetilen PostgreSQL için secret store'da `ABYS_DB_BACKEND=postgres`, `DATABASE_URL` ve `PGSSLMODE=require` tanımlayın. Sertifika doğrulaması varsayılan olarak açıktır; sağlayıcı gerektirmedikçe `PGSSL_REJECT_UNAUTHORIZED=false` kullanmayın.
- Havuz sınırları için `ABYS_DB_POOL_MAX`, `ABYS_DB_CONNECT_TIMEOUT_MS` ve `ABYS_DB_IDLE_TIMEOUT_MS` isteğe bağlıdır.
- Compose, `ABYS_MIGRATION_MODE=startup` değerini varsayılan yapar. Böylece boş volume'da veritabanı ve onaysız migration'lar uygulama açılırken hazırlanır; salt-okunur `/api/health` uç noktasının DB oluşturmasını beklemez. İhtiyaç halinde `ABYS_MIGRATION_MODE=manual` ile migration'ları ayrı yönetebilirsiniz.
- Yeni veritabanında Migration 18 bekliyorsa operatör önce yedek/restore planını doğrulayıp migration'ı açıkça onaylamalıdır. Bunun için yalnızca tek başlatmada `ABYS_MIGRATION_18_APPROVED=true docker compose up -d --force-recreate` çalıştırın. `/api/health` `schemaReady=true` ve `pendingMigrations=[]` döndürdüğünde normal `docker compose up -d --force-recreate` komutuyla servisi yeniden oluşturup onay değişkenini kaldırın. Bu değişkeni sürekli açık bırakmayın; sonraki onay gerektiren migration'ları otomatik uygulama riskini doğurur.
- Compose healthcheck yalnızca HTTP 200'ü değil, `ok=true` ve `schemaReady=true` koşullarını da arar. Bekleyen onay migration'ı olan bir örnek bilerek `unhealthy` kalır; bu durum güvenlik kapısının çalıştığını gösterir.

İlk sistem yöneticisi kurulumu için `ABYS_BOOTSTRAP_TOKEN` değerini aynı secret store üzerinden aktarın; `/setup` tamamlandıktan sonra secret'ı kaldırın. Hiçbir gerçek anahtarı Compose dosyasına veya repoya yazmayın.

## 4. Node ile dağıtım (Docker yoksa)

```bash
cd /srv/ABYS-V3
git fetch origin && git checkout main && git reset --keep origin/main
npm ci
npm run build
npm run start -- -p 3000     # pm2/systemd altında: pm2 restart abys
```

`next start` **yeni** `.next` dizinini okur; build sonrası süreç yeniden
başlatılmazsa eski build bellekte kalır. `pm2 restart abys` veya
`systemctl restart abys` şart.

Kontrol:

```bash
ps -Ao pid,etime,command | grep -i "[n]ext\|[s]erver.js"
ss -ltnp | grep -E ':3000|:3100'
```

## 4a. Zamanlanmış konnektör senkronu (tetikleyici zorunlu)

Zamanlanmış senkron kendiliğinden çalışmaz. Aşağıdakilerden **biri** yapılandırılmalıdır:

- **Uygulama içi (tek sunucu / basit kurulum):** `ABYS_INPROCESS_SCHEDULER=1`
  (isteğe bağlı `ABYS_SCHEDULER_INTERVAL_SECONDS`, 15–3600, varsayılan 60). Sunucu
  açılışında `src/instrumentation.ts` zamanlayıcıyı başlatır; `next build` sırasında başlamaz.
  Birden çok örnek güvenlidir: her konnektör veritabanında atomik olarak talep edilir.
- **Dış cron:** `ABYS_SCHEDULER_TOKEN` tanımlayın ve dakikada bir çağırın:

  ```bash
  curl -fsS -X POST -H "Authorization: Bearer $ABYS_SCHEDULER_TOKEN" \
    "https://SUNUCU/api/connectors/scheduler/run?limit=5"
  ```

Doğrulama: Operasyon ekranı → Konnektörler satırı zamanlayıcı modunu gösterir. Mod "yapılandırılmadı"
iken zamanlanmış konnektör varsa satır "Kısmi" olur.

## 5. Dağıtım sonrası kabul testi

1. `curl -s .../api/health | jq '.build.commit'` == `git rev-parse origin/main`
2. `/api/health` → `ok:true`, `db:"up"`
3. Giriş yapılır, şu ekranlar açılır: Executive Command Center, dashboard +
   karar kanıtı, tahmin şeffaflığı, aksiyon yürütme durumu, Bitrix24 bağlayıcı
   senkron durumu, veri kalitesi paneli, TR/EN dil değiştirici.
4. Ters proxy doğru porta bakıyor mu: `curl -sI https://SUNUCU/ | head -1`.
5. CSRF ayarı: tarayıcıdan giriş yapılabiliyor olmalı (403 `origin_not_trusted`
   görülüyorsa `ABYS_TRUSTED_ORIGINS` genel adresle ayarlanmamıştır). Negatif
   kontrol: `curl -s -X POST -H 'Origin: https://baska-site.example' https://SUNUCU/api/auth/logout`
   → 403.

## 6. Geri alma

```bash
git checkout <önceki-sha> && GIT_SHA=<önceki-sha> docker compose up -d --build
```

Veri volume'u (`abys-data`) dağıtımdan bağımsızdır; imaj değişimi veriyi silmez.

### 6a. PGlite soğuk yedek, doğrulama ve geri yükleme (`npm run db:backup`)

PGlite tek süreçlidir ve sıcak kopyası tutarsız olabilir. Bu yüzden yedek ve geri yükleme yalnızca DB dizinini kullanan sunucu **durdurulduktan sonra** yapılır. `--server-stopped` bayrağı, operatörün sunucuyu durdurduğunu beyan etmesidir. Hedef her zaman `ABYS_DB_DIR` ile açıkça verilir. `DATABASE_URL`/`ABYS_DATABASE_URL` tanımlıysa araç reddeder (exit 2): yönetilen PostgreSQL için sağlayıcının anlık görüntüsü veya `pg_dump` kullanılır.

```bash
export ABYS_DB_DIR=/yol/abys-db            # sunucu durdurulmuş olmalı
npm run db:backup -- --backup  --server-stopped --out /yedekler/abys-db-$(date +%Y%m%d-%H%M%S)
npm run db:backup -- --verify  --from /yedekler/abys-db-20261207-010000
npm run db:backup -- --restore --server-stopped --from /yedekler/abys-db-20261207-010000
```

- `--backup`: dizini kopyalar, kaynak ile kopyanın dosya başına sha256 + boyut manifestini karşılaştırır, kopya sırasında kaynağın değişmediğini doğrular ve `<yedek>.manifest.json` yazar. Yedek kökü ve alt dizinleri `0700`, dosyaları ve manifest `0600` olur (yalnız sahibi okur). Doğrulanamayan yarım yedek silinir; kaynak DB'ye dokunulmaz. Var olan yedeğin üzerine yazmaz. DB dizininin içine yedek almaz.
- `--verify`: yedeği manifestle yeniden karşılaştırır. Eşleşmezse exit 1 döner.
- `--restore`: önce yedeği doğrular; bozuk yedekte DB'ye hiç dokunmadan exit 1 döner. Mevcut DB'yi silmez, `<db>.pre-restore-<zaman>` adıyla kenara alır. Sonra yedeği yerine kopyalar ve manifestle doğrular. Kopya veya doğrulama başarısız olursa yarım hedefi siler ve kenara alınan DB'yi atomik rename ile geri koyar. Önceki DB yoksa yarım hedef temizlenir. Geri dönüş sonucu stderr'e yazılır (`restored_previous` / `removed_partial` / `failed`). Geri yüklemeyi sunucuyla aynı kullanıcıyla çalıştırın; yedek dosyaları `0600` olduğundan başka kullanıcı okuyamaz.
- Kaynak DB'de, kopyada, yedek kökünde veya geri yükleme kaynağında sembolik bağlantı ya da özel dosya (FIFO, soket, aygıt) varsa işlem hiçbir şey yazmadan durur (exit 1). Bağlantılar izlenmez (`lstat`), kapsama denetimleri gerçek yollarla (`realpath`) yapılır. Böylece ağaç dışındaki dosyalar okunmaz ve izinleri değiştirilmez.
- Çıktı yalnızca dosya sayısı, bayt ve özet hash içerir. Veri, bağlantı dizesi veya sır yazdırılmaz.
- Çıkış kodları: 0 başarılı, 1 doğrulama/işlem hatası, 2 kullanım hatası.
- Önerilen sıra: sunucuyu durdur → `--backup` → (migration/güncelleme) → sunucuyu başlat → `/api/health` kontrolü. Sorun çıkarsa: sunucuyu durdur → `--restore` → eski build ile başlat.
- Docker volume'ünde çalışıyorsanız aracı servis durdurulmuşken aynı volume'ü bağlayan tek seferlik bir konteynerde çalıştırın.

**PGlite ile yönetilen PostgreSQL ayrımı**

| Backend | Yedek | Geri yükleme | Sorumlu |
|---|---|---|---|
| PGlite (`ABYS_DB_DIR`, masaüstü ve tek sunuculu kurulum) | `npm run db:backup -- --backup --server-stopped --out …` (sunucu durdurulmuş) | `npm run db:backup -- --restore --server-stopped --from …` | ABYS operatörü |
| Yönetilen PostgreSQL (`DATABASE_URL`/`ABYS_DATABASE_URL`) | Sağlayıcının otomatik yedeği ve PITR/anlık görüntüsü; ek olarak `pg_dump --format=custom` | Sağlayıcı konsolundan PITR/anlık görüntü veya `pg_restore` ile **yeni** bir veritabanına; doğrulandıktan sonra bağlantı değiştirilir | Veritabanı sahibi / sağlayıcı |

`db:backup` yönetilen PostgreSQL hedefini bilerek reddeder. Sağlayıcı yedeğinin saklama süresi, şifreleme, PITR penceresi ve geri yükleme provası üretimden önce sağlayıcı tarafında yapılandırılıp kanıtlanmalıdır. Bu repo henüz yönetilen bir PostgreSQL'e bağlanmadı; bu adım dış bağımlılıktır.


## 7. GitHub Actions doğrulaması ve Container Registry yayını

`.github/workflows/ci-release.yml` ana dal push'larında ve PR'larda şu kapıları
çalıştırır: Node 22 `npm ci`, `docker compose config --quiet`, ESLint, TypeScript,
izole test veritabanlarında Migration 18 hiyerarşi testleri dahil Vitest (gerçek
EVREN tanılama dosyası hariç), üretim bağımlılık denetimi ve standalone üretim
derlemesi. Main push sonrasında yayımlanan imaj, ayrı bir geçici Docker
konteynerinde sağlık/SHA/şema/ilk-kurulum smoke testinden geçer. Migration 18 onay
değişkeni yalnızca bu CI job'ının geçici test süreci içindir; hiçbir canlı DB
bağlantısı veya üretim sırrı iş akışına aktarılmaz.

Ana dala push'ta doğrulama başarılı olursa Docker imajı şu iki etiketle GHCR'ye
yayınlanır:

- `ghcr.io/sametfrei/abys-v3:latest`
- `ghcr.io/sametfrei/abys-v3:<tam-commit-sha>`

İmaj build sırasında `GIT_SHA` ve `BUILD_TIME` ile damgalanır; BuildKit cache,
provenance ve SBOM çıktısı etkinleştirilir. Kullanılan üçüncü taraf Actions
sürümleri tam commit SHA'larına sabitlenmiştir.

**Önemli:** GHCR imajının yayınlanması uygulamayı bir sunucuda başlatmaz. Paket
erişimi başlangıçta GHCR varsayılan görünürlüğüne tabidir; sunucudan private
imaj çekilecekse `read:packages` erişimi gerekir. Public runtime için ayrıca
sunucu/hosting, yönetilen PostgreSQL, domain, TLS ve sır yönetimi yapılandırılmalıdır.

## 8. Boş veritabanında ilk kurum ve sistem yöneticisi

Yeni/boş bir ABYS veritabanında ilk kullanıcıyı oluşturmak için `/setup` kullanılır.
Bu bir açık kayıt ekranı değildir:

1. Sunucuya ait `ABYS_BOOTSTRAP_TOKEN` en az 32 UTF-8 bayt olmalıdır. Rastgele token üretmek için `openssl rand -base64 32` kullanın; değeri yalnızca sunucu secret store veya yerel `.env.local` içinde tutun, repoya koymayın.
2. `/setup` sayfası yalnızca sunucu token'ı tanımlı, migration onayları beklemeyen, henüz kurum/kullanıcı satırı bulunmayan DB'de açılır.
3. Form ilk kurumu ve tek `sys_admin` hesabını oluşturur. Kurum, kullanıcı, audit olayı ve tek-seferlik kilit tek transaction içindedir. Parola scrypt ile hash'lenir; açık parola saklanmaz veya loglanmaz.
4. `initial_admin_bootstrap` kilidi tamamlandıktan sonra trigger üzerinden silinemez veya tekrar açılamaz. Aynı anda gelen kurulum isteklerinden yalnızca biri başarılı olabilir.
5. Kurulum bitince `/setup` kapanır. Yeni kullanıcılar daha sonra oturum açmış `sys_admin` tarafından Kullanıcı Yönetimi üzerinden oluşturulur.

Örnek yerel hazırlık: `cp .env.example .env.local`, ardından `ABYS_BOOTSTRAP_TOKEN=<rastgele-değer>` satırını kendi secret'ınızla doldurun. Docker Compose bu değişkeni kapsayıcıya aktarır.
Üretimde token'ı platformun secret manager'ında tanımlayın ve kurulumdan sonra token'ı secret store'dan kaldırın. Veritabanındaki tamamlanmış kilit, secret kaldırılmadan önce kurulumu kalıcı olarak kapatır.

Kurulum API'si JSON request body sınırı 16 KiB'dir; fazla büyük gövde token
kontrolünden önce HTTP 413 ile reddedilir. Başarısız token denemeleri hız
sınırlayıcıya yazılır. Token URL parametresine veya loglara konulmamalıdır.


## Üretim açılış yapılandırma kapısı

`NODE_ENV=production` altında Next.js Node.js sunucusu açılırken `src/instrumentation.ts`,
veritabanı migration'larından önce `src/lib/startup-preflight.ts` doğrulamasını çalıştırır.
Açıkça seçilmiş bir AI sağlayıcısının zorunlu ayarı eksikse, AI politika değeri
geçersizse, OIDC'nin dört ayarı kısmi bırakılmışsa veya migration modu yanlış yazılmışsa
sunucu başlatılmaz. Böylece uygulama hazır görünüp ilk yönetici/AI isteğinde hata vermez.

- `CLOUD_ONLY`: `GEMINI_API_KEY` zorunlu.
- `EVREN_ONLY`: `EVREN_API_KEY` zorunlu.
- `OPENAI_COMPATIBLE`: `AI_OPENAI_BASE_URL` (mutlak HTTP(S), URL içine kullanıcı bilgisi gömülmeden) ve `AI_OPENAI_MODEL` zorunlu.
- OIDC etkinleştirilecekse `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI` birlikte verilmelidir.
- `ABYS_MIGRATION_MODE` yalnızca `auto`, `startup` veya `manual` olabilir.
- `ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY` verilmişse tam 32 baytlık 64 karakter hex olmalıdır.
- `ABYS_BOOTSTRAP_TOKEN` verilmişse en az 32 karakter olmalıdır.

Kontrol sır değerlerini loglamaz. Geliştirme ve test sunucularında bu üretim kapısı
çalışmaz. Anahtarların kendisini `.env`, repoya veya uygulama loguna koymayın; üretimde
secret manager / ortam değişkeni kullanın.


### Üretim yapılandırmasında güvenli varsayımlar

- \`AI_POLICY=CLOUD_ALLOWED\` veya \`CLOUD_ONLY\` ise \`GEMINI_API_KEY\` açılışta zorunludur; \`EVREN_ONLY\` için \`EVREN_API_KEY\` zorunludur.
- Üretimde \`DEMO_DETERMINISTIC\` varsayılan olarak reddedilir. Yalnızca gerçek müşteri verisi kullanılmayan, bilinçli bir demo dağıtımında \`ABYS_ALLOW_DEMO_AI=1\` ile açılabilir.
- \`ABYS_DB_BACKEND\` yalnızca \`pglite\` veya \`postgres\` olabilir; yazım hatası PGlite'a sessiz geri dönüşe neden olmaz.
- Üretimde PostgreSQL seçilmişse geçerli bağlantı URL'si, \`PGSSLMODE=require\` ve sertifika doğrulaması zorunludur. \`PGSSL_REJECT_UNAUTHORIZED=false\` reddedilir.
