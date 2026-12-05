import type { IndustryPack, KpiSpec } from "./types";

/**
 * Sektör paketlerinin İngilizce içeriği (paket açıklaması, KPI adı, formül,
 * not, veri koşulu, tanım kaynağı). Hesap ve anlam TR tanımla birebir aynıdır;
 * yalnızca dil değişir. Anahtar paket kimliğidir: aynı KPI kimliği farklı
 * paketlerde farklı formüle sahip olabilir (ör. gross_margin).
 *
 * Tamlık `tests/industry-packs-en.test.ts` ile denetlenir: her paket ve her
 * KPI için gerekli EN alanlar dolu olmalı ve Türkçe karakter içermemelidir.
 */

type KpiEn = Pick<KpiSpec, "formulaEn"> &
  Partial<Pick<KpiSpec, "nameEn" | "noteEn" | "dataConditionsEn" | "definitionSourceEn">>;

interface PackEn {
  noteEn: string;
  kpis: Record<string, KpiEn>;
}

const SAME_RECORD = "All inputs must be in the same record, for the same period and scope.";

export const PACKS_EN: Record<string, PackEn> = {
  manufacturing: {
    noteEn: "Common core for discrete/process manufacturing, automotive suppliers and electronics.",
    kpis: {
      oee: {
        nameEn: "Overall equipment effectiveness (OEE)",
        formulaEn: "availability × performance × quality; performance = ideal cycle time × units produced / run time",
      },
      first_pass_yield: { nameEn: "First pass yield", formulaEn: "units defect-free on first pass / total units" },
      scrap_rate: { nameEn: "Scrap rate", formulaEn: "scrapped units / total production" },
      capacity_utilization: { nameEn: "Capacity utilization", formulaEn: "actual production time / available capacity" },
      on_time_delivery: { nameEn: "On-time delivery", formulaEn: "orders delivered on time / total orders" },
      unit_production_cost: { nameEn: "Unit production cost", formulaEn: "total production cost / units produced" },
      inventory_turnover: { nameEn: "Inventory turnover", formulaEn: "cost of goods sold / average inventory value" },
      supplier_defect_rate: { nameEn: "Supplier defect rate", formulaEn: "defective incoming units / total incoming units" },
    },
  },
  retail: {
    noteEn: "Common core for grocery, fashion, electronics, discount retail and marketplaces.",
    kpis: {
      gross_margin: { nameEn: "Gross profit margin", formulaEn: "(net sales − cost of goods sold) / net sales" },
      average_transaction_value: { nameEn: "Average transaction value", formulaEn: "net sales / number of transactions" },
      conversion_rate: { nameEn: "Conversion rate", formulaEn: "number of transactions / number of visitors" },
      inventory_turnover: { nameEn: "Inventory turnover", formulaEn: "cost of goods sold / average inventory value" },
      stockout_rate: { nameEn: "Stockout rate", formulaEn: "out-of-stock SKU-time / total SKU-time" },
      shrinkage: { nameEn: "Shrinkage rate", formulaEn: "unexplained inventory loss / sales" },
      sales_per_store: { nameEn: "Sales per store", formulaEn: "net sales / number of active stores" },
      return_rate: { nameEn: "Return rate", formulaEn: "units returned / units sold" },
    },
  },
  banking: {
    noteEn: "Common core for commercial banking, payments and asset management.",
    kpis: {
      net_interest_margin: {
        nameEn: "Net interest margin",
        formulaEn: "(interest income − interest expense) / average interest-earning assets",
      },
      cost_income_ratio: { nameEn: "Cost-to-income ratio", formulaEn: "operating expense / operating income" },
      npl_ratio: { nameEn: "Non-performing loan ratio", formulaEn: "non-performing loans / total loans" },
      loan_to_deposit: { nameEn: "Loan-to-deposit ratio", formulaEn: "total loans / total deposits" },
      return_on_equity: { nameEn: "Return on equity", formulaEn: "net profit / average equity" },
      provision_coverage: { nameEn: "Provision coverage ratio", formulaEn: "provisions set aside / non-performing loans" },
    },
  },
  technology: {
    noteEn: "Common core for subscription, licensing, cloud infrastructure and marketplace business models.",
    kpis: {
      arr: { nameEn: "Annual recurring revenue (ARR)", formulaEn: "annualized revenue of active subscriptions" },
      net_revenue_retention: {
        nameEn: "Net revenue retention (NRR)",
        formulaEn: "(starting + expansion − contraction − churn) / starting MRR",
      },
      churn_rate: { nameEn: "Customer churn rate", formulaEn: "customers lost during the period / customers at period start" },
      gross_margin: { nameEn: "Gross profit margin", formulaEn: "(revenue − cost of service) / revenue" },
      cac_payback: { nameEn: "CAC payback period", formulaEn: "customer acquisition cost / monthly gross profit (per customer)" },
      cloud_cost_ratio: { nameEn: "Cloud cost-to-revenue ratio", formulaEn: "cloud infrastructure cost / revenue" },
    },
  },
  food_bakery: {
    noteEn: "Bread, baked goods and packaged food production; raw material yield, waste, batch yield, energy and delivery.",
    kpis: {
      food_production_yield: {
        formulaEn: "output product weight (kg) / raw material weight used (kg) × 100",
        noteEn: "Values below 100% are normal because of water loss in baking; no threshold is defined.",
        dataConditionsEn: `${SAME_RECORD} Weights must be in the same unit (kg).`,
      },
      raw_material_waste_rate: {
        formulaEn: "raw material waste (kg) / raw material used (kg) × 100",
        dataConditionsEn: `${SAME_RECORD} Waste must be part of the input (waste ≤ input).`,
      },
      batch_yield: {
        formulaEn: "good units produced in the batch / units planned for the batch × 100",
        dataConditionsEn: "Both fields must be in the same batch record; good units above plan count as a scope mismatch.",
      },
      food_unit_production_cost: {
        formulaEn: "total production cost / units produced",
        dataConditionsEn: `${SAME_RECORD} Cost must be in a single currency.`,
      },
      energy_intensity: {
        formulaEn: "energy consumed (kWh) / product produced (kg)",
        dataConditionsEn: `${SAME_RECORD} Energy must be measured for the same line/site and the same period.`,
      },
      order_fill_rate: {
        formulaEn: "units shipped / units ordered × 100",
        dataConditionsEn: `${SAME_RECORD} Shipments must fall within the related orders (shipped ≤ ordered).`,
      },
      food_on_time_delivery: {
        formulaEn: "orders delivered on time / total orders delivered × 100",
        dataConditionsEn: `${SAME_RECORD} The "on time" definition is set in the source system.`,
      },
      product_defect_rate: {
        formulaEn: "units found defective in quality control / units produced × 100",
        dataConditionsEn: SAME_RECORD,
      },
      unsold_product_rate: {
        formulaEn: "units unsold or returned / units produced × 100",
        dataConditionsEn: SAME_RECORD,
      },
    },
  },
  logistics: {
    noteEn: "Road freight, warehousing and courier; delivery performance, capacity, cost and damage.",
    kpis: {
      logistics_on_time_delivery: {
        formulaEn: "deliveries completed on time / total deliveries × 100",
        dataConditionsEn: `${SAME_RECORD} The "on time" window is defined in the source system/contract.`,
      },
      otif: {
        formulaEn: "deliveries on time and in full / total deliveries × 100",
        dataConditionsEn: SAME_RECORD,
      },
      vehicle_capacity_utilization: {
        formulaEn: "load carried (kg) / vehicle capacity (kg) × 100",
        dataConditionsEn: `${SAME_RECORD} Load and capacity must cover the same trip/vehicle and use the same unit.`,
      },
      empty_km_ratio: {
        formulaEn: "km driven empty / total km × 100",
        dataConditionsEn: SAME_RECORD,
      },
      cost_per_shipment: {
        formulaEn: "total transport cost / number of shipments",
        dataConditionsEn: `${SAME_RECORD} Cost must be in a single currency.`,
      },
      damaged_delivery_rate: {
        formulaEn: "damaged deliveries / total deliveries × 100",
        dataConditionsEn: SAME_RECORD,
      },
      cost_per_km: {
        formulaEn: "total transport cost / total km",
        dataConditionsEn: SAME_RECORD,
      },
    },
  },
  healthcare: {
    noteEn:
      "Hospitals, outpatient clinics and diagnostic services: ONLY aggregated, anonymous operational counts. No patient identity or personal health data is used.",
    kpis: {
      avg_patient_wait_time: {
        formulaEn: "total waiting time (min) / number of patients served",
        dataConditionsEn: `${SAME_RECORD} Counts aggregated at unit/service level; patient-level records are not used.`,
      },
      bed_occupancy_rate: {
        formulaEn: "occupied bed-days / available bed-days × 100",
        noteEn:
          "A target-band metric (very low and very high occupancy are separate risks); direction and thresholds are set by the organization.",
        dataConditionsEn: SAME_RECORD,
        definitionSourceEn: "OECD Health Statistics — curative (acute) care bed occupancy rate definition",
      },
      average_length_of_stay: {
        formulaEn: "total inpatient days / number of discharges",
        noteEn: "Depends on case mix; direction and thresholds are set by the organization in clinical context.",
        dataConditionsEn: SAME_RECORD,
        definitionSourceEn: "OECD Health Statistics — average length of stay (ALOS) definition",
      },
      appointment_no_show_rate: {
        formulaEn: "missed appointments / scheduled appointments × 100",
        dataConditionsEn: SAME_RECORD,
      },
      appointment_cancellation_rate: {
        formulaEn: "cancelled appointments / scheduled appointments × 100",
        dataConditionsEn: SAME_RECORD,
      },
      care_process_completion_rate: {
        formulaEn: "completed care/protocol processes / processes started × 100",
        dataConditionsEn: `${SAME_RECORD} The same starting cohort must be tracked.`,
      },
      readmission_rate_30d: {
        formulaEn: "readmissions within 30 days / number of discharges × 100",
        dataConditionsEn: `${SAME_RECORD} Aggregated count; patient matching is done in the source system.`,
      },
      patient_satisfaction_score: {
        formulaEn: "sum of satisfaction scores / number of survey responses",
        dataConditionsEn: `${SAME_RECORD} The scale (e.g. 1–5) is defined in the source survey; scales must not be mixed.`,
      },
    },
  },
  aviation: {
    noteEn: "Passenger and cargo airlines and ground handling; punctuality, completion, load, turnaround, baggage and fuel.",
    kpis: {
      on_time_departure_rate: {
        formulaEn: "flights departed on time / departures operated × 100",
        dataConditionsEn: `${SAME_RECORD} The "on time" classification is made in the source system.`,
        definitionSourceEn: "Common industry definition (e.g. US DOT/BTS): at most 15 minutes from the scheduled time",
      },
      on_time_arrival_rate: {
        formulaEn: "flights arrived on time / arrivals operated × 100",
        dataConditionsEn: `${SAME_RECORD} The "on time" classification is made in the source system.`,
        definitionSourceEn: "Common industry definition (e.g. US DOT/BTS): at most 15 minutes from the scheduled time",
      },
      flight_completion_rate: {
        formulaEn: "flights operated / flights scheduled × 100",
        dataConditionsEn: SAME_RECORD,
      },
      passenger_load_factor: {
        formulaEn: "revenue passenger-km (RPK) / available seat-km (ASK) × 100",
        dataConditionsEn: SAME_RECORD,
        definitionSourceEn: "ICAO/IATA standard traffic measures: passenger load factor = RPK / ASK",
      },
      seat_occupancy_rate: {
        formulaEn: "passengers boarded / seats offered × 100",
        dataConditionsEn: `${SAME_RECORD} Not distance-weighted; must not be confused with RPK/ASK.`,
      },
      average_turnaround_time: {
        formulaEn: "total turnaround time (min) / number of turnarounds",
        dataConditionsEn: `${SAME_RECORD} Aircraft type mix affects comparisons between periods.`,
      },
      mishandled_baggage_rate: {
        formulaEn: "mishandled bags / passengers carried × 1000",
        dataConditionsEn: SAME_RECORD,
        definitionSourceEn: "SITA Baggage IT Insights — mishandled bags per 1,000 passengers definition",
      },
      fuel_per_flight: {
        formulaEn: "fuel consumed (kg) / flights operated",
        dataConditionsEn: `${SAME_RECORD} Fuel must be in kg; fleet/route mix creates differences between periods.`,
      },
    },
  },
  agriculture: {
    noteEn: "Crop farming, greenhouses and livestock; yield per area, water use, input cost and post-harvest loss.",
    kpis: {
      agri_yield_per_area: {
        formulaEn: "harvested product (kg) / harvested area (decare)",
        noteEn: "Not comparable across crop types; no threshold is defined.",
        dataConditionsEn: `${SAME_RECORD} Product and area must be for the same plot/crop and season.`,
      },
      agri_harvested_area_rate: {
        formulaEn: "harvested area (decare) / planted area (decare) × 100",
        dataConditionsEn: `${SAME_RECORD} Harvested area cannot exceed planted area.`,
      },
      agri_water_intensity: {
        formulaEn: "irrigation water (m³) / harvested product (kg) × 1000",
        dataConditionsEn: `${SAME_RECORD} Water and product must be measured for the same plot and season.`,
      },
      agri_input_cost_per_area: {
        formulaEn: "input cost / planted area (decare)",
        noteEn: "Input cost covers direct inputs such as seed, fertiliser, crop protection and fuel; the scope is defined by the organisation.",
        dataConditionsEn: `${SAME_RECORD} Cost must be in a single currency.`,
      },
      agri_post_harvest_loss_rate: {
        formulaEn: "post-harvest lost or spoiled product (kg) / harvested product (kg) × 100",
        dataConditionsEn: `${SAME_RECORD} Loss must be part of the harvest (loss ≤ harvest).`,
      },
      agri_milk_yield_per_animal: {
        formulaEn: "milk produced (litres) / number of lactating animals",
        dataConditionsEn: `${SAME_RECORD} Milk and animal count must be for the same period and herd.`,
      },
    },
  },
  customer_operations: {
    noteEn: "Contact centre, help desk and field service; SLA compliance, resolution time, first contact resolution, backlog and abandonment.",
    kpis: {
      cx_sla_compliance_rate: {
        formulaEn: "tickets resolved within SLA / tickets resolved × 100",
        dataConditionsEn: `${SAME_RECORD} The SLA is defined in the organisation's contract; ABYS does not set it.`,
      },
      cx_avg_resolution_time: {
        formulaEn: "total resolution time of resolved tickets (hours) / tickets resolved",
        dataConditionsEn: SAME_RECORD,
      },
      cx_first_contact_resolution: {
        formulaEn: "tickets resolved at first contact / tickets resolved × 100",
        dataConditionsEn: `${SAME_RECORD} The "first contact" definition is set in the source system.`,
      },
      cx_backlog_ratio: {
        formulaEn: "tickets open at period end / tickets received in the period × 100",
        dataConditionsEn: `${SAME_RECORD} Backlog carried over from earlier periods can push the ratio above 100%.`,
      },
      cx_avg_speed_of_answer: {
        formulaEn: "total wait time of answered calls (seconds) / calls answered",
        dataConditionsEn: SAME_RECORD,
      },
      cx_call_abandonment_rate: {
        formulaEn: "abandoned calls / offered calls × 100",
        dataConditionsEn: `${SAME_RECORD} Abandoned calls must be part of offered calls.`,
      },
      cx_csat_average: {
        formulaEn: "sum of CSAT scores / number of survey responses",
        dataConditionsEn: `${SAME_RECORD} The score scale is defined in the source survey.`,
      },
    },
  },
  energy: {
    noteEn: "Power generation (conventional/renewable) and distribution; capacity factor, availability, network loss, generation cost and interruptions.",
    kpis: {
      power_capacity_factor: {
        formulaEn: "energy generated (MWh) / (installed capacity (MW) × period hours) × 100",
        dataConditionsEn: `${SAME_RECORD} Generation cannot exceed installed capacity over the period.`,
      },
      power_availability_rate: {
        formulaEn: "available hours / period hours × 100",
        dataConditionsEn: `${SAME_RECORD} Available hours cannot exceed period hours.`,
      },
      power_network_loss_rate: {
        formulaEn: "(energy entering the network − energy billed) / energy entering the network × 100",
        noteEn: "Includes technical and non-technical losses; split them in the source system.",
        dataConditionsEn: `${SAME_RECORD} Billed energy above input energy makes the record inconsistent.`,
      },
      power_generation_cost_per_mwh: {
        formulaEn: "total generation cost / energy generated (MWh)",
        dataConditionsEn: `${SAME_RECORD} Cost must be in a single currency.`,
      },
      power_interruption_minutes_per_customer: {
        formulaEn: "total customer interruption minutes / customers served",
        dataConditionsEn: `${SAME_RECORD} Planned vs unplanned interruptions are split in the source system.`,
      },
    },
  },
  public_services: {
    noteEn: "Municipal and public service units; application/request resolution, SLA, budget execution and procurement.",
    kpis: {
      avg_request_resolution_time: {
        formulaEn: "total resolution time of resolved requests (hours) / number of resolved requests",
        dataConditionsEn: SAME_RECORD,
      },
      sla_compliance_rate: {
        formulaEn: "applications completed within the SLA / applications completed × 100",
        dataConditionsEn: `${SAME_RECORD} The SLA duration is defined in regulation/service standards; ABYS does not set it.`,
      },
      budget_execution_rate: {
        formulaEn: "actual spending / approved budget appropriation × 100",
        noteEn:
          "A target-band metric (under-execution and overspending are separate risks); direction and thresholds are set by the organization. Can exceed 100%.",
        dataConditionsEn: `${SAME_RECORD} Same budget line/unit and fiscal period; a single currency.`,
      },
      procurement_cycle_time: {
        formulaEn: "total process days of completed procurements / number of completed procurements",
        dataConditionsEn: SAME_RECORD,
      },
      request_resolution_rate: {
        formulaEn: "requests resolved / requests received × 100",
        dataConditionsEn: `${SAME_RECORD} The same application cohort must be tracked; resolutions carried over from earlier periods can push the rate above 100%, in which case no value is produced.`,
      },
    },
  },
};

/** Paketi EN içerikle birleştirir; TR alanlar ve hesap tanımı değişmez. */
export function withEnglishContent(pack: IndustryPack): IndustryPack {
  const en = PACKS_EN[pack.id];
  if (!en) return pack;
  return {
    ...pack,
    noteEn: pack.noteEn ?? en.noteEn,
    kpis: pack.kpis.map((kpi) => {
      const k = en.kpis[kpi.id];
      if (!k) return kpi;
      return {
        ...kpi,
        nameEn: kpi.nameEn ?? k.nameEn,
        formulaEn: kpi.formulaEn ?? k.formulaEn,
        noteEn: kpi.noteEn ?? k.noteEn,
        dataConditionsEn: kpi.dataConditionsEn ?? k.dataConditionsEn,
        definitionSourceEn: kpi.definitionSourceEn ?? k.definitionSourceEn,
      };
    }),
  };
}
