# ERP12 gerçek ortam kabul testi

Amaç: ABYS'deki sayıların işletmenin ERP12 raporlarıyla aynı olduğunu, ERP12 başındaki kişiyle yaklaşık 45 dakikada
kanıtlamak. **Bu test henüz yapılmadı.** CI'daki testler sentetik veriyledir, bunun yerine geçmez.

## Veri grupları
| Grup | ERP12 tablosu | Durum |
|---|---|---|
| Satış, satış detayı, iade, iptal | FIS, FIS_DETAY, FIS_TURU | Okunuyor |
| Ürün, kategori, stok | STOK, STOK_GRUP, FIS_DETAY | Okunuyor |
| Satın alma / alış | bilinmiyor (yalnızca son alış fiyatı okunuyor) | Tablo listesi bekleniyor |
| Müşteri / cari, tedarikçi | bilinmiyor | Tablo listesi bekleniyor |
| Tahsilat, ödeme, borç / alacak hareketi | bilinmiyor | Tablo listesi bekleniyor |
| Şube / depo | bilinmiyor | Tablo listesi bekleniyor |
| Gider (net kâr için) | bilinmiyor | Tablo listesi bekleniyor |

Tablo adları tahmin edilmedi. Yanlış tablo, doğru görünen yanlış sayı üretir.

## Adımlar
| # | Yapılacak | Geçme ölçütü | Sonuç |
|---|---|---|---|
| 1 | ABYS menüsü → Yedekler → Şimdi yedek al | "Yedek alındı" | |
| 2 | ERP12 bağlantısı → Otomatik bul ve bağla. Birden fazla ERP12 veritabanı varsa her zaman sorulur; işletmeninkini seçin | Doğru veritabanı adı görünür | |
| 3 | Aktarım bitince Raporlar → Satış raporu → Geçen ay | Tutarlar gelir | |
| 4 | "ERP12 ile karşılaştır" | "tamamı aynı" | |
| 5 | ERP12'nin kendi satış raporunu aynı aralıkta, **KDV hariç** alın | Net satış farkı 1 TL veya binde 1 altında | |
| 6 | Bir gün, bir hafta ve iadesi olan bir gün için tekrarlayın | Aynı | |
| 7 | En çok satan 10 ürünün stok miktarını ERP12 ile karşılaştırın | Aynı | |
| 8 | ERP12'de bir deneme fişi kesin, 30 dakika sonra bakın; sonra iptal edip yeniden bakın | Önce gelir, sonra düşer | |
| 9 | Ağ kablosunu çekin, 35 dakika sonra takın | Eski veri kalır, eksikler tamamlanır | |
| 10 | ERP12 bağlantısı → **Tablo listesini kaydet** | Masaüstünde `ABYS-ERP12-tablolar-….json` | |
| 11 | Yeniden bağlanıp (varsa) başka bir ERP12 veritabanı seçin, çıkan pencerede **Vazgeç** deyin | Onay penceresi çıkar, kayıtlar ve eski bağlantı değişmez | |
| 12 | Kasada satış yapılırken aktarım çalıştırın | Kasada yavaşlama yok | |

10. adımın dosyası yalnızca tablo ve sütun adları, satır sayıları, ilişkiler ve fiş türü tanımlarını içerir; müşteri adı
ve tutar içermez. Cari, alış, tahsilat, şube ve gider eşlemesi bu dosyayla yazılır.

Fark çıkarsa: tarih aralığını, iki tutarı ve ABYS'nin farklı gösterdiği günleri kaydedin. Olası nedenler: stok kartsız
satırlar (karşılaştırma ekranı ayrıca yazar), listede olmayan fiş türü, KDV dahil rapor.

## Yerleşik korumalar
- Salt okunur `abys_okuma` hesabı; her okuma geri alınan işlem içinde ve kısa kilit süresiyle yapılır.
- Kaynak kimliği her aktarımda, okumadan ve yazmadan önce denetlenir: SQL Server adı, veritabanı adı, veritabanının
  oluşturulma anı ve broker kimliği, en eski/en yeni fişlerin numara ve tarihi, kayıtlı ürün adları. Biri uyuşmazsa ya da
  okunamazsa hiçbir kayıt yazılmaz; ABYS menüsü → ERP12 bağlantısı penceresinde karşılaştırma ve onay düğmeleri çıkar.
- "Aynı işletme, devam et" yalnızca kayıtlı satış geçmişi o veritabanında da varsa sunulur. Onaydan önce SHA-256 ile
  doğrulanan yedek alınır; kaynak, onay, zaman ve yedek adı denetim kaydına yazılır.
- "Başka işletme, ayrı başlat" önceki veritabanını silmez, `abys-db-onceki-isletme-…` adıyla saklar; ABYS boş açılır.
- ERP12'de doğrulanmış bir şirket kimliği alanı bilinmiyor; tablo listesi dosyası (10. adım) gelince ayrıca eklenebilir.
- Bilinen sınır: ERP12 yeni yıl için eski fişleri taşımayan yeni bir veritabanı açarsa ABYS durur ve aynı kayıtlara
  devam seçeneği sunmaz. Yıl devrinde bunu denemeden veritabanı değiştirmeyin.
- Yeni veritabanına bağlanmadan önce otomatik yedek alınır; bağlantı kurulamazsa eski ayar geri gelir.
- İleri tarihli yanlış fiş sonraki satışları durdurmaz.
