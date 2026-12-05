import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Dokuz IndustryPack için gerçek API smoke testi: sektör keşfi (GET
 * /api/discovery), katalog/alt sektör erişimi, alt sektör onayı (POST) ve
 * KPI paketi yükleme; sektör değişikliği; rol ve kiracı yalıtımı.
 * Yalnızca sentetik konnektör kayıtları; model/EVREN/dış çağrı yok.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-pack-smoke-${process.pid}-${randomUUID()}`);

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
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { INDUSTRY_PACKS, getPack } = await import("../src/lib/industry/packs");
const discoveryRoute = await import("../src/app/api/discovery/route");
const { getSession } = await import("../src/lib/auth/core");
const { getSector } = await import("../src/lib/sectors");
const { SECTOR_CALCULATORS } = await import("../src/lib/calculators");
const { buildKnowledgeBlock } = await import("../src/lib/domain-knowledge");
const { sectorIdForPack } = await import("../src/lib/industry/legacy-sector");
const decisionCasesRoute = await import("../src/app/api/decision-cases/route");

const EXPECTED_PACKS = [
  "manufacturing",
  "retail",
  "banking",
  "technology",
  "food_bakery",
  "logistics",
  "healthcare",
  "aviation",
  "public_services",
  "agriculture",
  "customer_operations",
  "energy",
];

interface DiscoveryBody {
  primary: { packId: string } | null;
  confirmedProfile: { industryPackId: string; subsectorId: string | null; version: number } | null;
  catalog: { id: string; subsectors: { id: string }[]; kpis: number }[];
  kpiDrafts: { pendingCount: number; otherPackCount: number; items: { name: string; sourceRef?: string | null }[] };
}

async function seedOrg(orgId: string, role = "ceo") {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [orgId]);
  await db.query(
    "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'Yönetici', $4, $5)",
    [`u-${orgId}`, orgId, `${orgId}@smoke.test`, role, hashPassword("parola-123456")]
  );
}

/** Paketin tüm KPI girdileri + alt sektör anahtar kelimeleri, tek konnektörde. */
async function seedPackData(orgId: string, packId: string, configId = `cfg-${orgId}-${packId}`) {
  const pack = getPack(packId)!;
  const db = getDb();
  await db.query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', 'ERP', '{}'::jsonb, 'smoke')`,
    [configId, orgId]
  );
  const fields: Record<string, number> = {};
  for (const kpi of pack.kpis) for (const field of kpi.requiredFields) fields[field] = 10 + Object.keys(fields).length;
  for (const sub of pack.subsectors) for (const keyword of sub.keywords ?? []) fields[keyword] = 1;
  for (let i = 0; i < 3; i++) {
    await db.query(
      `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
       VALUES ($1, $2, $3, 'measurement', $4, $5::jsonb)`,
      [`rec-${configId}-${i}`, orgId, configId, `x-${i}`, JSON.stringify({ fields })]
    );
  }
}

