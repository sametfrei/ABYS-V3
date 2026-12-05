import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(
  os.tmpdir(),
  `abys-discovery-test-${process.pid}-${randomUUID()}`
);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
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
const { createSession, hashPassword } = await import("../src/lib/auth/core");
const { SESSION_COOKIE } = await import("../src/lib/auth/core");
const { GET } = await import("../src/app/api/discovery/route");
const { discoverBusiness } = await import("../src/lib/industry/classifier");
const { sectorIdForPack } = await import("../src/lib/industry/legacy-sector");
const { INDUSTRY_PACKS } = await import("../src/lib/industry/packs");
const { matchKeywords } = await import("../src/lib/industry/classifier");
const { SECTORS } = await import("../src/lib/sectors");

const BASE = { sectorId: null, entityCounts: {}, fieldNames: [] as string[], kpiLabels: [] as string[] };

describe("Sektör keşif sınıflandırıcısı", () => {
  it("üretim sinyallerinden üretim sektörünü çıkarır", () => {
    const r = discoverBusiness({
      ...BASE,
      entityCounts: { product: 400, inventory: 120 },
      fieldNames: ["machine_id", "work_order", "downtime_minutes", "good_units", "total_units"],
      kpiLabels: ["OEE", "fire oranı"],
    });
    expect(r.primary?.packId).toBe("manufacturing");
    expect(r.confidence).toBeGreaterThan(30);
    expect(r.kpis.length).toBeGreaterThan(0);
    expect(r.primary?.evidence.length).toBeGreaterThan(0);
  });

  it("perakende sinyallerinden perakende sektörünü çıkarır", () => {
    const r = discoverBusiness({
      ...BASE,
      entityCounts: { product: 900, order: 300, inventory: 80 },
      fieldNames: ["store_id", "sku", "units_sold", "footfall", "stockout_units"],
      kpiLabels: ["stok devir hızı"],
    });
    expect(r.primary?.packId).toBe("retail");
    expect(r.rankings.map((x) => x.packId)).toContain("manufacturing");
  });

  it("banka sinyallerinden bankacılık sektörünü çıkarır", () => {
    const r = discoverBusiness({
      ...BASE,
      entityCounts: { account: 50, payment: 20 },
      fieldNames: ["loan", "deposit", "interest_income", "non_performing_loans", "equity"],
      kpiLabels: ["net faiz marjı"],
    });
    expect(r.primary?.packId).toBe("banking");
  });

  it("SaaS sinyallerinden teknoloji sektörünü çıkarır", () => {
    const r = discoverBusiness({
      ...BASE,
      entityCounts: { customer: 200, subscription: 200 },
      fieldNames: ["mrr", "churn_rate", "seats", "cloud_cost"],
      kpiLabels: ["ARR"],
    });
    expect(r.primary?.packId).toBe("technology");
  });

  it("veri yokken sınıflandırma uydurmaz", () => {
    const r = discoverBusiness(BASE);
    expect(r.primary).toBeNull();
    expect(r.confidence).toBe(0);
    expect(r.requiresConfirmation).toBe(true);
    expect(r.kpis).toHaveLength(0);
    expect(r.missingInformation.length).toBeGreaterThan(0);
  });

  it("KPI'ları yalnızca gerekli alanlar varsa kullanılabilir sayar", () => {
    const r = discoverBusiness({
      ...BASE,
      fieldNames: ["good_units", "total_units"],
      entityCounts: {},
    });
    const fpy = r.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("available");
    const oee = r.kpis.find((k) => k.kpi.id === "oee");
    expect(oee?.availability).toBe("partial");
    expect(oee?.missingFields).toContain("downtime_minutes");
  });

  it("alanlar tek varlıkta birleşiyorsa KPI hesaplanabilir ve varlık bildirilir", () => {
    const r = discoverBusiness({
      ...BASE,
      fieldNames: ["good_units", "total_units"],
      entityCounts: { product: 10 },
      entityFields: { product: ["good_units", "total_units"] },
    });
    const fpy = r.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("available");
    expect(fpy?.entity).toBe("product");
    expect(fpy?.scope).toBe("entity");
    expect(fpy?.missingFields).toHaveLength(0);
  });

  it("alanlar farklı varlıklara dağılmışsa KPI hesaplanabilir sayılmaz", () => {
    const r = discoverBusiness({
      ...BASE,
      fieldNames: ["good_units", "total_units"],
      entityCounts: { order: 10, product: 5 },
      entityFields: { order: ["good_units"], product: ["total_units"] },
    });
    const fpy = r.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("partial");
    expect(fpy?.entity).toBeNull();
    expect(fpy?.scope).toBe("organization");
    expect(fpy?.missingFields).toHaveLength(0);
    expect(fpy?.partialEntities).toEqual(["order", "product"]);
    expect(r.missingInformation.join(" ")).toContain("farklı varlıklara dağılmış");
  });

  it("alan var ama tipi sayısal değilse KPI hesaplanabilir sayılmaz", () => {
    const r = discoverBusiness({
      ...BASE,
      fieldNames: ["good_units", "total_units"],
      entityCounts: { product: 10 },
      entityFields: { product: ["good_units", "total_units"] },
      entityFieldTypes: {
        product: {
          good_units: { number: 10 },
          total_units: { string: 10 },
        },
      },
    });
    const fpy = r.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("partial");
    expect(fpy?.entity).toBe("product");
    expect(fpy?.scope).toBe("entity");
    expect(fpy?.missingFields).toHaveLength(0);
    expect(fpy?.matchedFields).toEqual(["good_units"]);
    expect(fpy?.nonNumericFields).toEqual(["total_units"]);
    expect(r.missingInformation.join(" ")).toContain("Sayısal olmayan alan");
  });

  it("tüm alanlar tek varlıkta ve sayısalsa KPI kullanılabilir olur", () => {
    const r = discoverBusiness({
      ...BASE,
      fieldNames: ["good_units", "total_units"],
      entityCounts: { product: 10 },
      entityFields: { product: ["good_units", "total_units"] },
      entityFieldTypes: {
        product: { good_units: { number: 10 }, total_units: { number: 10 } },
      },
    });
    const fpy = r.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("available");
    expect(fpy?.entity).toBe("product");
    expect(fpy?.nonNumericFields).toEqual([]);
  });

  it("paketler sürümlü ve formüllüdür", () => {
    expect(INDUSTRY_PACKS.length).toBeGreaterThanOrEqual(4);
    for (const pack of INDUSTRY_PACKS) {
      expect(pack.version).toBeGreaterThanOrEqual(1);
      for (const kpi of pack.kpis) {
        expect(kpi.formula.length).toBeGreaterThan(0);
        expect(kpi.requiredFields.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("Anahtar kelime eşleştirme (token tabanlı)", () => {
  it("kısa anahtar başka kelimenin içinden eşleşmez", () => {
    expect(matchKeywords(["carrier", "arrival_eta"], ["arr"])).toEqual([]);
    expect(matchKeywords(["ARR", "arr_usd"], ["arr"])).toEqual(["arr"]);
    expect(matchKeywords(["oee_pct"], ["oee"])).toEqual(["oee"]);
    expect(matchKeywords(["shoe_size"], ["oee"])).toEqual([]);
  });

  it("çok parçalı anahtar tek alan içinde ardışık olmalı", () => {
    expect(matchKeywords(["work_order_id"], ["work_order"])).toEqual(["work_order"]);
    expect(matchKeywords(["workOrderId"], ["work_order"])).toEqual(["work_order"]);
    expect(matchKeywords(["work", "order"], ["work_order"])).toEqual([]);
    expect(matchKeywords(["order_work"], ["work_order"])).toEqual([]);
  });

  it("çoğul/tekil ve Türkçe ekleri tanır, İ harfini doğru indirger", () => {
    expect(matchKeywords(["seats"], ["seat"])).toEqual(["seat"]);
    expect(matchKeywords(["return_rate"], ["returns"])).toEqual(["returns"]);
    expect(matchKeywords(["Takipteki krediler"], ["kredi", "takipteki"])).toEqual(["kredi", "takipteki"]);
    expect(matchKeywords(["İade oranı", "Mağaza satışları"], ["iade", "mağaza", "satış"])).toEqual([
      "iade",
      "mağaza",
      "satış",
    ]);
    expect(matchKeywords(["storeid"], ["store"])).toEqual(["store"]);
  });
});

/**
 * Sektör kapsam doğrulaması: ürünün sektör kataloğundaki her sektör için ya
 * bir zekâ paketi vardır ya da keşif güvenli şekilde taslak yoluna düşer
 * (yanlış pakete güvenle sınıflandırılmaz). Paket kapsamı genişlediğinde bu
 * test bilinçli olarak güncellenmelidir.
 */
describe("Sektör paketi kapsamı", () => {
  const packForSector = (sectorId: string) =>
    INDUSTRY_PACKS.find((pack) => pack.sectorHints.some((hint) => sectorId.includes(hint)));

  it("ürün sektörlerinin paket kapsamı açıkça bilinir", () => {
    const covered = SECTORS.filter((sector) => packForSector(sector.id)).map((sector) => sector.id).sort();
    const uncovered = SECTORS.filter((sector) => !packForSector(sector.id)).map((sector) => sector.id).sort();
    expect(covered).toEqual(["agri", "aviation", "customerops", "energy", "finance", "food", "health", "logistics", "manufacturing", "retail"]);
    // `other` genel geri dönüştür: hiçbir pakete sessizce eşlenmez.
    expect(uncovered).toEqual(["other"]);
    expect(packForSector("agri")?.id).toBe("agriculture");
    expect(packForSector("customerops")?.id).toBe("customer_operations");
    expect(packForSector("energy")?.id).toBe("energy");
    expect(packForSector("finance")?.id).toBe("banking");
    expect(packForSector("aviation")?.id).toBe("aviation");
    expect(packForSector("logistics")?.id).toBe("logistics");
    expect(packForSector("health")?.id).toBe("healthcare");
    expect(packForSector("food")?.id).toBe("food_bakery");
    // Ters yön: onaylı paket aynı sektöre geri eşlenir (profil onayı sektörü hizalar).
    for (const sectorId of covered) expect(sectorIdForPack(packForSector(sectorId)!.id)).toBe(sectorId);
  });

  // Paketsiz sektörler için gerçekçi alan kümeleri: hiçbiri güvenle bir
  // pakete atanmamalı; keşif yönetici onayı/taslak ister.
  type Fixture = { entities: Record<string, string[]>; labels: string[] };
  // Paketi artık olan sektörler için ham (kayıt düzeyi) alan kümeleri: doğru
  // pakete yönelir ama paketin toplulaştırılmış KPI alanları olmadığından
  // güvenle atanmaz ve hiçbir KPI "hesaplanabilir" sayılmaz.
  const RAW_COVERED: Record<string, Fixture & { packId: string }> = {
    aviation: { packId: "aviation", entities: { flight: ["flight_number", "aircraft_type", "departure_delay_min", "gate", "seat_capacity", "passengers", "turnaround_min"] }, labels: ["On-time performance", "Load factor"] },
    logistics: { packId: "logistics", entities: { shipment: ["shipment_id", "carrier", "eta", "delivered_at", "vehicle_id", "load_kg", "empty_km", "fuel_cost"] }, labels: ["On-time delivery", "Empty km ratio"] },
    customerops: { packId: "customer_operations", entities: { ticket: ["ticket_id", "queue", "agent_id", "handle_time", "first_contact_resolution", "csat_score", "sla_breached"] }, labels: ["CSAT", "Average handle time"] },
    agri: { packId: "agriculture", entities: { field_plot: ["parcel_id", "crop", "yield_kg", "irrigation_m3", "harvest_date", "fertilizer_cost"] }, labels: ["Yield per hectare"] },
    energy: { packId: "energy", entities: { meter_reading: ["meter_id", "kwh", "peak_demand_kw", "outage_minutes", "tariff", "substation"] }, labels: ["SAIDI", "Peak load"] },
  };
  for (const [sectorId, fixture] of Object.entries(RAW_COVERED)) {
    it(`${sectorId}: ham alanlarla doğru pakete yönelir ama onay ister, KPI uydurmaz`, () => {
      const r = discoverBusiness({
        sectorId,
        entityCounts: Object.fromEntries(Object.keys(fixture.entities).map((entity) => [entity, 100])),
        fieldNames: [...new Set(Object.values(fixture.entities).flat())],
        kpiLabels: fixture.labels,
        entityFields: fixture.entities,
      });
      expect(r.primary?.packId).toBe(fixture.packId);
      expect(r.requiresConfirmation).toBe(true);
      expect(r.kpis.filter((kpi) => kpi.availability === "available")).toEqual([]);
    });
  }

  const UNCOVERED: Record<string, Fixture> = {
    // Hasta düzeyi alanlar: sağlık paketi bunları KPI girdisi olarak kullanmaz.
    health: { entities: { encounter: ["patient_id", "admission_date", "discharge_date", "bed_id", "diagnosis_code", "length_of_stay"] }, labels: ["Bed occupancy", "Readmission rate"] },
    other: { entities: { task: ["task_id", "service_type", "team", "location_id", "due_at", "completed_at", "sla_hours"], contract: ["contract_id", "customer_id", "renewal_date", "contract_value"] }, labels: ["SLA compliance"] },
  };

  for (const [sectorId, fixture] of Object.entries(UNCOVERED)) {
    it(`${sectorId}: paketi olmayan/eşleşmeyen veri yanlış pakete güvenle atanmaz`, () => {
      const r = discoverBusiness({
        sectorId,
        entityCounts: Object.fromEntries(Object.keys(fixture.entities).map((entity) => [entity, 100])),
        fieldNames: [...new Set(Object.values(fixture.entities).flat())],
        kpiLabels: fixture.labels,
        entityFields: fixture.entities,
      });
      expect(r.requiresConfirmation).toBe(true);
      expect(r.confidence).toBeLessThan(20);
    });
  }

  it("lojistikte 'carrier' alanı ARR (SaaS) kanıtı üretmez", () => {
    const fixture = RAW_COVERED.logistics;
    const r = discoverBusiness({
      sectorId: "logistics",
      entityCounts: { shipment: 100 },
      fieldNames: fixture.entities.shipment,
      kpiLabels: fixture.labels,
      entityFields: fixture.entities,
    });
    expect(r.rankings.find((ranking) => ranking.packId === "technology")).toBeUndefined();
    expect(r.primary?.packId).toBe("logistics");
  });
});

const ORG_A = "org-disc-a";
const ORG_B = "org-disc-b";
const ORG_C = "org-disc-c";
const ORG_D = "org-disc-d";

describe("GET /api/discovery", () => {
  let ceoA: string;
  let guestA: string;
  let ceoC: string;
  let ceoD: string;

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [
      [ORG_A, "A"],
      [ORG_B, "B"],
      [ORG_C, "C"],
      [ORG_D, "D"],
    ]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [id, name]);
    }
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [
      ["disc-ceo-a", ORG_A, "ceo"],
      ["disc-guest-a", ORG_A, "guest"],
      ["disc-ceo-c", ORG_C, "ceo"],
      ["disc-ceo-d", ORG_D, "ceo"],
    ] as const) {
      await db.query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, org, `${id}@disc.test`, id, role, pw]
      );
    }

    await db.query(
      `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
       VALUES ('cfg-disc', $1, 'rest-generic', 'ERP', '{}'::jsonb, 'tester')`,
      [ORG_A]
    );
    for (let i = 0; i < 3; i++) {
      await db.query(
        `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
         VALUES ($1, $2, 'cfg-disc', 'product', $3, $4::jsonb)`,
        [
          `rec-disc-${i}`,
          ORG_A,
          `p-${i}`,
          JSON.stringify({
            fields: {
              machine_id: `M-${i}`,
              work_order: `WO-${i}`,
              downtime_minutes: 30,
              good_units: 90,
              total_units: 100,
            },
          }),
        ]
      );
    }

    // ORG_C: gerekli alanlar farklı varlıklara dağılmış — aynı org içinde
    // hepsi görünse de tek varlıkta birleşmediği için KPI hesaplanabilir değil.
    await db.query(
      `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
       VALUES ('cfg-disc-c', $1, 'rest-generic', 'ERP-C', '{}'::jsonb, 'tester')`,
      [ORG_C]
    );
    await db.query(
      `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
       VALUES ('rec-disc-c-order', $1, 'cfg-disc-c', 'order', 'o-1', $2::jsonb)`,
      [ORG_C, JSON.stringify({ fields: { good_units: 90 } })]
    );
    await db.query(
      `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
       VALUES ('rec-disc-c-product', $1, 'cfg-disc-c', 'product', 'p-1', $2::jsonb)`,
      [ORG_C, JSON.stringify({ fields: { total_units: 100 } })]
    );

    // ORG_D: alanlar aynı varlıkta ama biri metin tipinde — tip bilgisi
    // KPI'yı "kullanılabilir" saymamalı.
    await db.query(
      `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
       VALUES ('cfg-disc-d', $1, 'rest-generic', 'ERP-D', '{}'::jsonb, 'tester')`,
      [ORG_D]
    );
    await db.query(
      `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
       VALUES ('rec-disc-d-1', $1, 'cfg-disc-d', 'product', 'p-1', $2::jsonb)`,
      [ORG_D, JSON.stringify({ fields: { good_units: 90, total_units: "100" } })]
    );

    // ORG_A için gerçek bir KPI gözlemi: "hesaplanabilir" ile "hesaplandı"
    // ayrımını API'nin kanıtla gösterebilmesi için.
    await db.query(
      `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
       VALUES ('ds-disc-a', $1, 'other', 'Konnektör: Keşif', '{}', 'test')`,
      [ORG_A]
    );
    await db.query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at)
       VALUES ('kv-disc-a', $1, 'ds-disc-a', 'İlk geçiş verimi', '95', '2026-01-01T00:00:00Z')`,
      [ORG_A]
    );

    ceoA = await createSession("disc-ceo-a", ORG_A);
    guestA = await createSession("disc-guest-a", ORG_A);
    ceoC = await createSession("disc-ceo-c", ORG_C);
    ceoD = await createSession("disc-ceo-d", ORG_D);
  });

  afterAll(async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("oturum yoksa 401, izin yoksa 403", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await GET()).status).toBe(401);
    nextHeaders.__setTestCookie(SESSION_COOKIE, guestA);
    expect((await GET()).status).toBe(403);
  });

  it("org verisinden keşif üretir ve KPI durumlarını hesaplar", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      primary: { packId: string } | null;
      inputs: { fieldCount: number; entities: Record<string, number> };
      kpis: {
        kpi: { id: string };
        availability: string;
        missingFields: string[];
        observed: {
          observationCount: number;
          latestValue: string | null;
          sourceLabels: string[];
        } | null;
      }[];
      concepts: { id: string }[];
      businessModelHints: { id: string }[];
      catalog: unknown[];
    };
    expect(body.inputs.entities.product).toBe(3);
    expect(body.inputs.fieldCount).toBe(5);
    expect(body.primary?.packId).toBe("manufacturing");
    expect(body.catalog.length).toBeGreaterThanOrEqual(4);
    const fpy = body.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("available");
    // KPI yalnızca hesaplanabilir değil; gerçek bir gözlemi de var.
    expect(fpy?.observed).toMatchObject({
      observationCount: 1,
      latestValue: "95",
      sourceLabels: ["Konnektör: Keşif"],
    });
    const oee = body.kpis.find((k) => k.kpi.id === "oee");
    expect(oee?.missingFields).toContain("planned_production_time");
    expect(oee?.observed).toBeNull();
    // Paketten bağımsız kavramlar gerçek konnektör kayıtlarından gelir.
    expect(body.concepts.map((concept) => concept.id)).toContain("machine");
    // 'Üretim' kavramı kanıtlanmadığı için üretim iş modeli ipucu üretilmez;
    // tek bir makine alanı iş modeli iddiası için yeterli sayılmaz.
    expect(body.businessModelHints.map((hint) => hint.id)).not.toContain("manufacturing");
  });

  it("varlıklara dağılmış alanları 'hesaplanabilir' saymaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoC);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      primary: { packId: string } | null;
      kpis: { kpi: { id: string }; availability: string; entity: string | null; scope: string; partialEntities: string[] }[];
    };
    expect(body.primary?.packId).toBe("manufacturing");
    const fpy = body.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("partial");
    expect(fpy?.entity).toBeNull();
    expect(fpy?.scope).toBe("organization");
    expect(fpy?.partialEntities).toEqual(["order", "product"]);
  });

  it("metin tipindeki alanı hesaplamaya uygun saymaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoD);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      kpis: {
        kpi: { id: string };
        availability: string;
        entity: string | null;
        missingFields: string[];
        nonNumericFields: string[];
        scope: string;
      }[];
    };
    const fpy = body.kpis.find((k) => k.kpi.id === "first_pass_yield");
    expect(fpy?.availability).toBe("partial");
    expect(fpy?.entity).toBe("product");
    expect(fpy?.scope).toBe("entity");
    expect(fpy?.missingFields).toHaveLength(0);
    expect(fpy?.nonNumericFields).toEqual(["total_units"]);
  });

  it("başka org'un verisi keşfe karışmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const bodyA = (await (await GET()).json()) as { inputs: { fieldCount: number } };
    expect(bodyA.inputs.fieldCount).toBe(5);

    const db = getDb();
    await db.query(
      `INSERT INTO users (id, org_id, email, display_name, role, password_hash)
       VALUES ('disc-ceo-b', $1, 'b@disc.test', 'b', 'ceo', $2)`,
      [ORG_B, hashPassword("mevcut-parola-123")]
    );
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("disc-ceo-b", ORG_B));
    const bodyB = (await (await GET()).json()) as { inputs: { fieldCount: number }; primary: unknown };
    expect(bodyB.inputs.fieldCount).toBe(0);
    expect(bodyB.primary).toBeNull();
  });
});
