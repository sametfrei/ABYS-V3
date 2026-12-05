import { describe, expect, it } from "vitest";
import { INDUSTRY_PACKS } from "../src/lib/industry/packs";
import { calculateKpiSpec } from "../src/lib/industry/kpi-calculators";

/**
 * İngilizce KPI formüllerinin anlam doğrulaması (operatör iskeleti
 * karşılaştırmasından daha güçlü iki bağımsız katman):
 *
 * 1. Terim sözlüğü: TR formül, gözden geçirilmiş TR→EN terim sözlüğüyle terim
 *    terim çevrildiğinde EN formülün BİREBİR aynısı olmalı. Pay/payda yeri,
 *    gruplama, sabitler ve terim tutarlılığı (aynı TR terim her yerde aynı EN
 *    terim) böylece kanıtlanır. Sözlük bu dosyadadır ve insan incelemesine açıktır.
 *
 * 2. Hesaplayıcı eşdeğerliği: EN formüldeki her terim bir kanonik alana
 *    bağlanır (bağlanmamış kelime kalırsa test kırılır), formül sayılarla
 *    değerlendirilir ve sonuç üretimdeki `calculateKpiSpec` ile karşılaştırılır.
 *    Aritmetik olmayan tanımsal formüller açıkça listelenir ve hariç tutulur.
 */

