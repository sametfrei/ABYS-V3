import { INDUSTRY_PACKS } from "@/lib/industry/packs";
import { localDay } from "./period";
import { delayMinutes, durationMinutes } from "./engine";
import type {
  AggregationRecord,
  KpiAggregationContract,
  KpiAggregationEntry,
  MeasureContext,
  MeasureOutcome,
  StockDenominatorDescriptor,
  UnsupportedAggregation,
} from "./types";
import { isAggregationContract } from "./types";

/**
 * KPI toplulaştırma sözleşmeleri — dokuz sektör paketinin her KPI'sı için.
 *
 * Her sözleşme kaynak kanonik varlığı, dönem alanını, popülasyonu, pay/payda
 * tanımını, birim kuralını ve veri kalitesi koşullarını açıkça taşır. Kayıt
 * başına yalnızca toplanabilir ölçüler üretilir; değer, dönem toplamları
 * üzerinden mevcut KPI hesaplayıcısıyla (kpi-calculators.ts) hesaplanır.
 * Güvenilir toplulaştırması tanımlanamayan KPI'lar "requires_configuration"
 * olarak bırakılır; formül uydurulmaz.
 */

// ---------------------------------------------------------------------------
// Birim dönüşümleri (yalnızca kesin katsayılar; belirsiz dönüşüm reddedilir)
// ---------------------------------------------------------------------------

const MASS_TO_KG: Record<string, number> = { kg: 1, g: 0.001, gr: 0.001, t: 1000, ton: 1000, tonne: 1000, lb: 0.45359237 };
const ENERGY_TO_KWH: Record<string, number> = { kwh: 1, wh: 0.001, mwh: 1000 };
const DISTANCE_TO_KM: Record<string, number> = { km: 1, m: 0.001, mi: 1.609344 };

type Read = { ok: true; value: number } | { ok: false; outcome: MeasureOutcome };

function need(ctx: MeasureContext, record: AggregationRecord, field: string): Read {
  const value = ctx.number(record, field);
  if (value === "missing") return { ok: false, outcome: { kind: "invalid", reason: "missing_field", field } };
  if (value === "invalid") return { ok: false, outcome: { kind: "invalid", reason: "invalid_number", field } };
  return { ok: true, value };
}

function needConverted(
  ctx: MeasureContext,
  record: AggregationRecord,
  field: string,
  unitField: string,
  table: Record<string, number>,
  defaultUnit: string
): Read {
  const read = need(ctx, record, field);
  if (!read.ok) return read;
  const unit = (ctx.text(record, unitField) ?? defaultUnit).toLowerCase();
  const factor = table[unit];
  if (factor === undefined) return { ok: false, outcome: { kind: "invalid", reason: "incompatible_unit", field: unitField } };
  return { ok: true, value: read.value * factor };
}

/** Okumaları sırayla yapar; ilk hata kaydı dışlar. */
function collect(reads: Array<[string, Read]>): MeasureOutcome {
  const values: Record<string, number> = {};
  for (const [target, read] of reads) {
    if (!read.ok) return read.outcome;
    values[target] = read.value;
  }
  return { kind: "measures", values };
}

function direct(fieldMap: Record<string, string>) {
  return (record: AggregationRecord, ctx: MeasureContext): MeasureOutcome =>
    collect(Object.entries(fieldMap).map(([target, source]) => [target, need(ctx, record, source)]));
}

const SAME_SOURCE =
  "Yalnızca aynı konnektör kaynağının kayıtları birleştirilir; dönem yerel takvime göre (saat dilimi gözlemde) belirlenir.";

// ---------------------------------------------------------------------------
// Sevkiyat yardımcıları (gıda ve lojistik)
// ---------------------------------------------------------------------------

function isCancelled(ctx: MeasureContext, record: AggregationRecord): boolean {
  const status = ctx.text(record, "status")?.toLowerCase();
  return status === "cancelled" || status === "canceled" || status === "iptal";
}

/** Popülasyon: teslim edilmiş (delivered_date dolu), iptal edilmemiş sevkiyatlar. */
function deliveredShipment(ctx: MeasureContext, record: AggregationRecord): MeasureOutcome | null {
  if (isCancelled(ctx, record)) return { kind: "outside_population" };
  const delivered = ctx.time(record, "delivered_date");
  if (delivered === "missing") return { kind: "outside_population" };
  if (delivered === "invalid") return { kind: "invalid", reason: "invalid_time", field: "delivered_date" };
  return null;
}

/** Zamanında: teslim günü ≤ söz verilen gün (yerel takvim). */
function onTime(ctx: MeasureContext, record: AggregationRecord): boolean | MeasureOutcome {
  const promised = ctx.time(record, "promised_date");
  if (promised === "missing") return { kind: "invalid", reason: "missing_field", field: "promised_date" };
  if (promised === "invalid") return { kind: "invalid", reason: "invalid_time", field: "promised_date" };
  const delivered = ctx.time(record, "delivered_date") as string;
  return (localDay(delivered, ctx.timezone) as string) <= (localDay(promised, ctx.timezone) as string);
}

function onTimeMeasure(onTimeField: string, totalField: string) {
  return (record: AggregationRecord, ctx: MeasureContext): MeasureOutcome => {
    const gate = deliveredShipment(ctx, record);
    if (gate) return gate;
    const result = onTime(ctx, record);
    if (typeof result !== "boolean") return result;
    return { kind: "measures", values: { [onTimeField]: result ? 1 : 0, [totalField]: 1 } };
  };
}

const SHIPMENT_POPULATION =
  "Popülasyon: delivered_date dolu ve iptal edilmemiş sevkiyatlar; dönem teslim tarihine göre.";

// ---------------------------------------------------------------------------
// Havacılık yardımcıları
// ---------------------------------------------------------------------------

const ON_TIME_TOLERANCE_MINUTES = 15;
const ON_TIME_SOURCE = "ABD DOT/BTS tanımı: planlanan saatten en fazla 15 dakika sapma";

function flightStatus(ctx: MeasureContext, record: AggregationRecord): string | null {
  return ctx.text(record, "status")?.toLowerCase() ?? null;
}

const FLIGHT_STATUSES = new Set(["operated", "cancelled", "diverted", "scheduled"]);

function flightBusinessKey(record: AggregationRecord, ctx: MeasureContext): string | null {
  const number = ctx.text(record, "flight_number");
  const departure = ctx.time(record, "scheduled_departure");
  if (!number || departure === "missing" || departure === "invalid") return null;
  return `${number.toUpperCase()}|${departure}|${(ctx.text(record, "origin") ?? "").toUpperCase()}`;
}

/** Durumu tanımsız uçuş kaydı geçersizdir; "scheduled" henüz gerçekleşmemiştir. */
function operatedFlight(ctx: MeasureContext, record: AggregationRecord, allowDiverted = false): MeasureOutcome | null {
  const status = flightStatus(ctx, record);
  if (!status || !FLIGHT_STATUSES.has(status)) return { kind: "invalid", reason: "inconsistent_values", field: "status" };
  if (status === "operated" || (allowDiverted && status === "diverted")) return null;
  return { kind: "outside_population" };
}

