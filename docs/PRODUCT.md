# ABYS ürün ilkeleri

Bir özellik eklerken veya değiştirirken karar ölçütü. Tam vizyon: `docs/PRODUCT-CONSTITUTION.md`.
Neyin gerçekten çalıştığı: `docs/ROADMAP.md`.

**ABYS**, şirketin mevcut sistemlerinin (ERP, CRM, muhasebe) üstünde çalışan karar zekâsı katmanıdır. Onların
yerine geçmez. Sektörden bağımsızdır; havacılık desteklenen sektörlerden yalnızca biridir.

**Kullanıcı:** CEO, CFO, COO ve birim yöneticileri. Teknik değildir, vakti yoktur.

## İlkeler

1. **30 saniyede netlik.** İlk ekran harekete geçilmesi gereken 3–5 maddeyi gösterir. Yeni bir kart eklemek,
   mevcut bir karttan dikkat çalmaktır.
2. **Her iddianın kanıtı var.** Kaynak, tarih ve hesap yolu bir tık uzaktadır.
3. **Sayıyı kod hesaplar, model açıklar.** Model çıktısındaki sayı doğrulanamıyorsa gösterilmez.
   Kullanıcının metnindeki sık hesapları (stok kaç gün yeter, fiyat farkı, fire maliyeti, kasa) `src/lib/text-calculations.ts`
   yapar; emin olmadığında hesap göstermez. Karar vakası ve AI Analiz metninde ise, kaynakta geçmeyen sayılar ayrıca listelenir ve her öneride
   "rakamları kontrol edin" notu durur.
4. **Bilmiyorsa söyler.** Veri yoksa sıfır, örnek veya tahmin gösterilmez; "veri yetersiz" ve ne yapılacağı yazılır.
5. **Korelasyon neden değildir.** Gözlenen ilişki, kanıtlanmış neden gibi sunulmaz.
6. **Kararı insan verir.** ABYS hazırlar, önerir, sonucu ölçer. Onaysız yürütme yoktur.
7. **Beklenen etki ile gerçekleşen etki ayrı durur.** Toplanmaz, karıştırılmaz.
8. **İnternetsiz ve AI'sız da işe yarar.** AI kapalıyken sayılar, sinyaller ve kararlar çalışır.
9. **Türkçe önce, İngilizce eksiksiz.** Kullanıcıya görünen her metin iki dilde `src/lib/i18n.ts` içindedir.

## Yapmadıklarımız

- Genel amaçlı sohbet botu, klasik BI panosu veya yeni bir ERP.
- Kaynak sisteme kendiliğinden yazma.
- Demo verisini gerçek şirket verisi gibi gösterme.