// --- 1. Terim sözlüğü (TR formül terimi → EN formül terimi) ---------------
const GLOSSARY: Record<string, string> = {
  kullanılabilirlik: "availability",
  performans: "performance",
  kalite: "quality",
  "ideal çevrim süresi": "ideal cycle time",
  "üretilen birim": "units produced",
  "çalışma süresi": "run time",
  "ilk seferde hatasız birim": "units defect-free on first pass",
  "toplam birim": "total units",
  "fire birim": "scrapped units",
  "toplam üretim": "total production",
  "gerçek üretim süresi": "actual production time",
  "kullanılabilir kapasite": "available capacity",
  "zamanında teslim edilen sipariş": "orders delivered on time",
  "toplam sipariş": "total orders",
  "toplam üretim maliyeti": "total production cost",
  "satılan malın maliyeti": "cost of goods sold",
  "ortalama stok değeri": "average inventory value",
  "hatalı gelen birim": "defective incoming units",
  "gelen toplam birim": "total incoming units",
  "net satış": "net sales",
  "işlem sayısı": "number of transactions",
  "ziyaretçi sayısı": "number of visitors",
  "stokta olmayan SKU-zaman": "out-of-stock SKU-time",
  "toplam SKU-zaman": "total SKU-time",
  "açıklanamayan stok kaybı": "unexplained inventory loss",
  satış: "sales",
  "aktif mağaza sayısı": "number of active stores",
  "iade edilen birim": "units returned",
  "satılan birim": "units sold",
  "faiz geliri": "interest income",
  "faiz gideri": "interest expense",
  "ortalama faiz getiren varlıklar": "average interest-earning assets",
  "faaliyet gideri": "operating expense",
  "faaliyet geliri": "operating income",
  "takipteki krediler": "non-performing loans",
  "toplam krediler": "total loans",
  "toplam mevduat": "total deposits",
  "net kâr": "net profit",
  "ortalama özkaynak": "average equity",
  "ayrılan karşılık": "provisions set aside",
  "aktif aboneliklerin yıllıklandırılmış geliri": "annualized revenue of active subscriptions",
  başlangıç: "starting",
  genişleme: "expansion",
  daralma: "contraction",
  churn: "churn",
  "başlangıç MRR": "starting MRR",
  "dönem içinde kaybedilen müşteri": "customers lost during the period",
  "dönem başı müşteri": "customers at period start",
  gelir: "revenue",
  "servis maliyeti": "cost of service",
  "müşteri edinme maliyeti": "customer acquisition cost",
  "aylık brüt kâr": "monthly gross profit",
  "müşteri başına": "per customer",
  "bulut altyapı maliyeti": "cloud infrastructure cost",
  "çıktı ürün ağırlığı": "output product weight",
  kg: "kg",
  "kullanılan hammadde ağırlığı": "raw material weight used",
  "fire hammadde": "raw material waste",
  "kullanılan hammadde": "raw material used",
  "partide sağlam üretilen birim": "good units produced in the batch",
  "partide planlanan birim": "units planned for the batch",
  "tüketilen enerji": "energy consumed",
  kWh: "kWh",
  "üretilen ürün": "product produced",
  "sevk edilen birim": "units shipped",
  "sipariş edilen birim": "units ordered",
  "teslim edilen toplam sipariş": "total orders delivered",
  "kalite kontrolde hatalı bulunan birim": "units found defective in quality control",
  "satılmayan veya iade dönen birim": "units unsold or returned",
  "zamanında tamamlanan teslimat": "deliveries completed on time",
  "toplam teslimat": "total deliveries",
  "zamanında ve eksiksiz teslimat": "deliveries on time and in full",
  "taşınan yük": "load carried",
  "araç kapasitesi": "vehicle capacity",
  "yüksüz kat edilen km": "km driven empty",
  "toplam km": "total km",
  "toplam taşıma maliyeti": "total transport cost",
  "sevkiyat sayısı": "number of shipments",
  "hasarlı teslimat": "damaged deliveries",
  "toplam bekleme süresi": "total waiting time",
  dk: "min",
  "hizmet verilen hasta sayısı": "number of patients served",
  "dolu yatak-gün": "occupied bed-days",
  "kullanılabilir yatak-gün": "available bed-days",
  "toplam yatış günü": "total inpatient days",
  "taburcu sayısı": "number of discharges",
  "gelinmeyen randevu": "missed appointments",
  "planlanan randevu": "scheduled appointments",
  "iptal edilen randevu": "cancelled appointments",
  "tamamlanan bakım": "completed care",
  "protokol süreci": "protocol processes",
  "başlatılan süreç": "processes started",
  "30 gün içinde yeniden yatış": "readmissions within 30 days",
  "memnuniyet puanları toplamı": "sum of satisfaction scores",
  "anket yanıt sayısı": "number of survey responses",
  "zamanında kalkan uçuş": "flights departed on time",
  "gerçekleşen kalkış": "departures operated",
  "zamanında varan uçuş": "flights arrived on time",
  "gerçekleşen varış": "arrivals operated",
  "gerçekleştirilen uçuş": "flights operated",
  "planlanan uçuş": "flights scheduled",
  "gelir getiren yolcu-km": "revenue passenger-km",
  RPK: "RPK",
  "arz edilen koltuk-km": "available seat-km",
  ASK: "ASK",
  "biniş yapan yolcu": "passengers boarded",
  "sunulan koltuk": "seats offered",
  "toplam turnaround süresi": "total turnaround time",
  "turnaround sayısı": "number of turnarounds",
  "hatalı işlenen bagaj": "mishandled bags",
  "taşınan yolcu": "passengers carried",
  "tüketilen yakıt": "fuel consumed",
  "çözülen taleplerin toplam çözüm süresi": "total resolution time of resolved requests",
  saat: "hours",
  "çözülen talep sayısı": "number of resolved requests",
  "SLA süresi içinde tamamlanan başvuru": "applications completed within the SLA",
  "tamamlanan başvuru": "applications completed",
  "gerçekleşen harcama": "actual spending",
  "onaylı bütçe ödeneği": "approved budget appropriation",
  "tamamlanan satın almaların toplam süreç günü": "total process days of completed procurements",
  "tamamlanan satın alma sayısı": "number of completed procurements",
  "çözülen talep": "requests resolved",
  "alınan talep": "requests received",
  // Tarım
  "hasat edilen ürün": "harvested product",
  "hasat edilen alan": "harvested area",
  dekar: "decare",
  "ekilen alan": "planted area",
  "sulama suyu": "irrigation water",
  "m³": "m³",
  "girdi maliyeti": "input cost",
  "hasat sonrası kayıp veya bozulan ürün": "post-harvest lost or spoiled product",
  "üretilen süt": "milk produced",
  litre: "litres",
  "sağmal hayvan sayısı": "number of lactating animals",
  // Müşteri operasyonları
  "SLA süresi içinde çözülen destek talebi": "tickets resolved within SLA",
  "çözülen destek talebi": "tickets resolved",
  "çözülen destek taleplerinin toplam çözüm süresi": "total resolution time of resolved tickets",
  "ilk temasta çözülen destek talebi": "tickets resolved at first contact",
  "dönem sonunda açık destek talebi": "tickets open at period end",
  "dönemde alınan destek talebi": "tickets received in the period",
  "yanıtlanan çağrıların toplam bekleme süresi": "total wait time of answered calls",
  saniye: "seconds",
  "yanıtlanan çağrı": "calls answered",
  "terk edilen çağrı": "abandoned calls",
  "gelen çağrı": "offered calls",
  "CSAT puanları toplamı": "sum of CSAT scores",
  "anket yanıtı sayısı": "number of survey responses",
  // Enerji
  "üretilen enerji": "energy generated",
  MWh: "MWh",
  "kurulu güç": "installed capacity",
  MW: "MW",
  "dönem saati": "period hours",
  "kullanılabilir saat": "available hours",
  "şebekeye giren enerji": "energy entering the network",
  "faturalanan enerji": "energy billed",
  "toplam elektrik üretim maliyeti": "total generation cost",
  "abonelerin toplam kesinti dakikası": "total customer interruption minutes",
  "hizmet verilen abone sayısı": "customers served",
};

