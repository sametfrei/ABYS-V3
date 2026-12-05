import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Perakende, bankacılık (finance) ve sağlık senaryo şablonları: doğru sektör,
 * sızıntı yok, paket KPI alanlarıyla birebir bağlama, eksik/0 payda/tutarsız
 * girdide 422 insufficient_data (sonuç, simülasyon, kayıt yok), açık girdiyle
 * deterministik sonuç, kiracı izolasyonu ve kaydetme. İzole PGlite; ağ yok.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-scn-rfh-${process.pid}-${randomUUID()}`);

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
const { getTemplates, scenarioInputIssues } = await import("../src/lib/scenario-engine");
const { SECTORS } = await import("../src/lib/sectors");
const { getPack } = await import("../src/lib/industry/packs");

const CASES = [
  {
    sectorId: "retail",
    packId: "retail",
    templateId: "inventory-cover",
    inputs: { inventoryValue: 300_000, cogs: 900_000, periodDays: 30, salesChangePct: 0 },
    base: [
      ["Stok devir hızı", 3, "x"],
      ["Günlük satılan malın maliyeti", 30_000, "TL"],
      ["Stok gün kapsamı", 10, "gün"],
    ],
    /** Değişken → paket KPI gerekli alanı (birebir alias olarak bağlanır). */
    fields: { inventoryValue: "inventory_value", cogs: "cogs" },
  },
  {
    sectorId: "finance",
    packId: "banking",
    templateId: "provision-coverage-gap",
    inputs: { nplAmount: 1_000_000, provisions: 600_000, nplChangePct: 20, targetCoveragePct: 75 },
    base: [
      ["Senaryo takipteki krediler", 1_200_000, "TL"],
      ["Mevcut karşılıkla kapsama oranı", 50, "%"],
      ["Hedef için gereken karşılık", 900_000, "TL"],
      ["Ek karşılık ihtiyacı", 300_000, "TL"],
    ],
    fields: { nplAmount: "non_performing_loans", provisions: "loan_provisions" },
  },
  {
    sectorId: "finance",
    packId: "banking",
    templateId: "deposit-outflow-ldr",
    inputs: { totalLoans: 800_000, totalDeposits: 1_000_000, outflowPct: 20 },
    base: [
      ["Mevcut kredi/mevduat oranı", 80, "%"],
      ["Mevduat çıkışı tutarı", 200_000, "TL"],
      ["Çıkış sonrası kredi/mevduat oranı", 100, "%"],
    ],
    fields: { totalLoans: "total_loans", totalDeposits: "total_deposits" },
  },
  {
    sectorId: "health",
    packId: "healthcare",
    templateId: "bed-capacity",
    inputs: { occupiedBedDays: 2_400, availableBedDays: 3_000, demandChangePct: 50 },
    base: [
      ["Mevcut yatak doluluk oranı", 80, "%"],
      ["Senaryo dolu yatak-gün", 3_600, "yatak-gün"],
      ["Senaryo talep/kapasite oranı", 120, "%"],
      ["Karşılanamayan yatak-gün", 600, "yatak-gün"],
    ],
    fields: { occupiedBedDays: "occupied_bed_days", availableBedDays: "available_bed_days" },
  },
] as const;

const SPECIFIC: Record<string, string[]> = {
  retail: ["inventory-cover"],
  finance: ["provision-coverage-gap", "deposit-outflow-ldr"],
  health: ["bed-capacity"],
};

describe("şablon kaydı ve paket uyumu", () => {
  it("her sektör kendi şablonlarını alır; genel kapasite açıkça ayrı kalır", () => {
    for (const [sector, ids] of Object.entries(SPECIFIC)) {
      expect(getTemplates(sector as never).map((tpl) => tpl.id)).toEqual([...ids, "capacity-gap"]);
    }
  });

  it("şablonlar başka sektöre sızmaz", () => {
    for (const [sector, ids] of Object.entries(SPECIFIC)) {
      for (const other of SECTORS.filter((s) => s.id !== sector)) {
        for (const id of ids) expect(getTemplates(other.id).map((tpl) => tpl.id), `${id} → ${other.id}`).not.toContain(id);
      }
    }
  });

  it("bağlanan alanlar sektör paketinin gerçek KPI alanlarıdır; tüm değişkenler veri ister; gömülü katsayı yok", () => {
    for (const c of CASES) {
      const tpl = getTemplates(c.sectorId).find((x) => x.id === c.templateId)!;
      const packFields = new Set(getPack(c.packId)!.kpis.flatMap((kpi) => kpi.requiredFields));
      for (const [variableId, field] of Object.entries(c.fields)) {
        expect(packFields.has(field), `${c.packId}.${field}`).toBe(true);
        expect(tpl.variables.find((v) => v.id === variableId)?.kpiAliases, variableId).toContain(field);
      }
      expect(tpl.variables.every((v) => v.requiresData), tpl.id).toBe(true);
      // Formülde yalnızca tanımsal sabitler (0, 1, 100) geçebilir.
      const numbers = (tpl.formulaText.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => !["0", "1", "100"].includes(n));
      expect(numbers, tpl.id).toEqual([]);
      expect(tpl.limitations.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("girdi denetimi: payda 0 → zero_denominator; dolu > kullanılabilir yatak-gün → inconsistent", () => {
    const retail = getTemplates("retail")[0];
    expect(scenarioInputIssues(retail, { inventoryValue: 0, cogs: 1, periodDays: 30, salesChangePct: 0 })).toEqual([
      { id: "inventoryValue", reason: "zero_denominator" },
    ]);
    const bed = getTemplates("health")[0];
    expect(scenarioInputIssues(bed, { occupiedBedDays: 3_100, availableBedDays: 3_000, demandChangePct: 0 })).toEqual([
      { id: "occupiedBedDays", reason: "inconsistent" },
      { id: "availableBedDays", reason: "inconsistent" },
    ]);
    expect(scenarioInputIssues(bed, { occupiedBedDays: 3_000, availableBedDays: 3_000, demandChangePct: 0 })).toEqual([]);
  });
});

// --- API --------------------------------------------------------------------

const ORG = "org-scn-rfh";
const OTHER = "org-scn-rfh-other";

function post(body: unknown) {
  return new Request("http://localhost/api/scenarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as Parameters<typeof POST>[0];
}

// Birden fazla ölçülmüş KPI yalnızca açık ve aynı gözlem dönemi + kayıt kapsamındaysa birlikte bağlanır.
async function kpi(
  orgId: string,
  label: string,
  value: string,
  scope: { period?: string | null; entity?: string | null; externalId?: string | null; datasetId?: string; createdAt?: string } = {}
) {
  await getDb().query(
    `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, period, entity, external_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      `kv-${randomUUID()}`,
      orgId,
      scope.datasetId ?? `ds-${orgId}`,
      label,
      value,
      scope.createdAt ?? "2026-11-30T12:00:00Z",
      scope.period === undefined ? "2026-11" : scope.period,
      scope.entity ?? null,
      scope.externalId ?? null,
    ]
  );
}

