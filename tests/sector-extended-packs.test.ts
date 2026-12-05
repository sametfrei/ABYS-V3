import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Tarım, müşteri operasyonları ve enerji paketleri: katalog, sınıflandırıcı,
 * TR/EN etiketler, onay → org + oturum sektörü, KPI tanımları, risk /
 * hesaplayıcı / senaryo / bilgi paketi, idempotence, rol ve kiracı güvenliği.
 * İzole PGlite, yalnızca sentetik veri; ağ veya model çağrısı yok.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-sector-ext-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, getSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const discoveryRoute = await import("../src/app/api/discovery/route");
const scenariosRoute = await import("../src/app/api/scenarios/route");
const { INDUSTRY_PACKS, getPack, listKpiSpecCandidates } = await import("../src/lib/industry/packs");
const { listIndustryPackCatalog } = await import("../src/lib/db/repos/business-context");
const { EXTENDED_SECTOR_PACKS } = await import("../src/lib/industry/packs-sectors-extended");
const { calculateKpiSpec, hasKpiCalculator } = await import("../src/lib/industry/kpi-calculators");
const { kpiSpecDirection } = await import("../src/lib/industry/kpi-directions");
const { getKpiAggregation } = await import("../src/lib/aggregation/kpi-contracts");
const { isAggregationContract } = await import("../src/lib/aggregation/types");
const { discoverBusiness } = await import("../src/lib/industry/classifier");
const { packsForNaceCode } = await import("../src/lib/industry/nace-mapping");
const { sectorIdForPack } = await import("../src/lib/industry/legacy-sector");
const { SECTORS, getSector } = await import("../src/lib/sectors");
const { SECTOR_CALCULATORS } = await import("../src/lib/calculators");
const { buildKnowledgeBlock } = await import("../src/lib/domain-knowledge");
const { getTemplates } = await import("../src/lib/scenario-engine");
const { t } = await import("../src/lib/i18n");
const { promoteConnectorRecords } = await import("../src/lib/db/repos/connector-promotion");
const { listLatestNumericKpis } = await import("../src/lib/db/repos/kpi-values");

const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;

const PACKS = [
  { packId: "agriculture", sectorId: "agri", templates: ["irrigation-cost", "post-harvest-loss"], nace: "01" },
  { packId: "customer_operations", sectorId: "customerops", templates: ["ticket-backlog"], nace: "82.20" },
  { packId: "energy", sectorId: "energy", templates: ["generation-output", "network-loss"], nace: "35" },
] as const;

/** Her KPI için sentetik girdi ve elle hesaplanmış beklenen değer. */
const CASES: Record<string, { inputs: Record<string, number>; expected: number }> = {
  "agriculture:agri_yield_per_area": { inputs: { harvested_kg: 45_000, harvested_area_decare: 100 }, expected: 450 },
  "agriculture:agri_harvested_area_rate": { inputs: { harvested_area_decare: 95, planted_area_decare: 100 }, expected: 95 },
  "agriculture:agri_water_intensity": { inputs: { irrigation_water_m3: 30_000, harvested_kg: 60_000 }, expected: 500 },
  "agriculture:agri_input_cost_per_area": { inputs: { agri_input_cost: 250_000, planted_area_decare: 100 }, expected: 2_500 },
  "agriculture:agri_post_harvest_loss_rate": { inputs: { post_harvest_loss_kg: 1_800, harvested_kg: 60_000 }, expected: 3 },
  "agriculture:agri_milk_yield_per_animal": { inputs: { milk_liters: 12_000, lactating_animals: 40 }, expected: 300 },
  "customer_operations:cx_sla_compliance_rate": { inputs: { tickets_resolved_within_sla: 850, tickets_resolved: 1_000 }, expected: 85 },
  "customer_operations:cx_avg_resolution_time": { inputs: { total_ticket_resolution_hours: 6_000, tickets_resolved: 1_000 }, expected: 6 },
  "customer_operations:cx_first_contact_resolution": { inputs: { tickets_resolved_first_contact: 700, tickets_resolved: 1_000 }, expected: 70 },
  "customer_operations:cx_backlog_ratio": { inputs: { tickets_open_end: 150, tickets_received: 1_200 }, expected: 12.5 },
  "customer_operations:cx_avg_speed_of_answer": { inputs: { total_answer_wait_seconds: 90_000, calls_answered: 3_000 }, expected: 30 },
  "customer_operations:cx_call_abandonment_rate": { inputs: { calls_abandoned: 240, calls_offered: 3_200 }, expected: 7.5 },
  "customer_operations:cx_csat_average": { inputs: { csat_score_sum: 2_150, csat_responses: 500 }, expected: 4.3 },
  "energy:power_capacity_factor": { inputs: { generated_mwh: 1_800, installed_capacity_mw: 10, period_hours: 720 }, expected: 25 },
  "energy:power_availability_rate": { inputs: { available_hours: 684, period_hours: 720 }, expected: 95 },
  "energy:power_network_loss_rate": { inputs: { energy_input_mwh: 1_000, energy_billed_mwh: 920 }, expected: 8 },
  "energy:power_generation_cost_per_mwh": { inputs: { generation_cost: 2_700_000, generated_mwh: 1_800 }, expected: 1_500 },
  "energy:power_interruption_minutes_per_customer": {
    inputs: { customer_interruption_minutes: 1_250_000, customers_served: 50_000 },
    expected: 25,
  },
};