/** Formülü [terim | ayraç] dizisine böler; ayraçlar boşluktan arındırılır. */
function tokens(formula: string): string[] {
  return formula
    .split(/(\s*[/×−+()=;]\s*)/)
    .map((part) => (/^\s*[/×−+()=;]\s*$/.test(part) ? part.trim() : part.trim()))
    .filter((part) => part !== "");
}
const isSeparator = (token: string) => /^[/×−+()=;]$/.test(token);

describe("1. EN formül = TR formülün terim sözlüğüyle çevirisi", () => {
  const allKpis = INDUSTRY_PACKS.flatMap((pack) => pack.kpis.map((kpi) => ({ pack, kpi })));

  it.each(allKpis.map(({ pack, kpi }) => [`${pack.id}:${kpi.id}`, kpi.formula, kpi.formulaEn!]))(
    "%s",
    (_id, tr, en) => {
      const translated = tokens(tr).map((token) => {
        if (isSeparator(token) || /^\d+$/.test(token)) return token;
        const term = GLOSSARY[token];
        expect(term, `sözlükte yok: "${token}"`).toBeDefined();
        return term;
      });
      expect(translated).toEqual(tokens(en));
    }
  );

  it("sözlükte kullanılmayan (eski) terim yok", () => {
    const used = new Set(allKpis.flatMap(({ kpi }) => tokens(kpi.formula)));
    expect(Object.keys(GLOSSARY).filter((term) => !used.has(term))).toEqual([]);
  });
});

// --- 2. Hesaplayıcı eşdeğerliği -------------------------------------------
/**
 * Aritmetik olmayan, tanımsal formüller: hesap tanımı metinde kısaltılmıştır
 * (ör. ARR = MRR × 12; OEE bileşen tanımı). Bunlar değerlendirilmez; listenin
 * değişmesi bilinçli bir karar olmalıdır.
 */
const DESCRIPTIVE = ["manufacturing:oee", "technology:arr", "technology:cac_payback"];

