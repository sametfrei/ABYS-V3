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

describe("dokuz sektör paketi: keşif, alt sektör ve KPI paketi yükleme (API)", () => {
  it("katalog dokuz paketi, alt sektörleri ve KPI sayılarıyla sunar", async () => {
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