async function as(orgId: string) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${orgId}`, orgId));
}

async function discover(orgId: string): Promise<DiscoveryBody> {
  await as(orgId);
  const res = await discoveryRoute.GET();
  expect(res.status).toBe(200);
  return (await res.json()) as DiscoveryBody;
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

async function definitionsOf(orgId: string) {
  return (
    await getDb().query<{ name: string; source_ref: string | null }>(
      "SELECT name, source_ref FROM kpi_definitions WHERE org_id = $1 ORDER BY name",
      [orgId]
    )
  ).rows;
}

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("on iki sektör paketi: keşif, alt sektör ve KPI paketi yükleme (API)", () => {
  it("katalog on iki paketi, alt sektörleri ve KPI sayılarıyla sunar", async () => {
    expect(INDUSTRY_PACKS.map((pack) => pack.id).sort()).toEqual([...EXPECTED_PACKS].sort());
    await seedOrg("org-smoke-catalog");
    const body = await discover("org-smoke-catalog");
    expect(body.catalog.map((pack) => pack.id).sort()).toEqual([...EXPECTED_PACKS].sort());
    for (const entry of body.catalog) {
      expect(entry.subsectors.length).toBeGreaterThan(0);
      expect(entry.kpis).toBe(getPack(entry.id)!.kpis.length);
    }
    // Boş kurum: veri yokken paket uydurulmaz ve onaylanamaz.
    expect(body.primary).toBeNull();
    expect((await confirm("org-smoke-catalog", "food_bakery", "bakery")).status).toBe(409);
    expect(await definitionsOf("org-smoke-catalog")).toHaveLength(0);
  });

  for (const packId of EXPECTED_PACKS) {
    it(`${packId}: veriden keşfedilir; her alt sektör onaylanır; KPI paketi yalnızca bu kuruma yüklenir`, async () => {
      const org = `org-smoke-${packId}`;
      await seedOrg(org);
      await seedPackData(org, packId);
      const pack = getPack(packId)!;

      const discovered = await discover(org);
      expect(discovered.primary?.packId).toBe(packId);

      const first = await confirm(org, packId, pack.subsectors[0].id);
      expect(first.status).toBe(201);
      // Profil onayı organizasyon/oturum sektörünü belirler; karşılığı yoksa 'other' korunur.
      const orgSector = await getDb().query<{ sector_id: string }>("SELECT sector_id FROM organizations WHERE id = $1", [org]);
      expect(orgSector.rows[0].sector_id).toBe(sectorIdForPack(packId) ?? "other");
      expect((await getSession(await createSession(`u-${org}`, org)))?.sectorId).toBe(sectorIdForPack(packId) ?? "other");
      const defs = await definitionsOf(org);
      expect(defs.map((row) => row.name).sort()).toEqual(pack.kpis.map((kpi) => kpi.name).sort());
      expect(new Set(defs.map((row) => row.source_ref))).toEqual(new Set([`${packId}@${pack.version}`]));

      // Her alt sektör erişilebilir; alt sektör değişimi KPI'ları çoğaltmaz.
      let version = 1;
      for (const sub of pack.subsectors.slice(1)) {
        const res = await confirm(org, packId, sub.id);
        expect(res.status).toBe(201);
        version += 1;
        const after = await discover(org);
        expect(after.confirmedProfile).toMatchObject({ industryPackId: packId, subsectorId: sub.id, version });
      }
      expect(await definitionsOf(org)).toHaveLength(pack.kpis.length);
      // Aynı seçim tekrar: idempotent.
      const last = pack.subsectors[pack.subsectors.length - 1].id;
      expect((await confirm(org, packId, last)).status).toBe(200);

      // Başka paketin alt sektörü reddedilir.
      const foreign = INDUSTRY_PACKS.find((other) => other.id !== packId)!.subsectors[0].id;
      if (!pack.subsectors.some((sub) => sub.id === foreign)) {
        expect((await confirm(org, packId, foreign)).status).toBe(400);
      }
    });
  }

  it("unlu mamuller: fırın alt sektörü seçilir ve fırın KPI'ları (verim, fire, satılmayan ürün) yüklenir", async () => {
    const org = "org-smoke-bakery-flow";
    await seedOrg(org);
    await seedPackData(org, "food_bakery");
    const pack = getPack("food_bakery")!;
    expect(pack.subsectors.some((sub) => sub.id === "bakery")).toBe(true);
    expect((await confirm(org, "food_bakery", "bakery")).status).toBe(201);
    const names = (await definitionsOf(org)).map((row) => row.name);
    for (const id of ["food_production_yield", "raw_material_waste_rate", "unsold_product_rate"]) {
      expect(names).toContain(pack.kpis.find((kpi) => kpi.id === id)!.name);
    }
    const body = await discover(org);
    expect(body.confirmedProfile).toMatchObject({ industryPackId: "food_bakery", subsectorId: "bakery" });
  });

  it("sektör değişikliği: yeni paketin KPI'ları yüklenir, bekleyen taslaklar onaylı pakete aittir", async () => {
    const org = "org-smoke-switch";
    await seedOrg(org);
    await seedPackData(org, "food_bakery");
    expect((await confirm(org, "food_bakery", "bakery")).status).toBe(201);
    await seedPackData(org, "logistics");
    expect((await confirm(org, "logistics", null)).status).toBe(201);

    const body = await discover(org);
    expect(body.confirmedProfile?.industryPackId).toBe("logistics");
    const logistics = getPack("logistics")!;
    const pendingNames = body.kpiDrafts.items.map((item) => item.name).sort();
    expect(pendingNames).toEqual(logistics.kpis.map((kpi) => kpi.name).sort());
    expect(body.kpiDrafts.pendingCount).toBe(logistics.kpis.length);
    // Önceki paketin taslakları silinmez/gizlenmez: ayrı sayılır.
    expect(body.kpiDrafts.otherPackCount).toBe(getPack("food_bakery")!.kpis.length);
    expect(await definitionsOf(org)).toHaveLength(logistics.kpis.length + getPack("food_bakery")!.kpis.length);
  });

  it("yetkisiz rol sektör profilini onaylayamaz; kiracılar birbirinin profilini görmez", async () => {
    await seedOrg("org-smoke-analyst", "analyst");
    await seedPackData("org-smoke-analyst", "retail");
    expect((await confirm("org-smoke-analyst", "retail", null)).status).toBe(403);
    expect(await definitionsOf("org-smoke-analyst")).toHaveLength(0);
    const other = await discover("org-smoke-catalog");
    expect(other.confirmedProfile).toBeNull();
  });
});

describe("onaylı paket organizasyon sektörünü belirler (risk/karar/hesaplayıcı ekranları kopuk kalmaz)", () => {
  async function sectorOf(orgId: string) {
    return (await getDb().query<{ sector_id: string }>("SELECT sector_id FROM organizations WHERE id = $1", [orgId])).rows[0]
      ?.sector_id;
  }

  it("her paket geçerli bir sektöre eşlenir ya da (teknoloji, kamu) sektörü değiştirmez", () => {
    for (const pack of INDUSTRY_PACKS) {
      const sector = sectorIdForPack(pack.id);
      if (pack.id === "technology" || pack.id === "public_services") expect(sector).toBeNull();
      else expect(getSector(sector)).toBeDefined();
    }
    expect(sectorIdForPack("food_bakery")).toBe("food");
    expect(sectorIdForPack("bilinmeyen")).toBeNull();
    expect(sectorIdForPack("__proto__")).toBeNull();
  });

  it("unlu mamuller: onay organizasyonu 'food' yapar; oturum, risk kategorileri, hesaplayıcı ve bilgi paketi fırına özgüdür", async () => {
    const org = "org-smoke-bakery-sector";
    await seedOrg(org);
    await seedPackData(org, "food_bakery");
    const res = await confirm(org, "food_bakery", "bakery");
    expect(res.status).toBe(201);
    expect(((await res.json()) as { sectorChange: unknown }).sectorChange).toEqual({ from: "other", to: "food" });
    expect(await sectorOf(org)).toBe("food");

    const session = await getSession(await createSession(`u-${org}`, org));
    expect(session?.sectorId).toBe("food");
    const sector = getSector(session?.sectorId)!;
    expect(sector.riskCategories.map((rc) => rc.id)).toEqual(["waste", "production-yield", "cost", "food-safety"]);
    expect(sector.riskCategories.flatMap((rc) => rc.sources)).toEqual(
      expect.arrayContaining(["Satılmayan ürün oranı", "Hammadde fire oranı", "Parti verimi"])
    );
    expect(SECTOR_CALCULATORS.food.map((calc) => calc.id)).toEqual(["unsold-waste", "batch-yield"]);
    const knowledge = buildKnowledgeBlock("food");
    expect(knowledge).toContain("HACCP");
    expect(knowledge).not.toContain("sözleşme bedelinin"); // genel "Diğer" paketine düşmez

    const audit = await getDb().query<{ detail: string }>(
      "SELECT detail FROM audit_events WHERE org_id = $1 AND type = 'business_profile_confirmed'",
      [org]
    );
    expect(audit.rows.some((row) => row.detail.includes('"to":"food"'))).toBe(true);

    // Hizalama sonrası profil eskimiş görünmez; aynı profilin tekrar onayı idempotenttir.
    expect(((await discover(org)) as unknown as { profileIsStale: boolean }).profileIsStale).toBe(false);
    const again = await confirm(org, "food_bakery", "bakery");
    expect(again.status).toBe(200);
    expect(((await again.json()) as { sectorChange: unknown }).sectorChange).toBeNull();
  });

  it("hizalamadan önce onaylanmış fırın profili: tekrar onay sektörü hizalar ve yeni profil sürümü yazar", async () => {
    const org = "org-smoke-legacy-bakery";
    await seedOrg(org);
    await seedPackData(org, "food_bakery");
    expect((await confirm(org, "food_bakery", "bakery")).status).toBe(201);
    // Eski davranışı canlandır: profil onaylı ama sektör hâlâ 'other'.
    await getDb().query("UPDATE organizations SET sector_id = 'other' WHERE id = $1", [org]);
    const res = await confirm(org, "food_bakery", "bakery");
    expect(res.status).toBe(201);
    const body = (await res.json()) as { sectorChange: unknown; profile: { version: number } };
    expect(body.sectorChange).toEqual({ from: "other", to: "food" });
    expect(body.profile.version).toBe(2);
    expect(await sectorOf(org)).toBe("food");
  });

  it("sektör hizalandıktan sonra önceki sektörde açılan karar vakaları kurum listesinde kalır; başka kurum görünmez", async () => {
    const org = "org-smoke-cases-sector";
    await seedOrg(org);
    await seedOrg("org-smoke-cases-other");
    const db = getDb();
    const insertCase = (id: string, orgId: string, sectorId: string) =>
      db.query(
        `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
         VALUES ($1, $2, $3, 'operational', 'medium', 'open', $1, 60, '{}'::jsonb)`,
        [id, orgId, sectorId]
      );
    await insertCase("case-before-align", org, "other");
    await insertCase("case-foreign-org", "org-smoke-cases-other", "other");
    await seedPackData(org, "food_bakery");
    expect((await confirm(org, "food_bakery", "bakery")).status).toBe(201);
    await insertCase("case-after-align", org, "food");

    await as(org);
    const res = await decisionCasesRoute.GET(new NextRequest("http://localhost/api/decision-cases"));
    expect(res.status).toBe(200);
    const cases = ((await res.json()) as { cases: { id: string; sectorId: string }[] }).cases;
    expect(cases.map((c) => [c.id, c.sectorId]).sort()).toEqual([
      ["case-after-align", "food"],
      ["case-before-align", "other"],
    ]);
  });

  it("karşılığı olmayan paket mevcut sektörü korur; yetkisiz rol sektörü değiştiremez", async () => {
    const org = "org-smoke-tech-sector";
    await seedOrg(org);
    await getDb().query("UPDATE organizations SET sector_id = 'customerops' WHERE id = $1", [org]);
    await seedPackData(org, "technology");
    const res = await confirm(org, "technology", null);
    expect(res.status).toBe(201);
    expect(((await res.json()) as { sectorChange: unknown }).sectorChange).toBeNull();
    expect(await sectorOf(org)).toBe("customerops");

    const analyst = "org-smoke-analyst-sector";
    await seedOrg(analyst, "analyst");
    await seedPackData(analyst, "food_bakery");
    expect((await confirm(analyst, "food_bakery", "bakery")).status).toBe(403);
    expect(await sectorOf(analyst)).toBe("other");
  });

  it("hesaplayıcı: satılmayan ürün oranı ve fire maliyeti, parti verimi doğru hesaplanır", () => {
    const [waste, yieldCalc] = SECTOR_CALCULATORS.food;
    // Kurum hedefi olmadan iyi/kötü eşiği uydurulmaz: ton nötr.
    expect(waste.compute({ uretilen: 1000, satilan: 900, birimMaliyet: 5 })).toEqual([
      { label: "Satılmayan Ürün", value: "100 adet", tone: "neutral" },
      { label: "Satılmayan Ürün Oranı", value: "%10.0", tone: "neutral" },
      { label: "Günlük Fire Maliyeti", value: "₺500", tone: "neutral" },
    ]);
    expect(yieldCalc.compute({ beklenenAdet: 200, gerceklesenAdet: 196 })).toEqual([
      { label: "Parti Verimi", value: "%98.0", tone: "neutral" },
    ]);
  });
});
