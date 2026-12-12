import { describe, expect, it } from "vitest";
import {
  aggregateKpi,
  dedupeRecords,
  delayMinutes,
  distinctCount,
  durationMinutes,
  max,
  min,
  percentage,
  ratio,
  sum,
  weightedAverage,
  yieldPercent,
} from "../src/lib/aggregation/engine";
import { KPI_AGGREGATION_ENTRIES, getKpiAggregation } from "../src/lib/aggregation/kpi-contracts";
import { periodBucket, localDay } from "../src/lib/aggregation/period";
import { isAggregationContract, type AggregationRecord, type KpiAggregationContract } from "../src/lib/aggregation/types";
import { CANONICAL_CONTRACTS, validateCanonicalRecord } from "../src/lib/connectors/contracts";
import { INDUSTRY_PACKS, getPack } from "../src/lib/industry/packs";
import type { KpiSpec } from "../src/lib/industry/types";

/**
 * Toplulaştırma motoru — saf fonksiyon testleri. Tüm veriler sentetiktir.
 * Hesaplama anı sabittir (2026-12-03), saat dilimi Europe/Istanbul.
 */

const AS_OF = "2026-12-03T00:00:00.000Z";
const TZ = "Europe/Istanbul";

function rec(entity: string, id: string, fields: AggregationRecord["fields"], extra: Partial<AggregationRecord> = {}): AggregationRecord {
  return { recordKey: `cfg|${entity}|${id}`, entity, externalId: id, sourceUpdatedAt: null, fields, ...extra };
}

function kpi(packId: string, kpiId: string): { contract: KpiAggregationContract; spec: KpiSpec } {
  const entry = getKpiAggregation(packId, kpiId);
  if (!entry || !isAggregationContract(entry)) throw new Error(`sözleşme yok: ${packId}:${kpiId}`);
  return { contract: entry, spec: getPack(packId)!.kpis.find((item) => item.id === kpiId)! };
}

function run(packId: string, kpiId: string, records: AggregationRecord[], asOf = AS_OF) {
  const { contract, spec } = kpi(packId, kpiId);
  return aggregateKpi(contract, spec, records, { asOf, timezone: TZ });
}

function only(packId: string, kpiId: string, records: AggregationRecord[], asOf = AS_OF) {
  const result = run(packId, kpiId, records, asOf);
  expect(result.observations).toHaveLength(1);
  return result.observations[0];
}

describe("temel işlemler", () => {
  it("toplam, sayım, benzersiz sayım, ağırlıklı ortalama, oran, min/max, süre, gecikme, verim", () => {
    expect(sum([1, 2, 3.5])).toBe(6.5);
    expect(distinctCount(["a", "b", "a"])).toBe(2);
    expect(distinctCount(["a", null])).toBeNull();
    expect(distinctCount(["a", " "])).toBeNull();
    expect(weightedAverage([{ value: 10, weight: 1 }, { value: 20, weight: 3 }])).toBe(17.5);
    expect(weightedAverage([{ value: 10, weight: 0 }])).toBeNull();
    expect(weightedAverage([{ value: 10, weight: -1 }])).toBeNull();
    expect(ratio(1, 0)).toBeNull();
    expect(percentage(1, 4)).toBe(25);
    expect(min([3, 1, 2])).toBe(1);
    expect(max([])).toBeNull();
    expect(durationMinutes("2026-10-01T10:00:00Z", "2026-10-01T11:30:00Z")).toBe(90);
    expect(durationMinutes("2026-10-01T11:00:00Z", "2026-10-01T10:00:00Z")).toBeNull();
    expect(delayMinutes("2026-10-01T10:00:00Z", "2026-10-01T09:50:00Z")).toBe(-10);
    expect(yieldPercent(920, 1000)).toBe(92);
    expect(yieldPercent(-1, 1000)).toBeNull();
  });
});