const ZERO_DENOMINATOR: Record<string, string> = { "energy:power_network_loss_rate": "energy_input_mwh" };

function spec(key: string) {
  const [packId, kpiId] = key.split(":");
  return getPack(packId)!.kpis.find((kpi) => kpi.id === kpiId)!;
}

/** Paydası kesit (hayvan, dönem sonu açık talep, abone) olan, ham kayıttan toplanmayan KPI'lar. */
const STOCK_DENOMINATOR_KPIS = ["agri_milk_yield_per_animal", "cx_backlog_ratio", "power_interruption_minutes_per_customer"];

function aggregatedFields(packId: string): string[] {
  return [...new Set(getPack(packId)!.kpis.flatMap((kpi) => kpi.requiredFields))];
}

describe("ek sektör paketleri: katalog ve yapı", () => {
  it("üç paket kayıtlı, sürümlü, TR/EN adlı ve katalogda", () => {
    expect(EXTENDED_SECTOR_PACKS.map((pack) => pack.id)).toEqual(PACKS.map((p) => p.packId));
    const catalog = listIndustryPackCatalog();
    for (const { packId } of PACKS) {
      const pack = getPack(packId)!;
      expect(INDUSTRY_PACKS).toContain(pack);
      expect(pack.version).toBe(1);
      expect(pack.label.length).toBeGreaterThan(0);
      expect(pack.labelEn).toBeTruthy();
      expect(pack.labelEn).not.toMatch(TURKISH);
      expect(pack.noteEn).toBeTruthy();
      const entry = catalog.find((item) => item.id === packId)!;
      expect(entry.labelEn).toBe(pack.labelEn);
      expect(entry.naceCodes.length).toBeGreaterThan(0);
      expect(pack.subsectors.length).toBeGreaterThanOrEqual(3);
      for (const sub of pack.subsectors) {
        expect(sub.label.length, sub.id).toBeGreaterThan(0);
        expect(sub.labelEn, sub.id).toBeTruthy();
        expect(sub.labelEn).not.toMatch(TURKISH);
      }
    }
  });

  it("her KPI sektöre özgü kimlikli, TR/EN adlı, yönlü, hesaplayıcılı; eşik veya benchmark taşımaz", () => {
    for (const { packId } of PACKS) {
      for (const kpi of getPack(packId)!.kpis) {
        const key = `${packId}:${kpi.id}`;
        expect(listKpiSpecCandidates(kpi.id), key).toHaveLength(1);
        expect(kpi.name.length, key).toBeGreaterThan(0);
        expect(kpi.nameEn, key).toBeTruthy();
        expect(kpi.nameEn).not.toMatch(TURKISH);
        expect(kpi.formulaEn, key).toBeTruthy();
        expect(kpi.dataConditionsEn, key).toBeTruthy();
        expect(kpi.requiredFields.length, key).toBeGreaterThan(0);
        expect(hasKpiCalculator(kpi.functionName), key).toBe(true);
        expect(kpiSpecDirection(kpi), key).not.toBeNull();
        expect(kpi.suggestedThresholds, key).toBeUndefined();
        expect(CASES[key], `${key}: hesaplayıcı testi yok`).toBeDefined();
        // Akış/akış KPI'lar dönemsel toplanır; paydası kesit olanlar (çift sayım riski) gerekçeyle desteklenmez.
        const aggregation = getKpiAggregation(packId, kpi.id)!;
        expect(aggregation, key).toBeDefined();
        expect(isAggregationContract(aggregation), key).toBe(!STOCK_DENOMINATOR_KPIS.includes(kpi.id));
      }
    }
    expect(Object.keys(CASES)).toHaveLength(PACKS.reduce((n, p) => n + getPack(p.packId)!.kpis.length, 0));
  });

  it("paket ↔ sektör eşlemesi birebir; `other` hiçbir pakete eşlenmez", () => {
    for (const { packId, sectorId } of PACKS) {
      expect(sectorIdForPack(packId)).toBe(sectorId);
      expect(getSector(sectorId)).toBeDefined();
    }
    const mapped = INDUSTRY_PACKS.map((pack) => sectorIdForPack(pack.id)).filter(Boolean);
    expect(mapped).not.toContain("other");
    expect(new Set(mapped).size).toBe(mapped.length);
  });
});

