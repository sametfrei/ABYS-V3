/**
 * Tahmin ekranı ve Yönetim Merkezi önizlemesi için varsayılan KPI seçimi
 * (saf, deterministik; iki yüzey aynı kuralı kullanır).
 *
 * Yalnızca tahmin edilebilir ve tek kurumsal seri olan (belirsiz kaynaklı
 * olmayan) KPI'lar adaydır. Sıra: açık kritik sinyal sayısı, açık uyarı
 * sinyali sayısı, en güncel veri, sayısal nokta sayısı, etiket. Aday yoksa null:
 * sayfa boş bir tahmin uydurmaz, kullanıcı seçer.
 */
export interface ForecastDefaultCandidate {
  label: string;
  numericPoints: number;
  forecastable?: boolean;
  ambiguous?: boolean;
  lastAt?: string | null;
  openSignals?: { critical: number; warning: number };
}

export function pickDefaultForecastLabel<T extends ForecastDefaultCandidate>(labels: readonly T[]): T | null {
  const candidates = labels.filter((l) => l.forecastable !== false && !l.ambiguous && l.numericPoints > 0);
  if (candidates.length === 0) return null;
  return [...candidates].sort(
    (a, b) =>
      (b.openSignals?.critical ?? 0) - (a.openSignals?.critical ?? 0) ||
      (b.openSignals?.warning ?? 0) - (a.openSignals?.warning ?? 0) ||
      (b.lastAt ?? "").localeCompare(a.lastAt ?? "") ||
      b.numericPoints - a.numericPoints ||
      a.label.localeCompare(b.label, "tr")
  )[0];
}