describe("dönem kovaları", () => {
  it("yerel takvime göre ay atar; başlangıç/bitiş UTC ve saat dilimi açıktır", () => {
    const bucket = periodBucket("2026-11-30T22:30:00Z", "month", TZ)!;
    expect(bucket).toEqual({
      key: "2026-12",
      granularity: "month",
      timezone: TZ,
      start: "2026-11-30T21:00:00.000Z",
      end: "2026-12-31T21:00:00.000Z",
    });
    expect(periodBucket("2026-11-30T22:30:00Z", "month", "UTC")!.key).toBe("2026-11");
  });

  it("yaz saati geçişini doğru sınırlar (Europe/Berlin)", () => {
    expect(periodBucket("2026-03-15T12:00:00Z", "month", "Europe/Berlin")).toMatchObject({
      start: "2026-02-28T23:00:00.000Z",
      end: "2026-03-31T22:00:00.000Z",
    });
    // 29 Mart 2026: 23 saatlik gün.
    expect(periodBucket("2026-03-29T12:00:00Z", "day", "Europe/Berlin")).toMatchObject({
      key: "2026-03-29",
      start: "2026-03-28T23:00:00.000Z",
      end: "2026-03-29T22:00:00.000Z",
    });
  });

  it("saatsiz tarih yerel takvim günü sayılır (negatif UTC farkında kaymaz)", () => {
    expect(periodBucket("2026-11-01", "month", "America/New_York")!.key).toBe("2026-11");
    expect(localDay("2026-11-01T00:00:00.000Z", "America/New_York")).toBe("2026-11-01");
    expect(localDay("2026-11-01T03:00:00.000Z", "America/New_York")).toBe("2026-10-31");
    expect(periodBucket("geçersiz")).toBeNull();
  });
});

describe("sözleşme kayıt defteri", () => {
  it("on iki paketin her KPI'sı için tek bir toplulaştırma kaydı vardır", () => {
    const keys = KPI_AGGREGATION_ENTRIES.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(INDUSTRY_PACKS).toHaveLength(12);
    for (const pack of INDUSTRY_PACKS) {
      for (const item of pack.kpis) {
        const entry = getKpiAggregation(pack.id, item.id);
        expect(entry, `${pack.id}:${item.id}`).toBeDefined();
        if (!isAggregationContract(entry!)) expect(entry!.reason.length).toBeGreaterThan(20);
      }
    }
  });

  it("yeni beş paketin tüm KPI'ları ham kayıttan toplulaştırılabilir", () => {
    for (const id of ["food_bakery", "logistics", "healthcare", "aviation", "public_services"]) {
      for (const item of getPack(id)!.kpis) {
        expect(isAggregationContract(getKpiAggregation(id, item.id)!), `${id}:${item.id}`).toBe(true);
      }
    }
  });

  it("sektör sözleşmelerinin varlık ve kaynak alanları kanonik modelde tanımlıdır", () => {
    for (const entry of KPI_AGGREGATION_ENTRIES.filter(isAggregationContract)) {
      expect(entry.numerator.length, entry.key).toBeGreaterThan(0);
      expect(entry.denominator.length, entry.key).toBeGreaterThan(0);
      expect(entry.qualityConditions.length, entry.key).toBeGreaterThan(0);
      if (entry.entity === "*") {
        expect(entry.timeField).toBe("$observedAt");
        continue;
      }
      const model = CANONICAL_CONTRACTS[entry.entity];
      expect(model, entry.key).toBeDefined();
      expect(entry.sourceFields?.length ?? 0, entry.key).toBeGreaterThan(0);
      for (const field of [...(entry.sourceFields ?? []), entry.timeField, ...(entry.periodEndField ? [entry.periodEndField] : []), ...entry.groupBy, ...(entry.currencyField ? [entry.currencyField] : [])]) {
        expect(model.fields[field], `${entry.key} → ${entry.entity}.${field}`).toBeDefined();
      }
    }
  });
});

