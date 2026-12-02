# ABYS V1 — Tam Ürün Teslim ve Üretime Alma Planı

**Kapsam:** Tek bir ürün; çok sektörlü, kurumsal kullanıma hazır ABYS V1.
**Durum tarihi:** 2026-12-02.
**Ürün hedefi:** NACE tabanlı sektör paketleriyle farklı sektörlerde kullanılabilen, mevcut iş sistemlerinin üzerinde çalışan tam kapsamlı Executive Decision Intelligence platformu.

## 1. Ürün tanımı ve değişmez kapsam

ABYS; ERP, CRM, finans, İK, tedarik zinciri, operasyon ve diğer iş sistemlerinin üzerine kurulan, sağlayıcıdan bağımsız bir karar zekâsı katmanıdır. Bu sistemlerin yerine geçmez.

Ürün vaadi: **30 Seconds to Clarity.** Yönetici ilk ekranda karar vermesi gereken 3–5 önemli gelişmeyi, neden önemli olduklarını, dayandıkları kanıtı, olası etkileri ve uygulanabilir aksiyonu görür.

Sektör bağımsızlık, tek tip sektörsüz ekran anlamına gelmez. Tek ürün içinde:
- Ortak veri bağlantısı, tenant güvenliği, kanonik model, KPI yönetişimi, karar ve aksiyon yaşam döngüsü bulunur.
- Sektör ve alt sektör seçimi, o sektöre ait sorunları, KPI sözlüğünü, süreçleri, riskleri, maliyet sürücülerini ve çözüm araçlarını etkinleştirir.
- Aynı genel dashboard'u yalnızca sektör adını değiştirerek sunmak kabul edilmez.
- Sektörel genel bilgi, müşterinin kendi verisiyle karıştırılmaz. Her bulgu doğrulanmış kaynak, analitik çıkarım veya AI hipotezi olarak ayrılır.
- Kullanıcı verisi yoksa örnek veri açıkça örnek olarak etiketlenir; gerçek işletme sonucu gibi gösterilmez.
- LLM, kanıt ve deterministik hesapların yerine geçmez; bunları sınıflandırır, özetler, sorgular ve açıklar.

Ürün kapsamı veya teslim takvimi tek bir sektör ya da tenant ile sınırlandırılmaz.

## 2. Doğrulanmış kaynak tabanı

- Repository: sametfrei/ABYS-V3, branch main.
- Kaynak commit: 9508d2db6362094c11729051e0d17aa914f69694.
- GitHub Actions run 46882791179: **success**. Bu CI sonucu build ve test hattını doğrular; canlı üretim dağıtımı anlamına gelmez.
- Uygulama envanteri: 25 dashboard sayfası ve 121 API route'u (yerel kaynak ağacı sayımı).
- Sektörel kapsam kaydı: NACE Rev. 2 kapsamında 21 ana bölüm, 88 alt bölüm ve 10 odak alt sektör; 84 kendi dosyası, 12 benzer alt sektör dosyası, 2 gerekçeli kapsam dışı düğüm; 90 kaynak kaydı ve 17 çözüm aracı. Ayrıntı: docs/SECTOR_INTEL_COVERAGE.md. Kaynakların kayıtlı olması canlı erişim veya her kaynak için yeniden dağıtım lisansı anlamına gelmez.
- EVREN LLM sağlayıcısı uygulamaya bağlı ve 1 Aralık 2026'da gerçek API ile test edilmiş. Ayrıntı: docs/EVREN_LIVE_TESTS_2026-12-01.md.
- Yerel ürün anlık görüntüsü: 3101 health endpoint'i DB up, schemaReady true ve bekleyen migration yok bildiriyor; build SHA ad6c14ae30089578580286971acda96dca3587e9. Bu ayrı yerel test veritabanıdır.
- 3100 eski yerel uygulama ve mevcut kullanıcı verisiyle çalışıyor; bu teslim çalışmasında yeniden başlatılmadı veya değiştirilmedi. Sağlık yanıtında 2550697fab0c3499db804101c520d02e8265a57e görülüyor.
- 3102 eski bir yerel preview'dir ve health yanıtı Migration 18 için açık onay beklediğini bildirir. Bu migration otomatik uygulanmayacaktır.

## 3. Mevcut ürün kabiliyetleri ve kanıt seviyesi