function punctuality(actualField: string, plannedField: string, onTimeField: string, totalField: string, allowDiverted: boolean) {
  return (record: AggregationRecord, ctx: MeasureContext): MeasureOutcome => {
    const gate = operatedFlight(ctx, record, allowDiverted);
    if (gate) return gate;
    const planned = ctx.time(record, plannedField);
    const actual = ctx.time(record, actualField);
    for (const [field, value] of [[plannedField, planned], [actualField, actual]] as const) {
      if (value === "missing") return { kind: "invalid", reason: "missing_field", field };
      if (value === "invalid") return { kind: "invalid", reason: "invalid_time", field };
    }
    const delay = delayMinutes(planned as string, actual as string) as number;
    return {
      kind: "measures",
      values: { [onTimeField]: delay <= ON_TIME_TOLERANCE_MINUTES ? 1 : 0, [totalField]: 1 },
    };
  };
}

// ---------------------------------------------------------------------------
// Kamu yardımcıları
// ---------------------------------------------------------------------------

function elapsed(
  ctx: MeasureContext,
  record: AggregationRecord,
  startField: string,
  endField: string,
  unitMinutes: number,
  totalField: string,
  countField: string
): MeasureOutcome {
  const end = ctx.time(record, endField);
  if (end === "missing") return { kind: "outside_population" };
  if (end === "invalid") return { kind: "invalid", reason: "invalid_time", field: endField };
  const start = ctx.time(record, startField);
  if (start === "missing") return { kind: "invalid", reason: "missing_field", field: startField };
  if (start === "invalid") return { kind: "invalid", reason: "invalid_time", field: startField };
  const minutes = durationMinutes(start, end);
  if (minutes === null) return { kind: "invalid", reason: "inconsistent_values", field: endField };
  return { kind: "measures", values: { [totalField]: minutes / unitMinutes, [countField]: 1 } };
}

// ---------------------------------------------------------------------------
// Sözleşmeler
// ---------------------------------------------------------------------------

type ContractInput = Omit<KpiAggregationContract, "key" | "packId" | "kpiId">;

function contract(packId: string, kpiId: string, body: ContractInput): KpiAggregationContract {
  return { key: `${packId}:${kpiId}`, packId, kpiId, ...body };
}

function unsupported(
  packId: string,
  kpiId: string,
  reason: string,
  configurable?: StockDenominatorDescriptor
): UnsupportedAggregation {
  return { key: `${packId}:${kpiId}`, packId, kpiId, status: "requires_configuration", reason, ...(configurable ? { configurable } : {}) };
}

const BATCH = {
  entity: "production_batch" as const,
  mode: "flow" as const,
  timeField: "batch_date",
  groupBy: ["line"],
};

const FOOD: KpiAggregationEntry[] = [
  contract("food_bakery", "food_production_yield", {
    sourceFields: ["output_weight", "raw_material_input"],
    ...BATCH,
    method: "ratio_of_sums",
    numerator: "Σ çıktı ağırlığı (kg)",
    denominator: "Σ kullanılan hammadde (kg)",
    unitRule: "output_weight ve raw_material_input weight_unit'e göre kg'a çevrilir (g, t, lb); bilinmeyen birim reddedilir.",
    qualityConditions: ["İki ağırlık da aynı parti kaydında olmalı.", SAME_SOURCE],
    measure: (r, ctx) =>
      collect([
        ["output_weight_kg", needConverted(ctx, r, "output_weight", "weight_unit", MASS_TO_KG, "kg")],
        ["raw_material_input_kg", needConverted(ctx, r, "raw_material_input", "weight_unit", MASS_TO_KG, "kg")],
      ]),
  }),
  contract("food_bakery", "raw_material_waste_rate", {
    sourceFields: ["raw_material_waste", "raw_material_input"],
    ...BATCH,
    method: "ratio_of_sums",
    numerator: "Σ fire hammadde (kg)",
    denominator: "Σ kullanılan hammadde (kg)",
    unitRule: "weight_unit'e göre kg; fire girdiyi aşarsa kayıt tutarsız sayılır.",
    qualityConditions: ["Fire ≤ girdi (kayıt düzeyinde).", SAME_SOURCE],
    measure: (r, ctx) => {
      const outcome = collect([
        ["raw_material_waste_kg", needConverted(ctx, r, "raw_material_waste", "weight_unit", MASS_TO_KG, "kg")],
        ["raw_material_input_kg", needConverted(ctx, r, "raw_material_input", "weight_unit", MASS_TO_KG, "kg")],
      ]);
      if (outcome.kind === "measures" && outcome.values.raw_material_waste_kg > outcome.values.raw_material_input_kg) {
        return { kind: "invalid", reason: "inconsistent_values", field: "raw_material_waste" };
      }
      return outcome;
    },
  }),
  contract("food_bakery", "batch_yield", {
    sourceFields: ["good_units", "planned_units"],
    ...BATCH,
    method: "ratio_of_sums",
    numerator: "Σ sağlam birim",
    denominator: "Σ planlanan birim",
    unitRule: "Birim sayıları doğrudan toplanır.",
    qualityConditions: ["Sağlam birim ≤ planlanan birim (kayıt düzeyinde).", SAME_SOURCE],
    measure: (r, ctx) => {
      const outcome = collect([
        ["batch_good_units", need(ctx, r, "good_units")],
        ["batch_planned_units", need(ctx, r, "planned_units")],
      ]);
      if (outcome.kind === "measures" && outcome.values.batch_good_units > outcome.values.batch_planned_units) {
        return { kind: "invalid", reason: "inconsistent_values", field: "good_units" };
      }
      return outcome;
    },
  }),
  contract("food_bakery", "food_unit_production_cost", {
    sourceFields: ["production_cost", "output_units"],
    ...BATCH,
    method: "sum_per_count",
    numerator: "Σ üretim maliyeti",
    denominator: "Σ üretilen birim",
    currencyField: "currency",
    unitRule: "Dönem içinde tek para birimi zorunlu; kur çevrimi yapılmaz.",
    qualityConditions: ["Para birimi karışık veya kısmen boşsa değer üretilmez.", SAME_SOURCE],
    measure: direct({ production_cost: "production_cost", output_units: "output_units" }),
  }),
  contract("food_bakery", "energy_intensity", {
    sourceFields: ["energy_consumed", "output_weight"],
    ...BATCH,
    method: "ratio_of_sums",
    numerator: "Σ enerji (kWh)",
    denominator: "Σ çıktı ağırlığı (kg)",
    unitRule: "energy_unit'e göre kWh (Wh, MWh); weight_unit'e göre kg.",
    qualityConditions: ["Enerji ve çıktı aynı parti kaydında ölçülmeli.", SAME_SOURCE],
    measure: (r, ctx) =>
      collect([
        ["energy_kwh", needConverted(ctx, r, "energy_consumed", "energy_unit", ENERGY_TO_KWH, "kwh")],
        ["output_weight_kg", needConverted(ctx, r, "output_weight", "weight_unit", MASS_TO_KG, "kg")],
      ]),
  }),
  contract("food_bakery", "product_defect_rate", {
    sourceFields: ["defective_units", "output_units"],
    ...BATCH,
    method: "ratio_of_sums",
    numerator: "Σ hatalı birim",
    denominator: "Σ üretilen birim",
    unitRule: "Birim sayıları doğrudan toplanır.",
    qualityConditions: [SAME_SOURCE],
    measure: direct({ defective_units: "defective_units", output_units: "output_units" }),
  }),
  contract("food_bakery", "unsold_product_rate", {
    sourceFields: ["unsold_units", "output_units"],
    ...BATCH,
    method: "ratio_of_sums",
    numerator: "Σ satılmayan/iade birim",
    denominator: "Σ üretilen birim",
    unitRule: "Birim sayıları doğrudan toplanır.",
    qualityConditions: [SAME_SOURCE],
    measure: direct({ unsold_units: "unsold_units", output_units: "output_units" }),
  }),
  contract("food_bakery", "order_fill_rate", {
    sourceFields: ["delivered_date", "quantity_delivered", "quantity_ordered"],
    entity: "shipment",
    mode: "flow",
    timeField: "delivered_date",
    groupBy: [],
    method: "ratio_of_sums",
    numerator: "Σ min(teslim edilen miktar, sipariş miktarı)",
    denominator: "Σ sipariş miktarı",
    unitRule: "Fazla teslimat sipariş miktarıyla sınırlanır (bir satır %100'ü aşamaz).",
    qualityConditions: [SHIPMENT_POPULATION, SAME_SOURCE],
    measure: (r, ctx) => {
      const gate = deliveredShipment(ctx, r);
      if (gate) return gate;
      const outcome = collect([
        ["units_shipped", need(ctx, r, "quantity_delivered")],
        ["units_ordered", need(ctx, r, "quantity_ordered")],
      ]);
      if (outcome.kind !== "measures") return outcome;
      return {
        kind: "measures",
        values: {
          units_shipped: Math.min(outcome.values.units_shipped, outcome.values.units_ordered),
          units_ordered: outcome.values.units_ordered,
        },
      };
    },
  }),
  contract("food_bakery", "food_on_time_delivery", {
    sourceFields: ["delivered_date", "promised_date"],
    entity: "shipment",
    mode: "flow",
    timeField: "delivered_date",
    groupBy: [],
    method: "ratio_of_sums",
    numerator: "Σ zamanında teslim (teslim günü ≤ söz verilen gün)",
    denominator: "Σ teslim edilen sevkiyat",
    unitRule: "Sayım; gün düzeyinde yerel takvim karşılaştırması.",
    qualityConditions: [SHIPMENT_POPULATION, "promised_date yoksa kayıt dışlanır.", SAME_SOURCE],
    measure: onTimeMeasure("orders_delivered_on_time", "orders_total"),
  }),
];