describe("gıda/fırın: dönemsel verim ve fire", () => {
  const batches = [
    rec("production_batch", "B1", { batch_date: "2026-10-05", line: "L1", output_weight: 920, raw_material_input: 1000, raw_material_waste: 30, weight_unit: "kg" }),
    rec("production_batch", "B2", { batch_date: "2026-10-20", line: "L2", output_weight: 450_000, raw_material_input: 500_000, raw_material_waste: 20_000, weight_unit: "g" }),
    rec("production_batch", "B3", { batch_date: "2026-11-03", line: "L1", output_weight: 10, raw_material_input: 12, raw_material_waste: 1, weight_unit: "lbs" }),
  ];

  it("verim toplamların oranıdır (parti oranlarının ortalaması değil), birimler kg'a çevrilir", () => {
    const result = run("food_bakery", "food_production_yield", batches);
    const october = result.observations.find((o) => o.period.key === "2026-10")!;
    expect(october.value).toBeCloseTo((1370 / 1500) * 100, 9);
    expect(october.value).not.toBeCloseTo((92 + 90) / 2, 3);
    expect(october.status).toBe("complete");
    expect(october.measures).toEqual({ output_weight_kg: 1370, raw_material_input_kg: 1500 });
    expect(october.groups.map((g) => [g.group.line, g.value])).toEqual([["L1", 92], ["L2", 90]]);
    expect(october.sourceRecordIds).toEqual(["B1", "B2"]);
  });

  it("bilinmeyen birim dışlanır; dönem farklı aylar birleştirilmez", () => {
    const result = run("food_bakery", "raw_material_waste_rate", batches);
    expect(result.observations.map((o) => o.period.key)).toEqual(["2026-10", "2026-11"]);
    const october = result.observations[0];
    expect(october.value).toBeCloseTo((50 / 1500) * 100, 9);
    const november = result.observations[1];
    expect(november.status).toBe("not_calculable");
    expect(november.value).toBeNull();
    expect(november.exclusions).toEqual({ incompatible_unit: 1 });
    expect(november.reasons).toEqual(["no_valid_records"]);
  });

  it("negatif miktar ve sayısal olmayan değer güvenilir sayı üretmez", () => {
    const records = [
      batches[0],
      rec("production_batch", "B4", { batch_date: "2026-10-07", output_weight: -5, raw_material_input: 100 }),
      rec("production_batch", "B5", { batch_date: "2026-10-08", output_weight: "yüksek", raw_material_input: 100 }),
    ];
    const observation = only("food_bakery", "food_production_yield", records);
    expect(observation.status).toBe("partial");
    expect(observation.value).toBeCloseTo(92, 9);
    expect(observation.exclusions).toEqual({ negative_value: 1, invalid_number: 1 });
    expect(observation.reasons).toEqual(["records_excluded"]);
  });
});

