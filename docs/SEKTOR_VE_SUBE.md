# Sektör, şube, depo ve şirket genişlemesi

## Sektör
Sektör tanımı veridir, kod değildir: `src/lib/industry/packs*.ts` (KPI, formül, gerekli alanlar). KPI tabloları:
`docs/SECTOR_KPI_COVERAGE.md`.

| İstenen | Paket |
|---|---|
| Perakende, market, mağazacılık | `retail` |
| Unlu mamuller | `food_bakery` |
| Üretim | `manufacturing` |
| Hayvancılık | `agriculture` (alt sektör) |
| Lojistik | `logistics` |

Yeni sektör: pakete kayıt ekleyin, yeni formül gerekiyorsa `kpi-calculators.ts`'e hesaplayıcı yazın. `tests/sector-packs.test.ts`
eksik formül veya alanı yakalar. ERP12 bağlantısı bugün yalnızca satış, ürün ve stok verir; üretim, sürü ve sevkiyat
KPI'ları için dosya içe aktarma ya da başka bağlantı gerekir. Kâr Merkezi'nin karar kuralları perakendeye göredir.

## Şube, depo, şirket — bugünkü sınırlar
| Konu | Bugün | Gereken |
|---|---|---|
| Şube karşılaştırması | **yok**: satışlar ürün + gün düzeyinde toplanır, şube ayrımı kaybolur | ERP12 şube sütunu öğrenilir; satış kaydının kimliğine ve alanlarına şube eklenir; geçmiş yeniden okunur |
| Depo stoğu | **yok**: stok ürün başına tek toplamdır (`warehouse_id` alanı tanımlı ama ERP12'den dolmaz) | depo sütunu; stok kimliği ürün + depo olur |
| Birden çok ERP12 veritabanı | tek bağlantı; ikinci işletme bilerek engellenir | kurum başına ayrı bağlantı sırrı |
| Birden çok kurum | veriler kurum kimliğiyle ayrılır; masaüstü tek kurumludur | sunucu kurulumu ve Migration 18 onayı |

Sıra: kabul testinin 10. adımındaki tablo listesi → şube ve depo sütunu → bağlantı şablonu → rapora şube süzgeci. Sütun
görülmeden kod yazılmadı; tahmini eşleme yanlış şube toplamı üretirdi.