const SHIPMENT_FLOW = { entity: "shipment" as const, mode: "flow" as const, timeField: "delivered_date", groupBy: ["carrier"] };
const TRIP_FLOW = { entity: "trip" as const, mode: "flow" as const, timeField: "trip_date", groupBy: ["vehicle_id"] };

const LOGISTICS: KpiAggregationEntry[] = [
  contract("logistics", "logistics_on_time_delivery", {
    sourceFields: ["delivered_date", "promised_date"],
    ...SHIPMENT_FLOW,
    method: "ratio_of_sums",
    numerator: "Σ zamanında teslim (teslim günü ≤ söz verilen gün)",
    denominator: "Σ teslim edilen sevkiyat",
    unitRule: "Sayım; gün düzeyinde yerel takvim karşılaştırması. Kayıt oranlarının ortalaması alınmaz.",
    qualityConditions: [SHIPMENT_POPULATION, "promised_date yoksa kayıt dışlanır.", SAME_SOURCE],
    measure: onTimeMeasure("deliveries_on_time", "deliveries_total"),
  }),
  contract("logistics", "otif", {
    sourceFields: ["delivered_date", "promised_date", "quantity_delivered", "quantity_ordered"],
    ...SHIPMENT_FLOW,
    method: "ratio_of_sums",
    numerator: "Σ zamanında VE eksiksiz (teslim ≥ sipariş miktarı) teslim",
    denominator: "Σ teslim edilen sevkiyat",
    unitRule: "Sayım.",
    qualityConditions: [SHIPMENT_POPULATION, "promised_date, quantity_ordered ve quantity_delivered zorunlu.", SAME_SOURCE],
    measure: (r, ctx) => {
      const gate = deliveredShipment(ctx, r);
      if (gate) return gate;
      const timely = onTime(ctx, r);
      if (typeof timely !== "boolean") return timely;
      const quantities = collect([
        ["delivered", need(ctx, r, "quantity_delivered")],
        ["ordered", need(ctx, r, "quantity_ordered")],
      ]);
      if (quantities.kind !== "measures") return quantities;
      const inFull = quantities.values.delivered >= quantities.values.ordered;
      return { kind: "measures", values: { deliveries_on_time_in_full: timely && inFull ? 1 : 0, deliveries_total: 1 } };
    },
  }),
  contract("logistics", "damaged_delivery_rate", {
    sourceFields: ["delivered_date", "damaged"],
    ...SHIPMENT_FLOW,
    method: "ratio_of_sums",
    numerator: "Σ hasarlı teslimat",
    denominator: "Σ teslim edilen sevkiyat",
    unitRule: "Sayım; damaged alanı boolean olmalı.",
    qualityConditions: [SHIPMENT_POPULATION, "damaged bilgisi yoksa kayıt dışlanır (hasarsız varsayılmaz).", SAME_SOURCE],
    measure: (r, ctx) => {
      const gate = deliveredShipment(ctx, r);
      if (gate) return gate;
      const damaged = ctx.boolean(r, "damaged");
      if (damaged === "missing") return { kind: "invalid", reason: "missing_field", field: "damaged" };
      if (damaged === "invalid") return { kind: "invalid", reason: "invalid_boolean", field: "damaged" };
      return { kind: "measures", values: { damaged_deliveries: damaged ? 1 : 0, deliveries_total: 1 } };
    },
  }),
  contract("logistics", "cost_per_shipment", {
    sourceFields: ["delivered_date", "shipment_cost"],
    ...SHIPMENT_FLOW,
    method: "sum_per_count",
    numerator: "Σ sevkiyat maliyeti",
    denominator: "teslim edilen sevkiyat sayısı (dış kimlik bazında benzersiz)",
    currencyField: "currency",
    unitRule: "Dönem içinde tek para birimi zorunlu; kur çevrimi yapılmaz.",
    qualityConditions: [SHIPMENT_POPULATION, "shipment_cost yoksa kayıt dışlanır.", SAME_SOURCE],
    measure: (r, ctx) => {
      const gate = deliveredShipment(ctx, r);
      if (gate) return gate;
      return collect([
        ["transport_cost", need(ctx, r, "shipment_cost")],
        ["shipments", { ok: true, value: 1 }],
      ]);
    },
  }),
  contract("logistics", "vehicle_capacity_utilization", {
    sourceFields: ["load_weight", "capacity_weight"],
    ...TRIP_FLOW,
    method: "ratio_of_sums",
    numerator: "Σ taşınan yük (kg)",
    denominator: "Σ araç kapasitesi (kg)",
    unitRule: "weight_unit'e göre kg. Sefer oranlarının ortalaması alınmaz (kapasite ağırlıklı).",
    qualityConditions: ["Yük ≤ kapasite (kayıt düzeyinde).", SAME_SOURCE],
    measure: (r, ctx) => {
      const outcome = collect([
        ["load_carried_kg", needConverted(ctx, r, "load_weight", "weight_unit", MASS_TO_KG, "kg")],
        ["vehicle_capacity_kg", needConverted(ctx, r, "capacity_weight", "weight_unit", MASS_TO_KG, "kg")],
      ]);
      if (outcome.kind === "measures" && outcome.values.load_carried_kg > outcome.values.vehicle_capacity_kg) {
        return { kind: "invalid", reason: "inconsistent_values", field: "load_weight" };
      }
      return outcome;
    },
  }),
  contract("logistics", "empty_km_ratio", {
    sourceFields: ["empty_distance", "total_distance"],
    ...TRIP_FLOW,
    method: "ratio_of_sums",
    numerator: "Σ boş mesafe (km)",
    denominator: "Σ toplam mesafe (km)",
    unitRule: "distance_unit'e göre km (m, mi).",
    qualityConditions: ["Boş mesafe ≤ toplam mesafe (kayıt düzeyinde).", SAME_SOURCE],
    measure: (r, ctx) => {
      const outcome = collect([
        ["empty_km", needConverted(ctx, r, "empty_distance", "distance_unit", DISTANCE_TO_KM, "km")],
        ["total_km", needConverted(ctx, r, "total_distance", "distance_unit", DISTANCE_TO_KM, "km")],
      ]);
      if (outcome.kind === "measures" && outcome.values.empty_km > outcome.values.total_km) {
        return { kind: "invalid", reason: "inconsistent_values", field: "empty_distance" };
      }
      return outcome;
    },
  }),
  contract("logistics", "cost_per_km", {
    sourceFields: ["trip_cost", "total_distance"],
    ...TRIP_FLOW,
    method: "ratio_of_sums",
    numerator: "Σ sefer maliyeti",
    denominator: "Σ toplam mesafe (km)",
    currencyField: "currency",
    unitRule: "distance_unit'e göre km; dönem içinde tek para birimi.",
    qualityConditions: [SAME_SOURCE],
    measure: (r, ctx) =>
      collect([
        ["transport_cost", need(ctx, r, "trip_cost")],
        ["total_km", needConverted(ctx, r, "total_distance", "distance_unit", DISTANCE_TO_KM, "km")],
      ]),
  }),
];