describe("lojistik: ağırlıklı zamanında teslimat", () => {
  const ship = (id: string, carrier: string, promised: string | null, delivered: string | null, extra: AggregationRecord["fields"] = {}) =>
    rec("shipment", id, { carrier, promised_date: promised, delivered_date: delivered, ...extra });

  const shipments = [
    ship("S1", "A", "2026-10-10", "2026-10-10T12:00:00.000Z"),
    ship("S2", "B", "2026-10-11", "2026-10-12T08:00:00.000Z"),
    ship("S3", "B", "2026-10-11", "2026-10-13T08:00:00.000Z"),
    ship("S4", "B", "2026-10-15", "2026-10-14T08:00:00.000Z"),
    ship("S5", "A", "2026-10-20", null),
    ship("S6", "A", "2026-10-20", "2026-10-21T08:00:00.000Z", { status: "cancelled" }),
  ];

  it("oran Σ zamanında / Σ teslimattır; taşıyıcı oranlarının ortalaması alınmaz", () => {
    const result = run("logistics", "logistics_on_time_delivery", shipments);
    expect(result.observations).toHaveLength(1);
    const observation = result.observations[0];
    expect(observation.value).toBe(50);
    expect(observation.value).not.toBeCloseTo((100 + 100 / 3) / 2, 3);
    expect(observation.groups.map((g) => g.group.carrier)).toEqual(["A", "B"]);
    expect(observation.groups[0].value).toBe(100);
    expect(observation.groups[1].value).toBeCloseTo(100 / 3, 9);
    expect(observation.recordsUsed).toBe(4);
    // İptal sevkiyat popülasyon dışıdır (hata değil). Henüz teslim edilmemiş
    // S5'in dönemi teslim tarihiyle belirlenir; hiçbir döneme atanmaz.
    expect(observation.recordsOutsidePopulation).toBe(1);
    expect(result.unassigned).toEqual({ count: 1, reasons: { missing_time: 1 } });
    expect(observation.status).toBe("complete");
  });

  it("söz verilen tarih eksikse kayıt dışlanır ve gözlem kısmi olur", () => {
    const observation = only("logistics", "logistics_on_time_delivery", [...shipments, ship("S7", "A", null, "2026-10-25T08:00:00.000Z")]);
    expect(observation.status).toBe("partial");
    expect(observation.value).toBe(50);
    expect(observation.exclusions).toEqual({ missing_field: 1 });
  });

  it("aynı kayıt iki kez gelirse en güncel sürüm bir kez sayılır", () => {
    const older = ship("S2", "B", "2026-10-11", "2026-10-12T08:00:00.000Z");
    older.sourceUpdatedAt = "2026-10-12T09:00:00.000Z";
    const newer = ship("S2", "B", "2026-10-11", "2026-10-11T08:00:00.000Z");
    newer.sourceUpdatedAt = "2026-10-13T09:00:00.000Z";
    const deduped = dedupeRecords([newer, older]);
    expect(deduped.collapsed).toBe(1);
    expect(deduped.records[0].fields.delivered_date).toBe("2026-10-11T08:00:00.000Z");

    const result = run("logistics", "logistics_on_time_delivery", [...shipments.filter((s) => s.externalId !== "S2"), older, newer]);
    expect(result.duplicatesCollapsed).toBe(1);
    expect(result.observations[0].value).toBe(75);
  });

  it("aynı girdiyle yeniden hesaplama birebir aynı sonucu verir", () => {
    expect(run("logistics", "logistics_on_time_delivery", shipments)).toEqual(
      run("logistics", "logistics_on_time_delivery", [...shipments].reverse())
    );
  });

  it("OTIF, hasar ve sevkiyat maliyeti; karışık para birimi değer üretmez", () => {
    const records = [
      ship("O1", "A", "2026-10-10", "2026-10-10T08:00:00.000Z", { quantity_ordered: 10, quantity_delivered: 10, damaged: false, shipment_cost: 100, currency: "TRY" }),
      ship("O2", "A", "2026-10-10", "2026-10-10T08:00:00.000Z", { quantity_ordered: 10, quantity_delivered: 8, damaged: true, shipment_cost: 300, currency: "try" }),
    ];
    expect(only("logistics", "otif", records).value).toBe(50);
    expect(only("logistics", "damaged_delivery_rate", records).value).toBe(50);
    const cost = only("logistics", "cost_per_shipment", records);
    expect(cost).toMatchObject({ value: 200, currency: "TRY", status: "complete" });

    const mixed = only("logistics", "cost_per_shipment", [
      ...records,
      ship("O3", "A", "2026-10-10", "2026-10-10T08:00:00.000Z", { shipment_cost: 50, currency: "EUR" }),
    ]);
    expect(mixed).toMatchObject({ value: null, status: "not_calculable", reasons: ["incompatible_currency"] });

    const unknown = only("logistics", "cost_per_shipment", [
      ...records,
      ship("O4", "A", "2026-10-10", "2026-10-10T08:00:00.000Z", { shipment_cost: 50 }),
    ]);
    expect(unknown.reasons).toEqual(["incompatible_currency"]);
  });

  it("sefer: kapasite kullanımı ağırlıklı, boş km mesafe birimine göre", () => {
    const trips = [
      rec("trip", "T1", { trip_date: "2026-10-02", vehicle_id: "V1", load_weight: 9, capacity_weight: 10, weight_unit: "t", total_distance: 100, empty_distance: 10 }),
      rec("trip", "T2", { trip_date: "2026-10-03", vehicle_id: "V2", load_weight: 1000, capacity_weight: 4000, total_distance: 100, empty_distance: 50, distance_unit: "mi" }),
    ];
    expect(only("logistics", "vehicle_capacity_utilization", trips).value).toBeCloseTo((10_000 / 14_000) * 100, 9);
    expect(only("logistics", "empty_km_ratio", trips).value).toBeCloseTo(((10 + 50 * 1.609344) / (100 + 100 * 1.609344)) * 100, 9);
  });
});

