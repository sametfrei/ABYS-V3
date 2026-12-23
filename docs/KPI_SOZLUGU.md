# KPI sözlüğü — satış ve finans

Kaynak: ERP12 salt okunur bağlantısı. Kod: `src/lib/reports/sales-report.ts`, `src/lib/intelligence/business-pulse.ts`,
`src/lib/connectors/templates/erp12-sqlserver.ts`. Tüm tutarlar KDV hariçtir. Bilinmeyen değer **0 değil, boş** gösterilir.

Ortak kural: yalnızca geçerli fişler (`FIS.AKTIF = 1`), stok kartı olan satırlar, fiş türleri 2, 4, 11, 12, 20, 22, 35.
İade: `FIS_TURU.IADE = 1`. Bugünden ileri tarihli fişler okunmaz.

| KPI | Formül | ERP12 kaynağı | Eksik veri davranışı | Test |
|---|---|---|---|---|
| Brüt satış | iade olmayan satırların `TOPLAM_KDV_MATRAHI` toplamı | FIS_DETAY, FIS, FIS_TURU | 1.0.6 ve öncesinde okunan günlerde ayrım yoktur; o günleri içeren aralıkta boş ve gün sayısı yazılır | `tests/sales-report.test.ts` |
| İade | iade satırlarının `TOPLAM_KDV_MATRAHI` toplamı | aynı | aynı | aynı |
| Net satış | brüt satış − iade | aynı | satış kaydı olmayan gün sayısı ayrıca yazılır | aynı; `scripts/qa/mssql-import-check.ts` |
| İptal | `AKTIF = 0` fiş; hiçbir toplama girmez | FIS | "ERP12 ile karşılaştır" adedi gösterir | import-check |
| Satılan malın maliyeti | Σ (çıkan − giren miktar) × `BELGE_TARIHINDEKI_SON_ALIS_FIYATI` | FIS_DETAY | maliyeti bilinmeyen satır katılmaz; bilinen satışın payı (%) yazılır | sales-report |
| Brüt kâr | maliyeti bilinen net satış − o satışların maliyeti | aynı | hiç maliyet yoksa boş | aynı |
| Brüt marj | brüt kâr ÷ maliyeti bilinen net satış × 100 | aynı | payda ≤ 0 ise boş | aynı |
| **Net kâr** | brüt kâr − işletme giderleri | **gider kaynağı bağlı değil** | **hiçbir zaman hesaplanmaz**; nedeni yazılır | aynı |
| Stok miktarı | Σ (giren − çıkan), stoğu etkileyen geçerli fişler | FIS_DETAY, FIS | eksi stok "ERP stok kaydı hatalı olabilir" işaretlenir | `tests/erp12-sync-accuracy.test.ts` |
| Stok değeri (bağlı para) | pozitif stok × son alış fiyatı | STOK | alış fiyatı yoksa hesaplanmaz | `tests/business-pulse.test.ts` |
| Günlük / haftalık / aylık | Türkiye gününe göre; hafta pazartesi başlar | — | bugün bitmediği için önceki dönem kıyasına girmez | sales-report |
| Cari alacak / borç, tahsilat, ödeme, alış | **uygulanmadı** | tablolar henüz görülmedi | gösterilmez | `docs/ERP12_KABUL_TESTI.md` |

## Mutabakat (üç bağımsız denetim)
1. **Her raporda:** ürün satırlarının toplamı, ERP12'nin ayrı sorguyla gelen günlük özetiyle gün gün karşılaştırılır.
2. **İstek üzerine:** "ERP12 ile karşılaştır" aynı aralığı ERP12'den yeniden okur; farklı günleri iki tutarla listeler.
   Yalnızca SELECT çalışır, dakikada bir yapılabilir.
3. **CI'da:** gerçek SQL Server'da sentetik işletme; brüt, iade, net ve iptal adedi birebir karşılaştırılır.

Tekrar aktarım: kayıt kimliği ürün + gündür. Aynı gün yeniden okununca üzerine yazılır, çoğalmaz.

## Bulgu güveni
Veri yeterliliğine dayanır, tahmin değildir: kuşku yoksa yüksek (ekranda ayrıca yazılmaz), bir kuşku orta, iki kuşku veya eksi stok düşük.
Kuşkular: eksi stok kaydı, 10 adetten az satış, satışın %20'sinden fazlasında maliyet yok, 28 günden az geçmiş, 3 günden eski veri.

## Tahmin
Modeller yalnızca o güne kadarki veriyle, zaman sırasına göre sınanır. Basit yöntemler (son değer, hareketli ortalama,
önceki haftanın aynı günü) referanstır. Gelişmiş model referansı en az %5 geçmez ya da dönemlerin çoğunda kaybederse
yayımlanmaz. Gerçekleşen sonuçla yeterince ölçülmemiş tahmin ekranda **Deneysel** yazar. Bitmemiş gün seriye girmez.
Hiçbir model henüz gerçek işletme verisiyle doğrulanmadı.
