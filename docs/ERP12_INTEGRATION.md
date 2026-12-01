# ERP12 entegrasyonu — hazırlık ve kurulum rehberi

**Durum: GERÇEK BAĞLANTI KURULMADI.** ERP12'nin API'si, veritabanı motoru, şeması ve yetki modeli doğrulanmadı;
bu rehber yalnızca bugün güvenle yapılabilecekleri ve gerçek bağlantı için gerekenleri tanımlar. ABYS ERP12'ye
**geri yazmaz**; tüm yollar salt okunurdur.

## Bugün çalışan yol: belgelenmiş dışa aktarım (dosya)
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

## Yapılmayanlar (kasıtlı)
ERP12 şeması tahmin edilmedi; yerel ERP12 veritabanına doğrudan sorgu yazılmadı; gerçek bağlantı başarılı gösterilmedi;
ERP12'ye yazma/komut adaptörü yoktur.