const CARE = {
  entity: "care_unit_period" as const,
  mode: "flow" as const,
  timeField: "period_start",
  periodEndField: "period_end",
  groupBy: ["department"],
};
const CARE_QUALITY = [
  "Kaynak kayıt birim düzeyinde toplulaştırılmış, anonim sayımdır; kişisel alan içeren kayıt sözleşmede reddedilir.",
  "Kayıt dönemi (period_start–period_end, dahil) tek bir toplulaştırma dönemine sığmalı.",
  SAME_SOURCE,
];

function care(kpiId: string, numerator: [string, string], denominator: [string, string], method: KpiAggregationContract["method"]) {
  return contract("healthcare", kpiId, {
    ...CARE,
    sourceFields: [numerator[0], denominator[0]],
    method,
    numerator: `Σ ${numerator[1]}`,
    denominator: `Σ ${denominator[1]}`,
    unitRule: "Sayımlar ve süreler doğrudan toplanır; birim düzeyi ortalamaların ortalaması alınmaz.",
    qualityConditions: CARE_QUALITY,
    measure: direct({ [numerator[0]]: numerator[0], [denominator[0]]: denominator[0] }),
  });
}

const HEALTHCARE: KpiAggregationEntry[] = [
  care("avg_patient_wait_time", ["total_wait_minutes", "toplam bekleme dakikası"], ["patients_served", "hizmet verilen hasta"], "sum_per_count"),
  care("bed_occupancy_rate", ["occupied_bed_days", "dolu yatak-gün"], ["available_bed_days", "kullanılabilir yatak-gün"], "ratio_of_sums"),
  care("average_length_of_stay", ["inpatient_bed_days", "yatış günü"], ["discharges", "taburcu"], "sum_per_count"),
  care("appointment_no_show_rate", ["no_show_appointments", "gelinmeyen randevu"], ["scheduled_appointments", "planlanan randevu"], "ratio_of_sums"),
  care("appointment_cancellation_rate", ["cancelled_appointments", "iptal randevu"], ["scheduled_appointments", "planlanan randevu"], "ratio_of_sums"),
  care("care_process_completion_rate", ["completed_care_processes", "tamamlanan süreç"], ["started_care_processes", "başlatılan süreç"], "ratio_of_sums"),
  care("readmission_rate_30d", ["readmissions_30d", "30 gün içinde yeniden yatış"], ["discharges", "taburcu"], "ratio_of_sums"),
  care("patient_satisfaction_score", ["satisfaction_score_sum", "memnuniyet puanı toplamı"], ["survey_responses", "anket yanıtı"], "sum_per_count"),
];

const FLIGHT = { entity: "flight_leg" as const, mode: "flow" as const, timeField: "scheduled_departure", groupBy: ["origin"], businessKey: flightBusinessKey };
const FLIGHT_QUALITY = [
  "status: operated | cancelled | diverted | scheduled; tanımsız durum kaydı dışlar.",
  "Aynı uçuş numarası + planlanan kalkış + kalkış noktası farklı kimliklerle gelirse belirsiz kabul edilip dışlanır.",
  SAME_SOURCE,
];