| Alan | Mevcut durum | Üretim iddiası için kalan kanıt |
|---|---|---|
| Veri bağlantıları | Genel REST/OData, SQL ve CSV/XLSX/JSON bağlantı yolları; eşleme, doğrulama, tenant kapsamı, karantina ve senkron geçmişi testli | SAP, Oracle, Dynamics, Salesforce, ERP12 ve diğer gerçek tenant'larda canlı kimlik/endpoint ile doğrulama |
| Kanonik iş modeli | Çok kaynaklı kayıt, kaynak kimliği, referans bütünlüğü ve tenant-scoped semantic graph mevcut | Karmaşık sektörler ve gerçek kaynak şemaları üzerinde kapsama/kimlik çözümleme kabulü |
| Sektörel İstihbarat | NACE envanteri, sektör dosyaları, kaynak/kanıt modeli ve 17 çözüm aracı mevcut | Kaynak güncelliği, bot koruması, ticari lisans ve alt sektör derinliği için sürekli kalite süreci |
| KPI ve analitik | KPI yönetişimi, deterministik tahmin, anomali, senaryo, optimizasyon, karar kanıtı ve kalibrasyon yolları mevcut | Gerçek sektör verisinde model kalitesi, hata oranı ve segment bazlı backtest |
| LLM | EVREN OpenAI-uyumlu çıkarım sağlayıcısı ve provider policy mevcut; gerçek sentetik test çağrıları başarılı | Üretim anahtar yönetimi, güncel maliyet/limit, veri bölgesi ve müşteri veri aktarım politikasının onayı |
| Karar ve aksiyon | Karar defteri, onaylı execution intent, audit ve sonuç ölçüm yolları mevcut | Dört-göz onayı ve gerçek dış sistem write-back entegrasyonları ayrı release kapıları |
| Güvenlik | RBAC, tenant izolasyonu, CSRF, CSP, audit, hız sınırı ve kaynak doğrulaması testli | Üretim PostgreSQL, RLS/tenant davranışı, penetrasyon testi, SSO yaşam döngüsü ve operasyonel güvenlik kabulü |
| Platform | Docker/CI imaj yolu ve PostgreSQL adapter kodu mevcut | Yönetilen PostgreSQL'e gerçek bağlantı, TLS, migrate/rollback, backup/restore, monitoring ve incident runbook |
| Ticari SaaS | Kod taramasında abonelik/plan/entitlement/billing yaşam döngüsü doğrulanmış değil | Satış modeli, tenant provisioning, lisans/plan sınırları, ödeme/faturalama ve kullanım kotası kararı |

Bir özellik kodda bulunuyor diye tüm sağlayıcılarda, sektörlerde veya üretim koşullarında tamamlanmış sayılmaz. Her durum, kanıt sütunundaki kapsamla sınırlıdır.

## 4. AI ve model geliştirme çizgisi

İki ayrı model ailesi birlikte çalışır:
1. **LLM akıl yürütme katmanı:** EVREN üzerinden metin, özet, yapılandırılmış değerlendirme ve karar açıklaması. Sayısal gerçekler, onaylı KPI'lar ve sonuç ölçümleri deterministik/veri kaynaklı kalır.
2. **Sayısal/özel amaçlı modeller:** KPI tahmini, anomali, talep, stok, kapasite, risk ve sektörel tahminler. Her model için veri lisansı, tenant sınırı, zaman kesiti, backtest, kalibrasyon ve geri alma kaydı gerekir.

EVREN'in LLM çıkarım özelliği kullanılabilir ve ABYS sağlayıcı katmanına entegredir. 1 Aralık test kaydı LLM sohbeti ve ABYS içi risk analizini gerçek endpoint üzerinden doğrulamıştır. Bu kanıt, ABYS'ye ait bir LLM'in EVREN üzerinde fine-tune edildiği anlamına gelmez. EVREN portalındaki görüntü eğitimi ekranı da LLM fine-tuning kanıtı değildir. Desteklenen LLM eğitim görevi, veri şartları ve fiyatı authenticated portalda ayrıca doğrulanmadan LLM fine-tuning işi veya GPU rezervasyonu başlatılmayacaktır.

KPI Forecaster v1 şu anda yalnızca sentetik fixture ile doğrulanmış deneysel bir eğitim hattıdır. Gerçek, ticari kullanım hakkı bulunan ve zaman-kesiti doğru veriyle benchmark geçmeden üretim tahmin modeli diye sunulmayacaktır. Ayrıntı: docs/MODEL_TRAINING_PLAN.md.

## 5. Üretim release kapıları

