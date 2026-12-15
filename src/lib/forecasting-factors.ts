/**
 * Dış etkenli tahmin: KPI'ın yıllık değişimini, bir dış etkenin (emtia fiyatı,
 * kur, makro gösterge) gecikmeli yıllık değişimiyle açıklayan basit, izlenebilir
 * bir model. Dil modeli sayı üretmez; her şey deterministiktir.
 *
 *   ratio biçimi (pozitif seri):   y_t / y_{t-m} − 1 = a + b · f_{t−L}
 *   fark biçimi (eksi olabilen):   y_t − y_{t-m}     = a + b · f_{t−L}
 *   f_t = F_t / F_{t−m} − 1        (etkenin dönem ortalamasının yıllık değişimi)
 *
 * Gecikme L ≥ 1 olduğundan etkenin tahmin anında bilinen değeri kullanılır;
 * L'den uzak adımlarda son bilinen değişim sürdürülür (gelecek uydurulmaz).
 *
 * Seçim yanlılığına karşı iki aşamalı sınama: etken/gecikme çifti kayan
 * başlangıçların İLK yarısında seçilir; ancak İKİNCİ yarıda (seçimde görülmemiş)
 * da temel modelden en az `minImprovement` kadar düşük hata verirse kullanılır.
 * Çok sayıda çift denendiğinde tesadüfen iyi görünen ilişkiler böyle elenir.
 * Aksi halde temel tahmin döner ve neden kullanılmadığı yazılır.
 */
import { forecastSeries, inferSeasonLength, type ForecastResult, type ForecastPoint } from "./forecasting";

export interface FactorSeries {
  id: string;
  label: string;
  points: { at: string; value: number }[];
}

export interface FactorEvaluation {
  id: string;
  label: string;
  lag: number;
  /** Seçim yarısında (ilk başlangıçlar) temel ve etkenli modelin ortalama mutlak hatası. */
  baseMae: number;
  factorMae: number;
  improvementPct: number;
  /** Doğrulama yarısında (seçimde kullanılmayan başlangıçlar) aynı ölçüler. */
  holdoutBaseMae: number;
  holdoutFactorMae: number;
  holdoutImprovementPct: number;
  origins: number;
}

export interface FactorForecastResult extends ForecastResult {
  factor: (FactorEvaluation & { form: "ratio" | "diff"; intercept: number; coefficient: number }) | null;
  /** Denenen tüm etken/gecikme çiftleri, en iyiden kötüye. */
  factorEvaluations: FactorEvaluation[];
  factorNote: string;
}

export const FACTOR_LAGS = [1, 2, 3, 4] as const;
const MIN_FIT_PAIRS = 6;
const MIN_ORIGINS = 6;

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Her gözlem dönemine (önceki gözlemden bu gözleme) düşen etken değerlerinin ortalaması. */
export function alignFactor(timestamps: readonly string[], factor: FactorSeries): number[] {
  const ts = timestamps.map((t) => Date.parse(t));
  const pts = factor.points
    .map((p) => ({ t: Date.parse(p.at), v: p.value }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v))
    .sort((a, b) => a.t - b.t);
  return ts.map((end, i) => {
    const start = i > 0 ? ts[i - 1] : end - (ts.length > 1 ? ts[1] - ts[0] : 91 * 86_400_000);
    const inside = pts.filter((p) => p.t > start && p.t <= end).map((p) => p.v);
    return inside.length > 0 ? mean(inside) : NaN;
  });
}

function fitLine(xs: number[], ys: number[]): { a: number; b: number } | null {
  if (xs.length < MIN_FIT_PAIRS) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  if (den === 0) return null;
  const b = num / den;
  return { a: my - b * mx, b };
}

type Form = "ratio" | "diff";

/**
 * `t` başlangıcında (y_0..y_{t−1} bilinir) etkenli yol tahmini. `f` etkenin yıllık
 * değişim serisidir (bilinmeyen NaN). Uygun eşleşme yoksa null.
 */