describe("havacılık: dakiklik, tamamlama ve doluluk", () => {
  const leg = (id: string, fields: AggregationRecord["fields"]) =>
    rec("flight_leg", id, { scheduled_departure: "2026-10-01T08:00:00.000Z", origin: "IST", ...fields });
  const legs = [
    leg("F1", { flight_number: "AB1", status: "operated", actual_departure: "2026-10-01T08:10:00.000Z", scheduled_arrival: "2026-10-01T10:00:00.000Z", actual_arrival: "2026-10-01T10:20:00.000Z", seats_offered: 180, passengers: 150, distance: 1000, fuel_consumed: 5, fuel_unit: "t", mishandled_bags: 1 }),
    leg("F2", { flight_number: "AB2", status: "operated", actual_departure: "2026-10-01T08:30:00.000Z", scheduled_arrival: "2026-10-01T10:00:00.000Z", actual_arrival: "2026-10-01T10:05:00.000Z", seats_offered: 200, passengers: 180, distance: 500, distance_unit: "mi", fuel_consumed: 4000, mishandled_bags: 0 }),
    leg("F3", { flight_number: "AB3", status: "cancelled" }),
    leg("F4", { flight_number: "AB4", status: "diverted", actual_departure: "2026-10-01T08:05:00.000Z" }),
    leg("F5", { flight_number: "AB5", status: "scheduled" }),
  ];

  it("15 dakika toleransla kalkış/varış dakikliği", () => {
    expect(only("aviation", "on_time_departure_rate", legs).value).toBeCloseTo((2 / 3) * 100, 9);
    expect(only("aviation", "on_time_arrival_rate", legs).value).toBe(50);
  });

  it("tamamlama: operated / (operated + cancelled + diverted); planlı uçuş dışarıda", () => {
    const observation = only("aviation", "flight_completion_rate", legs);
    expect(observation.value).toBe(50);
    expect(observation.recordsOutsidePopulation).toBe(1);
  });

  it("yolcu doluluk = Σ RPK / Σ ASK (mil → km), yakıt kg, bagaj 1.000 yolcu başına", () => {
    const km2 = 500 * 1.609344;
    expect(only("aviation", "passenger_load_factor", legs).value).toBeCloseTo(((150 * 1000 + 180 * km2) / (180 * 1000 + 200 * km2)) * 100, 9);
    expect(only("aviation", "fuel_per_flight", legs).value).toBe(4500);
    expect(only("aviation", "mishandled_baggage_rate", legs).value).toBeCloseTo((1 / 330) * 1000, 9);
  });

  it("aynı uçuş farklı kimlikle iki kez gelirse belirsizdir ve dışlanır", () => {
    const observation = only("aviation", "flight_completion_rate", [...legs, leg("F1-dup", { flight_number: "AB1", status: "cancelled" })]);
    expect(observation.exclusions).toEqual({ ambiguous_duplicate: 2 });
    expect(observation.status).toBe("partial");
    expect(observation.value).toBeCloseTo((1 / 3) * 100, 9);
  });

  it("litre cinsinden yakıt çevrilmez, kayıt dışlanır", () => {
    const observation = only("aviation", "fuel_per_flight", [leg("F9", { flight_number: "AB9", status: "operated", fuel_consumed: 5000, fuel_unit: "l" })]);
    expect(observation).toMatchObject({ status: "not_calculable", exclusions: { incompatible_unit: 1 } });
  });

  it("turnaround: on-block → off-block dakika; süren dönüş dışarıda", () => {
    const observation = only("aviation", "average_turnaround_time", [
      rec("aircraft_turnaround", "TA1", { on_block_at: "2026-10-01T10:00:00.000Z", off_block_at: "2026-10-01T10:40:00.000Z", station: "IST" }),
      rec("aircraft_turnaround", "TA2", { on_block_at: "2026-10-01T11:00:00.000Z", off_block_at: "2026-10-01T12:00:00.000Z", station: "IST" }),
      rec("aircraft_turnaround", "TA3", { on_block_at: "2026-10-01T13:00:00.000Z", station: "IST" }),
    ]);
    expect(observation.value).toBe(50);
    expect(observation.recordsOutsidePopulation).toBe(1);
  });
});