/** EN formül terimi → kanonik alan (KPI başına). Birim parantezleri (kg) vb. değer değildir. */
const BINDINGS: Record<string, Record<string, string>> = {
  "manufacturing:first_pass_yield": { "units defect-free on first pass": "good_units", "total units": "total_units" },
  "manufacturing:scrap_rate": { "scrapped units": "scrap_units", "total production": "total_units" },
  "manufacturing:capacity_utilization": {
    "actual production time": "actual_production_time",
    "available capacity": "available_capacity_time",
  },
  "manufacturing:on_time_delivery": { "orders delivered on time": "orders_delivered_on_time", "total orders": "orders_total" },
  "manufacturing:unit_production_cost": { "total production cost": "production_cost", "units produced": "total_units" },
  "manufacturing:inventory_turnover": { "cost of goods sold": "cogs", "average inventory value": "inventory_value" },
  "manufacturing:supplier_defect_rate": {
    "defective incoming units": "supplier_defect_units",
    "total incoming units": "received_units",
  },
  "retail:gross_margin": { "net sales": "net_sales", "cost of goods sold": "cogs" },
  "retail:average_transaction_value": { "net sales": "net_sales", "number of transactions": "transactions" },
  "retail:conversion_rate": { "number of transactions": "transactions", "number of visitors": "footfall" },
  "retail:inventory_turnover": { "cost of goods sold": "cogs", "average inventory value": "inventory_value" },
  "retail:stockout_rate": { "out-of-stock SKU-time": "stockout_units", "total SKU-time": "demand_units" },
  "retail:shrinkage": { "unexplained inventory loss": "shrink_value", sales: "net_sales" },
  "retail:sales_per_store": { "net sales": "net_sales", "number of active stores": "active_stores" },
  "retail:return_rate": { "units returned": "returned_units", "units sold": "units_sold" },
  "banking:net_interest_margin": {
    "interest income": "interest_income",
    "interest expense": "interest_expense",
    "average interest-earning assets": "earning_assets",
  },
  "banking:cost_income_ratio": { "operating expense": "operating_expense", "operating income": "operating_income" },
  "banking:npl_ratio": { "non-performing loans": "non_performing_loans", "total loans": "total_loans" },
  "banking:loan_to_deposit": { "total loans": "total_loans", "total deposits": "total_deposits" },
  "banking:return_on_equity": { "net profit": "net_profit", "average equity": "equity" },
  "banking:provision_coverage": { "provisions set aside": "loan_provisions", "non-performing loans": "non_performing_loans" },
  "technology:net_revenue_retention": {
    "starting MRR": "starting_mrr",
    starting: "starting_mrr",
    expansion: "expansion_mrr",
    contraction: "contraction_mrr",
    churn: "churned_mrr",
  },
  "technology:churn_rate": {
    "customers lost during the period": "churned_customers",
    "customers at period start": "starting_customers",
  },
  "technology:gross_margin": { revenue: "revenue", "cost of service": "cogs" },
  "technology:cloud_cost_ratio": { "cloud infrastructure cost": "cloud_cost", revenue: "revenue" },
  "food_bakery:food_production_yield": {
    "output product weight": "output_weight_kg",
    "raw material weight used": "raw_material_input_kg",
  },
  "food_bakery:raw_material_waste_rate": { "raw material waste": "raw_material_waste_kg", "raw material used": "raw_material_input_kg" },
  "food_bakery:batch_yield": {
    "good units produced in the batch": "batch_good_units",
    "units planned for the batch": "batch_planned_units",
  },
  "food_bakery:food_unit_production_cost": { "total production cost": "production_cost", "units produced": "output_units" },
  "food_bakery:energy_intensity": { "energy consumed": "energy_kwh", "product produced": "output_weight_kg" },
  "food_bakery:order_fill_rate": { "units shipped": "units_shipped", "units ordered": "units_ordered" },
  "food_bakery:food_on_time_delivery": {
    "orders delivered on time": "orders_delivered_on_time",
    "total orders delivered": "orders_total",
  },
  "food_bakery:product_defect_rate": {
    "units found defective in quality control": "defective_units",
    "units produced": "output_units",
  },
  "food_bakery:unsold_product_rate": { "units unsold or returned": "unsold_units", "units produced": "output_units" },
  "logistics:logistics_on_time_delivery": {
    "deliveries completed on time": "deliveries_on_time",
    "total deliveries": "deliveries_total",
  },
  "logistics:otif": { "deliveries on time and in full": "deliveries_on_time_in_full", "total deliveries": "deliveries_total" },
  "logistics:vehicle_capacity_utilization": { "load carried": "load_carried_kg", "vehicle capacity": "vehicle_capacity_kg" },
  "logistics:empty_km_ratio": { "km driven empty": "empty_km", "total km": "total_km" },
  "logistics:cost_per_shipment": { "total transport cost": "transport_cost", "number of shipments": "shipments" },
  "logistics:damaged_delivery_rate": { "damaged deliveries": "damaged_deliveries", "total deliveries": "deliveries_total" },
  "logistics:cost_per_km": { "total transport cost": "transport_cost", "total km": "total_km" },
  "healthcare:avg_patient_wait_time": {
    "total waiting time": "total_wait_minutes",
    "number of patients served": "patients_served",
  },
  "healthcare:bed_occupancy_rate": { "occupied bed-days": "occupied_bed_days", "available bed-days": "available_bed_days" },
  "healthcare:average_length_of_stay": { "total inpatient days": "inpatient_bed_days", "number of discharges": "discharges" },
  "healthcare:appointment_no_show_rate": {
    "missed appointments": "no_show_appointments",
    "scheduled appointments": "scheduled_appointments",
  },
  "healthcare:appointment_cancellation_rate": {
    "cancelled appointments": "cancelled_appointments",
    "scheduled appointments": "scheduled_appointments",
  },
  "healthcare:care_process_completion_rate": {
    "completed care/protocol processes": "completed_care_processes",
    "processes started": "started_care_processes",
  },
  "healthcare:readmission_rate_30d": { "readmissions within 30 days": "readmissions_30d", "number of discharges": "discharges" },
  "healthcare:patient_satisfaction_score": {
    "sum of satisfaction scores": "satisfaction_score_sum",
    "number of survey responses": "survey_responses",
  },
  "aviation:on_time_departure_rate": { "flights departed on time": "departures_on_time", "departures operated": "departures_total" },
  "aviation:on_time_arrival_rate": { "flights arrived on time": "arrivals_on_time", "arrivals operated": "arrivals_total" },
  "aviation:flight_completion_rate": { "flights operated": "flights_operated", "flights scheduled": "flights_scheduled" },
  "aviation:passenger_load_factor": {
    "revenue passenger-km (RPK)": "revenue_passenger_km",
    "available seat-km (ASK)": "available_seat_km",
  },
  "aviation:seat_occupancy_rate": { "passengers boarded": "passengers_boarded", "seats offered": "seats_offered" },
  "aviation:average_turnaround_time": {
    "total turnaround time": "total_turnaround_minutes",
    "number of turnarounds": "turnarounds",
  },
  "aviation:mishandled_baggage_rate": { "mishandled bags": "mishandled_bags", "passengers carried": "passengers_carried" },
  "aviation:fuel_per_flight": { "fuel consumed": "fuel_consumed_kg", "flights operated": "flights_operated" },
  "public_services:avg_request_resolution_time": {
    "total resolution time of resolved requests": "total_resolution_hours",
    "number of resolved requests": "requests_resolved",
  },
  "public_services:sla_compliance_rate": {
    "applications completed within the SLA": "applications_completed_within_sla",
    "applications completed": "applications_completed",
  },
  "public_services:budget_execution_rate": { "actual spending": "actual_expenditure", "approved budget appropriation": "approved_budget" },
  "public_services:procurement_cycle_time": {
    "total process days of completed procurements": "total_procurement_days",
    "number of completed procurements": "procurements_completed",
  },
  "public_services:request_resolution_rate": { "requests resolved": "requests_resolved", "requests received": "requests_received" },
  "agriculture:agri_yield_per_area": { "harvested product": "harvested_kg", "harvested area": "harvested_area_decare" },
  "agriculture:agri_harvested_area_rate": { "harvested area": "harvested_area_decare", "planted area": "planted_area_decare" },
  "agriculture:agri_water_intensity": { "irrigation water": "irrigation_water_m3", "harvested product": "harvested_kg" },
  "agriculture:agri_input_cost_per_area": { "input cost": "agri_input_cost", "planted area": "planted_area_decare" },
  "agriculture:agri_post_harvest_loss_rate": {
    "post-harvest lost or spoiled product": "post_harvest_loss_kg",
    "harvested product": "harvested_kg",
  },
  "agriculture:agri_milk_yield_per_animal": { "milk produced": "milk_liters", "number of lactating animals": "lactating_animals" },
  "customer_operations:cx_sla_compliance_rate": {
    "tickets resolved within SLA": "tickets_resolved_within_sla",
    "tickets resolved": "tickets_resolved",
  },
  "customer_operations:cx_avg_resolution_time": {
    "total resolution time of resolved tickets": "total_ticket_resolution_hours",
    "tickets resolved": "tickets_resolved",
  },
  "customer_operations:cx_first_contact_resolution": {
    "tickets resolved at first contact": "tickets_resolved_first_contact",
    "tickets resolved": "tickets_resolved",
  },
  "customer_operations:cx_backlog_ratio": {
    "tickets open at period end": "tickets_open_end",
    "tickets received in the period": "tickets_received",
  },
  "customer_operations:cx_avg_speed_of_answer": {
    "total wait time of answered calls": "total_answer_wait_seconds",
    "calls answered": "calls_answered",
  },
  "customer_operations:cx_call_abandonment_rate": { "abandoned calls": "calls_abandoned", "offered calls": "calls_offered" },
  "customer_operations:cx_csat_average": { "sum of CSAT scores": "csat_score_sum", "number of survey responses": "csat_responses" },
  "energy:power_capacity_factor": {
    "energy generated": "generated_mwh",
    "installed capacity": "installed_capacity_mw",
    "period hours": "period_hours",
  },
  "energy:power_availability_rate": { "available hours": "available_hours", "period hours": "period_hours" },
  "energy:power_network_loss_rate": { "energy entering the network": "energy_input_mwh", "energy billed": "energy_billed_mwh" },
  "energy:power_generation_cost_per_mwh": { "total generation cost": "generation_cost", "energy generated": "generated_mwh" },
  "energy:power_interruption_minutes_per_customer": {
    "total customer interruption minutes": "customer_interruption_minutes",
    "customers served": "customers_served",
  },
};