const AVIATION: KpiAggregationEntry[] = [
  contract("aviation", "on_time_departure_rate", {
    sourceFields: ["status", "scheduled_departure", "actual_departure"],
    ...FLIGHT,
    method: "ratio_of_sums",
    numerator: "Σ kalkış gecikmesi ≤ 15 dk olan uçuş",
    denominator: "Σ kalkış yapan uçuş (operated + diverted)",
    unitRule: "Sayım; gecikme = actual_departure − scheduled_departure.",
    qualityConditions: FLIGHT_QUALITY,
    definitionParams: { toleranceMinutes: ON_TIME_TOLERANCE_MINUTES, source: ON_TIME_SOURCE },
    measure: punctuality("actual_departure", "scheduled_departure", "departures_on_time", "departures_total", true),
  }),
  contract("aviation", "on_time_arrival_rate", {
    sourceFields: ["status", "scheduled_arrival", "actual_arrival"],
    ...FLIGHT,
    method: "ratio_of_sums",
    numerator: "Σ varış gecikmesi ≤ 15 dk olan uçuş",
    denominator: "Σ planlanan noktaya varan uçuş (operated; diverted popülasyon dışı)",
    unitRule: "Sayım; gecikme = actual_arrival − scheduled_arrival.",
    qualityConditions: FLIGHT_QUALITY,
    definitionParams: { toleranceMinutes: ON_TIME_TOLERANCE_MINUTES, source: ON_TIME_SOURCE },
    measure: punctuality("actual_arrival", "scheduled_arrival", "arrivals_on_time", "arrivals_total", false),
  }),
  contract("aviation", "flight_completion_rate", {
    sourceFields: ["status", "scheduled_departure"],
    ...FLIGHT,
    method: "ratio_of_sums",
    numerator: "Σ tamamlanan uçuş (operated)",
    denominator: "Σ planlanmış ve sonuçlanmış uçuş (operated + cancelled + diverted)",
    unitRule: "Sayım; 'scheduled' henüz gerçekleşmediği için popülasyon dışıdır.",
    qualityConditions: FLIGHT_QUALITY,
    measure: (r, ctx) => {
      const status = flightStatus(ctx, r);
      if (!status || !FLIGHT_STATUSES.has(status)) return { kind: "invalid", reason: "inconsistent_values", field: "status" };
      if (status === "scheduled") return { kind: "outside_population" };
      return { kind: "measures", values: { flights_operated: status === "operated" ? 1 : 0, flights_scheduled: 1 } };
    },
  }),
  contract("aviation", "passenger_load_factor", {
    sourceFields: ["status", "passengers", "seats_offered", "distance"],
    ...FLIGHT,
    method: "ratio_of_sums",
    numerator: "Σ yolcu × mesafe (RPK)",
    denominator: "Σ koltuk × mesafe (ASK)",
    unitRule: "distance_unit'e göre km. passengers alanı gelir getiren yolcu sayısıdır (kaynak sözleşmesi).",
    qualityConditions: ["Yolcu ≤ koltuk (kayıt düzeyinde).", ...FLIGHT_QUALITY],
    measure: (r, ctx) => {
      const gate = operatedFlight(ctx, r);
      if (gate) return gate;
      const outcome = collect([
        ["pax", need(ctx, r, "passengers")],
        ["seats", need(ctx, r, "seats_offered")],
        ["km", needConverted(ctx, r, "distance", "distance_unit", DISTANCE_TO_KM, "km")],
      ]);
      if (outcome.kind !== "measures") return outcome;
      const { pax, seats, km } = outcome.values;
      if (pax > seats) return { kind: "invalid", reason: "inconsistent_values", field: "passengers" };
      return { kind: "measures", values: { revenue_passenger_km: pax * km, available_seat_km: seats * km } };
    },
  }),
  contract("aviation", "seat_occupancy_rate", {
    sourceFields: ["status", "passengers", "seats_offered"],
    ...FLIGHT,
    method: "ratio_of_sums",
    numerator: "Σ yolcu",
    denominator: "Σ sunulan koltuk",
    unitRule: "Sayım; mesafe ağırlıklı değildir.",
    qualityConditions: ["Yolcu ≤ koltuk (kayıt düzeyinde).", ...FLIGHT_QUALITY],
    measure: (r, ctx) => {
      const gate = operatedFlight(ctx, r);
      if (gate) return gate;
      const outcome = collect([
        ["passengers_boarded", need(ctx, r, "passengers")],
        ["seats_offered", need(ctx, r, "seats_offered")],
      ]);
      if (outcome.kind === "measures" && outcome.values.passengers_boarded > outcome.values.seats_offered) {
        return { kind: "invalid", reason: "inconsistent_values", field: "passengers" };
      }
      return outcome;
    },
  }),
  contract("aviation", "mishandled_baggage_rate", {
    sourceFields: ["status", "mishandled_bags", "passengers"],
    ...FLIGHT,
    method: "ratio_of_sums",
    numerator: "Σ hatalı işlenen bagaj",
    denominator: "Σ taşınan yolcu (÷ 1000)",
    unitRule: "1.000 yolcu başına.",
    qualityConditions: FLIGHT_QUALITY,
    measure: (r, ctx) => {
      const gate = operatedFlight(ctx, r);
      if (gate) return gate;
      return collect([
        ["mishandled_bags", need(ctx, r, "mishandled_bags")],
        ["passengers_carried", need(ctx, r, "passengers")],
      ]);
    },
  }),
  contract("aviation", "fuel_per_flight", {
    sourceFields: ["status", "fuel_consumed"],
    ...FLIGHT,
    method: "sum_per_count",
    numerator: "Σ yakıt (kg)",
    denominator: "yakıt kaydı olan gerçekleşen uçuş sayısı",
    unitRule: "fuel_unit'e göre kg (t, lb). Litre yoğunluk bilinmeden çevrilmez ve reddedilir.",
    qualityConditions: FLIGHT_QUALITY,
    measure: (r, ctx) => {
      const gate = operatedFlight(ctx, r);
      if (gate) return gate;
      return collect([
        ["fuel_consumed_kg", needConverted(ctx, r, "fuel_consumed", "fuel_unit", MASS_TO_KG, "kg")],
        ["flights_operated", { ok: true, value: 1 }],
      ]);
    },
  }),
  contract("aviation", "average_turnaround_time", {
    sourceFields: ["on_block_at", "off_block_at"],
    entity: "aircraft_turnaround",
    mode: "flow",
    timeField: "on_block_at",
    groupBy: ["station"],
    method: "sum_per_count",
    numerator: "Σ (off-block − on-block) dakika",
    denominator: "tamamlanan turnaround sayısı",
    unitRule: "Dakika. off_block_at yoksa turnaround sürüyor sayılır (popülasyon dışı).",
    qualityConditions: ["off-block, on-block'tan önce olamaz.", SAME_SOURCE],
    measure: (r, ctx) => elapsed(ctx, r, "on_block_at", "off_block_at", 1, "total_turnaround_minutes", "turnarounds"),
  }),
];

