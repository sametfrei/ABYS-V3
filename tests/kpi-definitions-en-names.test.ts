import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Uçtan uca (gerçek repository + API rotası, izole PGlite, sentetik veri):
 * dokuz sektör paketinin her biri bir kuruma uygulandığında KPI ekranının
 * kullandığı `GET /api/kpi-definitions` paket kaynaklı her tanım için İngilizce
 * ad ve formül döndürür. Kullanıcının oluşturduğu veya düzenlediği tanımlara
 * EN ad/formül eklenmez; saklı ad (kimlik) hiçbir durumda değişmez.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-kpi-def-en-${process.pid}-${randomUUID()}`);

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
const { activateIndustryPack } = await import("../src/lib/db/repos/business-context");
const { upsertDefinition } = await import("../src/lib/db/repos/kpi-registry");
const { INDUSTRY_PACKS } = await import("../src/lib/industry/packs");
const { GET } = await import("../src/app/api/kpi-definitions/route");

interface ApiDefinition {
  name: string;
  source: string;
  formulaText: string | null;
  nameEn?: string;
  formulaTextEn?: string;
}

interface ApiCapabilities { canValidate: boolean; canApprove: boolean; }

async function readAs(session: string): Promise<{ definitions: ApiDefinition[]; capabilities: ApiCapabilities }> {
  nextHeaders.__setTestCookie(SESSION_COOKIE, session);
  const res = await GET();
  expect(res.status).toBe(200);
  return (await res.json()) as { definitions: ApiDefinition[]; capabilities: ApiCapabilities };
}

async function listAs(session: string): Promise<ApiDefinition[]> {
  return (await readAs(session)).definitions;
}

const sessions = new Map<string, string>();
let dataAdminSession: string;
let boardSession: string;

beforeAll(async () => {
  await migrate();
  const db = getDb();
  const pw = hashPassword("sentetik-parola-123");
  for (const pack of INDUSTRY_PACKS) {
    const org = `org-en-${pack.id}`;
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [org, `Sentetik ${pack.id}`]);
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'ceo', $5)",
      [`u-${pack.id}`, org, `ceo-${pack.id}@en.test`, "CEO", pw]
    );
    sessions.set(pack.id, await createSession(`u-${pack.id}`, org));
    await activateIndustryPack(org, pack, { actor: "Test" });
  }
  const roleDb = getDb();
  for (const [id, email, role] of [
    ["u-food-admin", "food-admin@en.test", "data_admin"],
    ["u-food-board", "food-board@en.test", "board"],
  ] as const) {
    await roleDb.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, "org-en-food_bakery", email, role, role, pw]
    );
  }
  dataAdminSession = await createSession("u-food-admin", "org-en-food_bakery");
  boardSession = await createSession("u-food-board", "org-en-food_bakery");
});

afterAll(() => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
});

describe("KPI ekranı — paket kaynaklı tanımların İngilizce adı (dokuz sektör)", () => {
  it.each(INDUSTRY_PACKS.map((pack) => [pack.id, pack]))("%s: her paket tanımı EN ad ve formülle döner", async (_id, pack) => {
    const definitions = await listAs(sessions.get(pack.id)!);
    expect(definitions).toHaveLength(pack.kpis.length);
    for (const kpi of pack.kpis) {
      const def = definitions.find((d) => d.name === kpi.name);
      expect(def, kpi.id).toBeDefined();
      expect(def!.source).toBe("industry-pack");
      // Kimlik değişmez: saklı ad Türkçe paket adıdır; EN yalnızca gösterim alanıdır.
      expect(def!.name).toBe(kpi.name);
      expect(def!.nameEn).toBe(kpi.nameEn);
      expect(def!.formulaTextEn).toBe(kpi.formulaEn);
    }
  });

  it("kullanıcı paket tanımını düzenlerse (manual olur) EN ad ve formül eklenmez", async () => {
    const food = INDUSTRY_PACKS.find((p) => p.id === "food_bakery")!;
    const kpi = food.kpis.find((k) => k.id === "food_unit_production_cost")!;
    await upsertDefinition({ orgId: "org-en-food_bakery", name: kpi.name, formulaText: "toplam maliyet / net birim" });
    const def = (await listAs(sessions.get("food_bakery")!)).find((d) => d.name === kpi.name)!;
    expect(def.source).toBe("manual");
    expect(def.nameEn).toBeUndefined();
    expect(def.formulaTextEn).toBeUndefined();
    expect(def.formulaText).toBe("toplam maliyet / net birim");
  });

  it("kullanıcının kendi oluşturduğu tanım, paket formülünü aynen kullansa bile çevrilmez", async () => {
    await upsertDefinition({
      orgId: "org-en-logistics",
      name: "Bizim kilometre maliyetimiz",
      formulaText: "toplam taşıma maliyeti / toplam km",
    });
    const def = (await listAs(sessions.get("logistics")!)).find((d) => d.name === "Bizim kilometre maliyetimiz")!;
    expect(def.source).toBe("manual");
    expect(def.nameEn).toBeUndefined();
    expect(def.formulaTextEn).toBeUndefined();
  });
});


describe("KPI definition governance UI capabilities", () => {
  it("returns independent validator and approver capabilities from the signed-in tenant role", async () => {
    const ceo = await readAs(sessions.get("food_bakery")!);
    expect(ceo.capabilities).toEqual({ canValidate: true, canApprove: true, fourEyesKpiApproval: false });

    const dataAdmin = await readAs(dataAdminSession);
    expect(dataAdmin.capabilities).toEqual({ canValidate: true, canApprove: false, fourEyesKpiApproval: false });

    const board = await readAs(boardSession);
    expect(board.capabilities).toEqual({ canValidate: false, canApprove: false, fourEyesKpiApproval: false });
  });
});
