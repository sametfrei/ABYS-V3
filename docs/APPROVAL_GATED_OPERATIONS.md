# Açık insan onayı gerektiren işlemler — hazırlık ve runbook

Bu belge **hiçbir işlemi uygulamaz**; onay gelirse nasıl, hangi ön koşul ve doğrulamayla yapılacağını tanımlar.
Uygulanmamış olanlar uygulanmış gibi gösterilmez.

## 1. Migration 18 (organizasyon hiyerarşisi: grup/şirket/şube)
**Durum:** gerçek/yerel kullanıcı veritabanına UYGULANMADI. Onay değişkeni verilmedikçe uygulanmaz
(`ABYS_MIGRATION_18_APPROVED`). Etkisi: `/api/organizations*` ve Yönetim Merkezi "Mağaza ağı" kartı şimdilik "onay bekliyor"
der (bilinçli).

**Kod/test hazırlığı (mevcut):** CI "Approved Migration 18 hierarchy tests in isolated test DB" adımı onaylı migration'ı
izole veritabanında çalıştırıp hiyerarşi testlerini geçiriyor; onaysız durumda uygulanmadığı `tests/migration-*.test.ts` ve
`/api/health` testleriyle doğrulanıyor.

**Onay verilirse adımlar (operatör):**
1. Hedef veritabanının yedeğini alın ve **geri yüklemeyi doğrulayın** (PGlite: `.data/abys-db` dizin kopyası; PostgreSQL: dump+restore denemesi).
2. Servisi durdurun; tek başlatma için `ABYS_MIGRATION_18_APPROVED=true` verin.
3. `/api/health` → `schemaReady=true`, `pendingMigrations=[]` doğrulayın.
4. Değişkeni **kaldırın** ve servisi yeniden oluşturun (sürekli açık bırakılmaz).
5. Doğrulama: kurum sayısı/kullanıcı sayısı öncesiyle aynı; `npm run smoke:e2e`; Mağaza ağı kartı açılıyor.
**Geri alma:** yedeği geri yükleyin (migration geri alma betiği yoktur; yıkıcı değildir ancak şema değişir).

## 2. Dört göz kuralı (hazırlayan ≠ onaylayan)
**Durum:** UYGULANMADI; politika izinsiz değiştirilmedi. Mevcut: karar, kararı veren kullanıcı adına kayıtlıdır;
yürütme niyeti ve KPI tanım onayında ayrı onaylayan zorunluluğu yoktur.

**Onay verilirse önerilen tasarım (kod yazılmadı):**
- Politika bayrağı (kurum bazlı, varsayılan KAPALI) → kapalıyken mevcut davranış birebir korunur (geriye uyumlu).
- Kapsam: (a) yürütme niyeti (`action_execution_intents`), (b) KPI tanım onayı, (c) yüksek etkili karar kabulü eşiği.
- Kural: hazırlayan `actor_id` ≠ onaylayan `actor_id`; tek kişilik kurumda (yalnız bir yetkili) açık "istisna + denetim" yolu.
- Denetim: hazırlayan, onaylayan, zaman, gerekçe `audit_events` zincirine yazılır; reddedilen/bekleyen durumlar ayrıdır.
- Test planı: aynı kullanıcı onay → 403; farklı yetkili → 200; bayrak kapalı → mevcut testler değişmeden geçer; tenant sızıntısı yok.
- Kullanıcıya sorulması gereken kararlar: hangi eylemler kapsama girer, tek kişilik kurum istisnası, eşik değeri.

## 3. Üretim dağıtımı
**Durum:** YAPILMADI. CI her `main` commit'i için imajı GHCR'a yayımlıyor ve yayımlanan imajı smoke testten geçiriyor;
canlıya alma ayrı onay ister.

**Dağıtım öncesi kontrol listesi:** `docs/DEPLOYMENT.md` (sürüm parmak izi, DB backend, Docker Compose, geri alma);
ortam: `ABYS_TRUSTED_ORIGINS` (alan adı arkasında ZORUNLU), `ABYS_TRUST_PROXY`, `ABYS_BOOTSTRAP_TOKEN` (ilk kurulum),
`BITRIX24_WEBHOOK_ORG_ID` (Bitrix24 gelen webhook'u kullanılacaksa), `ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY` (ABYS imzalı webhook kullanılacaksa; 32 bayt hex, secret manager'da yedekli), `ABYS_FX_PROVIDER` (kur), AI sağlayıcı değişkenleri; yedek/restore
planı; Migration 18 kararı; kabul testi (`docs/DEPLOYMENT.md` §5, CSRF negatif kontrolü dahil).

## 4. Canlı web sitesi ve ERP12
Ayrı hazırlık ve onay gerektirir; bu işlerde değişiklik yapılmadı. ERP12: `docs/ERP12_INTEGRATION.md`.
