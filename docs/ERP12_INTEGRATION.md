# ERP12 entegrasyonu — hazırlık ve kurulum rehberi

**Durum (2026-12-22): SQL Server üzerinden doğrudan, salt okunur bağlantı çalışıyor.** Şema 2026-12-08'de tek bir gerçek
kurulumda gözlendi; satış toplamları ve stok miktarları işletme sahibince ERP12 raporlarıyla karşılaştırıldı (operatör beyanı).
Başka ERP12 sürümlerinde aynı şema doğrulanmadı. ABYS ERP12'ye **geri yazmaz**.

Masaüstünde **ABYS menüsü → "ERP12 bağlantısı…"** dört ayrı bağlantı kurar: ürünler, stok bakiyeleri, günlük satış özeti ve
günlük ürün satışları (`src/lib/connectors/templates/erp12-sqlserver.ts`). Ürün, stok ve satış **farklı bağlantılarda** durduğu
için birlikte okuyan her kod eşlemeyi `resolveSalesSource` (`src/lib/db/repos/sales-facts.ts`) ile yapmalıdır; yalnızca satış
bağlantısının kimliğiyle ürün aramak her zaman boş döner.

Bu kayıtlardan beslenen ekranlar: **Kâr Merkezi**, ana ekrandaki günün özeti, Öncelikler, Ask ABYS'nin ciro/ürün/stok
yanıtları, Maliyet Baskısı ve ERP Verileri. Hiçbiri dil modeli kullanmaz.

## Alternatif yol: dışa aktarım (dosya)
ERP12'den alınan CSV/Excel/JSON dışa aktarımları, mevcut **dosya konnektörü** hattından geçer (doğrulama → karantina →
kanonik kayıt → referans bütünlüğü → KPI/zekâ → sektör araçları → karar → sonuç takibi).

1. ERP12 sağlayıcısından/yetkili BT kişisinden şu raporların **anonimleştirilmiş örnek dışa aktarımını** isteyin: cari
   listesi, fatura, tahsilat, stok kartı, stok bakiyesi, sipariş ve sipariş satırı (ve varsa satın alma siparişi).
2. `config/erp12-file-import.example.json` şablonunu (durum: `UNVERIFIED_TEMPLATE`) gerçek sütun adlarıyla güncelleyin.
   Soldaki kanonik alan adları sabittir; sağdaki kaynak sütun adları **yer tutucudur**.
3. **Dashboard → Konnektörler**'de her varlık için "Dosya içe aktarma" konnektörü oluşturun (varlık, kimlik sütunu,
   alan eşlemesi) ve dosyayı yükleyin. Karantinaya alınan satırlar **Veri Kalitesi** ekranında nedenleriyle görünür.
4. Sıra önemli değildir: referanslar (fatura→cari, tahsilat→fatura, satır→sipariş/stok) başka konnektörden sonradan
   gelebilir; çözülmeyenler "sarkan referans" veri kalitesi kaydı açar ve karşılık gelince otomatik kapanır.
5. Sektör Araçları'nda **"Bağlı veriyle çalıştır"** (dosya yüklemeden) kullanın. Karar sonrası yeni dışa aktarım yüklendiğinde
   sonuç otomatik ölçülür (başlangıç analizi de bağlı veriyle yapılmışsa).

Hangi araç hangi varlığı ister: `src/lib/sector-intel/connected-data.ts` (ticari araçlar) ve `connected-data-ops.ts`
(`OPS_REQUIREMENTS`). Eksik alan olursa analiz uydurma yapmaz; hangi alanın eksik olduğunu söyler.

## Doğrudan bağlantı için gerekenler (kullanıcı/sağlayıcıdan)
Aşağıdakilerden **biri** gerekir; hiçbiri tahmin edilmeden başlanmaz:
1. Resmî API/web servis dokümantasyonu + **salt okunur** entegrasyon hesabı → REST/OData konnektörü veya özel adaptör.
2. Veritabanı motoru ve sürümü + **yalnızca SELECT** yetkili hesap + onaylı tablo/görünüm tanımları → SQL konnektörü
   (PostgreSQL / SQL Server / MySQL desteklenir). Bağlantı dizesi koda/repoya yazılmaz; ortam değişkeni adıyla verilir.
3. Belgelenmiş otomatik dışa aktarım biçimi (zamanlanmış dosya bırakma) → dosya konnektörü + yükleme otomasyonu.

Ayrıca: kurulumun ağ erişimi (ABYS sunucusundan ERP12 sunucusuna), kapsam (hangi şube/depo), hangi para birimleri
(yabancı para birimli kayıtlar için bkz. `docs/FX_CONVERSION.md`) ve kişisel veri minimizasyonu (çalışan adı yerine sicil kodu).

## Doğrulama kontrol listesi (gerçek bağlantı kurulunca)
- [ ] Bağlantı testi 50 örnek kayıt ve şema alanlarını döndürüyor (veri yazmadan).
- [ ] Alan eşlemesi onaylandı ve sürümlendi; karantina oranı kabul edilebilir.
- [ ] Aynı veri ikinci kez içe aktarılınca kayıt/KPI çoğalmıyor (idempotent).
- [ ] Referanslar çözülüyor (Veri Kalitesi'nde açık "sarkan referans" yok veya açıklanmış).
- [ ] Sektör araçları bağlı veriyle çalışıyor; sonuçlar ERP raporlarıyla elle karşılaştırıldı (toplam alacak, stok, ciro).
- [ ] Yabancı para birimli kayıtlarda kur kaynağı ve bülten tarihleri doğrulandı.
- [ ] Kurum izolasyonu: başka kurum bu verileri göremiyor (tenant testi).

## Kendi kendini denetleme
- Kâr Merkezi, son 30 kapanmış günün her birinde ürün satırlarının toplamını ERP12 günlük satış özetiyle karşılaştırır
  (tolerans: 1 TL veya binde 1, büyük olan). Tutmayan günler ekranda gösterilir.
- `scripts/qa/mssql-import-check.ts` CI'da geçici bir SQL Server'a ERP12 biçimli sentetik veri yazar (6.000 ürün, 60 gün),
  kurulum koduyla aktarır ve her günü karşılaştırır; fiş iptallerini de sınar. Gerçek bir ERP12 veritabanının yerine geçmez.

## Yapılmayanlar (kasıtlı)
ERP12'ye yazma/komut adaptörü yoktur. Cari, tahsilat, satın alma, şube ve gider kayıtları henüz okunmaz: tabloları
görülmedi. Gerekli liste kurulum penceresindeki "Tablo listesini kaydet" ile alınır (`docs/ERP12_KABUL_TESTI.md`).
Formüller ve eksik veri kuralları: `docs/KPI_SOZLUGU.md`.
