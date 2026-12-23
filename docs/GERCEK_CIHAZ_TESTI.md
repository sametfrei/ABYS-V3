# 4 GB RAM gerçek cihaz testi

**Henüz yapılmadı.** CI sunucuları daha güçlüdür; oradaki bellek ölçümleri gerçek 4 GB bilgisayar sonucu değildir.

Gereken: Windows 10/11, 4 GB RAM, mümkünse HDD, ERP12 kurulu bilgisayar. Ölçüm: Görev Yöneticisi → Ayrıntılar →
`ABYS.exe` ve `node.exe` satırlarının toplam belleği.

| # | Ölçüm | Hedef | Ölçülen |
|---|---|---|---|
| 1 | Kurulum süresi | 5 dk altı | |
| 2 | İlk açılış → giriş ekranı | 60 sn altı | |
| 3 | Sonraki açılış | 30 sn altı | |
| 4 | Boşta bellek, pencere açık, 5 dk sonra | 700 MB altı | |
| 5 | Boşta bellek, pencere kapalı | 400 MB altı | |
| 6 | ERP12 ilk aktarımında en yüksek bellek ve süre | 1 GB altı, 30 dk altı | |
| 7 | Aktarım sırasında ERP12 ile satış | fark edilir yavaşlama yok | |
| 8 | 90 günlük satış raporu | 5 sn altı | |
| 9 | 8 saat açık kaldıktan sonra bellek | 4. satırdan en fazla %30 fazla | |
| 10 | Yedek alma süresi | 2 dk altı | |
| 11 | Aktarım sürerken fişi çek, yeniden aç | açılır, veri yerinde, aktarım sürer | |
| 12 | Yedekler → Yedekleri denetle | hepsi "sağlam" | |
| 13 | USB'yi ikinci konum seç, çıkar, tak | kopya kendiliğinden tamamlanır | |
| 14 | Kaldır, yeniden kur | veri yerinde | |

Hedefler öneridir; ilk ölçümden sonra gerçek değerlere göre güncellenmelidir. Sorun olursa ABYS menüsünden tanı dosyası
oluşturun; dosya hiçbir yere kendiliğinden gönderilmez.
