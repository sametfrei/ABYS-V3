/**
 * Gıda / unlu mamul formülleri — hesaplayıcı ve senaryo motoru aynı fonksiyonu
 * kullanır, böylece aynı girdi iki ekranda farklı yorumlanmaz. Saf ve
 * deterministik; katsayı veya sektör normu içermez.
 */
export interface UnsoldMetrics {
  /** max(0, üretilen − satılan); önceki gün stoku satılırsa negatife düşmez. */
  unsoldUnits: number;
  /** Üretim 0 ise tanımsız (null) — sıfır gibi gösterilmez. */
  unsoldRatePct: number | null;
  unsoldCost: number;
}

export function unsoldMetrics(producedUnits: number, soldUnits: number, unitCost: number): UnsoldMetrics {
  const unsoldUnits = Math.max(0, producedUnits - soldUnits);
  return {
    unsoldUnits,
    unsoldRatePct: producedUnits > 0 ? (unsoldUnits / producedUnits) * 100 : null,
    unsoldCost: unsoldUnits * unitCost,
  };
}

/** Parti verimi = gerçekleşen satılabilir çıktı ÷ beklenen çıktı × 100; beklenen 0 ise null. */
export function batchYieldPct(expectedUnits: number, goodUnits: number): number | null {
  return expectedUnits > 0 ? (goodUnits / expectedUnits) * 100 : null;
}
