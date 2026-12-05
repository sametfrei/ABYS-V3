import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Gıda / unlu mamul senaryoları: kurum verisi olmadan sonuç üretilmez
 * (insufficient_data), ölçülen KPI ve kullanıcı girdisi kaynağıyla izlenir,
 * hesaplayıcı ile senaryo aynı formülü kullanır. Ayrıca her sektör için
 * katalog → paket → hesaplayıcı → senaryo → bilgi paketi zinciri matrisi.
 * İzole PGlite; ağ/model çağrısı yok.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-scenario-food-${process.pid}-${randomUUID()}`);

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
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { GET, POST } = await import("../src/app/api/scenarios/route");
const { getTemplates, runComparison } = await import("../src/lib/scenario-engine");
const { runMonteCarlo } = await import("../src/lib/scenario-simulation");
const { SECTOR_CALCULATORS } = await import("../src/lib/calculators");
const { SECTORS, getSector } = await import("../src/lib/sectors");
const { INDUSTRY_PACKS } = await import("../src/lib/industry/packs");
const { sectorIdForPack } = await import("../src/lib/industry/legacy-sector");
const { buildKnowledgeBlock } = await import("../src/lib/domain-knowledge");
const { t } = await import("../src/lib/i18n");
const { unsoldMetrics } = await import("../src/lib/industry/food-formulas");

const ORG = "org-scenario-food";
const OTHER = "org-scenario-food-other";

function post(body: unknown) {
  return new Request("http://localhost/api/scenarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as Parameters<typeof POST>[0];
}

// Birden fazla ölçülmüş KPI yalnızca açık ve aynı gözlem dönemindeyse birlikte bağlanır.
async function kpi(orgId: string, label: string, value: string, createdAt = "2026-11-30T12:00:00Z", period = "2026-11") {
  await getDb().query(
    "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, period) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [`kv-${randomUUID()}`, orgId, `ds-${orgId}`, label, value, createdAt, period]
  );
}

beforeAll(async () => {
  await migrate();
  for (const org of [ORG, OTHER]) {
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'food')", [org]);
    await getDb().query(
      "INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ($1, $2, 'food', 'POS (SENTETİK)', '{}', 'test')",
      [`ds-${org}`, org]
    );
    await getDb().query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'Sentetik CEO', 'ceo', $4)",
      [`u-${org}`, org, `${org}@food.test`, hashPassword("sentetik-parola-123")]
    );
  }
  await kpi(ORG, "Üretilen ürün", "1200");
  await kpi(ORG, "Satılan ürün", "1080");
  await kpi(ORG, "Birim üretim maliyeti (gıda)", "6.5"); // ingest değerleri normalize saklar
  await kpi(OTHER, "Birim üretim maliyeti (gıda)", "999");
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${ORG}`, ORG));
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("fırın senaryo şablonları (motor)", () => {
  it("food sektörü fırına özgü üç şablon + genel kapasite sunar; fırın şablonları başka sektöre sızmaz", () => {
    expect(getTemplates("food").map((tpl) => tpl.id)).toEqual(["unsold-waste", "oven-capacity", "raw-material-cost", "capacity-gap"]);
    for (const sector of SECTORS) {
      if (sector.id === "food") continue;
      const ids = getTemplates(sector.id).map((tpl) => tpl.id);
      for (const id of ["unsold-waste", "oven-capacity", "raw-material-cost"]) expect(ids, sector.id).not.toContain(id);
    }
  });

  it("fırın şablonlarında her değişken veri ister; formül metninde gömülü katsayı yok", () => {
    for (const tpl of getTemplates("food").filter((x) => x.id !== "capacity-gap")) {
      expect(tpl.variables.every((v) => v.requiresData), tpl.id).toBe(true);
      // Formülde yalnızca 0 ve 100 (yüzde dönüşümü) geçebilir.
      const numbers = (tpl.formulaText.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => n !== "0" && n !== "100");
      expect(numbers, tpl.id).toEqual([]);
    }
  });

  it("hesaplayıcı ve senaryo aynı girdiyi aynı biçimde yorumlar (fire)", () => {
    const tpl = getTemplates("food")[0];
    const scenario = tpl.compute({ producedUnits: 1200, soldUnits: 1080, unitCost: 6.5 });
    const calc = SECTOR_CALCULATORS.food[0].compute({ uretilen: 1200, satilan: 1080, birimMaliyet: 6.5 });
    const m = unsoldMetrics(1200, 1080, 6.5);
    expect(scenario.map((r) => r.value)).toEqual([120, 10, 780]);
    expect(calc.map((r) => r.value)).toEqual(["120 adet", "%10.0", "₺780"]);
    expect(m).toEqual({ unsoldUnits: 120, unsoldRatePct: 10, unsoldCost: 780 });
    // Önceki gün stoku satılırsa negatif fire yok; üretim 0 ise oran tanımsız.
    expect(unsoldMetrics(100, 130, 5)).toEqual({ unsoldUnits: 0, unsoldRatePct: 0, unsoldCost: 0 });
    expect(unsoldMetrics(0, 0, 5).unsoldRatePct).toBeNull();
    expect(SECTOR_CALCULATORS.food[0].compute({ uretilen: 0, satilan: 0, birimMaliyet: 5 })[1].value).toBe("—");
  });

  it("fırın kapasitesi ve hammadde şablonları doğru ve deterministik hesaplar", () => {
    const [, oven, raw] = getTemplates("food");
    expect(oven.compute({ plannedUnits: 2600, unitsPerBatch: 120, batchesPerDay: 20 }).map((r) => r.value)).toEqual([2400, 108.3, 200]);
    expect(raw.compute({ dailyKg: 500, pricePerKg: 18, priceChangePct: 10, days: 30 }).map((r) => r.value)).toEqual([9000, 900, 27000]);
    const inputs = { dailyKg: 500, pricePerKg: 18, priceChangePct: 10, days: 30 };
    expect(runComparison(raw, inputs)).toEqual(runComparison(raw, inputs));
    expect(runMonteCarlo(raw, inputs, { seed: 7, samples: 500 })).toEqual(runMonteCarlo(raw, inputs, { seed: 7, samples: 500 }));
  });
});