const PUBLIC: KpiAggregationEntry[] = [
  contract("public_services", "avg_request_resolution_time", {
    sourceFields: ["created_at", "resolved_at"],
    entity: "service_request",
    mode: "flow",
    timeField: "resolved_at",
    groupBy: ["unit"],
    method: "sum_per_count",
    numerator: "Σ (resolved_at − created_at) saat",
    denominator: "dönemde çözülen talep sayısı",
    unitRule: "Saat. Dönem çözüm tarihine göre; açık talepler popülasyon dışı.",
    qualityConditions: ["Çözüm, açılıştan önce olamaz.", SAME_SOURCE],
    measure: (r, ctx) => elapsed(ctx, r, "created_at", "resolved_at", 60, "total_resolution_hours", "requests_resolved"),
  }),
  contract("public_services", "sla_compliance_rate", {
    sourceFields: ["resolved_at", "sla_due_at"],
    entity: "service_request",
    mode: "flow",
    timeField: "resolved_at",
    groupBy: ["unit"],
    method: "ratio_of_sums",
    numerator: "Σ SLA son tarihinde veya öncesinde çözülen talep",
    denominator: "Σ SLA tanımlı ve dönemde çözülen talep",
    unitRule: "Sayım. SLA süresi kaynak sistemde tanımlıdır; ABYS SLA belirlemez.",
    qualityConditions: ["sla_due_at olmayan talepler SLA popülasyonu dışıdır.", SAME_SOURCE],
    measure: (r, ctx) => {
      const resolved = ctx.time(r, "resolved_at");
      if (resolved === "missing") return { kind: "outside_population" };
      if (resolved === "invalid") return { kind: "invalid", reason: "invalid_time", field: "resolved_at" };
      const due = ctx.time(r, "sla_due_at");
      if (due === "missing") return { kind: "outside_population" };
      if (due === "invalid") return { kind: "invalid", reason: "invalid_time", field: "sla_due_at" };
      return {
        kind: "measures",
        values: { applications_completed_within_sla: Date.parse(resolved) <= Date.parse(due) ? 1 : 0, applications_completed: 1 },
      };
    },
  }),
  contract("public_services", "request_resolution_rate", {
    sourceFields: ["created_at", "resolved_at"],
    entity: "service_request",
    mode: "flow",
    timeField: "created_at",
    groupBy: ["unit"],
    method: "ratio_of_sums",
    numerator: "Σ dönemde açılıp hesaplama anına kadar çözülen talep",
    denominator: "Σ dönemde açılan talep",
    unitRule: "Açılış kohortu; önceki dönemlerden devreden çözümler paya girmez (oran %100'ü aşamaz).",
    qualityConditions: ["Kohort oranı geç çözümlerle artabilir; yeniden hesaplama deterministiktir.", SAME_SOURCE],
    measure: (r, ctx) => {
      const resolved = ctx.time(r, "resolved_at");
      if (resolved === "invalid") return { kind: "invalid", reason: "invalid_time", field: "resolved_at" };
      const isResolved = resolved !== "missing" && Date.parse(resolved) <= Date.parse(ctx.asOf);
      return { kind: "measures", values: { requests_resolved: isResolved ? 1 : 0, requests_received: 1 } };
    },
  }),
  contract("public_services", "procurement_cycle_time", {
    sourceFields: ["started_at", "completed_at"],
    entity: "procurement_process",
    mode: "flow",
    timeField: "completed_at",
    groupBy: ["procurement_method"],
    method: "sum_per_count",
    numerator: "Σ (completed_at − started_at) gün",
    denominator: "dönemde tamamlanan satın alma sayısı",
    unitRule: "Gün (takvim günü, kesirli).",
    qualityConditions: ["Tamamlanma, başlangıçtan önce olamaz; devam eden süreçler popülasyon dışı.", SAME_SOURCE],
    measure: (r, ctx) => elapsed(ctx, r, "started_at", "completed_at", 1440, "total_procurement_days", "procurements_completed"),
  }),
  contract("public_services", "budget_execution_rate", {
    sourceFields: ["actual_expenditure", "approved_budget"],
    entity: "budget_line",
    mode: "flow",
    timeField: "period_start",
    periodEndField: "period_end",
    groupBy: ["unit"],
    method: "ratio_of_sums",
    numerator: "Σ gerçekleşen harcama",
    denominator: "Σ onaylı ödenek",
    currencyField: "currency",
    unitRule: "Dönem içinde tek para birimi; kur çevrimi yapılmaz. %100'ü aşabilir (aşım).",
    qualityConditions: ["Bütçe satırı dönemi tek toplulaştırma dönemine sığmalı.", SAME_SOURCE],
    measure: direct({ actual_expenditure: "actual_expenditure", approved_budget: "approved_budget" }),
  }),
];

// ---------------------------------------------------------------------------
// Mevcut dört paket: kayıt, KPI'nın kendi alanlarını taşır ("*" varlık).
// ---------------------------------------------------------------------------

const LEGACY_QUALITY = [
  "Kayıt KPI'nın tüm gerekli alanlarını sayısal olarak taşımalı.",
  "Dönem konnektörün gözlem zamanına (kpiObservedAtField veya kaynak güncelleme zamanı) göre.",
  SAME_SOURCE,
];

function legacyFlow(
  packId: string,
  kpiId: string,
  fields: string[],
  numerator: string,
  denominator: string,
  options: { currency?: boolean; method?: KpiAggregationContract["method"]; signed?: string[] } = {}
) {
  return contract(packId, kpiId, {
    entity: "*",
    mode: "flow",
    ...(options.signed ? { signedFields: options.signed } : {}),
    timeField: "$observedAt",
    groupBy: [],
    method: options.method ?? "ratio_of_sums",
    numerator,
    denominator,
    ...(options.currency ? { currencyField: "currency" } : {}),
    unitRule: options.currency
      ? "Akış değerleri toplanır; dönem içinde tek para birimi (currency alanı) zorunlu."
      : "Akış değerleri (adet, süre) toplanır.",
    qualityConditions: LEGACY_QUALITY,
    measure: direct(Object.fromEntries(fields.map((field) => [field, field]))),
  });
}

function legacySnapshot(packId: string, kpiId: string, fields: string[], numerator: string, denominator: string, currency = true) {
  return contract(packId, kpiId, {
    entity: "*",
    mode: "period_end_snapshot",
    timeField: "$observedAt",
    groupBy: [],
    method: "period_end_snapshot_ratio",
    numerator,
    denominator,
    ...(currency ? { currencyField: "currency" } : {}),
    unitRule: "Bakiye metriği: dönemin son gözlem anındaki kayıtlar (kesit) toplanır; farklı zamanlardaki bakiyeler toplanmaz.",
    qualityConditions: LEGACY_QUALITY,
    measure: direct(Object.fromEntries(fields.map((field) => [field, field]))),
  });
}

/** "SMM / ortalama stok değeri": yalnızca dönem ortalaması; parasal, tek para birimi. */
const AVERAGE_INVENTORY: StockDenominatorDescriptor = {
  flowFields: ["cogs"],
  stockField: "inventory_value",
  stockUnit: "currency",
  meaning: "ortalama stok değeri",
  meaningEn: "average inventory value",
  allowedDenominatorModes: ["period_average"],
  currency: true,
};
const STOCK_AVERAGE = "Ortalama stok/bakiye (dönem başı ve sonu) ile akış değerinin birleşimi; güvenilir ortalama bakiye tanımı yapılandırılmalı.";