describe("ek sektör paketleri: hesaplayıcılar", () => {
  for (const [key, { inputs, expected }] of Object.entries(CASES)) {
    it(`${key}: değer, metin sayı, eksik alan, sıfır payda, negatif`, () => {
      const kpi = spec(key);
      expect(Object.keys(inputs).sort()).toEqual([...kpi.requiredFields].sort());
      const ok = calculateKpiSpec(kpi, inputs);
      expect(ok.value).not.toBeNull();
      expect(ok.value!).toBeCloseTo(expected, 9);
      const asText = Object.fromEntries(Object.entries(inputs).map(([f, v]) => [f, String(v)]));
      expect(calculateKpiSpec(kpi, asText).value!).toBeCloseTo(expected, 9);

      const [first] = kpi.requiredFields;
      const missing = calculateKpiSpec(kpi, { ...inputs, [first]: undefined });
      expect(missing.value).toBeNull();
      expect(missing.missingFields).toEqual([first]);

      // Payda sıfır → sayı yok (şebeke kaybında payda giren enerjidir).
      const denominator = ZERO_DENOMINATOR[key] ?? kpi.requiredFields[kpi.requiredFields.length - 1];
      expect(calculateKpiSpec(kpi, { ...inputs, [denominator]: 0 }).value).toBeNull();
      expect(calculateKpiSpec(kpi, { ...inputs, [first]: -1 }).rejectedReason).toBe("negative_input");
      expect(calculateKpiSpec(kpi, { ...inputs, [first]: "abc" }).invalidFields).toEqual([first]);
    });
  }

  it("parça bütünü aşıyorsa (dönem/kapsam uyuşmazlığı) değer üretilmez", () => {
    const rejected: [string, Record<string, number>][] = [
      ["agriculture:agri_post_harvest_loss_rate", { post_harvest_loss_kg: 70_000, harvested_kg: 60_000 }],
      ["agriculture:agri_harvested_area_rate", { harvested_area_decare: 120, planted_area_decare: 100 }],
      ["customer_operations:cx_call_abandonment_rate", { calls_abandoned: 4_000, calls_offered: 3_200 }],
      ["energy:power_network_loss_rate", { energy_input_mwh: 900, energy_billed_mwh: 1_000 }],
      ["energy:power_capacity_factor", { generated_mwh: 8_000, installed_capacity_mw: 10, period_hours: 720 }],
      ["energy:power_availability_rate", { available_hours: 800, period_hours: 720 }],
    ];
    for (const [key, inputs] of rejected) {
      const result = calculateKpiSpec(spec(key), inputs);
      expect(result.value, key).toBeNull();
      expect(result.rejectedReason, key).toBe("share_out_of_range");
    }
  });

  it("devreden birikim oranı %100'ü meşru olarak aşabilir", () => {
    expect(calculateKpiSpec(spec("customer_operations:cx_backlog_ratio"), { tickets_open_end: 1_500, tickets_received: 1_000 }).value).toBe(150);
  });
});

