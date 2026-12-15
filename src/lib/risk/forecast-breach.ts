import type { KpiDirection } from "@/lib/kpi-direction";
import { forecastSeries, MAX_FORECAST_HORIZON, type ForecastModelId, inferSeasonLength } from "@/lib/forecasting";

/**
 * Tahmin → risk köprüsünün saf çekirdeği. Mevcut tahmincinin (`forecastSeries`)
 * ufuk içindeki tahmin/aralığının kötü yöndeki uyarı/kritik eşiği geçip
 * geçmediğine bakar. Veritabanı, saat, rastgelelik yok.
 *
 * Sınırlar: tahmin istatistiksel bir ekstrapolasyondur; doğruluk veya
 * kalibrasyon iddiası taşımaz. Aralık (p10–p90) ampirik artık yüzdeliklerinden
 * gelir ve yalnızca tek adımlı geriye dönük testle sınanmıştır.
 */

export const FORECAST_BREACH_ENGINE_VERSION = "forecast-breach-v1";
export const DEFAULT_FORECAST_HORIZON_DAYS = 30;

export type ForecastBreachLevel = "critical" | "warning";
export type ForecastBreachBasis = "point" | "interval";

export interface ForecastBreachInput {
  values: number[];
  /** `values` ile aynı sırada ISO zaman damgaları (artan). */
  timestamps: string[];
  direction: KpiDirection | null;
  warn: number | null;
  critical: number | null;
  horizonDays?: number;
}

export type ForecastBreachSkipReason =
  | "insufficient_points"
  | "no_direction"
  | "no_thresholds"
  | "invalid_cadence"
  | "no_breach"
  | "already_breached";

export interface ForecastBreach {
  status: "breach";
  engineVersion: string;
  level: ForecastBreachLevel;
  /** point: nokta tahmini eşiği geçti; interval: yalnızca kötü yöndeki aralık ucu geçti. */
  basis: ForecastBreachBasis;
  severity: "critical" | "warning";
  limit: number;
  step: number;
  daysToBreach: number;
  predicted: number;
  p10: number;
  p90: number;
  /** İstenen ve fiilen kapsanan ufuk (gün). */
  requestedHorizonDays: number;
  horizonDays: number;
  steps: number;
  cadenceDays: number;
  model: ForecastModelId;
  modelParams: Record<string, number>;
  backtest: { mae: number; rmse: number; mape: number | null; points: number };
  forecastEvidence: "low" | "medium" | "high";
  formula: string;
  limits: string[];
}

export interface ForecastBreachSkip {
  status: "skipped";
  reason: ForecastBreachSkipReason;
}

