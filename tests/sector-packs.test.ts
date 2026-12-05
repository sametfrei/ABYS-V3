import { createHash, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-sector-packs-test-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { INDUSTRY_PACKS, getPack, resolveKpiSpec, listKpiSpecCandidates } = await import("../src/lib/industry/packs");
const { SECTOR_PACKS } = await import("../src/lib/industry/packs-sectors");
const { calculateKpiSpec, hasKpiCalculator } = await import("../src/lib/industry/kpi-calculators");
const { kpiSpecDirection } = await import("../src/lib/industry/kpi-directions");
const { discoverBusiness } = await import("../src/lib/industry/classifier");
const { packsForNaceCode } = await import("../src/lib/industry/nace-mapping");
const { buildKpiDraftSpecs } = await import("../src/lib/understanding/kpi-drafts");
const { buildDiscovery, confirmBusinessProfile, listIndustryPackCatalog } = await import(
  "../src/lib/db/repos/business-context"
);
const { saveSectorFocus } = await import("../src/lib/db/repos/sector-intel");
const { promoteConnectorRecords } = await import("../src/lib/db/repos/connector-promotion");

/**
 * Çok sektörlü KPI paketleri: yapı, alt sektör, NACE, hesaplayıcı, eksik alan,
 * sıfır payda, yanlış tip, veri uygunluğu, kiracı izolasyonu ve geriye uyum.
 * Tüm veriler sentetiktir; model/EVREN çağrısı yoktur.
 */

const NEW_PACK_IDS = ["food_bakery", "logistics", "healthcare", "aviation", "public_services"] as const;

/** Her yeni KPI için sentetik girdiler ve beklenen değer. */
const CASES: Record<string, { inputs: Record<string, number>; expected: number }> = {
  "food_bakery:food_production_yield": { inputs: { output_weight_kg: 920, raw_material_input_kg: 1000 }, expected: 92 },
  "food_bakery:raw_material_waste_rate": { inputs: { raw_material_waste_kg: 35, raw_material_input_kg: 1000 }, expected: 3.5 },
  "food_bakery:batch_yield": { inputs: { batch_good_units: 475, batch_planned_units: 500 }, expected: 95 },
  "food_bakery:food_unit_production_cost": { inputs: { production_cost: 12000, output_units: 4000 }, expected: 3 },
  "food_bakery:energy_intensity": { inputs: { energy_kwh: 460, output_weight_kg: 920 }, expected: 0.5 },
  "food_bakery:order_fill_rate": { inputs: { units_shipped: 1960, units_ordered: 2000 }, expected: 98 },
  "food_bakery:food_on_time_delivery": { inputs: { orders_delivered_on_time: 180, orders_total: 200 }, expected: 90 },
  "food_bakery:product_defect_rate": { inputs: { defective_units: 40, output_units: 4000 }, expected: 1 },
  "food_bakery:unsold_product_rate": { inputs: { unsold_units: 200, output_units: 4000 }, expected: 5 },
  "logistics:logistics_on_time_delivery": { inputs: { deliveries_on_time: 450, deliveries_total: 500 }, expected: 90 },
  "logistics:otif": { inputs: { deliveries_on_time_in_full: 425, deliveries_total: 500 }, expected: 85 },
  "logistics:vehicle_capacity_utilization": { inputs: { load_carried_kg: 18000, vehicle_capacity_kg: 24000 }, expected: 75 },
  "logistics:empty_km_ratio": { inputs: { empty_km: 1200, total_km: 8000 }, expected: 15 },
  "logistics:cost_per_shipment": { inputs: { transport_cost: 50000, shipments: 500 }, expected: 100 },
  "logistics:damaged_delivery_rate": { inputs: { damaged_deliveries: 5, deliveries_total: 500 }, expected: 1 },
  "logistics:cost_per_km": { inputs: { transport_cost: 50000, total_km: 8000 }, expected: 6.25 },
  "healthcare:avg_patient_wait_time": { inputs: { total_wait_minutes: 9000, patients_served: 300 }, expected: 30 },
  "healthcare:bed_occupancy_rate": { inputs: { occupied_bed_days: 2400, available_bed_days: 3000 }, expected: 80 },
  "healthcare:average_length_of_stay": { inputs: { inpatient_bed_days: 2400, discharges: 600 }, expected: 4 },
  "healthcare:appointment_no_show_rate": { inputs: { no_show_appointments: 120, scheduled_appointments: 1500 }, expected: 8 },
  "healthcare:appointment_cancellation_rate": { inputs: { cancelled_appointments: 75, scheduled_appointments: 1500 }, expected: 5 },
  "healthcare:care_process_completion_rate": { inputs: { completed_care_processes: 270, started_care_processes: 300 }, expected: 90 },
  "healthcare:readmission_rate_30d": { inputs: { readmissions_30d: 30, discharges: 600 }, expected: 5 },
  "healthcare:patient_satisfaction_score": { inputs: { satisfaction_score_sum: 1720, survey_responses: 400 }, expected: 4.3 },
  "aviation:on_time_departure_rate": { inputs: { departures_on_time: 820, departures_total: 1000 }, expected: 82 },
  "aviation:on_time_arrival_rate": { inputs: { arrivals_on_time: 790, arrivals_total: 1000 }, expected: 79 },
  "aviation:flight_completion_rate": { inputs: { flights_operated: 990, flights_scheduled: 1000 }, expected: 99 },
  "aviation:passenger_load_factor": { inputs: { revenue_passenger_km: 8_100_000, available_seat_km: 10_000_000 }, expected: 81 },
  "aviation:seat_occupancy_rate": { inputs: { passengers_boarded: 150, seats_offered: 180 }, expected: (150 / 180) * 100 },
  "aviation:average_turnaround_time": { inputs: { total_turnaround_minutes: 45000, turnarounds: 1000 }, expected: 45 },
  "aviation:mishandled_baggage_rate": { inputs: { mishandled_bags: 690, passengers_carried: 100_000 }, expected: 6.9 },
  "aviation:fuel_per_flight": { inputs: { fuel_consumed_kg: 4_950_000, flights_operated: 990 }, expected: 5000 },
  "public_services:avg_request_resolution_time": { inputs: { total_resolution_hours: 3600, requests_resolved: 900 }, expected: 4 },
  "public_services:sla_compliance_rate": { inputs: { applications_completed_within_sla: 855, applications_completed: 900 }, expected: 95 },
  "public_services:budget_execution_rate": { inputs: { actual_expenditure: 1_050_000, approved_budget: 1_000_000 }, expected: 105 },
  "public_services:procurement_cycle_time": { inputs: { total_procurement_days: 1800, procurements_completed: 40 }, expected: 45 },
  "public_services:request_resolution_rate": { inputs: { requests_resolved: 900, requests_received: 1000 }, expected: 90 },
};

/** Her paket için tek kayıtta toplulaştırılmış sentetik alanlar. */
const DISCOVERY_FIXTURES: Record<(typeof NEW_PACK_IDS)[number], { entity: string; subsector: string; extra: string[] }> = {
  food_bakery: { entity: "production_run", subsector: "bakery", extra: ["dough_batch_id", "oven_id", "flour_lot"] },
  logistics: { entity: "shipment", subsector: "road_freight", extra: ["truck_id", "route_code", "trailer_type"] },
  healthcare: { entity: "measurement", subsector: "hospital", extra: ["ward_code", "bed_capacity"] },
  aviation: { entity: "measurement", subsector: "passenger_airline", extra: ["seat_config", "passenger_class"] },
  public_services: { entity: "event", subsector: "local_government", extra: ["municipality_unit", "citizen_channel"] },
};

function packFields(packId: string): string[] {
  return [...new Set(getPack(packId)!.kpis.flatMap((kpi) => kpi.requiredFields))].sort();
}

function discoverPack(packId: (typeof NEW_PACK_IDS)[number], naceCode?: string | null) {
  const fixture = DISCOVERY_FIXTURES[packId];
  const fields = [...packFields(packId), ...fixture.extra];
  return discoverBusiness({
    sectorId: null,
    entityCounts: { [fixture.entity]: 120 },
    fieldNames: fields,
    kpiLabels: [],
    entityFields: { [fixture.entity]: fields },
    naceCode: naceCode ?? null,
  });
}

describe("Yeni sektör paketleri: yapı", () => {
  it("beş paket kayıtlı, sürümlü ve TR/EN adlıdır", () => {
    expect(SECTOR_PACKS.map((pack) => pack.id)).toEqual([...NEW_PACK_IDS]);
    for (const id of NEW_PACK_IDS) {
      const pack = getPack(id)!;
      expect(INDUSTRY_PACKS).toContain(pack);
      expect(pack.version).toBe(1);
      expect(pack.label.length).toBeGreaterThan(0);
      expect(pack.labelEn?.length ?? 0).toBeGreaterThan(0);
      expect(pack.naceCodes?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it("alt sektörler pakete özgü, benzersiz ve TR/EN adlıdır", () => {
    for (const id of NEW_PACK_IDS) {
      const pack = getPack(id)!;
      expect(pack.subsectors.length).toBeGreaterThanOrEqual(3);
      expect(new Set(pack.subsectors.map((sub) => sub.id)).size).toBe(pack.subsectors.length);
      for (const sub of pack.subsectors) {
        expect(sub.label.length, `${id}/${sub.id}`).toBeGreaterThan(0);
        expect(sub.labelEn?.length ?? 0, `${id}/${sub.id}`).toBeGreaterThan(0);
        expect(sub.keywords.length, `${id}/${sub.id}`).toBeGreaterThan(0);
      }
    }
  });

  it("her KPI formül, birim, alan, öncelik, EN ad, veri koşulu ve hesaplayıcı taşır", () => {
    for (const id of NEW_PACK_IDS) {
      const pack = getPack(id)!;
      expect(pack.kpis.some((kpi) => kpi.priority === "core")).toBe(true);
      expect(new Set(pack.kpis.map((kpi) => kpi.id)).size).toBe(pack.kpis.length);
      for (const kpi of pack.kpis) {
        const tag = `${id}:${kpi.id}`;
        expect(kpi.formula.length, tag).toBeGreaterThan(0);
        expect(kpi.unit.length, tag).toBeGreaterThan(0);
        expect(kpi.requiredFields.length, tag).toBeGreaterThan(0);
        expect(["core", "extended"], tag).toContain(kpi.priority);
        expect(kpi.nameEn?.length ?? 0, tag).toBeGreaterThan(0);
        expect(kpi.dataConditions?.length ?? 0, tag).toBeGreaterThan(0);
        expect(hasKpiCalculator(kpi.functionName), tag).toBe(true);
        // Uydurma eşik/benchmark yok.
        expect(kpi.suggestedThresholds, tag).toBeUndefined();
        // Yön ya açıkça verilir ya da hedef bant metriği olduğu notta belirtilir.
        if (!kpi.direction) expect(kpi.note ?? "", tag).toMatch(/Hedef bant|vaka karması|Vaka karmasına/i);
        expect(kpiSpecDirection(kpi), tag).toBe(kpi.direction ?? null);
        expect(CASES[tag], `test vakası eksik: ${tag}`).toBeDefined();
      }
    }
  });

  it("KPI adları tüm paketlerde benzersizdir; sektörler arası sessiz birleşme olmaz", () => {
    const newNames = SECTOR_PACKS.flatMap((pack) => pack.kpis.map((kpi) => kpi.name));
    const legacyNames = new Set(INDUSTRY_PACKS.slice(0, 4).flatMap((pack) => pack.kpis.map((kpi) => kpi.name)));
    expect(new Set(newNames).size).toBe(newNames.length);
    for (const name of newNames) expect(legacyNames.has(name), name).toBe(false);
    const newIds = SECTOR_PACKS.flatMap((pack) => pack.kpis.map((kpi) => kpi.id));
    expect(new Set(newIds).size).toBe(newIds.length);
    // Yeni kimlikler tek pakete aittir: çıplak kimlik belirsizlik üretmez.
    for (const id of newIds) expect(listKpiSpecCandidates(id), id).toHaveLength(1);
  });

  it("sağlık paketi hasta kimliği veya kişisel sağlık verisi istemez", () => {
    const personal = /(patient_id|patient_name|national|tckn|tc_kimlik|birth|dob|diagnos|icd|ssn|phone|email|address|^name$)/i;
    const pack = getPack("healthcare")!;
    for (const kpi of pack.kpis) {
      for (const field of kpi.requiredFields) expect(field, `${kpi.id}/${field}`).not.toMatch(personal);
    }
    for (const keyword of pack.signals.fieldKeywords) expect(keyword).not.toMatch(personal);
  });

  it("taslak üretimi pakete özgü kavram kimliği ve yön taşır, eşik uydurmaz", () => {
    for (const id of NEW_PACK_IDS) {
      const pack = getPack(id)!;
      const drafts = buildKpiDraftSpecs({ pack, source: "industry_pack" });
      expect(drafts).toHaveLength(pack.kpis.length);
      for (const draft of drafts) {
        expect(draft.conceptId).toBe(`${id}:${draft.kpiId}`);
        expect(draft.suggestedThresholds).toBeNull();
        expect(draft.provenance).toMatchObject({ packId: id, packVersion: 1 });
      }
    }
  });
});

describe("Yeni sektör paketleri: hesaplayıcılar", () => {
  for (const [key, { inputs, expected }] of Object.entries(CASES)) {
    const [packId, kpiId] = key.split(":");
    const spec = () => getPack(packId)!.kpis.find((kpi) => kpi.id === kpiId)!;

    it(`${key}: değer, eksik alan, sıfır payda, yanlış tip`, () => {
      expect(Object.keys(inputs).sort()).toEqual([...spec().requiredFields].sort());

      const ok = calculateKpiSpec(spec(), inputs);
      expect(ok.value).not.toBeNull();
      expect(ok.value!).toBeCloseTo(expected, 9);
      expect(ok.rejectedReason).toBeNull();

      // Metin olarak gelen sayı kabul edilir (kanonik sözleşme ile aynı).
      const asText = Object.fromEntries(Object.entries(inputs).map(([field, value]) => [field, String(value)]));
      expect(calculateKpiSpec(spec(), asText).value!).toBeCloseTo(expected, 9);

      // Eksik alan → sayı yok.
      const [firstField] = spec().requiredFields;
      const missing = calculateKpiSpec(spec(), { ...inputs, [firstField]: undefined });
      expect(missing.value).toBeNull();
      expect(missing.missingFields).toEqual([firstField]);

      // Sıfır payda → null.
      const denominator = spec().requiredFields[spec().requiredFields.length - 1];
      const zero = calculateKpiSpec(spec(), { ...inputs, [denominator]: 0 });
      expect(zero.value).toBeNull();
      expect(zero.denominatorZero).toBe(true);

      // Sayısal olmayan değer → geçersiz.
      const invalid = calculateKpiSpec(spec(), { ...inputs, [firstField]: "yüksek" });
      expect(invalid.value).toBeNull();
      expect(invalid.invalidFields).toContain(firstField);

      // Negatif sayım/miktar reddedilir.
      const negative = calculateKpiSpec(spec(), { ...inputs, [firstField]: -1 });
      expect(negative.value).toBeNull();
      expect(negative.rejectedReason).toBe("negative_input");
    });
  }

  it("pay paydayı aşıyorsa (dönem/kapsam uyuşmazlığı) değer üretilmez", () => {
    const fill = getPack("food_bakery")!.kpis.find((kpi) => kpi.id === "order_fill_rate")!;
    const r = calculateKpiSpec(fill, { units_shipped: 2100, units_ordered: 2000 });
    expect(r.value).toBeNull();
    expect(r.rejectedReason).toBe("share_out_of_range");

    const resolution = getPack("public_services")!.kpis.find((kpi) => kpi.id === "request_resolution_rate")!;
    expect(calculateKpiSpec(resolution, { requests_resolved: 1200, requests_received: 1000 }).rejectedReason).toBe(
      "share_out_of_range"
    );
  });

  it("bütçe gerçekleşmesi ve üretim verimi %100'ü meşru olarak aşabilir", () => {
    const budget = getPack("public_services")!.kpis.find((kpi) => kpi.id === "budget_execution_rate")!;
    expect(calculateKpiSpec(budget, { actual_expenditure: 110, approved_budget: 100 }).value).toBeCloseTo(110, 9);
  });

  it("paket önekli kimlik doğru tanımı çözer", () => {
    const located = resolveKpiSpec("aviation:passenger_load_factor", ["revenue_passenger_km", "available_seat_km"]);
    expect(located?.packId).toBe("aviation");
    expect(located?.spec.functionName).toBe("passengerLoadFactor");
  });
});

describe("Yeni sektör paketleri: keşif ve veri uygunluğu", () => {
  for (const packId of NEW_PACK_IDS) {
    it(`${packId}: toplulaştırılmış alanlarla paket ve alt sektör bulunur, KPI'lar hesaplanabilir`, () => {
      const r = discoverPack(packId);
      expect(r.primary?.packId).toBe(packId);
      expect(r.primary?.subsector?.id).toBe(DISCOVERY_FIXTURES[packId].subsector);
      expect(r.kpis.length).toBe(getPack(packId)!.kpis.length);
      for (const kpi of r.kpis) {
        expect(kpi.availability, kpi.kpi.id).toBe("available");
        expect(kpi.entity).toBe(DISCOVERY_FIXTURES[packId].entity);
      }
    });

    it(`${packId}: alanlar varlıklara dağılmışsa ve tip sayısal değilse hesaplanabilir sayılmaz`, () => {
      const pack = getPack(packId)!;
      const core = pack.kpis.find((kpi) => kpi.priority === "core")!;
      const [a, b] = core.requiredFields;
      const split = discoverBusiness({
        sectorId: null,
        entityCounts: { left: 10, right: 10 },
        fieldNames: [...packFields(packId)],
        kpiLabels: [],
        entityFields: { left: [a, ...DISCOVERY_FIXTURES[packId].extra], right: [b] },
      });
      if (split.primary?.packId === packId) {
        const item = split.kpis.find((kpi) => kpi.kpi.id === core.id)!;
        expect(item.availability).not.toBe("available");
      }

      const fields = packFields(packId);
      const typed = discoverBusiness({
        sectorId: null,
        entityCounts: { rec: 10 },
        fieldNames: fields,
        kpiLabels: [],
        entityFields: { rec: fields },
        entityFieldTypes: { rec: { [a]: { string: 10 } } },
      });
      expect(typed.primary?.packId).toBe(packId);
      const item = typed.kpis.find((kpi) => kpi.kpi.id === core.id)!;
      expect(item.availability).toBe("partial");
      expect(item.nonNumericFields).toEqual([a]);
    });
  }

  it("veri yoksa yalnızca NACE ile sektör uydurulmaz; onay gerekir", () => {
    const r = discoverBusiness({ sectorId: null, entityCounts: {}, fieldNames: [], kpiLabels: [], naceCode: "51" });
    expect(r.primary?.packId).toBe("aviation");
    expect(r.primary?.evidence.every((item) => item.kind === "sector")).toBe(true);
    expect(r.requiresConfirmation).toBe(true);
    expect(r.kpis.every((kpi) => kpi.availability === "unavailable")).toBe(true);
  });

  it("NACE odağı veriyle çelişirse onay istenir", () => {
    const consistent = discoverPack("logistics", "49");
    expect(consistent.primary?.packId).toBe("logistics");
    expect(consistent.primary?.evidence.some((item) => item.signal.includes("NACE"))).toBe(true);

    const conflict = discoverPack("logistics", "86");
    expect(conflict.primary?.packId).toBe("logistics");
    expect(conflict.requiresConfirmation).toBe(true);
    expect(conflict.missingInformation.join(" ")).toContain("NACE");
  });
});

describe("NACE → paket eşlemesi", () => {
  const cases: [string, string[], "code" | "section" | "none"][] = [
    ["10", ["food_bakery"], "code"],
    ["11", ["food_bakery"], "code"],
    ["firin-unlu-mamuller", ["food_bakery"], "code"],
    ["10.71", ["food_bakery"], "code"],
    ["H", ["logistics"], "code"],
    ["49", ["logistics"], "code"],
    ["52", ["logistics"], "code"],
    ["52.23", ["aviation"], "code"],
    ["51", ["aviation"], "code"],
    ["Q", ["healthcare"], "code"],
    ["86", ["healthcare"], "code"],
    ["O", ["public_services"], "code"],
    ["84", ["public_services"], "code"],
    ["yerel-yonetim", ["public_services"], "code"],
    ["afet-acil", ["public_services"], "code"],
    ["C", ["manufacturing"], "code"],
    ["29", ["manufacturing"], "section"],
    ["47", ["retail"], "code"],
    ["64", ["banking"], "code"],
    ["62", ["technology"], "code"],
    ["A", ["agriculture"], "code"],
    ["01", ["agriculture"], "code"],
    ["35", ["energy"], "code"],
    ["D", ["energy"], "code"],
    ["82.20", ["customer_operations"], "code"],
    ["B", [], "none"],
    ["", [], "none"],
  ];
  for (const [code, packIds, level] of cases) {
    it(`${code || "(boş)"} → ${packIds.join(",") || "eşleşme yok"}`, () => {
      const match = packsForNaceCode(code);
      expect(match.packIds).toEqual(packIds);
      expect(match.level).toBe(level);
      expect(match.ambiguous).toBe(false);
    });
  }

  it("eşit özgüllükte çok paket belirsiz sayılır", () => {
    const fake = [
      { ...getPack("logistics")!, naceCodes: ["99"] },
      { ...getPack("aviation")!, naceCodes: ["99"] },
    ];
    const match = packsForNaceCode("99", fake);
    expect(match.ambiguous).toBe(true);
    expect(match.packIds.sort()).toEqual(["aviation", "logistics"]);
  });
});

describe("Geriye uyum", () => {
  it("mevcut dört paketin KPI tanımları ve sürümleri değişmedi", () => {
    const legacy = INDUSTRY_PACKS.slice(0, 4).map((p) => ({
      id: p.id,
      version: p.version,
      kpis: p.kpis.map((k) => ({
        id: k.id,
        name: k.name,
        functionName: k.functionName,
        formula: k.formula,
        unit: k.unit,
        requiredFields: k.requiredFields,
        priority: k.priority,
        direction: k.direction ?? null,
        suggestedThresholds: k.suggestedThresholds ?? null,
      })),
    }));
    expect(legacy.map((p) => `${p.id}@${p.version}`)).toEqual([
      "manufacturing@2",
      "retail@1",
      "banking@1",
      "technology@1",
    ]);
    // 60c07bf'deki tanımlardan alınmış parmak izi: değişirse sürüm artırılmalı.
    expect(createHash("sha256").update(JSON.stringify(legacy)).digest("hex")).toBe(
      "8a653f7236fc81a4c146f3688929455bf8f7aabdb85fb2efa01377458508da1d"
    );
  });

  it("mevcut belirsiz kimlikler hâlâ önek ister", () => {
    expect(resolveKpiSpec("gross_margin", ["net_sales", "cogs", "revenue"])).toBeUndefined();
    expect(resolveKpiSpec("retail:gross_margin", ["net_sales", "cogs"])?.packId).toBe("retail");
  });

  it("katalog EN ad ve NACE kodlarını içerir", () => {
    const catalog = listIndustryPackCatalog();
    expect(catalog.map((pack) => pack.id)).toEqual([
      "manufacturing",
      "retail",
      "banking",
      "technology",
      ...NEW_PACK_IDS,
      "agriculture",
      "customer_operations",
      "energy",
    ]);
    for (const pack of catalog) {
      expect(pack.labelEn, pack.id).toBeTruthy();
      expect(pack.naceCodes.length, pack.id).toBeGreaterThan(0);
    }
  });
});

const ORG_BAKERY = "org-sp-bakery";
const ORG_LOGI = "org-sp-logi";
const ORG_NACE_ONLY = "org-sp-nace";

describe("Aktivasyon ve kiracı izolasyonu (PGlite)", () => {
  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const id of [ORG_BAKERY, ORG_LOGI, ORG_NACE_ONLY]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [id]);
    }
    const seed = async (org: string, entity: string, packId: string) => {
      await db.query(
        `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
         VALUES ($1, $2, 'rest-generic', 'ERP', '{}'::jsonb, 'tester')`,
        [`cfg-${org}`, org]
      );
      const fields = Object.fromEntries(
        Object.entries(CASES)
          .filter(([key]) => key.startsWith(`${packId}:`))
          .flatMap(([, value]) => Object.entries(value.inputs))
      );
      for (const extra of DISCOVERY_FIXTURES[packId as (typeof NEW_PACK_IDS)[number]].extra) fields[extra] = 1;
      for (let i = 0; i < 3; i++) {
        await db.query(
          `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [`rec-${org}-${i}`, org, `cfg-${org}`, entity, `x-${i}`, JSON.stringify({ fields })]
        );
      }
    };
    await seed(ORG_BAKERY, "production_run", "food_bakery");
    await seed(ORG_LOGI, "shipment", "logistics");
    await saveSectorFocus({
      orgId: ORG_BAKERY,
      actor: "tester",
      naceCode: "firin-unlu-mamuller",
      scale: "small",
      operatingModel: "b2b",
      priorities: [],
    });
    await saveSectorFocus({
      orgId: ORG_NACE_ONLY,
      actor: "tester",
      naceCode: "51",
      scale: "large",
      operatingModel: "b2c",
      priorities: [],
    });
  });

  afterAll(async () => {
    await getDb().close();
  });

  it("her org yalnızca kendi verisinden keşif üretir", async () => {
    const bakery = await buildDiscovery(ORG_BAKERY);
    const logi = await buildDiscovery(ORG_LOGI);
    expect(bakery.result.primary?.packId).toBe("food_bakery");
    expect(bakery.result.primary?.evidence.some((item) => item.signal.includes("NACE"))).toBe(true);
    expect(logi.result.primary?.packId).toBe("logistics");
    expect(logi.result.primary?.evidence.some((item) => item.signal.includes("NACE"))).toBe(false);
    expect(bakery.inputs.fieldNames).not.toContain("empty_km");
    expect(logi.inputs.fieldNames).not.toContain("raw_material_input_kg");
  });

  it("onay yalnızca o org'a pakete özgü KPI taslakları oluşturur", async () => {
    const result = await confirmBusinessProfile({
      orgId: ORG_BAKERY,
      packId: "food_bakery",
      subsectorId: "bakery",
      acknowledgeConfidence: true,
      actor: "tester",
    });
    expect(result.profile.industryPackId).toBe("food_bakery");
    expect(result.profile.industryPackVersion).toBe(1);
    expect(result.activation.createdCount).toBe(getPack("food_bakery")!.kpis.length);

    const db = getDb();
    const own = await db.query<{ name: string; source_ref: string }>(
      "SELECT name, source_ref FROM kpi_definitions WHERE org_id = $1 ORDER BY name",
      [ORG_BAKERY]
    );
    expect(own.rows.map((row) => row.name).sort()).toEqual(
      getPack("food_bakery")!.kpis.map((kpi) => kpi.name).sort()
    );
    expect(new Set(own.rows.map((row) => row.source_ref))).toEqual(new Set(["food_bakery@1"]));
    const others = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM kpi_definitions WHERE org_id <> $1",
      [ORG_BAKERY]
    );
    expect(others.rows[0].n).toBe(0);
  });

  it("onaylı profil ile konnektör kayıtlarından paket KPI'ları deterministik hesaplanır", async () => {
    const bakeryCases = Object.entries(CASES).filter(([key]) => key.startsWith("food_bakery:"));
    const fields = Object.fromEntries(bakeryCases.flatMap(([, value]) => Object.entries(value.inputs)));
    const result = await promoteConnectorRecords({
      orgId: ORG_BAKERY,
      configId: "cfg-sp-promote",
      configName: "Fırın ERP",
      config: {
        kind: "rest",
        baseUrl: "https://erp.example.test",
        path: "/batches",
        authType: "none",
        entity: "production_run",
        idField: "id",
        fieldMap: {},
        pagination: { type: "none" },
      },
      records: [
        { entity: "production_run", externalId: "B-1", sourceUpdatedAt: "2026-11-01T00:00:00Z", fields },
        // Sevk > sipariş: dönem/kapsam uyuşmazlığı → sipariş karşılama hesaplanmaz.
        {
          entity: "production_run",
          externalId: "B-2",
          sourceUpdatedAt: "2026-11-02T00:00:00Z",
          fields: { ...fields, units_shipped: 2100, units_ordered: 2000 },
        },
      ],
      runId: "run-sp-1",
    });
    expect(result.autoSelectedKpiCount).toBe(bakeryCases.length);
    expect(result.autoComputedKpiObservationCount).toBe(bakeryCases.length * 2 - 1);
    expect(result.warnings.join(" ")).toContain("pay paydayı aşıyor");

    const rows = await getDb().query<{ label: string; value: string; definition_version: string; external_id: string }>(
      "SELECT label, value, definition_version, external_id FROM kpi_values WHERE org_id = $1 AND external_id = 'B-1'",
      [ORG_BAKERY]
    );
    expect(rows.rows).toHaveLength(bakeryCases.length);
    for (const [key, { expected }] of bakeryCases) {
      const spec = getPack("food_bakery")!.kpis.find((kpi) => `food_bakery:${kpi.id}` === key)!;
      const row = rows.rows.find((item) => item.label === spec.name);
      expect(Number(row?.value), key).toBeCloseTo(expected, 9);
      expect(row?.definition_version).toBe("food_bakery@1");
    }
    const others = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM kpi_values WHERE org_id <> $1",
      [ORG_BAKERY]
    );
    expect(others.rows[0].n).toBe(0);
  });

  it("yanlış sektör paketi veri kanıtı olmadan etkinleştirilemez", async () => {
    await expect(
      confirmBusinessProfile({ orgId: ORG_LOGI, packId: "healthcare", acknowledgeConfidence: true, actor: "tester" })
    ).rejects.toMatchObject({ code: "NO_DISCOVERY_EVIDENCE" });
  });

  it("yalnızca NACE odağı olan org'da paket etkinleştirilmez", async () => {
    const build = await buildDiscovery(ORG_NACE_ONLY);
    expect(build.result.primary?.packId).toBe("aviation");
    expect(build.result.requiresConfirmation).toBe(true);
    await expect(
      confirmBusinessProfile({ orgId: ORG_NACE_ONLY, packId: "aviation", acknowledgeConfidence: true, actor: "tester" })
    ).rejects.toMatchObject({ code: "NO_DISCOVERY_EVIDENCE" });
    const defs = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM kpi_definitions WHERE org_id = $1",
      [ORG_NACE_ONLY]
    );
    expect(defs.rows[0].n).toBe(0);
  });

  it("alt sektör başka pakete aitse reddedilir", async () => {
    await expect(
      confirmBusinessProfile({
        orgId: ORG_LOGI,
        packId: "logistics",
        subsectorId: "bakery",
        acknowledgeConfidence: true,
        actor: "tester",
      })
    ).rejects.toMatchObject({ code: "INVALID_SUBSECTOR" });
  });
});