/** Birim açıklaması olan parantezler değer değildir: "(kg)", "(min)", "(hours)", "(kWh)". */
const UNIT_PARENS = /\s*\((?:kg|kWh|min|hours|decare|m³|MWh|MW|litres|seconds)\)/g;

/** Yalnızca sayı, + − × / ve parantez içeren ifadeyi değerlendirir (eval yok). */
function evaluate(expression: string): number {
  const src = expression.replace(/×/g, "*").replace(/−/g, "-");
  let pos = 0;
  const peek = () => src[pos];
  const skip = () => {
    while (src[pos] === " ") pos++;
  };
  function primary(): number {
    skip();
    if (peek() === "(") {
      pos++;
      const value = sum();
      skip();
      if (src[pos++] !== ")") throw new Error(`")" bekleniyor: ${expression}`);
      return value;
    }
    const match = /^\d+(?:\.\d+)?/.exec(src.slice(pos));
    if (!match) throw new Error(`Değerlendirilemeyen metin: "${src.slice(pos)}" (${expression})`);
    pos += match[0].length;
    return Number(match[0]);
  }
  function product(): number {
    let value = primary();
    for (skip(); peek() === "*" || peek() === "/"; skip()) {
      const op = src[pos++];
      const rhs = primary();
      value = op === "*" ? value * rhs : value / rhs;
    }
    return value;
  }
  function sum(): number {
    let value = product();
    for (skip(); peek() === "+" || peek() === "-"; skip()) {
      const op = src[pos++];
      const rhs = product();
      value = op === "+" ? value + rhs : value - rhs;
    }
    return value;
  }
  const result = sum();
  skip();
  if (pos !== src.length) throw new Error(`Fazla metin: "${src.slice(pos)}" (${expression})`);
  return result;
}