describe("fırın senaryoları (rota): veri yoksa sonuç yok, kaynak izlenebilir", () => {
  it("girdi ve ölçüm yokken 422 insufficient_data döner, eksik değişkenleri listeler ve kayıt yazmaz", async () => {
    const res = await POST(post({ sectorId: "food", templateId: "oven-capacity", save: true }));
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string; missing: { id: string }[] };
    expect(body.code).toBe("insufficient_data");
    expect(body.missing.map((m) => m.id)).toEqual(["plannedUnits", "unitsPerBatch", "batchesPerDay"]);
    const saved = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM scenarios WHERE org_id = $1", [ORG]);
    expect(saved.rows[0].n).toBe(0);
  });

  it("null girdi eksik sayılır (0'a dönüştürülmez)", async () => {
    const res = await POST(
      post({ sectorId: "food", templateId: "oven-capacity", inputs: { plannedUnits: null, unitsPerBatch: 120, batchesPerDay: 20 } })
    );
    expect(res.status).toBe(422);
    expect(((await res.json()) as { missing: { id: string }[] }).missing.map((m) => m.id)).toEqual(["plannedUnits"]);
  });

  it("ölçülen KPI'lar birebir eşleşir; kurum dışı değer kullanılmaz; kaynak ve sonuç tutarlı", async () => {
    const getRes = await GET(new NextRequest("http://localhost/api/scenarios?sectorId=food"));
    const templates = ((await getRes.json()) as { templates: { id: string; variables: { id: string; requiresData?: boolean }[]; bindings: Record<string, { value: number } | null> }[] }).templates;
    const unsold = templates.find((tpl) => tpl.id === "unsold-waste")!;
    expect(unsold.variables.every((v) => v.requiresData)).toBe(true);
    expect(unsold.bindings.unitCost?.value).toBe(6.5);

    const res = await POST(post({ sectorId: "food", templateId: "unsold-waste", useMeasuredValues: true }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      runs: { name: string; results: { value: number }[] }[];
      inputOrigins: Record<string, { kind: string; kpiLabel?: string }>;
    };
    expect(body.inputOrigins.producedUnits).toMatchObject({ kind: "measured_kpi", kpiLabel: "Üretilen ürün" });
    expect(body.inputOrigins.unitCost).toMatchObject({ kind: "measured_kpi", kpiLabel: "Birim üretim maliyeti (gıda)" });
    expect(body.runs[0].results.map((r) => r.value)).toEqual([120, 10, 780]);
  });

  it("ölçüm yoksa kullanıcı değeri kabul edilir ve user_input olarak işaretlenir", async () => {
    const res = await POST(
      post({ sectorId: "food", templateId: "raw-material-cost", inputs: { dailyKg: 500, pricePerKg: 18, priceChangePct: 10, days: 30 } })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { runs: { results: { value: number }[] }[]; inputOrigins: Record<string, { kind: string }> };
    expect(Object.values(body.inputOrigins).every((o) => o.kind === "user_input")).toBe(true);
    expect(body.runs[0].results.at(-1)?.value).toBe(27000);
  });

  it("genel kapasite şablonu saatlik maliyeti varsayılandan uydurmaz", async () => {
    const missing = await POST(post({ sectorId: "health", templateId: "capacity-gap" }));
    expect(missing.status).toBe(422);
    expect(((await missing.json()) as { missing: { id: string }[] }).missing.map((m) => m.id)).toEqual(["hourlyCost"]);
    const ok = await POST(post({ sectorId: "health", templateId: "capacity-gap", inputs: { hourlyCost: 250 } }));
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { inputOrigins: Record<string, { kind: string }>; runs: { results: { value: number }[] }[] };
    expect(body.inputOrigins.hourlyCost.kind).toBe("user_input");
    expect(body.inputOrigins.missingStaff.kind).toBe("template_default");
    expect(body.runs[0].results.at(-1)?.value).toBe(2 * 8 * 250);
  });
});

describe("sektör matrisi: her sektör tutarlı bir zincire sahip", () => {
  const packOf = (sectorId: string) => INDUSTRY_PACKS.find((pack) => sectorIdForPack(pack.id) === sectorId)?.id ?? null;
  const EXPECTED_PACK: Record<string, string | null> = {
    aviation: "aviation",
    customerops: "customer_operations",
    agri: "agriculture",
    manufacturing: "manufacturing",
    food: "food_bakery",
    retail: "retail",
    logistics: "logistics",
    finance: "banking",
    health: "healthcare",
    energy: "energy",
    other: null,
  };

  /** Sektöre özgü şablonlar; genel `capacity-gap` her sektörün sonunda ayrıca bulunur. */
  const SPECIFIC_TEMPLATES: Record<string, string[]> = {
    aviation: ["turnaround-delay"],
    customerops: ["ticket-backlog"],
    agri: ["irrigation-cost", "post-harvest-loss"],
    manufacturing: ["line-downtime"],
    food: ["unsold-waste", "oven-capacity", "raw-material-cost"],
    retail: ["inventory-cover"],
    logistics: ["eta-cascade"],
    finance: ["provision-coverage-gap", "deposit-outflow-ldr"],
    health: ["bed-capacity"],
    energy: ["generation-output", "network-loss"],
    other: [],
  };

  it("her sektörün sektöre özgü şablonu var (yalnızca `other` genel); her şablon tek sektöre ait", () => {
    expect(Object.keys(SPECIFIC_TEMPLATES).sort()).toEqual(SECTORS.map((s) => s.id).sort());
    const owners = new Map<string, string>();
    for (const sector of SECTORS) {
      expect(getTemplates(sector.id).map((tpl) => tpl.id), sector.id).toEqual([...SPECIFIC_TEMPLATES[sector.id], "capacity-gap"]);
      for (const id of SPECIFIC_TEMPLATES[sector.id]) {
        expect(owners.get(id), `${id} iki sektörde`).toBeUndefined();
        owners.set(id, sector.id);
      }
    }
  });

  it("sektör listesi ile beklenen paket eşlemesi birebir; yalnızca genel `other` paketsiz", () => {
    expect(SECTORS.map((s) => s.id).sort()).toEqual(Object.keys(EXPECTED_PACK).sort());
    for (const sector of SECTORS) expect(packOf(sector.id), sector.id).toBe(EXPECTED_PACK[sector.id]);
  });

  for (const id of ["aviation", "customerops", "agri", "manufacturing", "food", "retail", "logistics", "finance", "health", "energy", "other"]) {
    it(`${id}: risk kategorileri, TR/EN ad, hesaplayıcı, senaryo ve bilgi paketi mevcut ve çalışır`, () => {
      const sector = getSector(id)!;
      expect(sector.riskCategories.length).toBeGreaterThanOrEqual(4);
      expect(t("en", `settings.sector.${sector.id}`)).not.toContain("settings.sector");
      const calcs = SECTOR_CALCULATORS[sector.id];
      expect(calcs.length).toBeGreaterThan(0);
      for (const calc of calcs) {
        // Azalan örnek değerler: parça ≤ bütün (huni gibi) tutarlı girdidir.
        const sample = Object.fromEntries(calc.fields.map((f, i) => [f.key, f.defaultValue ?? 10 * (calc.fields.length - i)]));
        expect(calc.compute(sample).length, `${id}/${calc.id}`).toBeGreaterThan(0);
      }
      const templates = getTemplates(sector.id);
      expect(templates.length).toBeGreaterThan(0);
      for (const tpl of templates) {
        const inputs = Object.fromEntries(tpl.variables.map((v) => [v.id, Math.max(v.min, Math.min(v.max, v.value || v.min + v.step))]));
        const result = tpl.compute(inputs);
        expect(result.every((r) => Number.isFinite(r.value)), `${id}/${tpl.id}`).toBe(true);
      }
      expect(buildKnowledgeBlock(sector.id).length).toBeGreaterThan(0);
    });
  }
});
