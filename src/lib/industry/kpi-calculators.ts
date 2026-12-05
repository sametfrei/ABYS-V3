import type { KpiSpec } from "./types";

/**
 * Sektör paketlerindeki `functionName` değerlerinin tek uygulama noktası.
 * Hesaplar saf ve deterministiktir: model çağrısı, tahmin veya varsayılan
 * dolgu yoktur. Girdi eksikse ya da payda sıfırsa sayı üretilmez.
 */

export type KpiRejectionReason = "negative_input" | "share_out_of_range";

export interface KpiCalculation {
  functionName: string;
  value: number | null;
  inputs: Record<string, number>;
  missingFields: string[];
  invalidFields: string[];
  denominatorZero: boolean;
  /**
   * Girdiler mevcut ama tutarsız: negatif sayım/miktar veya pay > payda
   * (ör. hatalı birim > üretilen birim → dönem/kapsam uyuşmazlığı). Sayı üretilmez.
   */
  rejectedReason: KpiRejectionReason | null;
}

type Rejected = { rejected: KpiRejectionReason };
type Calculator = (inputs: Record<string, number>) => number | null | Rejected;

function ratioPercent(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : (numerator / denominator) * 100;
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

/**
 * Sektör paketleri (packs-sectors.ts) için sıkı yardımcılar: sayım/miktar
 * negatif olamaz; bir bütünün parçası olan pay paydayı aşamaz (aşıyorsa
 * girdiler aynı dönem/kapsamdan gelmiyordur).
 */
function strictShare(part: number, whole: number): number | null | Rejected {
  if (part < 0 || whole < 0) return { rejected: "negative_input" };
  if (whole === 0) return null;
  if (part > whole) return { rejected: "share_out_of_range" };
  return (part / whole) * 100;
}

/** Pay > payda olabilen oranlar (ör. bütçe aşımı) için: yalnızca negatiflik reddedilir. */
function strictRatioPercent(numerator: number, denominator: number): number | null | Rejected {
  if (numerator < 0 || denominator < 0) return { rejected: "negative_input" };
  return denominator === 0 ? null : (numerator / denominator) * 100;
}

function strictPerUnit(total: number, count: number, scale = 1): number | null | Rejected {
  if (total < 0 || count < 0) return { rejected: "negative_input" };
  return count === 0 ? null : (total / count) * scale;
}

const SECTOR_CALCULATORS: Record<string, Calculator> = {
  // Gıda ve fırın
  foodProductionYield: (i) => strictRatioPercent(i.output_weight_kg, i.raw_material_input_kg),
  rawMaterialWasteRate: (i) => strictShare(i.raw_material_waste_kg, i.raw_material_input_kg),
  batchYield: (i) => strictShare(i.batch_good_units, i.batch_planned_units),
  foodUnitProductionCost: (i) => strictPerUnit(i.production_cost, i.output_units),
  energyIntensity: (i) => strictPerUnit(i.energy_kwh, i.output_weight_kg),
  orderFillRate: (i) => strictShare(i.units_shipped, i.units_ordered),
  foodOnTimeDelivery: (i) => strictShare(i.orders_delivered_on_time, i.orders_total),
  productDefectRate: (i) => strictShare(i.defective_units, i.output_units),
  unsoldProductRate: (i) => strictShare(i.unsold_units, i.output_units),
  // Lojistik
  logisticsOnTimeDelivery: (i) => strictShare(i.deliveries_on_time, i.deliveries_total),
  otif: (i) => strictShare(i.deliveries_on_time_in_full, i.deliveries_total),
  vehicleCapacityUtilization: (i) => strictShare(i.load_carried_kg, i.vehicle_capacity_kg),
  emptyKmRatio: (i) => strictShare(i.empty_km, i.total_km),
  costPerShipment: (i) => strictPerUnit(i.transport_cost, i.shipments),
  damagedDeliveryRate: (i) => strictShare(i.damaged_deliveries, i.deliveries_total),
  costPerKm: (i) => strictPerUnit(i.transport_cost, i.total_km),
  // Sağlık (yalnızca toplulaştırılmış sayımlar)
  avgPatientWaitTime: (i) => strictPerUnit(i.total_wait_minutes, i.patients_served),
  bedOccupancyRate: (i) => strictShare(i.occupied_bed_days, i.available_bed_days),
  averageLengthOfStay: (i) => strictPerUnit(i.inpatient_bed_days, i.discharges),
  appointmentNoShowRate: (i) => strictShare(i.no_show_appointments, i.scheduled_appointments),
  appointmentCancellationRate: (i) => strictShare(i.cancelled_appointments, i.scheduled_appointments),
  careProcessCompletionRate: (i) => strictShare(i.completed_care_processes, i.started_care_processes),
  readmissionRate30d: (i) => strictShare(i.readmissions_30d, i.discharges),
  patientSatisfactionScore: (i) => strictPerUnit(i.satisfaction_score_sum, i.survey_responses),
  // Havacılık
  onTimeDepartureRate: (i) => strictShare(i.departures_on_time, i.departures_total),
  onTimeArrivalRate: (i) => strictShare(i.arrivals_on_time, i.arrivals_total),
  flightCompletionRate: (i) => strictShare(i.flights_operated, i.flights_scheduled),
  passengerLoadFactor: (i) => strictShare(i.revenue_passenger_km, i.available_seat_km),
  seatOccupancyRate: (i) => strictShare(i.passengers_boarded, i.seats_offered),
  averageTurnaroundTime: (i) => strictPerUnit(i.total_turnaround_minutes, i.turnarounds),
  mishandledBaggageRate: (i) => strictPerUnit(i.mishandled_bags, i.passengers_carried, 1000),
  fuelPerFlight: (i) => strictPerUnit(i.fuel_consumed_kg, i.flights_operated),
  // Tarım
  agriYieldPerArea: (i) => strictPerUnit(i.harvested_kg, i.harvested_area_decare),
  agriHarvestedAreaRate: (i) => strictShare(i.harvested_area_decare, i.planted_area_decare),
  agriWaterIntensity: (i) => strictPerUnit(i.irrigation_water_m3, i.harvested_kg, 1000),
  agriInputCostPerArea: (i) => strictPerUnit(i.agri_input_cost, i.planted_area_decare),
  agriPostHarvestLossRate: (i) => strictShare(i.post_harvest_loss_kg, i.harvested_kg),
  agriMilkYieldPerAnimal: (i) => strictPerUnit(i.milk_liters, i.lactating_animals),
  // Müşteri operasyonları
  cxSlaComplianceRate: (i) => strictShare(i.tickets_resolved_within_sla, i.tickets_resolved),
  cxAvgResolutionTime: (i) => strictPerUnit(i.total_ticket_resolution_hours, i.tickets_resolved),
  cxFirstContactResolution: (i) => strictShare(i.tickets_resolved_first_contact, i.tickets_resolved),
  cxBacklogRatio: (i) => strictRatioPercent(i.tickets_open_end, i.tickets_received),
  cxAvgSpeedOfAnswer: (i) => strictPerUnit(i.total_answer_wait_seconds, i.calls_answered),
  cxCallAbandonmentRate: (i) => strictShare(i.calls_abandoned, i.calls_offered),
  cxCsatAverage: (i) => strictPerUnit(i.csat_score_sum, i.csat_responses),
  // Enerji
  powerCapacityFactor: (i) => {
    if (i.generated_mwh < 0 || i.installed_capacity_mw < 0 || i.period_hours < 0) return { rejected: "negative_input" };
    const possible = i.installed_capacity_mw * i.period_hours;
    if (possible === 0) return null;
    if (i.generated_mwh > possible) return { rejected: "share_out_of_range" };
    return (i.generated_mwh / possible) * 100;
  },
  powerAvailabilityRate: (i) => strictShare(i.available_hours, i.period_hours),
  powerNetworkLossRate: (i) => {
    if (i.energy_input_mwh < 0 || i.energy_billed_mwh < 0) return { rejected: "negative_input" };
    if (i.energy_input_mwh === 0) return null;
    if (i.energy_billed_mwh > i.energy_input_mwh) return { rejected: "share_out_of_range" };
    return ((i.energy_input_mwh - i.energy_billed_mwh) / i.energy_input_mwh) * 100;
  },
  powerGenerationCostPerMwh: (i) => strictPerUnit(i.generation_cost, i.generated_mwh),
  powerInterruptionMinutesPerCustomer: (i) => strictPerUnit(i.customer_interruption_minutes, i.customers_served),
  // Kamu
  avgRequestResolutionTime: (i) => strictPerUnit(i.total_resolution_hours, i.requests_resolved),
  slaComplianceRate: (i) => strictShare(i.applications_completed_within_sla, i.applications_completed),
  budgetExecutionRate: (i) => strictRatioPercent(i.actual_expenditure, i.approved_budget),
  procurementCycleTime: (i) => strictPerUnit(i.total_procurement_days, i.procurements_completed),
  requestResolutionRate: (i) => strictShare(i.requests_resolved, i.requests_received),
};

const CALCULATORS: Record<string, Calculator> = {
  ...SECTOR_CALCULATORS,
  oee: (i) => {
    const runTime = i.planned_production_time - i.downtime_minutes;
    if (runTime <= 0 || i.planned_production_time <= 0 || i.total_units <= 0) return null;
    const availability = runTime / i.planned_production_time;
    const performance = (i.ideal_cycle_time_minutes * i.total_units) / runTime;
    const quality = i.good_units / i.total_units;
    return availability * performance * quality * 100;
  },
  firstPassYield: (i) => ratioPercent(i.good_units, i.total_units),
  scrapRate: (i) => ratioPercent(i.scrap_units, i.total_units),
  capacityUtilization: (i) => ratioPercent(i.actual_production_time, i.available_capacity_time),
  onTimeDelivery: (i) => ratioPercent(i.orders_delivered_on_time, i.orders_total),
  unitProductionCost: (i) => ratio(i.production_cost, i.total_units),
  inventoryTurnover: (i) => ratio(i.cogs, i.inventory_value),
  supplierDefectRate: (i) => ratioPercent(i.supplier_defect_units, i.received_units),
  grossMargin: (i) => {
    const revenue = i.net_sales ?? i.revenue;
    return revenue === undefined ? null : ratioPercent(revenue - i.cogs, revenue);
  },
  averageTransactionValue: (i) => ratio(i.net_sales, i.transactions),
  conversionRate: (i) => ratioPercent(i.transactions, i.footfall),
  stockoutRate: (i) => ratioPercent(i.stockout_units, i.demand_units),
  shrinkage: (i) => ratioPercent(i.shrink_value, i.net_sales),
  salesPerStore: (i) => ratio(i.net_sales, i.active_stores),
  returnRate: (i) => ratioPercent(i.returned_units, i.units_sold),
  netInterestMargin: (i) =>
    ratioPercent(i.interest_income - i.interest_expense, i.earning_assets),
  costIncomeRatio: (i) => ratioPercent(i.operating_expense, i.operating_income),
  nplRatio: (i) => ratioPercent(i.non_performing_loans, i.total_loans),
  loanToDeposit: (i) => ratioPercent(i.total_loans, i.total_deposits),
  returnOnEquity: (i) => ratioPercent(i.net_profit, i.equity),
  provisionCoverage: (i) => ratioPercent(i.loan_provisions, i.non_performing_loans),
  arr: (i) => i.mrr * 12,
  netRevenueRetention: (i) =>
    ratioPercent(
      i.starting_mrr + i.expansion_mrr - i.contraction_mrr - i.churned_mrr,
      i.starting_mrr
    ),
  churnRate: (i) => ratioPercent(i.churned_customers, i.starting_customers),
  cacPayback: (i) => {
    if (i.new_customers <= 0 || i.gross_margin_pct <= 0) return null;
    const cac = i.marketing_spend / i.new_customers;
    return ratio(cac, i.arpu * (i.gross_margin_pct / 100));
  },
  cloudCostRatio: (i) => ratioPercent(i.cloud_cost, i.revenue),
};

export function hasKpiCalculator(functionName: string): boolean {
  return Object.prototype.hasOwnProperty.call(CALCULATORS, functionName);
}

export function listKpiCalculatorNames(): string[] {
  return Object.keys(CALCULATORS).sort();
}

export function calculateKpiSpec(
  spec: Pick<KpiSpec, "functionName" | "requiredFields">,
  rawInputs: Record<string, unknown>
): KpiCalculation {
  const inputs: Record<string, number> = {};
  const invalidFields: string[] = [];
  for (const [field, raw] of Object.entries(rawInputs)) {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      inputs[field] = raw;
    } else if (typeof raw === "string" && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) inputs[field] = parsed;
      else invalidFields.push(field);
    }
  }

  const missingFields = spec.requiredFields.filter((field) => inputs[field] === undefined);
  const calculator = CALCULATORS[spec.functionName];
  if (!calculator || missingFields.length > 0) {
    return {
      functionName: spec.functionName,
      value: null,
      inputs,
      missingFields,
      invalidFields,
      denominatorZero: false,
      rejectedReason: null,
    };
  }

  const outcome = calculator(inputs);
  if (outcome !== null && typeof outcome === "object") {
    return {
      functionName: spec.functionName,
      value: null,
      inputs,
      missingFields,
      invalidFields,
      denominatorZero: false,
      rejectedReason: outcome.rejected,
    };
  }
  return {
    functionName: spec.functionName,
    value: outcome === null || !Number.isFinite(outcome) ? null : outcome,
    inputs,
    missingFields,
    invalidFields,
    denominatorZero: outcome === null,
    rejectedReason: null,
  };
}