const LEGACY: KpiAggregationEntry[] = [
  contract("manufacturing", "oee", {
    entity: "*",
    mode: "flow",
    timeField: "$observedAt",
    groupBy: [],
    method: "weighted_composite",
    numerator: "kullanılabilirlik × performans × kalite (Σ süreler, Σ adetler)",
    denominator: "performansta ideal çevrim süresi üretilen adetle ağırlıklı ortalama",
    unitRule: "Σ planlı süre, Σ duruş, Σ toplam/sağlam adet; ideal çevrim = Σ(ideal × adet) / Σ adet.",
    qualityConditions: LEGACY_QUALITY,
    measure: (r, ctx) => {
      const outcome = collect([
        ["planned_production_time", need(ctx, r, "planned_production_time")],
        ["downtime_minutes", need(ctx, r, "downtime_minutes")],
        ["ideal_cycle_time_minutes", need(ctx, r, "ideal_cycle_time_minutes")],
        ["total_units", need(ctx, r, "total_units")],
        ["good_units", need(ctx, r, "good_units")],
      ]);
      if (outcome.kind !== "measures") return outcome;
      const { ideal_cycle_time_minutes: ideal, ...rest } = outcome.values;
      return { kind: "measures", values: { ...rest, ideal_minutes_weighted: ideal * rest.total_units } };
    },
    finalize: (sums) => {
      const { ideal_minutes_weighted: weighted = 0, ...rest } = sums;
      const totalUnits = rest.total_units ?? 0;
      return { ...rest, ideal_cycle_time_minutes: totalUnits > 0 ? weighted / totalUnits : 0 };
    },
  }),
  legacyFlow("manufacturing", "first_pass_yield", ["good_units", "total_units"], "Σ sağlam birim", "Σ toplam birim"),
  legacyFlow("manufacturing", "scrap_rate", ["scrap_units", "total_units"], "Σ fire birim", "Σ toplam birim"),
  legacyFlow("manufacturing", "capacity_utilization", ["actual_production_time", "available_capacity_time"], "Σ gerçek üretim süresi", "Σ kullanılabilir kapasite"),
  legacyFlow("manufacturing", "on_time_delivery", ["orders_delivered_on_time", "orders_total"], "Σ zamanında teslim", "Σ sipariş"),
  legacyFlow("manufacturing", "unit_production_cost", ["production_cost", "total_units"], "Σ üretim maliyeti", "Σ üretilen birim", { currency: true, method: "sum_per_count" }),
  unsupported("manufacturing", "inventory_turnover", STOCK_AVERAGE, AVERAGE_INVENTORY),
  legacyFlow("manufacturing", "supplier_defect_rate", ["supplier_defect_units", "received_units"], "Σ hatalı gelen birim", "Σ gelen birim"),
  legacyFlow("retail", "gross_margin", ["net_sales", "cogs"], "Σ net satış − Σ SMM", "Σ net satış", { currency: true, signed: ["net_sales", "cogs"] }),
  legacyFlow("retail", "average_transaction_value", ["net_sales", "transactions"], "Σ net satış", "Σ işlem", { currency: true, method: "sum_per_count", signed: ["net_sales"] }),
  legacyFlow("retail", "conversion_rate", ["transactions", "footfall"], "Σ işlem", "Σ ziyaretçi"),
  unsupported("retail", "inventory_turnover", STOCK_AVERAGE, AVERAGE_INVENTORY),
  legacyFlow("retail", "stockout_rate", ["stockout_units", "demand_units"], "Σ stoksuz SKU-zaman", "Σ SKU-zaman"),
  legacyFlow("retail", "shrinkage", ["shrink_value", "net_sales"], "Σ kayıp değeri", "Σ net satış", { currency: true, signed: ["net_sales"] }),
  unsupported("retail", "sales_per_store", "Akış (satış) ile mağaza sayısı kesitinin birleşimi; aktif mağaza sayısının dönem tanımı yapılandırılmalı.", {
    flowFields: ["net_sales"],
    stockField: "active_stores",
    stockUnit: "adet",
    // Granülerlik kurumundur: kapsam alanı (ör. store_id) ile mağaza başına 1/0 kayıtları veya kapsamsız tek toplam sayım.
    meaning: "aktif mağaza sayısı (mağaza başına kayıtta kapsam alanı seçin, toplam sayımda boş bırakın)",
    meaningEn: "active store count (pick a scope field for per-store records, leave empty for a total count)",
    allowedDenominatorModes: ["period_end_snapshot", "period_average"],
    currency: true,
  }),
  legacyFlow("retail", "return_rate", ["returned_units", "units_sold"], "Σ iade birim", "Σ satılan birim", { signed: ["units_sold"] }),
  unsupported("banking", "net_interest_margin", "Faiz akışı ile ortalama faiz getiren varlık bakiyesinin birleşimi; ortalama bakiye yöntemi yapılandırılmalı.", {
    flowFields: ["interest_income", "interest_expense"],
    stockField: "earning_assets",
    stockUnit: "currency",
    meaning: "ortalama faiz getiren varlıklar (dönem oranı; yıllıklaştırılmaz)",
    meaningEn: "average interest-earning assets (period rate; not annualised)",
    allowedDenominatorModes: ["period_average"],
    currency: true,
  }),
  legacyFlow("banking", "cost_income_ratio", ["operating_expense", "operating_income"], "Σ faaliyet gideri", "Σ faaliyet geliri", { currency: true }),
  legacySnapshot("banking", "npl_ratio", ["non_performing_loans", "total_loans"], "dönem sonu takipteki krediler", "dönem sonu toplam krediler"),
  legacySnapshot("banking", "loan_to_deposit", ["total_loans", "total_deposits"], "dönem sonu krediler", "dönem sonu mevduat"),
  unsupported("banking", "return_on_equity", "Net kâr (net_profit) zarar dönemlerinde negatif olabilir; genel toplulaştırma motoru negatif ölçümleri dışladığı için kısmi pozitif ROE göstermek yanıltıcı olur. İmzalı akış desteği olmadan yapılandırılamaz."),
  legacySnapshot("banking", "provision_coverage", ["loan_provisions", "non_performing_loans"], "dönem sonu karşılık", "dönem sonu takipteki krediler"),
  legacySnapshot("technology", "arr", ["mrr"], "dönem sonu MRR × 12", "—"),
  unsupported("technology", "net_revenue_retention", "Dönem başı MRR kohortu ile genişleme/daralma/churn akışlarının birleşimi; kohort tanımı yapılandırılmalı."),
  unsupported("technology", "churn_rate", "Dönem başı müşteri kesiti ile churn akışının birleşimi; dönem başı tanımı yapılandırılmalı."),
  legacyFlow("technology", "gross_margin", ["revenue", "cogs"], "Σ gelir − Σ servis maliyeti", "Σ gelir", { currency: true }),
  unsupported("technology", "cac_payback", "ARPU ve brüt marj yüzdesi ortalamadır; ağırlıklandırma tanımı olmadan toplanamaz."),
  legacyFlow("technology", "cloud_cost_ratio", ["cloud_cost", "revenue"], "Σ bulut maliyeti", "Σ gelir", { currency: true }),
];

/**
 * Ek sektör paketleri (tarım, müşteri operasyonları, enerji): sektöre özgü
 * kanonik varlık (parsel, destek talebi, sayaç dönemi) yok; mevcut dört
 * paketteki gibi KPI'nın kendi alanlarını taşıyan herhangi bir kayıt ("*")
 * konnektör gözlem zamanına göre aylık kovalanır. Yalnızca pay ve paydası
 * AKIŞ olan KPI'lar toplanır (Σ pay / Σ payda; oranların ortalaması alınmaz).
 * Paydası bir kesit (hayvan, abone, dönem sonu açık talep) olan KPI'larda
 * kayıtları toplamak aynı varlığı çift sayacağı için toplulaştırma yapılmaz;
 * bu KPI'lar aynı kayıtta toplulaştırılmış alanlarla hesaplanmaya devam eder.
 */