| Kapı | Geçiş koşulu | Durum |
|---|---|---|
| Kaynak kalite kapısı | main commit, CI, test, lint, TypeScript ve production build yeşil | CI 9508d2d için başarılı; bu çalışma ağacında 1.702 test geçti/15 atlandı, 159 dosya geçti/2 atlandı, TypeScript, ESLint ve diff-check temiz. Bu değişikliklerle yerel production build tekrarlanmadı; çalışan 3100 uygulamasının Next build dosyaları korunuyor. |
| Ürün kapsam kapısı | Ürün anayasası ve NACE sektör kapsamı; eksik/benzer kapsam kullanıcıya açık | Kod ve kapsam envanteri mevcut; ürün çapı görsel/işlevsel kabul henüz tüm sayfalarda tamamlanmış değil |
| Veri bağlantısı kapısı | Birden çok vendor sınıfında gerçek kaynaklarla güvenli bağlantı, mapping ve veri soyu | Genel adaptör testli; canlı vendor doğrulaması bekliyor |
| LLM kapısı | EVREN model/limit/maliyet ayarı, üretim secret, tenant veri politikası ve hata/timeout davranışı | Geliştirme entegrasyonu testli; üretim ayarları ve ticari koşullar açık |
| Sayısal model kapısı | Her modelde izinli gerçek veri, frozen chronological holdout, mevcut baseline kıyası, kalibrasyon ve rollback | KPI Forecaster yalnızca sentetik testte; üretim adayı yok |
| Eylem yönetişimi kapısı | Onay matrisi, gerekirse hazırlayan≠onaylayan, idempotency, audit, telafi ve canlı vendor testi | Hazırlık akışı mevcut; dört-göz kararı ve canlı write-back açık |
| Güvenlik kapısı | Tenant/RBAC, SSO, sır yönetimi, CSRF/CSP, rate-limit, dış test/penetrasyon, log redaction | Kod testleri var; üretim ortamı kabul testleri eksik |
| Veri tabanı kapısı | Yönetilen PostgreSQL, TLS, migration lock, Migration 18 kararı, backup/restore ve rollback provası | PostgreSQL adapter kodu var; yönetilen ortam bağlı değil; Migration 18 onay bekliyor |
| Operasyon kapısı | Domain/TLS, secrets manager, monitoring, alerting, backup, incident/restore runbook, kapasite testi | Henüz üretim hedefi konfigüre edilmedi |
| Ticari ürün kapısı | Tenant açılışı, plan/entitlement, lisans, kullanım limiti, sözleşme, gizlilik ve destek süreci | Henüz doğrulanmış değil |

## 6. Bu çalışma ağacının doğrulaması (2026-12-02)

- EVREN sağlayıcı regresyon testi: 1 dosya / 6 test geçti.
- Tam Vitest: 159 test dosyası geçti, 2 atlandı; 1.702 test geçti, 15 atlandı; 0 başarısız.
- TypeScript (`tsc --noEmit -p .`): başarılı.
- ESLint (`npm run lint`): başarılı.
- `git diff --check`: başarılı.
- Yerel production build tekrar edilmedi. Ana kaynak ağacının `.next` çıktısı 3100'de çalışan eski uygulama ile ortak olduğundan üzerine yazılmadı. Baz alınan `9508d2d` CI üretim derlemesi başarılı; yeni commit için tekrar CI gereklidir.

## 7. Sıradaki mühendislik sırası

1. Kaynak ve AI yapılandırmalarını tek doğru model/profil kaynağına bağla; EVREN live-verified model varsayılanını koru.
2. V1 fonksiyonel kabul matrisini tüm modüller için API + gerçek tarayıcı akışlarına genişlet.
3. Sektör paketlerini, her alt sektörün veri gereksinimi/araç/kanıt/güncellik durumuyla doğrula; kapsamı olduğundan geniş gösterme.
4. Üretim veri tabanı ve deployment hedefi üzerinde Migration 18 dahil tüm migration'lar için onay/rollback planı oluştur; açık onay gerektiren migration'ı izinsiz çalıştırma.
5. Gerçek kaynak entegrasyonlarını least-privilege, read-only başlangıç ve tenant izolasyonu ile doğrula.
6. Sayısal model deneylerini lisansı onaylanmış, çok sektörlü ve metriklere göre ayrılmış veri setleriyle yap; sektörler ve farklı birimler tek skora karıştırılmaz.
7. Ticari SaaS/kurumsal dağıtım kararlarını (tenant, lisans, kullanım, sözleşme, destek) release paketine bağla.
8. Production deployment, restore/rollback, smoke, güvenlik ve operasyonel sign-off tamamlanmadan genel kullanıma açma.

## 8. Değişmez güvenlik ve ürün kuralları

- Hiçbir tenant verisi başka tenant'ın model eğitiminde veya çıkarımında açık yazılı izin olmadan kullanılamaz.
- Dış kaynak verisi kullanım, saklama, atıf ve türev model şartları doğrulanmadan ticari ürüne dahil edilmez.
- Gerçek işletme verisi, sentetik veri ve sektör genel bilgisi kullanıcı arayüzünde açıkça ayrılır.
- AI kaynak kaydı, KPI sonucu, nedensel kanıt veya gerçekleşmiş finansal etki uyduramaz.
- Dış sisteme yazma varsayılan olarak kapalıdır; onaylı ve denetlenebilir eylem olmadan çalıştırılmaz.
- Migration 18 ve diğer insan onayı gerektiren işlemler açık onay olmadan uygulanmaz.
- Yerel 3100, 3101 ve 3102 veritabanlarına bu release dokümantasyonu kapsamında müdahale edilmez.

**Gerçek durum:** ABYS geniş bir çok sektörlü ürün kod tabanına, EVREN LLM bağlantısına ve CI doğrulamasına sahip. Ancak canlı üretim ortamı, gerçek vendor bağlantıları, bütünsel ürün kabulü, ticari yaşam döngüsü ve gerçek veride doğrulanmış özel amaçlı model eğitimi tamamlanmış değildir. Bu doküman tam ürün hedefini tanımlar; mevcut eksikleri tamamlanmış göstermez.