describe("ek sektör paketleri: keşif (sınıflandırıcı ve NACE)", () => {
  for (const { packId, sectorId, nace } of PACKS) {
    it(`${packId}: toplulaştırılmış alanlarla sektör ipucu olmadan bulunur, KPI'lar hesaplanabilir`, () => {
      const fields = aggregatedFields(packId);
      const r = discoverBusiness({
        sectorId: "other",
        entityCounts: { measurement: 30 },
        fieldNames: fields,
        kpiLabels: [],
        entityFields: { measurement: fields },
      });
      expect(r.primary?.packId).toBe(packId);
      expect(r.kpis.filter((kpi) => kpi.availability === "available")).toHaveLength(getPack(packId)!.kpis.length);
    });

    it(`${packId}: sektör kimliği (${sectorId}) ve NACE (${nace}) aynı pakete yönelir`, () => {
      expect(packsForNaceCode(nace).packIds).toEqual([packId]);
      const r = discoverBusiness({
        sectorId,
        entityCounts: { measurement: 30 },
        fieldNames: aggregatedFields(packId),
        kpiLabels: [],
        entityFields: { measurement: aggregatedFields(packId) },
        naceCode: nace,
      });
      expect(r.primary?.packId).toBe(packId);
    });
  }

  it("mevcut paketlerin verisi yeni paketlere kaymaz", () => {
    for (const pack of INDUSTRY_PACKS.filter((p) => !PACKS.some((x) => x.packId === p.id))) {
      const fields = aggregatedFields(pack.id);
      const r = discoverBusiness({
        sectorId: "other",
        entityCounts: { measurement: 30 },
        fieldNames: fields,
        kpiLabels: [],
        entityFields: { measurement: fields },
      });
      expect(r.primary?.packId, pack.id).toBe(pack.id);
    }
  });
});

describe("ek sektörler: risk, hesaplayıcı, bilgi paketi ve senaryo şablonları", () => {
  for (const { sectorId, templates } of PACKS) {
    it(`${sectorId}: TR/EN ad, risk kategorileri, hesaplayıcı, bilgi paketi ve veri isteyen şablonlar`, () => {
      const sector = getSector(sectorId)!;
      expect(t("tr", `settings.sector.${sectorId}`)).toBe(sector.label);
      expect(t("en", `settings.sector.${sectorId}`)).not.toContain("settings.sector");
      expect(sector.riskCategories.length).toBeGreaterThanOrEqual(4);
      expect(SECTOR_CALCULATORS[sectorId].length).toBeGreaterThan(0);
      expect(buildKnowledgeBlock(sectorId).length).toBeGreaterThan(0);
      const ids = getTemplates(sectorId).map((tpl) => tpl.id);
      expect(ids).toEqual([...templates, "capacity-gap"]);
      for (const tpl of getTemplates(sectorId).filter((x) => templates.includes(x.id as never))) {
        expect(tpl.variables.every((v) => v.requiresData), tpl.id).toBe(true);
        const numbers = (tpl.formulaText.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => n !== "0" && n !== "100");
        expect(numbers, tpl.id).toEqual([]);
      }
      // Şablonlar başka sektöre sızmaz.
      for (const other of SECTORS.filter((s) => s.id !== sectorId)) {
        for (const id of templates) expect(getTemplates(other.id).map((tpl) => tpl.id), other.id).not.toContain(id);
      }
    });
  }
});

