import type { KpiSpec, KpiSpecDirection } from "./types";

/**
 * Paket KPI kimliği → yön (polarite) kataloğu.
 *
 * Yalnızca tanım gereği tek yönlü olan metrikler listelenir. Hedef bandı
 * olan oranlar (ör. kredi/mevduat) bilinçli olarak dışarıda bırakılır:
 * yönü yoktur, bağlama göre insan belirler. Eşik değeri burada tutulmaz.
 */
export const KPI_DIRECTIONS: Readonly<Record<string, KpiSpecDirection>> = {
  // Üretim
  oee: "higher_is_better",
  first_pass_yield: "higher_is_better",
  scrap_rate: "lower_is_better",
  capacity_utilization: "higher_is_better",
  on_time_delivery: "higher_is_better",
  unit_production_cost: "lower_is_better",
  inventory_turnover: "higher_is_better",
  supplier_defect_rate: "lower_is_better",
  // Perakende
  gross_margin: "higher_is_better",
  average_transaction_value: "higher_is_better",
  conversion_rate: "higher_is_better",
  stockout_rate: "lower_is_better",
  shrinkage: "lower_is_better",
  sales_per_store: "higher_is_better",
  return_rate: "lower_is_better",
  // Bankacılık
  net_interest_margin: "higher_is_better",
  cost_income_ratio: "lower_is_better",
  npl_ratio: "lower_is_better",
  return_on_equity: "higher_is_better",
  provision_coverage: "higher_is_better",
  // Teknoloji
  arr: "higher_is_better",
  net_revenue_retention: "higher_is_better",
  churn_rate: "lower_is_better",
  cac_payback: "lower_is_better",
  cloud_cost_ratio: "lower_is_better",
};

/** Paket tanımı önceliklidir; katalogda yoksa `null` (yön bilinmiyor). */
export function kpiSpecDirection(spec: KpiSpec): KpiSpecDirection | null {
  return spec.direction ?? KPI_DIRECTIONS[spec.id] ?? null;
}
