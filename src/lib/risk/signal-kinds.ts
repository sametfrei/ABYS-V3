import type { RiskRule } from "@/lib/intelligence/risk-signals";

/** `signals.category_id` değerleri: risk motoru tarafından üretilen sinyal türleri. */
export const RISK_SIGNAL_CATEGORY = {
  threshold: "kpi_risk_threshold",
  trend: "kpi_risk_trend",
  anomaly: "kpi_risk_anomaly",
  forecast_breach: "kpi_forecast_breach",
} as const satisfies Record<RiskRule | "forecast_breach", string>;

export type RiskSignalKind = keyof typeof RISK_SIGNAL_CATEGORY;

export const RISK_SIGNAL_CATEGORIES: readonly string[] = Object.values(RISK_SIGNAL_CATEGORY);

export function riskSignalKindOf(categoryId: string): RiskSignalKind | null {
  for (const [kind, category] of Object.entries(RISK_SIGNAL_CATEGORY)) {
    if (category === categoryId) return kind as RiskSignalKind;
  }
  return null;
}