function factorPath(y: number[], f: number[], m: number, lag: number, form: Form, t: number, steps: number) {
  const xs: number[] = [];
  const gs: number[] = [];
  for (let i = m + lag; i < t; i++) {
    const g = form === "ratio" ? y[i] / y[i - m] - 1 : y[i] - y[i - m];
    const x = f[i - lag];
    if (Number.isFinite(g) && Number.isFinite(x)) {
      xs.push(x);
      gs.push(g);
    }
  }
  const line = fitLine(xs, gs);
  if (!line) return null;
  const lastKnown = (() => {
    for (let i = t - 1; i >= 0; i--) if (Number.isFinite(f[i])) return f[i];
    return NaN;
  })();
  if (!Number.isFinite(lastKnown)) return null;
  const path: number[] = [];
  const full = y.slice(0, t);
  for (let k = 1; k <= steps; k++) {
    const j = t - 1 + k;
    const src = j - lag;
    const x = src <= t - 1 && Number.isFinite(f[src]) ? f[src] : lastKnown;
    const g = line.a + line.b * x;
    const base = full[j - m];
    const v = form === "ratio" ? base * (1 + g) : base + g;
    full.push(v);
    path.push(v);
  }
  return { path, ...line };
}

function yearlyChange(levels: number[], m: number): number[] {
  return levels.map((v, i) => (i >= m && levels[i - m] > 0 && Number.isFinite(v) ? v / levels[i - m] - 1 : NaN));
}

/**
 * Temel tahmini üretir, ardından her etken × gecikme için kayan başlangıçlı
 * geriye dönük test yapar; en iyi çift eşiği geçerse tahmini onunla verir.
 */