describe("kamu: SLA, çözüm süresi ve çözüm oranı", () => {
  const requests = [
    rec("service_request", "R1", { created_at: "2026-10-01T09:00:00.000Z", resolved_at: "2026-10-01T13:00:00.000Z", sla_due_at: "2026-10-02T00:00:00.000Z", unit: "Fen" }),
    rec("service_request", "R2", { created_at: "2026-10-02T00:00:00.000Z", resolved_at: "2026-10-04T00:00:00.000Z", sla_due_at: "2026-10-03T00:00:00.000Z", unit: "Fen" }),
    rec("service_request", "R3", { created_at: "2026-10-05T00:00:00.000Z", unit: "Zabıta" }),
    rec("service_request", "R4", { created_at: "2026-10-06T00:00:00.000Z", resolved_at: "2026-10-06T02:00:00.000Z", unit: "Zabıta" }),
  ];

  it("çözüm süresi Σ saat / çözülen; SLA yalnızca SLA tanımlı taleplerde", () => {
    expect(only("public_services", "avg_request_resolution_time", requests).value).toBe(18);
    const slaRun = run("public_services", "sla_compliance_rate", requests);
    const sla = slaRun.observations[0];
    expect(slaRun.observations).toHaveLength(1);
    expect(sla.value).toBe(50);
    // R4 çözülmüş ama SLA tanımsız: popülasyon dışı. R3 henüz çözülmedi:
    // SLA dönemi çözüm zamanına göre atandığından hiçbir döneme girmez.
    expect(sla.recordsOutsidePopulation).toBe(1);
    expect(slaRun.unassigned).toEqual({ count: 1, reasons: { missing_time: 1 } });
  });

  it("çözüm oranı açılış kohortunda hesaplanır ve %100'ü aşamaz", () => {
    expect(only("public_services", "request_resolution_rate", requests).value).toBe(75);
  });

  it("çözüm açılıştan önceyse kayıt tutarsızdır", () => {
    const observation = only("public_services", "avg_request_resolution_time", [
      ...requests,
      rec("service_request", "R5", { created_at: "2026-10-09T00:00:00.000Z", resolved_at: "2026-10-08T00:00:00.000Z" }),
    ]);
    expect(observation.exclusions).toEqual({ inconsistent_values: 1 });
    expect(observation.status).toBe("partial");
  });

  it("açık dönem kısmi işaretlenir ve sıfır payda sayı üretmez", () => {
    const open = only("public_services", "avg_request_resolution_time", requests, "2026-10-20T00:00:00.000Z");
    expect(open.status).toBe("partial");
    expect(open.reasons).toContain("open_period");

    const budget = only("public_services", "budget_execution_rate", [
      rec("budget_line", "BL1", { period_start: "2026-10-01", period_end: "2026-10-31", approved_budget: 0, actual_expenditure: 10, currency: "TRY" }),
    ]);
    expect(budget).toMatchObject({ value: null, status: "not_calculable", reasons: ["zero_denominator"] });
  });
});

describe("sağlık: yalnızca anonim toplulaştırılmış birim kayıtları", () => {
  const care = [
    rec("care_unit_period", "C1", { period_start: "2026-10-01", period_end: "2026-10-15", department: "ER", patients_served: 100, total_wait_minutes: 3000, occupied_bed_days: 300, available_bed_days: 400 }),
    rec("care_unit_period", "C2", { period_start: "2026-10-16", period_end: "2026-10-31", department: "ER", patients_served: 50, total_wait_minutes: 2500, occupied_bed_days: 350, available_bed_days: 400 }),
  ];

  it("bekleme süresi hasta ağırlıklıdır (birim ortalamalarının ortalaması değil)", () => {
    const observation = only("healthcare", "avg_patient_wait_time", care);
    expect(observation.value).toBeCloseTo(5500 / 150, 9);
    expect(observation.value).not.toBeCloseTo(40, 3);
    expect(only("healthcare", "bed_occupancy_rate", care).value).toBe(81.25);
  });

  it("iki döneme yayılan özet kaydı bölünmez, dışlanır", () => {
    const observation = only("healthcare", "avg_patient_wait_time", [
      ...care,
      rec("care_unit_period", "C3", { period_start: "2026-10-25", period_end: "2026-11-05", department: "ER", patients_served: 10, total_wait_minutes: 100 }),
    ]);
    expect(observation.exclusions).toEqual({ period_spans_buckets: 1 });
    expect(observation.status).toBe("partial");
  });

  it("kanonik sözleşme hasta düzeyi alanları reddeder, toplam sayımları kabul eder", () => {
    const base = { entity: "care_unit_period" as const, externalId: "C9", sourceUpdatedAt: null };
    const ok = validateCanonicalRecord({ ...base, fields: { period_start: "2026-10-01", period_end: "2026-10-31", department: "ER", patients_served: 5 } });
    expect(ok.violations).toEqual([]);
    for (const field of ["patient_id", "patientName", "hasta_no", "tckn", "birth_date", "diagnosis_code", "phone"]) {
      const result = validateCanonicalRecord({ ...base, fields: { period_start: "2026-10-01", period_end: "2026-10-31", department: "ER", [field]: "x" } });
      expect(result.record, field).toBeNull();
      expect(result.violations.map((v) => v.code), field).toContain("PERSONAL_DATA_FIELD");
    }
  });
});

