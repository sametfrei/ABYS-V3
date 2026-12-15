/**
 * Tahmin motoru — zaman serisi için deterministik, geriye dönük test edilmiş
 * modeller. Dil modeli sayı üretmez; her tahmin modeli, hata metriği ve
 * belirsizlik aralığıyla birlikte döner.
 *
 * Modeller: naive (son değer), üstel düzeltme (SES, ızgara ile seçilen alpha),
 * doğrusal trend (en küçük kareler). Dönem uzunluğu biliniyorsa (çeyreklik
 * seride 4, aylıkta 12) mevsimsel modeller de yarışır: önceki yılın aynı dönemi
 * (seasonal-naive) ve son iki yılın oranıyla büyütülmüş önceki yılın aynı
 * dönemi (seasonal-growth). Tüm modeller aynı geriye dönük pencerede karşılaştırılır. Model seçimi tek adımlı geriye dönük
 * testte en düşük MAE'ye göre yapılır. Aralıklar artık hataların ampirik
 * yüzdeliklerinden türetilir; ufukla birlikte √h ölçeğinde genişler.
 *
 * Bu, kanıtlanmış bir istatistiksel garanti değil, açıkça sınırları belirtilen
 * bir yaklaşımdır. Yetersiz veride tahmin üretilmez.
 */

export const MIN_FORECAST_POINTS = 6;
export const MAX_FORECAST_HORIZON = 12;
export const SES_ALPHAS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9] as const;

export type ForecastModelId = "naive" | "ses" | "linear-trend" | "seasonal-naive" | "seasonal-growth";

export interface ForecastOptions {
  /** Bir yıldaki dönem sayısı (çeyreklik 4, aylık 12). Yoksa mevsimsel model denenmez. */
  seasonLength?: number | null;
}

/**
 * Gözlem zamanlarından mevsim uzunluğu: ardışık aralıkların medyanı ~1 ay ise 12,
 * ~1 çeyrek ise 4. Düzensiz veya başka sıklıktaki serilerde null (mevsimsellik varsayılmaz).
 */
export function inferSeasonLength(timestamps: readonly string[]): number | null {
  const ms = timestamps.map((t) => Date.parse(t)).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (ms.length < 3) return null;
  const gaps = ms.slice(1).map((t, i) => (t - ms[i]) / 86_400_000).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  if (median >= 26 && median <= 35) return 12;
  if (median >= 84 && median <= 98) return 4;
  return null;
}

/** Son m dönemin toplamının önceki m döneme oranı; pozitif olmayan seride 1 (büyüme varsayılmaz). */
function seasonalGrowth(series: number[], m: number): number {
  if (series.length < 2 * m) return 1;
  const last = series.slice(-m);
  const prev = series.slice(-2 * m, -m);
  if ([...last, ...prev].some((x) => x <= 0)) return 1;
  const ratio = last.reduce((a, b) => a + b, 0) / prev.reduce((a, b) => a + b, 0);
  return Number.isFinite(ratio) ? ratio : 1;
}

export interface BacktestMetrics {
  model: ForecastModelId;
  mae: number;
  rmse: number;
  mape: number | null;
  points: number;
  params: Record<string, number>;
}

export interface ForecastPoint {
  step: number;
  value: number;
  p10: number;
  p90: number;
}