// --- API: onay, güvenlik, senaryo -----------------------------------------

async function seedOrg(orgId: string, role = "ceo") {
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [orgId]);
  await getDb().query(
    "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'Sentetik', $4, $5)",
    [`u-${orgId}`, orgId, `${orgId}@ext.test`, role, hashPassword("sentetik-parola-123")]
  );
}

async function seedPackData(orgId: string, packId: string) {
  const configId = `cfg-${orgId}`;
  await getDb().query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', 'Sentetik', '{}'::jsonb, 'test')`,
    [configId, orgId]
  );
  const fields: Record<string, number> = {};
  for (const field of aggregatedFields(packId)) fields[field] = 10 + Object.keys(fields).length;
  for (let i = 0; i < 3; i++) {
    await getDb().query(
      `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
       VALUES ($1, $2, $3, 'measurement', $4, $5::jsonb)`,
      [`rec-${configId}-${i}`, orgId, configId, `x-${i}`, JSON.stringify({ fields })]
    );
  }
}

async function as(orgId: string) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${orgId}`, orgId));
}

async function confirm(orgId: string, packId: string, subsectorId: string | null) {
  await as(orgId);
  return discoveryRoute.POST(
    new NextRequest("http://localhost/api/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ packId, subsectorId, acknowledgeConfidence: true }),
    })
  );
}

async function sectorOf(orgId: string) {
  return (await getDb().query<{ sector_id: string }>("SELECT sector_id FROM organizations WHERE id = $1", [orgId])).rows[0].sector_id;
}

async function definitionCount(orgId: string) {
  return (await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM kpi_definitions WHERE org_id = $1", [orgId])).rows[0].n;
}

function scenarioPost(body: unknown) {
  return new Request("http://localhost/api/scenarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as Parameters<typeof scenariosRoute.POST>[0];
}

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("ek sektör paketleri: onay → org + oturum sektörü (API)", () => {
  for (const { packId, sectorId } of PACKS) {
    it(`${packId}: analist onaylayamaz; CEO onayı sektörü hizalar; tekrar onay idempotent; diğer kiracı etkilenmez`, async () => {
      const org = `org-ext-${packId}`;
      const analystOrg = `org-ext-${packId}-analyst`;
      const bystander = `org-ext-${packId}-other`;
      await seedOrg(org);
      await seedOrg(analystOrg, "analyst");
      await seedOrg(bystander);
      await seedPackData(org, packId);
      await seedPackData(analystOrg, packId);
      const subsector = getPack(packId)!.subsectors[0].id;

      expect((await confirm(analystOrg, packId, subsector)).status).toBe(403);
      expect(await sectorOf(analystOrg)).toBe("other");
      expect(await definitionCount(analystOrg)).toBe(0);

      const first = await confirm(org, packId, subsector);
      expect(first.status).toBe(201);
      const body = (await first.json()) as { sectorChange: { from: string; to: string } | null };
      expect(body.sectorChange).toEqual({ from: "other", to: sectorId });
      expect(await sectorOf(org)).toBe(sectorId);
      expect((await getSession(await createSession(`u-${org}`, org)))?.sectorId).toBe(sectorId);
      expect(await definitionCount(org)).toBe(getPack(packId)!.kpis.length);

      const again = await confirm(org, packId, subsector);
      expect(again.status).toBe(200);
      expect(await definitionCount(org)).toBe(getPack(packId)!.kpis.length);
      const versions = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM business_profiles WHERE org_id = $1", [org]);
      expect(versions.rows[0].n).toBe(1);

      // Kiracı sınırı: diğer kurumun sektörü, tanımları ve profili değişmez.
      expect(await sectorOf(bystander)).toBe("other");
      expect(await definitionCount(bystander)).toBe(0);
      await as(bystander);
      const view = (await (await discoveryRoute.GET()).json()) as { confirmedProfile: unknown };
      expect(view.confirmedProfile).toBeNull();
    });
  }
});

const SCENARIO_CASES: {
  sectorId: string;
  templateId: string;
  inputs: Record<string, number>;
  base: [string, number, string][];
}[] = [
  {
    sectorId: "agri",
    templateId: "irrigation-cost",
    inputs: { irrigatedArea: 100, waterPerDecare: 50, waterPrice: 2 },
    base: [["Toplam sulama suyu", 5_000, "m³"], ["Sulama suyu maliyeti", 10_000, "TL"]],
  },
  {
    sectorId: "agri",
    templateId: "post-harvest-loss",
    inputs: { harvestedKg: 10_000, lostKg: 500, pricePerKg: 12 },
    base: [["Kayıp ürün", 500, "kg"], ["Kayıp oranı", 5, "%"], ["Kayıp ürün değeri", 6_000, "TL"]],
  },
  {
    sectorId: "customerops",
    templateId: "ticket-backlog",
    inputs: { ticketsPerDay: 1_000, agents: 20, ticketsPerAgentDay: 40, days: 5 },
    base: [["Günlük çözüm kapasitesi", 800, "adet/gün"], ["Kapasite kullanımı", 125, "%"], ["Dönem sonu ek birikim", 1_000, "adet"]],
  },
  {
    sectorId: "energy",
    templateId: "generation-output",
    inputs: { capacityMw: 10, capacityFactorPct: 25, hours: 720, pricePerMwh: 2_000 },
    base: [["Beklenen üretim", 1_800, "MWh"], ["Üretim geliri", 3_600_000, "TL"]],
  },
  {
    sectorId: "energy",
    templateId: "network-loss",
    inputs: { inputMwh: 1_000, billedMwh: 920, costPerMwh: 1_500 },
    base: [["Kayıp enerji", 80, "MWh"], ["Kayıp oranı", 8, "%"], ["Kayıp enerji maliyeti", 120_000, "TL"]],
  },
];

describe("ek sektör senaryoları (API): veri yoksa sonuç yok, açık girdiyle formül çalışır", () => {
  const ORG = "org-ext-scenarios";
  const OTHER = "org-ext-scenarios-other";

  beforeAll(async () => {
    await seedOrg(ORG);
    await seedOrg(OTHER);
    for (const org of [ORG, OTHER]) {
      await getDb().query(
        "INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ($1, $2, 'energy', 'SCADA (SENTETİK)', '{}', 'test')",
        [`ds-${org}`, org]
      );
    }
    // Yalnızca ORG'un ölçülen kapasite faktörü var; diğer kiracının değeri sızmamalı.
    await getDb().query(
      "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, $3, 'Kapasite faktörü', '31.5', '2026-11-30T12:00:00Z')",
      [`kv-${randomUUID()}`, ORG, `ds-${ORG}`]
    );
    await getDb().query(
      "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, $3, 'Kurulu güç', '999', '2026-11-30T12:00:00Z')",
      [`kv-${randomUUID()}`, OTHER, `ds-${OTHER}`]
    );
  });

  for (const { sectorId, templateId, inputs, base } of SCENARIO_CASES) {
    it(`${sectorId}/${templateId}: girdi yok → 422 insufficient_data; açık girdi → deterministik sonuç`, async () => {
      await as(ORG);
      const empty = await scenariosRoute.POST(scenarioPost({ sectorId, templateId, inputs: {} }));
      expect(empty.status).toBe(422);
      const missing = (await empty.json()) as { code: string; missing: { id: string }[] };
      expect(missing.code).toBe("insufficient_data");
      expect(missing.missing.map((m) => m.id).sort()).toEqual(Object.keys(inputs).sort());

      const [firstId] = Object.keys(inputs);
      const partial = await scenariosRoute.POST(scenarioPost({ sectorId, templateId, inputs: { ...inputs, [firstId]: undefined } }));
      expect(partial.status).toBe(422);
      expect(((await partial.json()) as { missing: { id: string }[] }).missing.map((m) => m.id)).toEqual([firstId]);

      const ok = await scenariosRoute.POST(scenarioPost({ sectorId, templateId, inputs }));
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as {
        runs: { name: string; results: { label: string; value: number; unit: string }[] }[];
        inputOrigins: Record<string, { kind: string }>;
        provenance: { templateId: string };
      };
      expect(body.provenance.templateId).toBe(templateId);
      expect(body.runs[0].name).toBe("Taban");
      expect(body.runs[0].results.map((r) => [r.label, r.value, r.unit])).toEqual(base);
      expect(Object.values(body.inputOrigins).every((origin) => origin.kind === "user_input")).toBe(true);
    });
  }

  it("enerji: ölçülen KPI yalnızca birebir alias ve yalnızca kendi kiracısından bağlanır", async () => {
    await as(ORG);
    const res = await scenariosRoute.POST(
      scenarioPost({
        sectorId: "energy",
        templateId: "generation-output",
        inputs: { capacityMw: 10, hours: 720, pricePerMwh: 2_000 },
        useMeasuredValues: true,
      })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      runs: { results: { label: string; value: number }[] }[];
      inputOrigins: Record<string, { kind: string; kpiLabel?: string }>;
    };
    expect(body.inputOrigins.capacityFactorPct).toMatchObject({ kind: "measured_kpi", kpiLabel: "Kapasite faktörü" });
    expect(body.inputOrigins.capacityMw.kind).toBe("user_input");
    expect(body.runs[0].results[0].value).toBe(2_268); // 10 × 720 × 31.5 / 100

    // Diğer kiracının "Kurulu güç" ölçümü ORG'a bağlanmaz; ORG için eksik kalır.
    const leak = await scenariosRoute.POST(
      scenarioPost({ sectorId: "energy", templateId: "generation-output", inputs: { hours: 720, pricePerMwh: 2_000 }, useMeasuredValues: true })
    );
    expect(leak.status).toBe(422);
    expect(((await leak.json()) as { missing: { id: string }[] }).missing.map((m) => m.id)).toEqual(["capacityMw"]);
  });

  it("GET: şablonlar EN katmanı ve bağlamayla döner; kayıtlı senaryolar kendi sektör/şablon kimliğini taşır", async () => {
    await as(ORG);
    const saved = await scenariosRoute.POST(
      scenarioPost({ sectorId: "agri", templateId: "irrigation-cost", inputs: SCENARIO_CASES[0].inputs, save: true, name: "Sentetik sulama" })
    );
    expect(saved.status).toBe(200);
    const res = await scenariosRoute.GET(new NextRequest("http://localhost/api/scenarios?sectorId=agri"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      templates: { id: string; en: { label: string } | null }[];
      saved: { sector_id: string; template_id: string; name: string }[];
    };
    expect(body.templates.map((tpl) => tpl.id)).toEqual(["irrigation-cost", "post-harvest-loss", "capacity-gap"]);
    expect(body.templates.every((tpl) => tpl.en && !TURKISH.test(tpl.en.label))).toBe(true);
    expect(body.saved).toEqual([expect.objectContaining({ sector_id: "agri", template_id: "irrigation-cost", name: "Sentetik sulama" })]);

    await as(OTHER);
    const foreign = (await (await scenariosRoute.GET(new NextRequest("http://localhost/api/scenarios?sectorId=agri"))).json()) as {
      saved: unknown[];
    };
    expect(foreign.saved).toEqual([]);
  });
});

describe("ek sektör: konnektör kayıtları → aylık toplulaştırma → kpi_values (PGlite)", () => {
  it("müşteri operasyonları: SLA ve çözüm süresi Σ/Σ ile ay başına; dönem gözlem kaydından; kiracı ve kesit KPI'ları korunur", async () => {
    const org = "org-ext-agg-cx";
    const bystander = "org-ext-agg-cx-other";
    await seedOrg(org);
    await seedOrg(bystander);
    await seedPackData(org, "customer_operations");
    expect((await confirm(org, "customer_operations", null)).status).toBe(201);

    const record = (id: string, at: string, fields: Record<string, number>) => ({
      entity: "measurement" as const,
      externalId: id,
      sourceUpdatedAt: at,
      fields,
    });
    const result = await promoteConnectorRecords({
      orgId: org,
      configId: "cfg-ext-agg-cx",
      configName: "Çağrı merkezi",
      config: {
        kind: "rest",
        baseUrl: "https://cx.example.test",
        path: "/daily",
        authType: "none",
        entity: "measurement",
        idField: "id",
        fieldMap: {},
        pagination: { type: "none" },
      },
      records: [
        record("D-1", "2026-10-05T10:00:00Z", { tickets_resolved_within_sla: 9, tickets_resolved: 10, total_ticket_resolution_hours: 20, tickets_open_end: 5, tickets_received: 12 }),
        record("D-2", "2026-10-20T10:00:00Z", { tickets_resolved_within_sla: 10, tickets_resolved: 90, total_ticket_resolution_hours: 180, tickets_open_end: 7, tickets_received: 95 }),
        record("D-3", "2026-11-03T10:00:00Z", { tickets_resolved_within_sla: 40, tickets_resolved: 50, total_ticket_resolution_hours: 50, tickets_open_end: 4, tickets_received: 60 }),
      ],
      runId: "run-ext-agg-cx",
    });
    expect(result.warnings.join(" ")).not.toMatch(/Error/);

    const observations = await getDb().query<{ label: string; period_key: string; status: string; value: string | null; records_used: number }>(
      `SELECT label, period_key, status, value, records_used FROM kpi_aggregate_observations
        WHERE org_id = $1 AND contract_key IN ('customer_operations:cx_sla_compliance_rate', 'customer_operations:cx_avg_resolution_time')
        ORDER BY contract_key, period_key`,
      [org]
    );
    const sla = getPack("customer_operations")!.kpis.find((k) => k.id === "cx_sla_compliance_rate")!.name;
    const resolution = getPack("customer_operations")!.kpis.find((k) => k.id === "cx_avg_resolution_time")!.name;
    const byKey = (label: string, period: string) => observations.rows.find((o) => o.label === label && o.period_key === period);
    expect(byKey(sla, "2026-10")).toMatchObject({ status: "complete", records_used: 2 });
    expect(Number(byKey(sla, "2026-10")!.value)).toBeCloseTo(19, 9); // (9+10)/(10+90), oranların ortalaması değil
    expect(Number(byKey(resolution, "2026-10")!.value)).toBeCloseTo(2, 9); // (20+180)/100
    expect(Number(byKey(sla, "2026-11")!.value)).toBeCloseTo(80, 9);

    // Paydası kesit olan birikmiş talep oranı ham kayıttan toplanmaz.
    const backlog = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM kpi_aggregate_observations WHERE org_id = $1 AND contract_key = 'customer_operations:cx_backlog_ratio'",
      [org]
    );
    expect(backlog.rows[0].n).toBe(0);

    // Seri satırı period'u boş yazar (seri bölünmez); en güncel değer ve dönemi gözlem kaydından okunur.
    const raw = await getDb().query<{ period: string | null; external_id: string }>(
      "SELECT period, external_id FROM kpi_values WHERE org_id = $1 AND label = $2 AND external_id LIKE 'aggregate:%'",
      [org, sla]
    );
    expect(raw.rows.length).toBe(2);
    expect(raw.rows.every((r) => r.period === null)).toBe(true);
    const latest = (await listLatestNumericKpis(org)).filter((k) => k.label === sla && k.externalId?.startsWith("aggregate:"));
    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({ value: 80, period: "2026-11", numericPoints: 1 });

    expect(await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM kpi_aggregate_observations WHERE org_id = $1", [bystander]).then((r) => r.rows[0].n)).toBe(0);
    expect((await listLatestNumericKpis(bystander)).length).toBe(0);
  });
});