export function forecastWithFactors(
  values: number[],
  timestamps: string[],
  horizon: number,
  factors: FactorSeries[],
  options: { minImprovement?: number } = {}
): FactorForecastResult | null {
  const m = inferSeasonLength(timestamps);
  const base = forecastSeries(values, horizon, { seasonLength: m });
  if (!base) return null;
  const h = base.horizon;
  const minImprovement = options.minImprovement ?? 0.1;
  const none = (note: string, evaluations: FactorEvaluation[] = []): FactorForecastResult => ({
    ...base,
    factor: null,
    factorEvaluations: evaluations,
    factorNote: note,
  });
  if (!m || factors.length === 0) return none(m ? "Dış etken verilmedi." : "Dönem sıklığı bilinmediği için dış etken denenmedi.");
  if (values.length !== timestamps.length || values.some((v) => !Number.isFinite(v))) {
    return none("Seri ve zaman damgaları uyuşmadığı için dış etken denenmedi.");
  }

  const form: Form = values.every((v) => v > 0) ? "ratio" : "diff";
  const n = values.length;
  // Başlangıçlar: temel modelin mevsimsel testleriyle aynı pencere (t ≥ 2m),
  // ama etken modelinin en az MIN_FIT_PAIRS eşleşmesi olacak kadar ileriden.
  const firstOrigin = Math.max(2 * m, m + Math.max(...FACTOR_LAGS) + MIN_FIT_PAIRS);
  const origins: number[] = [];
  for (let t = firstOrigin; t < n; t++) origins.push(t);
  if (origins.length < MIN_ORIGINS) return none("Dış etkeni sınamak için yeterli geçmiş yok.");

  // Temel modelin aynı başlangıçlardaki çok adımlı hataları (kendi model seçimiyle).
  const basePaths = new Map<number, number[]>();
  for (const t of origins) {
    const f = forecastSeries(values.slice(0, t), Math.min(h, n - t), { seasonLength: m });
    if (f) basePaths.set(t, f.points.map((p) => p.value));
  }

  const evaluations: FactorEvaluation[] = [];
  const aligned = new Map<string, number[]>();
  for (const factor of factors) {
    const f = yearlyChange(alignFactor(timestamps, factor), m);
    aligned.set(factor.id, f);
    for (const lag of FACTOR_LAGS) {
      const halves = [
        { base: [] as number[], fac: [] as number[] },
        { base: [] as number[], fac: [] as number[] },
      ];
      let used = 0;
      const split = origins[Math.floor(origins.length / 2)];
      for (const t of origins) {
        // Seçim yarısında hedef dönemler doğrulama yarısına taşmasın.
        const half = t < split ? 0 : 1;
        const steps = half === 0 ? Math.min(h, split - t) : Math.min(h, n - t);
        const bp = basePaths.get(t);
        const fp = factorPath(values, f, m, lag, form, t, steps);
        if (!bp || !fp) continue;
        used++;
        for (let k = 0; k < steps; k++) {
          halves[half].base.push(Math.abs(values[t + k] - bp[k]));
          halves[half].fac.push(Math.abs(values[t + k] - fp.path[k]));
        }
      }
      if (used < MIN_ORIGINS || halves[0].base.length === 0 || halves[1].base.length === 0) continue;
      const pct = (b: number, f2: number) => (b > 0 ? ((b - f2) / b) * 100 : 0);
      const baseMae = mean(halves[0].base);
      const factorMae = mean(halves[0].fac);
      const holdoutBaseMae = mean(halves[1].base);
      const holdoutFactorMae = mean(halves[1].fac);
      evaluations.push({
        id: factor.id,
        label: factor.label,
        lag,
        baseMae,
        factorMae,
        improvementPct: pct(baseMae, factorMae),
        holdoutBaseMae,
        holdoutFactorMae,
        holdoutImprovementPct: pct(holdoutBaseMae, holdoutFactorMae),
        origins: used,
      });
    }
  }
  // Seçim yalnızca ilk yarıyla yapılır; kabul için ikinci yarı da eşiği geçmeli.
  evaluations.sort((a, b) => a.factorMae - b.factorMae);
  const best = evaluations[0];
  const threshold = Math.round(minImprovement * 100);
  // Temel model zaten (neredeyse) hatasızsa yüzde iyileşme kayan nokta gürültüsüdür.
  const scaleAbs = mean(values.map((v) => Math.abs(v))) || 1;
  if (best && best.baseMae <= 1e-9 * scaleAbs) {
    return none("Temel model geriye dönük testte hatasız; dış etken gereksiz.", evaluations);
  }
  if (!best || best.factorMae > best.baseMae * (1 - minImprovement)) {
    return none(
      best
        ? `Denenen dış etkenlerin hiçbiri geriye dönük testte hatayı en az %${threshold} azaltmadı (en iyisi ${best.label}, gecikme ${best.lag}: %${best.improvementPct.toFixed(1)}); temel tahmin kullanıldı.`
        : "Dış etkenler için yeterli eşleşen veri yok; temel tahmin kullanıldı.",
      evaluations
    );
  }
  if (best.holdoutFactorMae > best.holdoutBaseMae * (1 - minImprovement)) {
    return none(
      `${best.label} (gecikme ${best.lag}) geçmişin ilk yarısında hatayı %${best.improvementPct.toFixed(1)} azalttı ama ` +
        `seçimde kullanılmayan ikinci yarıda %${best.holdoutImprovementPct.toFixed(1)} kaldı (eşik %${threshold}); tesadüfi ilişki sayıldı, temel tahmin kullanıldı.`,
      evaluations
    );
  }

  const final = factorPath(values, aligned.get(best.id)!, m, best.lag, form, n, h)!;
  // Aralık: temel aralığın genişliği, etkenli modelin göreli hatasıyla ölçeklenir.
  // Ölçek seçimde görülmemiş yarıdan alınır (iyimser seçim yarısından değil).
  const scale = best.holdoutBaseMae > 0 ? best.holdoutFactorMae / best.holdoutBaseMae : 1;
  const nonNegative = values.every((v) => v >= 0);
  const round = (x: number) => Math.round((nonNegative ? Math.max(0, x) : x) * 1e4) / 1e4;
  const points: ForecastPoint[] = final.path.map((v, i) => {
    const bp = base.points[i];
    return {
      step: i + 1,
      value: round(v),
      p10: round(v + (bp.p10 - bp.value) * scale),
      p90: round(v + (bp.p90 - bp.value) * scale),
    };
  });
  return {
    ...base,
    points,
    factor: { ...best, form, intercept: final.a, coefficient: final.b },
    factorEvaluations: evaluations,
    factorNote:
      `${best.label} (${best.lag} dönem gecikmeli yıllık değişimi) geriye dönük testte hatayı seçim döneminde %${best.improvementPct.toFixed(1)}, ` +
      `seçimde kullanılmayan dönemde %${best.holdoutImprovementPct.toFixed(1)} azalttı; tahmin bu ilişkiyle üretildi. İlişki istatistikseldir, nedensellik kanıtı değildir.`,
  };
}