export interface ForecastResult {
  model: ForecastModelId;
  params: Record<string, number>;
  horizon: number;
  points: ForecastPoint[];
  backtest: BacktestMetrics[];
  selectedMae: number;
  evidence: "low" | "medium" | "high";
  note: string;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/**
 * Serinin büyüklüğüne göre ondalık hassasiyet: 1'in altındaki seriler (ör. 0,18
 * gibi oranlar) 2 basamağa yuvarlanınca tahmin ve aralık anlamını yitirir.
 */
function decimalsFor(series: number[]): number {
  const mags = series.map((x) => Math.abs(x)).filter((x) => x > 0).sort((a, b) => a - b);
  if (mags.length === 0) return 2;
  const median = mags[Math.floor(mags.length / 2)];
  if (median >= 1) return 2;
  return Math.min(6, 2 + Math.ceil(-Math.log10(median)));
}

function roundTo(x: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Tek adımlı tahmin üreticileri: geçmiş seriden bir sonraki değeri tahmin eder. */
function predictNext(series: number[], model: ForecastModelId, alpha = 0.3, m = 0): number {
  if (series.length === 0) return 0;
  if (model === "naive") return series[series.length - 1];
  if (model === "seasonal-naive" || model === "seasonal-growth") {
    if (m < 2 || series.length < m) return series[series.length - 1];
    const base = series[series.length - m];
    return model === "seasonal-growth" ? base * seasonalGrowth(series, m) : base;
  }
  if (model === "ses") {
    let level = series[0];
    for (let i = 1; i < series.length; i++) {
      level = alpha * series[i] + (1 - alpha) * level;
    }
    return level;
  }
  // linear-trend
  const n = series.length;
  if (n < 2) return series[0];
  const xMean = (n - 1) / 2;
  const yMean = mean(series);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - xMean) * (series[i] - yMean);
    den += (i - xMean) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = yMean - slope * xMean;
  return intercept + slope * n;
}

function errorsFor(
  series: number[],
  model: ForecastModelId,
  alpha: number,
  minTrain = 3,
  m = 0
): number[] {
  const errors: number[] = [];
  for (let t = minTrain; t < series.length; t++) {
    const pred = predictNext(series.slice(0, t), model, alpha, m);
    errors.push(series[t] - pred);
  }
  return errors;
}

function metricsFrom(
  series: number[],
  errors: number[],
  model: ForecastModelId,
  params: Record<string, number>,
  minTrain = 3
): RankedMetrics {
  const abs = errors.map((e) => Math.abs(e));
  const mae = mean(abs);
  const rmse = Math.sqrt(mean(errors.map((e) => e * e)));
  const pct: number[] = [];
  for (let i = 0; i < errors.length; i++) {
    const actual = series[minTrain + i];
    if (actual !== undefined && actual !== 0) {
      pct.push(Math.abs(errors[i] / actual));
    }
  }
  const decimals = decimalsFor(series);
  return {
    model,
    mae: roundTo(mae, decimals),
    rmse: roundTo(rmse, decimals),
    mape: pct.length > 0 ? round2(mean(pct)) : null,
    points: errors.length,
    params,
    rawMae: mae,
    rawRmse: rmse,
  };
}

type RankedMetrics = BacktestMetrics & { rawMae: number; rawRmse: number };

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = Math.min(1, Math.max(0, p)) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Seriyi geriye dönük test eder ve en düşük MAE'li modeli seçer.
 * Yetersiz veride `null` döner — tahmin uydurulmaz.
 */
export function forecastSeries(series: number[], horizon = 1, options: ForecastOptions = {}): ForecastResult | null {
  const clean = series.filter((x) => Number.isFinite(x));
  if (clean.length < MIN_FORECAST_POINTS) return null;
  const h = Math.min(MAX_FORECAST_HORIZON, Math.max(1, Math.round(horizon)));

  // Mevsimsel modeller yalnızca büyüme oranı için iki tam yıl ve en az 4 test noktası
  // varsa yarışır; o durumda tüm modeller aynı pencerede (t ≥ 2m) sınanır.
  const requested = options.seasonLength ?? 0;
  const m = Number.isInteger(requested) && requested >= 2 && clean.length >= 2 * requested + 4 ? requested : 0;
  const minTrain = m > 0 ? 2 * m : 3;

  const candidates: RankedMetrics[] = [];
  const models: ForecastModelId[] = m > 0 ? ["naive", "linear-trend", "seasonal-naive", "seasonal-growth"] : ["naive", "linear-trend"];
  for (const model of models) {
    const params: Record<string, number> = model.startsWith("seasonal") ? { seasonLength: m } : {};
    candidates.push(metricsFrom(clean, errorsFor(clean, model, 0, minTrain, m), model, params, minTrain));
  }
  let bestSes: RankedMetrics | null = null;
  for (const alpha of SES_ALPHAS) {
    const metrics = metricsFrom(clean, errorsFor(clean, "ses", alpha, minTrain), "ses", { alpha }, minTrain);
    if (!bestSes || metrics.rawMae < bestSes.rawMae) bestSes = metrics;
  }
  if (bestSes) candidates.push(bestSes);

  // Seçim yuvarlanmamış hatayla yapılır; küçük ölçekli serilerde yuvarlama eşitlik üretir.
  candidates.sort((a, b) => a.rawMae - b.rawMae || a.rawRmse - b.rawRmse);
  const decimals = decimalsFor(clean);
  // Geçmişte hiç eksi değer yoksa (satış, adet, oran) tahmin ve aralık 0'ın altına inmez.
  const floor = clean.every((x) => x >= 0) ? 0 : -Infinity;
  const out = (x: number) => roundTo(Math.max(floor, x), decimals);
  const selected = candidates[0];
  const alpha = selected.model === "ses" ? selected.params.alpha ?? 0.3 : 0;
  const residuals = errorsFor(clean, selected.model, alpha, minTrain, m);
  // Mevsimsel modeller düzeyi yıllık büyümeyle zaten taşır; eski dönemlerin (ör. bir
  // rejim değişikliği) ortalama hatasıyla kaydırmak tahmini bayat bir yöne iter.
  // Hata ortalaması yalnızca aralıkları merkezlemek için kullanılır.
  const seasonal = selected.model === "seasonal-naive" || selected.model === "seasonal-growth";
  const residualBias = seasonal ? 0 : mean(residuals);
  const residualMean = mean(residuals);
  const centeredResiduals = residuals.map((error) => error - residualMean).sort((a, b) => a - b);
  const q10 = quantile(centeredResiduals, 0.1);
  const q90 = quantile(centeredResiduals, 0.9);

  // Çok adımlı tahmin: seçilen modelin yapısına göre özyinelemeli.
  const points: ForecastPoint[] = [];
  if (selected.model === "linear-trend") {
    const n = clean.length;
    const xMean = (n - 1) / 2;
    const yMean = mean(clean);
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (i - xMean) * (clean[i] - yMean);
      den += (i - xMean) ** 2;
    }
    const slope = den === 0 ? 0 : num / den;
    const intercept = yMean - slope * xMean;
    for (let step = 1; step <= h; step++) {
      const v = intercept + slope * (n - 1 + step) + residualBias;
      const scale = Math.sqrt(step);
      points.push({
        step,
        value: out(v),
        p10: out(v + q10 * scale),
        p90: out(v + q90 * scale),
      });
    }
  } else if (selected.model === "seasonal-naive" || selected.model === "seasonal-growth") {
    // Adım h: önceki yılın aynı dönemi, her yıl için büyüme oranıyla bir kez büyütülür.
    const growth = selected.model === "seasonal-growth" ? seasonalGrowth(clean, m) : 1;
    for (let step = 1; step <= h; step++) {
      const years = Math.ceil(step / m);
      const base = clean[clean.length - m + ((step - 1) % m)];
      const v = base * growth ** years + residualBias;
      // Hata tek adımlık değil yıllık örüntüden gelir; aralık yıl sayısıyla genişler.
      const scale = Math.sqrt(years);
      points.push({
        step,
        value: out(v),
        p10: out(v + q10 * scale),
        p90: out(v + q90 * scale),
      });
    }
  } else {
    const v = predictNext(clean, selected.model, alpha) + residualBias;
    for (let step = 1; step <= h; step++) {
      const scale = Math.sqrt(step);
      points.push({
        step,
        value: out(v),
        p10: out(v + q10 * scale),
        p90: out(v + q90 * scale),
      });
    }
  }

  const evidence: ForecastResult["evidence"] =
    selected.mape !== null && selected.mape < 0.1 && clean.length >= 12
      ? "high"
      : selected.mape !== null && selected.mape < 0.25 && clean.length >= 8
        ? "medium"
        : "low";

  return {
    model: selected.model,
    params: selected.params,
    horizon: h,
    points,
    backtest: candidates.map((c) => ({
      model: c.model,
      mae: c.mae,
      rmse: c.rmse,
      mape: c.mape,
      points: c.points,
      params: c.params,
    })),
    selectedMae: selected.mae,
    evidence,
    note:
      (m > 0
        ? `Seri ${m} dönemlik mevsimsellikle değerlendirildi; mevsimsel modeller de yarıştı. `
        : "Mevsimsellik değerlendirilmedi (dönem sıklığı bilinmiyor veya iki tam yıl yok). ") +
      "Modeller tek adımlı geriye dönük testte MAE ile karşılaştırıldı; merkez tahmin geriye dönük hata " +
      "ortalamasıyla düzeltilir, aralıklar merkezlenmiş hataların P10–P90 yüzdeliklerinden türetilir ve " +
      "ufukla √h ölçeğinde genişler. Bu bir istatistiksel garanti değildir.",
  };
}