/** Deterministik sözde rastgele (tekrarlanabilir test). */
function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe("2. EN formül, üretim hesaplayıcısıyla aynı sonucu verir", () => {
  const allKpis = INDUSTRY_PACKS.flatMap((pack) => pack.kpis.map((kpi) => ({ key: `${pack.id}:${kpi.id}`, kpi })));

  it("her KPI ya bağlanmış ya da açıkça tanımsal olarak listelenmiş", () => {
    for (const { key } of allKpis) {
      expect(Boolean(BINDINGS[key]) !== DESCRIPTIVE.includes(key), key).toBe(true);
    }
    expect(Object.keys(BINDINGS).length + DESCRIPTIVE.length).toBe(allKpis.length);
  });

  it.each(allKpis.filter(({ key }) => BINDINGS[key]).map(({ key, kpi }) => [key, kpi]))("%s", (key, kpi) => {
    const binding = BINDINGS[key as string];
    const spec = kpi as (typeof allKpis)[number]["kpi"];
    // Bağlanan her alan hesaplayıcının gerçekten kullandığı alanlardan olmalı.
    for (const field of Object.values(binding)) expect(spec.requiredFields, field).toContain(field);

    const random = rng(key.length * 7919);
    let compared = 0;
    for (let attempt = 0; attempt < 40 && compared < 5; attempt++) {
      const inputs: Record<string, number> = {};
      for (const field of spec.requiredFields) inputs[field] = Math.round(1 + random() * 999);
      const production = calculateKpiSpec(spec, inputs);
      if (production.value === null) continue; // ör. pay > payda reddi: başka girdiyle dene

      // Uzun terimler önce yerine konur ("starting MRR" "starting"den önce).
      let expression = spec.formulaEn!.replace(UNIT_PARENS, "");
      for (const term of Object.keys(binding).sort((a, b) => b.length - a.length)) {
        expression = expression.split(term).join(String(inputs[binding[term]]));
      }
      let value = evaluate(expression);
      // Yüzde birimli ve metinde "× 100" yazmayan çekirdek paket formülleri
      // oranı yüzde olarak raporlar (hesaplayıcı ×100 uygular).
      if (spec.unit === "%" && !spec.formulaEn!.includes("× 100")) value *= 100;
      expect(value, `${key} girdiler=${JSON.stringify(inputs)}`).toBeCloseTo(production.value, 9);
      compared++;
    }
    expect(compared, `${key}: geçerli girdi bulunamadı`).toBeGreaterThan(0);
  });
});