describe("mevcut paketler: geriye uyumlu hesaplayıcılarla dönem toplamı", () => {
  const legacy = (id: string, observedAt: string, fields: AggregationRecord["fields"]) => rec("product", id, fields, { observedAt });

  it("OEE dönem toplamlarından ve adet ağırlıklı ideal çevrim süresinden hesaplanır", () => {
    const observation = only("manufacturing", "oee", [
      legacy("P1", "2026-10-05T10:00:00.000Z", { planned_production_time: 600, downtime_minutes: 60, ideal_cycle_time_minutes: 1, total_units: 540, good_units: 480 }),
      legacy("P2", "2026-10-06T10:00:00.000Z", { planned_production_time: 480, downtime_minutes: 0, ideal_cycle_time_minutes: 0.5, total_units: 900, good_units: 880 }),
    ]);
    expect(observation.value).toBeCloseTo((1020 / 1080) * (990 / 1020) * (1360 / 1440) * 100, 9);
  });

  it("FPY payda sıfırsa hesaplanamaz", () => {
    const observation = only("manufacturing", "first_pass_yield", [legacy("P3", "2026-10-05T10:00:00.000Z", { good_units: 0, total_units: 0 })]);
    expect(observation).toMatchObject({ value: null, status: "not_calculable", reasons: ["zero_denominator"] });
  });

  it("bakiye metrikleri dönem sonu kesitini kullanır, farklı tarihlerin bakiyesini toplamaz", () => {
    const observation = only("banking", "npl_ratio", [
      legacy("A1", "2026-10-15T00:00:00.000Z", { non_performing_loans: 10, total_loans: 100 }),
      legacy("A2", "2026-10-31T12:00:00.000Z", { non_performing_loans: 5, total_loans: 100 }),
      legacy("A3", "2026-10-31T12:00:00.000Z", { non_performing_loans: 15, total_loans: 300 }),
    ]);
    expect(observation.value).toBe(5);
    expect(observation.recordsSuperseded).toBe(1);
    expect(observation.recordsUsed).toBe(2);
  });

  it("zaman alanı olmayan kayıt hiçbir döneme atanmaz", () => {
    const result = run("manufacturing", "first_pass_yield", [rec("product", "P4", { good_units: 1, total_units: 2 })]);
    expect(result.observations).toEqual([]);
    expect(result.unassigned).toEqual({ count: 1, reasons: { missing_time: 1 } });
  });
});

describe("ek sektörler (tarım, müşteri operasyonları, enerji): akış KPI'ları dönem toplamından", () => {
  const at = (id: string, observedAt: string, fields: AggregationRecord["fields"]) => rec("measurement", id, fields, { observedAt });

  it("18 KPI'dan 15'i sözleşmeli; paydası kesit olan 3 KPI KPI'ya özgü gerekçeyle desteklenmez", () => {
    const ids = ["agriculture", "customer_operations", "energy"].flatMap((id) => getPack(id)!.kpis.map((k) => [id, k.id] as const));
    expect(ids).toHaveLength(18);
    const unsupported = ids.filter(([pack, k]) => !isAggregationContract(getKpiAggregation(pack, k)!)).map(([, k]) => k);
    expect(unsupported).toEqual(["agri_milk_yield_per_animal", "cx_backlog_ratio", "power_interruption_minutes_per_customer"]);
    for (const k of unsupported) {
      const pack = ids.find(([, id]) => id === k)![0];
      const entry = getKpiAggregation(pack, k)!;
      if (isAggregationContract(entry)) throw new Error(k);
      expect(entry.reason).toMatch(/çift sayar/);
    }
  });

  it("SLA uyumu Σ SLA içinde / Σ çözülen (kayıt oranlarının ortalaması değil)", () => {
    const observation = only("customer_operations", "cx_sla_compliance_rate", [
      at("T1", "2026-10-05T10:00:00.000Z", { tickets_resolved_within_sla: 9, tickets_resolved: 10 }),
      at("T2", "2026-10-20T10:00:00.000Z", { tickets_resolved_within_sla: 10, tickets_resolved: 90 }),
    ]);
    expect(observation.value).toBeCloseTo((19 / 100) * 100, 9); // ortalama (90% + 11.1%) / 2 değil
    expect(observation.status).toBe("complete");
  });

  it("dönemler birleşmez: ekim ve kasım ayrı gözlemdir", () => {
    const result = run("agriculture", "agri_post_harvest_loss_rate", [
      at("H1", "2026-10-05T10:00:00.000Z", { post_harvest_loss_kg: 50, harvested_kg: 1000 }),
      at("H2", "2026-11-05T10:00:00.000Z", { post_harvest_loss_kg: 30, harvested_kg: 300 }),
    ]);
    expect(result.observations.map((o) => o.value)).toEqual([5, 10]);
  });

  it("kapasite faktörü Σ üretim / Σ (güç × saat); güç saat ağırlıklı", () => {
    const observation = only("energy", "power_capacity_factor", [
      at("G1", "2026-10-10T00:00:00.000Z", { generated_mwh: 300, installed_capacity_mw: 10, period_hours: 100 }),
      at("G2", "2026-10-20T00:00:00.000Z", { generated_mwh: 900, installed_capacity_mw: 20, period_hours: 200 }),
    ]);
    expect(observation.value).toBeCloseTo((1200 / (10 * 100 + 20 * 200)) * 100, 9); // %24
  });

  it("toplamda pay paydayı aşarsa (tutarsız kapsam) sayı üretilmez", () => {
    const observation = only("energy", "power_network_loss_rate", [
      at("N1", "2026-10-10T00:00:00.000Z", { energy_input_mwh: 100, energy_billed_mwh: 90 }),
      at("N2", "2026-10-11T00:00:00.000Z", { energy_input_mwh: 0, energy_billed_mwh: 50 }),
    ]);
    expect(observation.value).toBeNull();
  });

  it("parasal KPI'da karışık para birimi değer üretmez", () => {
    const observation = only("agriculture", "agri_input_cost_per_area", [
      at("C1", "2026-10-10T00:00:00.000Z", { agri_input_cost: 1000, planted_area_decare: 10, currency: "TRY" }),
      at("C2", "2026-10-12T00:00:00.000Z", { agri_input_cost: 100, planted_area_decare: 10, currency: "EUR" }),
    ]);
    expect(observation.value).toBeNull();
    expect(observation.status).toBe("not_calculable");
  });

  it("sıfır payda ve negatif değer sayı üretmez", () => {
    expect(only("customer_operations", "cx_call_abandonment_rate", [at("Z", "2026-10-10T00:00:00.000Z", { calls_abandoned: 0, calls_offered: 0 })]).value).toBeNull();
    expect(only("customer_operations", "cx_csat_average", [at("Y", "2026-10-10T00:00:00.000Z", { csat_score_sum: -5, csat_responses: 10 })]).value).toBeNull();
  });
});