export type ForecastBreachResult = ForecastBreach | ForecastBreachSkip;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Ardışık gözlemler arasındaki medyan aralık (gün); geçersizse null. */
export function medianCadenceDays(timestamps: string[]): number | null {
  const ms = timestamps.map((t) => Date.parse(t));
  if (ms.some((t) => !Number.isFinite(t))) return null;
  const diffs: number[] = [];
  for (let i = 1; i < ms.length; i++) {
    const d = (ms[i] - ms[i - 1]) / 86_400_000;
    if (d > 0) diffs.push(d);
  }
  if (diffs.length === 0) return null;
  const m = median(diffs);
  return m > 0 ? m : null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

export function detectForecastBreach(input: ForecastBreachInput): ForecastBreachResult {
  const requested = Math.max(1, input.horizonDays ?? DEFAULT_FORECAST_HORIZON_DAYS);
  if (input.direction === null) return { status: "skipped", reason: "no_direction" };
  if (input.warn === null && input.critical === null) {
    return { status: "skipped", reason: "no_thresholds" };
  }
  if (input.values.length !== input.timestamps.length || input.values.length === 0) {
    return { status: "skipped", reason: "insufficient_points" };
  }
  const cadence = medianCadenceDays(input.timestamps);
  if (cadence === null) return { status: "skipped", reason: "invalid_cadence" };

  const steps = Math.min(MAX_FORECAST_HORIZON, Math.max(1, Math.ceil(requested / cadence)));
  const forecast = forecastSeries(input.values, steps, { seasonLength: inferSeasonLength(input.timestamps) });
  if (!forecast) return { status: "skipped", reason: "insufficient_points" };

  const lower = input.direction === "lower_is_better";
  const latest = input.values[input.values.length - 1];
  const worse = (v: number, ref: number) => (lower ? v >= ref : v <= ref);
  // Eşik zaten aşılmışsa tahmin sinyali değil, mevcut eşik ihlali konusudur.
  const open = (ref: number | null): ref is number => ref !== null && !worse(latest, ref);
  const critRef = open(input.critical) ? input.critical : null;
  const warnRef = open(input.warn) ? input.warn : null;
  if (critRef === null && warnRef === null) {
    return { status: "skipped", reason: "already_breached" };
  }
  const badEdge = (p: { p10: number; p90: number }) => (lower ? p.p90 : p.p10);

  type Hit = { level: ForecastBreachLevel; basis: ForecastBreachBasis; limit: number; p: (typeof forecast.points)[number] };
  const firstHit = (ref: number | null, basis: ForecastBreachBasis) => {
    if (ref === null) return null;
    return forecast.points.find((p) => worse(basis === "point" ? p.value : badEdge(p), ref)) ?? null;
  };
  let hit: Hit | null = null;
  const critPoint = firstHit(critRef, "point");
  const warnPoint = firstHit(warnRef, "point");
  const critInterval = firstHit(critRef, "interval");
  if (critPoint && critRef !== null) hit = { level: "critical", basis: "point", limit: critRef, p: critPoint };
  else if (warnPoint && warnRef !== null) hit = { level: "warning", basis: "point", limit: warnRef, p: warnPoint };
  else if (critInterval && critRef !== null) hit = { level: "critical", basis: "interval", limit: critRef, p: critInterval };
  if (!hit) return { status: "skipped", reason: "no_breach" };

  const selected = forecast.backtest.find((b) => b.model === forecast.model) ?? forecast.backtest[0];
  const severity: "critical" | "warning" = hit.level === "critical" && hit.basis === "point" ? "critical" : "warning";
  const op = lower ? ">=" : "<=";
  return {
    status: "breach",
    engineVersion: FORECAST_BREACH_ENGINE_VERSION,
    level: hit.level,
    basis: hit.basis,
    severity,
    limit: hit.limit,
    step: hit.p.step,
    daysToBreach: round2(hit.p.step * cadence),
    predicted: hit.p.value,
    p10: hit.p.p10,
    p90: hit.p.p90,
    requestedHorizonDays: requested,
    horizonDays: round2(steps * cadence),
    steps,
    cadenceDays: round2(cadence),
    model: forecast.model,
    modelParams: forecast.params,
    backtest: { mae: selected.mae, rmse: selected.rmse, mape: selected.mape, points: selected.points },
    forecastEvidence: forecast.evidence,
    formula:
      `tahmin(adım ${hit.p.step}) ${hit.basis === "point" ? "değeri" : lower ? "p90" : "p10"} ${op} ` +
      `${hit.level === "critical" ? "kritik" : "uyarı"} eşiği (${hit.limit}); ` +
      `adım=${round2(cadence)} gün; model=${forecast.model}`,
    limits: [
      "İstatistiksel ekstrapolasyondur; tahmin doğruluğu veya kalibrasyon iddia etmez.",
      "Aralık, tek adımlı geriye dönük testin ampirik artıklarından türetilir.",
      ...(hit.basis === "interval" ? ["Yalnızca aralığın kötü ucu eşiği geçiyor; nokta tahmin geçmiyor."] : []),
      ...(steps * cadence < requested ? [`Ufuk en çok ${MAX_FORECAST_HORIZON} adımla sınırlı; kapsanan ufuk ${round2(steps * cadence)} gün.`] : []),
      `Geriye dönük test kanıt düzeyi: ${forecast.evidence}.`,
    ],
  };
}
