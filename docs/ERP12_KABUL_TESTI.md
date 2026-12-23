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
| 2 | ERP12 bağlantısı → Otomatik bul ve bağla. Birden fazla veritabanı sorulursa işletmeninkini seçin | Doğru veritabanı adı görünür | |
| 3 | Aktarım bitince Raporlar → Satış raporu → Geçen ay | Tutarlar gelir | |
| 4 | "ERP12 ile karşılaştır" | "tamamı aynı" | |
| 5 | ERP12'nin kendi satış raporunu aynı aralıkta, **KDV hariç** alın | Net satış farkı 1 TL veya binde 1 altında | |
| 6 | Bir gün, bir hafta ve iadesi olan bir gün için tekrarlayın | Aynı | |
| 7 | En çok satan 10 ürünün stok miktarını ERP12 ile karşılaştırın | Aynı | |
| 8 | ERP12'de bir deneme fişi kesin, 30 dakika sonra bakın; sonra iptal edip yeniden bakın | Önce gelir, sonra düşer | |
| 9 | Ağ kablosunu çekin, 35 dakika sonra takın | Eski veri kalır, eksikler tamamlanır | |
| 10 | ERP12 bağlantısı → **Tablo listesini kaydet** | Masaüstünde `ABYS-ERP12-tablolar-….json` | |
| 11 | Kasada satış yapılırken aktarım çalıştırın | Kasada yavaşlama yok | |

10. adımın dosyası yalnızca tablo ve sütun adları, satır sayıları, ilişkiler ve fiş türü tanımlarını içerir; müşteri adı
ve tutar içermez. Cari, alış, tahsilat, şube ve gider eşlemesi bu dosyayla yazılır.

Fark çıkarsa: tarih aralığını, iki tutarı ve ABYS'nin farklı gösterdiği günleri kaydedin. Olası nedenler: stok kartsız
satırlar (karşılaştırma ekranı ayrıca yazar), listede olmayan fiş türü, KDV dahil rapor.

## Yerleşik korumalar
- Salt okunur `abys_okuma` hesabı; her okuma geri alınan işlem içinde ve kısa kilit süresiyle yapılır.
- Başka işletmenin veritabanına bağlanılırsa ürün adları uyuşmaz, hiçbir kayıt yazılmaz.
- Yeni veritabanına bağlanmadan önce otomatik yedek alınır; bağlantı kurulamazsa eski ayar geri gelir.
- İleri tarihli yanlış fiş sonraki satışları durdurmaz.