describe("perakende net akış alanları (iade yoğun gün)", () => {
  const day = (id: string, observedAt: string, fields: AggregationRecord["fields"]) =>
    rec("measurement", id, { currency: "TRY", ...fields }, { observedAt });

  it("iadelerin satışı aştığı tek gün ayı seriden düşürmez; ay net toplamla hesaplanır", () => {
    const records = [
      day("20261001", "2026-10-01T09:00:00.000Z", { net_sales: 1000, cogs: 700, transactions: 10 }),
      day("20261002", "2026-10-02T09:00:00.000Z", { net_sales: 1000, cogs: 700, transactions: 10 }),
      day("20261003", "2026-10-03T09:00:00.000Z", { net_sales: -50, cogs: -30, transactions: 0 }),
    ];
    const margin = only("retail", "gross_margin", records);
    expect(margin.status).toBe("complete");
    expect(margin.recordsUsed).toBe(3);
    expect(margin.value).toBeCloseTo(((1950 - 1370) / 1950) * 100, 6);
    const basket = only("retail", "average_transaction_value", records);
    expect(basket.status).toBe("complete");
    expect(basket.value).toBeCloseTo(1950 / 20, 6);
  });

  it("ayın net satış toplamı eksiyse değer üretilmez ve nedeni açıkça yazılır", () => {
    const observation = only("retail", "gross_margin", [
      day("20261001", "2026-10-01T09:00:00.000Z", { net_sales: 100, cogs: 70 }),
      day("20261002", "2026-10-02T09:00:00.000Z", { net_sales: -300, cogs: -200 }),
    ]);
    expect(observation.value).toBeNull();
    expect(observation.status).toBe("not_calculable");
    expect(observation.reasons).toContain("negative_period_total");
  });

  it("işaretli alan dışındaki eksi değerler hâlâ dışlanır", () => {
    const observation = only("retail", "average_transaction_value", [
      day("20261001", "2026-10-01T09:00:00.000Z", { net_sales: 100, transactions: 2 }),
      day("20261002", "2026-10-02T09:00:00.000Z", { net_sales: 100, transactions: -1 }),
    ]);
    expect(observation.status).toBe("partial");
    expect(observation.reasons).toContain("records_excluded");
  });
});