const EXTENDED: KpiAggregationEntry[] = [
  legacyFlow("agriculture", "agri_yield_per_area", ["harvested_kg", "harvested_area_decare"], "Σ hasat edilen ürün (kg)", "Σ hasat edilen alan (dekar)", { method: "sum_per_count" }),
  legacyFlow("agriculture", "agri_harvested_area_rate", ["harvested_area_decare", "planted_area_decare"], "Σ hasat edilen alan", "Σ ekilen alan"),
  legacyFlow("agriculture", "agri_water_intensity", ["irrigation_water_m3", "harvested_kg"], "Σ sulama suyu (m³) × 1000", "Σ hasat edilen ürün (kg)", { method: "sum_per_count" }),
  legacyFlow("agriculture", "agri_input_cost_per_area", ["agri_input_cost", "planted_area_decare"], "Σ girdi maliyeti", "Σ ekilen alan (dekar)", { currency: true, method: "sum_per_count" }),
  legacyFlow("agriculture", "agri_post_harvest_loss_rate", ["post_harvest_loss_kg", "harvested_kg"], "Σ hasat sonrası kayıp (kg)", "Σ hasat edilen ürün (kg)"),
  unsupported(
    "agriculture",
    "agri_milk_yield_per_animal",
    "Süt akışı ile sağmal hayvan sayısı kesitinin birleşimi; kayıtları toplamak aynı hayvanı çift sayar. Dönem ortalama hayvan sayısı tanımı yapılandırılmalı.",
    { flowFields: ["milk_liters"], stockField: "lactating_animals", stockUnit: "adet", meaning: "sağmal hayvan sayısı", meaningEn: "lactating animals", allowedDenominatorModes: ["period_end_snapshot", "period_average"], currency: false }
  ),
  legacyFlow("customer_operations", "cx_sla_compliance_rate", ["tickets_resolved_within_sla", "tickets_resolved"], "Σ SLA içinde çözülen talep", "Σ çözülen talep"),
  legacyFlow("customer_operations", "cx_avg_resolution_time", ["total_ticket_resolution_hours", "tickets_resolved"], "Σ çözüm süresi (saat)", "Σ çözülen talep", { method: "sum_per_count" }),
  legacyFlow("customer_operations", "cx_first_contact_resolution", ["tickets_resolved_first_contact", "tickets_resolved"], "Σ ilk temasta çözülen talep", "Σ çözülen talep"),
  unsupported(
    "customer_operations",
    "cx_backlog_ratio",
    "Dönem sonu açık talep kesiti ile alınan talep akışının birleşimi; kayıtları toplamak açık talepleri çift sayar. Dönem sonu kesit tanımı yapılandırılmalı.",
    { flowFields: ["tickets_received"], stockField: "tickets_open_end", stockUnit: "adet", meaning: "açık destek talebi sayısı", meaningEn: "open support tickets", allowedDenominatorModes: ["period_end_snapshot", "period_average"], currency: false }
  ),
  legacyFlow("customer_operations", "cx_avg_speed_of_answer", ["total_answer_wait_seconds", "calls_answered"], "Σ yanıt bekleme süresi (sn)", "Σ yanıtlanan çağrı", { method: "sum_per_count" }),
  legacyFlow("customer_operations", "cx_call_abandonment_rate", ["calls_abandoned", "calls_offered"], "Σ terk edilen çağrı", "Σ gelen çağrı"),
  legacyFlow("customer_operations", "cx_csat_average", ["csat_score_sum", "csat_responses"], "Σ CSAT puanı", "Σ anket yanıtı", { method: "sum_per_count" }),
  contract("energy", "power_capacity_factor", {
    entity: "*",
    mode: "flow",
    timeField: "$observedAt",
    groupBy: [],
    method: "weighted_composite",
    numerator: "Σ üretilen enerji (MWh)",
    denominator: "Σ (kurulu güç × dönem saati) (MWh)",
    unitRule:
      "Her kaydın olası üretimi kurulu güç × kayıt dönem saatidir; dönemde Σ üretim / Σ olası üretim. Kurulu güç saat ağırlıklı ortalamadır (kurulu güç ortalamaların ortalaması değildir).",
    qualityConditions: LEGACY_QUALITY,
    measure: (r, ctx) => {
      const outcome = collect([
        ["generated_mwh", need(ctx, r, "generated_mwh")],
        ["installed_capacity_mw", need(ctx, r, "installed_capacity_mw")],
        ["period_hours", need(ctx, r, "period_hours")],
      ]);
      if (outcome.kind !== "measures") return outcome;
      const { installed_capacity_mw: capacity, ...rest } = outcome.values;
      return { kind: "measures", values: { ...rest, capacity_mw_hours: capacity * rest.period_hours } };
    },
    finalize: (sums) => {
      const { capacity_mw_hours: capacityHours = 0, ...rest } = sums;
      const hours = rest.period_hours ?? 0;
      return { ...rest, installed_capacity_mw: hours > 0 ? capacityHours / hours : 0 };
    },
  }),
  legacyFlow("energy", "power_availability_rate", ["available_hours", "period_hours"], "Σ kullanılabilir saat", "Σ dönem saati"),
  legacyFlow("energy", "power_network_loss_rate", ["energy_input_mwh", "energy_billed_mwh"], "Σ giren − Σ faturalanan enerji", "Σ şebekeye giren enerji"),
  legacyFlow("energy", "power_generation_cost_per_mwh", ["generation_cost", "generated_mwh"], "Σ üretim maliyeti", "Σ üretilen enerji (MWh)", { currency: true, method: "sum_per_count" }),
  unsupported(
    "energy",
    "power_interruption_minutes_per_customer",
    "Kesinti dakikası akışı ile hizmet verilen abone kesitinin birleşimi; kayıtları toplamak aboneleri çift sayar. Dönem ortalama abone sayısı tanımı yapılandırılmalı.",
    {
      flowFields: ["customer_interruption_minutes"],
      stockField: "customers_served",
      stockUnit: "adet",
      meaning: "hizmet verilen abone sayısı",
      meaningEn: "customers served",
      allowedDenominatorModes: ["period_end_snapshot", "period_average"],
      currency: false,
    }
  ),
];

export const KPI_AGGREGATION_ENTRIES: KpiAggregationEntry[] = [
  ...LEGACY,
  ...FOOD,
  ...LOGISTICS,
  ...HEALTHCARE,
  ...AVIATION,
  ...PUBLIC,
  ...EXTENDED,
];

const BY_KEY = new Map(KPI_AGGREGATION_ENTRIES.map((entry) => [entry.key, entry]));

export function getKpiAggregation(packId: string, kpiId: string): KpiAggregationEntry | undefined {
  return BY_KEY.get(`${packId}:${kpiId}`);
}

export function listPackAggregations(packId: string): KpiAggregationEntry[] {
  const pack = INDUSTRY_PACKS.find((item) => item.id === packId);
  if (!pack) return [];
  return pack.kpis.map((kpi) => BY_KEY.get(`${pack.id}:${kpi.id}`)).filter((entry): entry is KpiAggregationEntry => Boolean(entry));
}

export function listPackAggregationContracts(packId: string): KpiAggregationContract[] {
  return listPackAggregations(packId).filter(isAggregationContract);
}
