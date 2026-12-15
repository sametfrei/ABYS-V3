# Tahmin motoru — halka açık şirketlerle kör geriye dönük test

Araç: `scripts/backtest-financials.ts` (iki ayrı aşama: `freeze` → `score`).
Kaynak: SEC XBRL `companyfacts` (her dönemin **ilk raporlanan** değeri; sonradan
yapılan düzeltmeler geleceği sızdırmasın). Veri ve ham sonuçlar `.data/` altındadır
(git dışı); bu belge özettir.

## Yöntem

1. `freeze`: kesim tarihinden önce biten çeyrekler alınır (2019'dan itibaren),
   sonrası diske yazılmadan atılır. ABYS tahmini (`forecastSeries`, mevsim
   uzunluğu tarihlerden çıkarılır) ve kıyas yöntemleri üretilip sha256 ile
   dondurulur.
2. `score`: parmak izi doğrulanır, ardından kesimden sonraki 4 çeyrek çekilir.
3. Göstergeler: net satış, net kâr, faaliyet marjı, brüt marj (varsa).
   Ölçüt: 4 çeyreğin ortalama mutlak yüzde hatası; ana ölçüt **medyan**
   (kâr sıfıra yakınken yüzde hata patlar).
4. 31 şirket (perakende, gıda, sanayi, teknoloji, sağlık, enerji, telekom,
   kimya); bankalar hariç. PEP ve XOM yeterli çeyreklik veri olmadığı için düştü.

## Sonuçlar (motor: commit 719ca40 — mevsimsel modeller)

| Test yılı | Gösterge | ABYS medyan | Geçen yılın aynı çeyreği | Aynı çeyrek × büyüme | Son değer | P10–P90 kapsama |
|---|---|---|---|---|---|---|
| 2024 (doğrulama) | 97 | **%8,7** | %9,9 | %12,1 | %10,9 | %79 |
| 2025 (test) | 98 | %9,6 | **%9,3** | %9,3 | %10,6 | %74 |

2025 göstergeye göre medyan hata: net satış %5,2 (×büyüme %3,2), net kâr %24,9
(geçen yıl %29,5), faaliyet marjı %16,9 (geçen yıl %10,6), brüt marj %2,9 (%2,1).

Mevsimsellik eklenmeden önceki motor (aynı 4 şirketlik ilk denemede) medyan
%25,9 hataya sahipti; mevsimsel modellerle %8,3'e indi.

## Yorum

- ABYS, basit yöntemlerin en iyisiyle **aynı seviyede**: bir yıl biraz önde
  (2024), bir yıl biraz geride (2025). "Basit yöntemleri belirgin şekilde geçer"
  iddiası bu veriyle desteklenmiyor.
- Aralıklar iyi kalibre değil ama yakın: hedef %80, gözlenen %74–79.
- Büyük hatalar tek seferlik olaylardan geliyor (değer düşüklüğü, maliyet şoku:
  CL, HON, ABT, HSY net kâr). Hiçbir yöntem bunları geçmiş seriden göremez.
- Denenen ama doğrulamada kötüleştiği için **geri alınan** değişiklik: modeli
  4 çeyreklik ufuk hatasıyla seçmek (2024 medyan %8,7 → %10,3).

## Tekrar çalıştırma

```bash
npx tsx scripts/backtest-financials.ts freeze --out .data/backtest --cutoff 2025-01-01
npx tsx scripts/backtest-financials.ts score  --out .data/backtest
```

`freeze` var olan dondurulmuş dosyanın üzerine `--force` olmadan yazmaz.