async function as(orgId: string) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${orgId}`, orgId));
}

async function scenarioCount(orgId: string) {
  return (await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM scenarios WHERE org_id = $1", [orgId])).rows[0].n;
}

beforeAll(async () => {
  await migrate();
  for (const org of [ORG, OTHER]) {
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'health')", [org]);
    await getDb().query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'Sentetik CEO', 'ceo', $4)",
      [`u-${org}`, org, `${org}@rfh.test`, hashPassword("sentetik-parola-123")]
    );
    await getDb().query(
      "INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ($1, $2, 'health', 'SENTETİK', '{}', 'test')",
      [`ds-${org}`, org]
    );
  }
  // ORG: yatak-gün ölçümleri (birebir alanlarla). OTHER: farklı değerler — sızmamalı.
  await kpi(ORG, "occupied_bed_days", "2400");
  await kpi(ORG, "Kullanılabilir yatak-gün", "3000");
  await kpi(ORG, "Takipteki krediler", "0");
  await kpi(OTHER, "occupied_bed_days", "9999");
  await kpi(OTHER, "Kullanılabilir yatak-gün", "99999");
  await kpi(OTHER, "Toplam mevduat", "5000000");
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("POST /api/scenarios — perakende / finans / sağlık", () => {
  for (const c of CASES) {
    it(`${c.sectorId}/${c.templateId}: girdi yok veya kısmi → 422; açık girdi → deterministik sonuç`, async () => {
      await as(ORG);
      const before = await scenarioCount(ORG);
      const empty = await POST(post({ sectorId: c.sectorId, templateId: c.templateId, inputs: {}, save: true, simulate: true }));
      expect(empty.status).toBe(422);
      const emptyBody = (await empty.json()) as { code: string; missing: { id: string }[]; runs?: unknown; simulation?: unknown };
      expect(emptyBody.code).toBe("insufficient_data");
      expect(emptyBody.missing.map((m) => m.id).sort()).toEqual(Object.keys(c.inputs).sort());
      expect(emptyBody.runs).toBeUndefined();
      expect(emptyBody.simulation).toBeUndefined();
      expect(await scenarioCount(ORG)).toBe(before);

      const ok = await POST(post({ sectorId: c.sectorId, templateId: c.templateId, inputs: c.inputs, simulate: true, seed: 11 }));
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as {
        runs: { name: string; results: { label: string; value: number; unit: string }[] }[];
        inputOrigins: Record<string, { kind: string }>;
        simulation: { samples: number } | null;
        provenance: { templateId: string; limitations: string[] };
      };
      expect(body.runs[0].name).toBe("Taban");
      expect(body.runs[0].results.map((r) => [r.label, r.value, r.unit])).toEqual(c.base);
      expect(Object.values(body.inputOrigins).every((o) => o.kind === "user_input")).toBe(true);
      expect(body.simulation?.samples).toBeGreaterThan(0);
      expect(body.provenance.templateId).toBe(c.templateId);
      expect(body.provenance.limitations.length).toBeGreaterThanOrEqual(2);

      // Aynı girdi → aynı sonuç (deterministik).
      const again = (await (await POST(post({ sectorId: c.sectorId, templateId: c.templateId, inputs: c.inputs }))).json()) as typeof body;
      expect(again.runs).toEqual(body.runs);
    });
  }

  it("payda 0 → 422 insufficient_data (zero_denominator); sonuç, simülasyon, kayıt yok", async () => {
    await as(ORG);
    const before = await scenarioCount(ORG);
    const res = await POST(
      post({
        sectorId: "retail",
        templateId: "inventory-cover",
        inputs: { inventoryValue: 0, cogs: 900_000, periodDays: 30, salesChangePct: 0 },
        save: true,
        simulate: true,
      })
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string; invalid: { id: string; reason: string }[]; runs?: unknown };
    expect(body.code).toBe("insufficient_data");
    expect(body.invalid).toEqual([expect.objectContaining({ id: "inventoryValue", reason: "zero_denominator" })]);
    expect(body.runs).toBeUndefined();
    expect(await scenarioCount(ORG)).toBe(before);

    const deposits = await POST(post({ sectorId: "finance", templateId: "deposit-outflow-ldr", inputs: { totalLoans: 5, totalDeposits: 0, outflowPct: 10 } }));
    expect(deposits.status).toBe(422);
  });

  it("ham payda 0 min sınırına kırpılarak kurtarılmaz (periodDays min=1): 422, sonuç/simülasyon/kayıt yok", async () => {
    await as(ORG);
    const before = await scenarioCount(ORG);
    const res = await POST(
      post({
        sectorId: "retail",
        templateId: "inventory-cover",
        inputs: { inventoryValue: 300_000, cogs: 900_000, periodDays: 0, salesChangePct: 0 },
        save: true,
        simulate: true,
      })
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      code: string;
      invalid: { id: string; reason: string; origin: string | null }[];
      runs?: unknown;
      simulation?: unknown;
      scenarioId?: unknown;
    };
    expect(body.code).toBe("insufficient_data");
    expect(body.invalid).toEqual([expect.objectContaining({ id: "periodDays", reason: "zero_denominator", origin: "user_input" })]);
    expect(body.runs).toBeUndefined();
    expect(body.simulation).toBeUndefined();
    expect(body.scenarioId).toBeUndefined();
    expect(await scenarioCount(ORG)).toBe(before);

    // Negatif ham payda da kırpılmaz.
    const negative = await POST(
      post({ sectorId: "retail", templateId: "inventory-cover", inputs: { inventoryValue: 300_000, cogs: 900_000, periodDays: -5, salesChangePct: 0 } })
    );
    expect(negative.status).toBe(422);
    expect(((await negative.json()) as { invalid: { id: string }[] }).invalid.map((i) => i.id)).toEqual(["periodDays"]);
  });

  it("tutarsız dönem/kapsam (dolu > kullanılabilir yatak-gün) → 422 inconsistent", async () => {
    await as(ORG);
    const res = await POST(
      post({ sectorId: "health", templateId: "bed-capacity", inputs: { occupiedBedDays: 3_500, availableBedDays: 3_000, demandChangePct: 0 } })
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { invalid: { id: string; reason: string }[] };
    expect(body.invalid.map((i) => [i.id, i.reason])).toEqual([
      ["occupiedBedDays", "inconsistent"],
      ["availableBedDays", "inconsistent"],
    ]);
  });

  it("ölçülen KPI yalnızca birebir alias ile ve yalnızca kendi kiracısından bağlanır", async () => {
    await as(ORG);
    const res = await POST(
      post({ sectorId: "health", templateId: "bed-capacity", inputs: { demandChangePct: 10 }, useMeasuredValues: true })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      runs: { results: { label: string; value: number }[] }[];
      inputOrigins: Record<string, { kind: string; kpiLabel?: string }>;
    };
    expect(body.inputOrigins.occupiedBedDays).toMatchObject({ kind: "measured_kpi", kpiLabel: "occupied_bed_days" });
    expect(body.inputOrigins.availableBedDays).toMatchObject({ kind: "measured_kpi", kpiLabel: "Kullanılabilir yatak-gün" });
    expect(body.runs[0].results[0].value).toBe(80); // 2400 / 3000 (OTHER değerleri değil)

    // OTHER'ın "Toplam mevduat" ölçümü ORG'a sızmaz.
    const leak = await POST(
      post({ sectorId: "finance", templateId: "deposit-outflow-ldr", inputs: { totalLoans: 1, outflowPct: 10 }, useMeasuredValues: true })
    );
    expect(leak.status).toBe(422);
    expect(((await leak.json()) as { missing: { id: string }[] }).missing.map((m) => m.id)).toEqual(["totalDeposits"]);
  });

  it("ölçülen KPI 0 ise payda olarak kullanılmaz: 422 (kaynağı measured_kpi)", async () => {
    await as(ORG);
    const res = await POST(
      post({
        sectorId: "finance",
        templateId: "provision-coverage-gap",
        inputs: { provisions: 100, nplChangePct: 0, targetCoveragePct: 50 },
        useMeasuredValues: true,
      })
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { invalid: { id: string; reason: string; origin: string }[] };
    expect(body.invalid).toEqual([{ id: "nplAmount", label: "Takipteki krediler", reason: "zero_denominator", origin: "measured_kpi" }]);
  });

  it("kaydetme: geçerli senaryo kendi kurum + sektör kapsamında saklanır; diğer kiracı ve sektör görmez", async () => {
    await as(ORG);
    const saved = await POST(
      post({ sectorId: "health", templateId: "bed-capacity", inputs: CASES[3].inputs, save: true, name: "Sentetik yatak" })
    );
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { scenarioId: string | null }).scenarioId).toBeTruthy();

    const own = (await (await GET(new NextRequest("http://localhost/api/scenarios?sectorId=health"))).json()) as {
      templates: { id: string; en: { label: string } | null }[];
      saved: { sector_id: string; template_id: string; name: string }[];
    };
    expect(own.templates.map((tpl) => tpl.id)).toEqual(["bed-capacity", "capacity-gap"]);
    expect(own.templates.every((tpl) => tpl.en !== null)).toBe(true);
    expect(own.saved).toEqual([expect.objectContaining({ sector_id: "health", template_id: "bed-capacity", name: "Sentetik yatak" })]);

    // Sektör kapsamı korunur (önceki karar): başka sektör listesinde görünmez.
    const otherSector = (await (await GET(new NextRequest("http://localhost/api/scenarios?sectorId=retail"))).json()) as { saved: unknown[] };
    expect(otherSector.saved).toEqual([]);

    await as(OTHER);
    const foreign = (await (await GET(new NextRequest("http://localhost/api/scenarios?sectorId=health"))).json()) as { saved: unknown[] };
    expect(foreign.saved).toEqual([]);
  });
});

describe("ölçülmüş KPI gözlem kimliği (Migration 40): dönem, kapsam ve seri belirsizliği", () => {
  const P = `${ORG}-period`; // dolu ve kullanılabilir yatak-gün farklı dönemde
  const N = `${ORG}-noperiod`; // dönemsiz iki ölçüm
  const S = `${ORG}-entity`; // aynı dönem, farklı birim (entity)
  const X = `${ORG}-extid`; // aynı dönem ve birim, null ile dolu external_id
  const A = `${ORG}-ambiguous`; // aynı alias iki farklı veri kaynağında
  const OK = `${ORG}-aligned`; // aynı dönem + aynı kayıt kapsamı, iki farklı veri kaynağı
  const L = `${ORG}-latest`; // seri başına en güncel satır

  beforeAll(async () => {
    for (const org of [P, N, S, X, A, OK, L]) {
      await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'health')", [org]);
      await getDb().query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'Sentetik CEO', 'ceo', $4)",
        [`u-${org}`, org, `${org}@rfh.test`, hashPassword("sentetik-parola-123")]
      );
      for (const ds of [`ds-${org}`, `ds2-${org}`]) {
        await getDb().query(
          "INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ($1, $2, 'health', $3, '{}', 'test')",
          [ds, org, ds.startsWith("ds2-") ? "SENTETİK-2" : "SENTETİK-1"]
        );
      }
    }
    await kpi(P, "occupied_bed_days", "2400", { period: "2026-01" });
    await kpi(P, "Kullanılabilir yatak-gün", "3000", { period: "2026-02" });

    await kpi(N, "occupied_bed_days", "2400", { period: null });
    await kpi(N, "Kullanılabilir yatak-gün", "3000", { period: "   " });

    await kpi(S, "occupied_bed_days", "2400", { period: "2026-03", entity: "unit-a" });
    await kpi(S, "Kullanılabilir yatak-gün", "3000", { period: "2026-03", entity: "unit-b" });

    await kpi(X, "occupied_bed_days", "2400", { period: "2026-03", entity: "unit-a", externalId: "rec-1" });
    await kpi(X, "Kullanılabilir yatak-gün", "3000", { period: "2026-03", entity: "unit-a" });

    await kpi(A, "occupied_bed_days", "2400", { period: "2026-03" });
    await kpi(A, "occupied_bed_days", "2500", { period: "2026-03", datasetId: `ds2-${A}` });
    await kpi(A, "Kullanılabilir yatak-gün", "3000", { period: "2026-03" });

    await kpi(OK, "occupied_bed_days", "2400", { period: "2026-03", entity: "unit-a", externalId: "rec-1" });
    await kpi(OK, "Kullanılabilir yatak-gün", "3000", {
      period: "2026-03",
      entity: "unit-a",
      externalId: "rec-1",
      datasetId: `ds2-${OK}`,
    });

    // L: aynı seride iki dönem (en güncel 2026-02, iki gözlem) + eski dönem üç gözlem; ikinci seri ayrı.
    for (const [value, period, createdAt] of [
      ["10", "2026-01", "2026-01-10T00:00:00Z"],
      ["11", "2026-01", "2026-01-20T00:00:00Z"],
      ["12", "2026-01", "2026-01-30T00:00:00Z"],
      ["20", "2026-02", "2026-02-10T00:00:00Z"],
      ["21", "2026-02", "2026-02-20T00:00:00Z"],
    ] as const) {
      await kpi(L, "occupied_bed_days", value, { period, createdAt });
    }
    await kpi(L, "occupied_bed_days", "99", { period: "2026-03", createdAt: "2026-03-01T00:00:00Z", datasetId: `ds2-${L}` });
    await kpi(L, "occupied_bed_days", "abc", { period: "2026-04", createdAt: "2026-04-01T00:00:00Z" }); // sayısal değil
  });

  async function measured(orgId: string) {
    await as(orgId);
    return POST(
      post({
        sectorId: "health",
        templateId: "bed-capacity",
        inputs: { demandChangePct: 10 },
        useMeasuredValues: true,
        save: true,
        simulate: true,
      })
    );
  }

  for (const [name, org, diag, reason] of [
    ["farklı dönem", P, "periodMismatch", "different_periods"],
    ["dönemsiz/boş dönem (çoklu bağlama)", N, "periodMismatch", "missing_period"],
    ["farklı entity", S, "scopeMismatch", "different_entity"],
    ["null ile dolu external_id", X, "scopeMismatch", "different_external_id"],
  ] as const) {
    it(`${name} → hiçbir ölçüm bağlanmaz; 422 insufficient_data, sonuç/simülasyon/kayıt yok`, async () => {
      const before = await scenarioCount(org);
      const res = await measured(org);
      expect(res.status).toBe(422);
      const body = (await res.json()) as Record<string, unknown> & { code: string; missing: { id: string }[] };
      expect(body.code).toBe("insufficient_data");
      expect(body.missing.map((m) => m.id)).toEqual(["occupiedBedDays", "availableBedDays"]);
      expect(body[diag]).toMatchObject({ reason, variableIds: ["occupiedBedDays", "availableBedDays"] });
      expect(body.runs).toBeUndefined();
      expect(body.simulation).toBeUndefined();
      expect(body.scenarioId).toBeUndefined();
      expect(await scenarioCount(org)).toBe(before);

      await as(org);
      const list = (await (await GET(new NextRequest("http://localhost/api/scenarios?sectorId=health"))).json()) as {
        templates: { id: string; bindings: Record<string, unknown>; bindingPeriodMismatch: unknown; bindingScopeMismatch: unknown }[];
      };
      const tpl = list.templates.find((t) => t.id === "bed-capacity")!;
      expect(tpl.bindings).toEqual({ occupiedBedDays: null, availableBedDays: null, demandChangePct: null });
      expect(diag === "periodMismatch" ? tpl.bindingPeriodMismatch : tpl.bindingScopeMismatch).toMatchObject({ reason });
    });
  }

  it("aynı alias iki veri kaynağında → belirsiz; o değişken bağlanmaz, son satır seçilmez", async () => {
    const res = await measured(A);
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      missing: { id: string }[];
      ambiguous: { variableId: string; candidates: { datasetId: string }[] }[];
    };
    expect(body.missing.map((m) => m.id)).toEqual(["occupiedBedDays"]);
    expect(body.ambiguous).toHaveLength(1);
    expect(body.ambiguous[0].variableId).toBe("occupiedBedDays");
    expect(body.ambiguous[0].candidates.map((c) => c.datasetId).sort()).toEqual([`ds-${A}`, `ds2-${A}`]);
  });

  it("dönem uyuşmazlığı açık kullanıcı girdisiyle tamamlanabilir; varsayılana sessiz düşme yok", async () => {
    await as(P);
    const partial = await POST(
      post({ sectorId: "health", templateId: "bed-capacity", inputs: { occupiedBedDays: 2400, demandChangePct: 0 }, useMeasuredValues: true })
    );
    expect(partial.status).toBe(422);
    expect(((await partial.json()) as { missing: { id: string }[] }).missing.map((m) => m.id)).toEqual(["availableBedDays"]);
    const explicit = await POST(
      post({
        sectorId: "health",
        templateId: "bed-capacity",
        inputs: { occupiedBedDays: 2400, availableBedDays: 3000, demandChangePct: 0 },
        useMeasuredValues: true,
      })
    );
    expect(explicit.status).toBe(200);
    const body = (await explicit.json()) as { inputOrigins: Record<string, { kind: string }> };
    expect(body.inputOrigins.occupiedBedDays.kind).toBe("user_input");
    expect(body.inputOrigins.availableBedDays.kind).toBe("user_input");
  });

  it("aynı dönem + aynı kayıt kapsamı (farklı veri kaynağı) → bağlanır; inputOrigins kökeni taşır", async () => {
    const before = await scenarioCount(OK);
    const res = await measured(OK);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      runs: { results: { value: number }[] }[];
      inputOrigins: Record<string, Record<string, unknown>>;
      scenarioId: string;
    };
    expect(body.inputOrigins.occupiedBedDays).toMatchObject({
      kind: "measured_kpi",
      kpiLabel: "occupied_bed_days",
      period: "2026-03",
      datasetId: `ds-${OK}`,
      entity: "unit-a",
      externalId: "rec-1",
      sourceLabels: ["SENTETİK-1"],
    });
    expect(body.inputOrigins.availableBedDays).toMatchObject({
      kind: "measured_kpi",
      period: "2026-03",
      datasetId: `ds2-${OK}`,
      entity: "unit-a",
      externalId: "rec-1",
      sourceLabels: ["SENTETİK-2"],
    });
    expect(body.runs[0].results[0].value).toBe(80);
    expect(body.scenarioId).toBeTruthy();
    expect(await scenarioCount(OK)).toBe(before + 1);
  });

  it("listLatestNumericKpis: seri başına en güncel satır; değer/zaman/dönem aynı satırdan, sayım yalnızca o dönem", async () => {
    const { listLatestNumericKpis } = await import("../src/lib/db/repos/kpi-values");
    const rows = await listLatestNumericKpis(L);
    expect(rows).toEqual([
      {
        label: "occupied_bed_days",
        value: 21,
        observedAt: "2026-02-20T00:00:00.000Z",
        numericPoints: 2, // 2026-02 gözlemleri; 2026-01 (3 adet) ve sayısal olmayan satır karışmaz
        sourceLabels: ["SENTETİK-1"],
        period: "2026-02",
        datasetId: `ds-${L}`,
        entity: null,
        externalId: null,
      },
      {
        label: "occupied_bed_days",
        value: 99,
        observedAt: "2026-03-01T00:00:00.000Z",
        numericPoints: 1,
        sourceLabels: ["SENTETİK-2"],
        period: "2026-03",
        datasetId: `ds2-${L}`,
        entity: null,
        externalId: null,
      },
    ]);
    // Başka kurumun satırı dönmez.
    expect((await listLatestNumericKpis(OTHER)).every((r) => r.datasetId === `ds-${OTHER}`)).toBe(true);
    expect((await listLatestNumericKpis(L)).some((r) => r.value === 2400)).toBe(false);
  });
});
