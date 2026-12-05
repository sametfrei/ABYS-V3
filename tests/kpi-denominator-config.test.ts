import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Kesit paydalı KPI yapılandırması — uçtan uca (PGlite): onaylı sektör
 * profili → kurum yapılandırması (API, denetim kaydı) → konnektör kayıtları →
 * dönemsel toplulaştırma → kpi_values. Yapılandırma yokken, çelişen kesitte,
 * bayat tanımda ve geri çekmede sayı üretilmez. Sentetik veri; ağ yok.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-kpi-denominator-${process.pid}-${randomUUID()}`);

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
const discoveryRoute = await import("../src/app/api/discovery/route");
const configRoute = await import("../src/app/api/kpi-aggregates/denominator-config/route");
const { promoteConnectorRecords } = await import("../src/lib/db/repos/connector-promotion");
const { getPack } = await import("../src/lib/industry/packs");
const kpiValuesRoute = await import("../src/app/api/kpi-values/route");
const kpiAggregatesRoute = await import("../src/app/api/kpi-aggregates/route");
const { recordKpiValues, listLatestNumericKpis, listKpiObservationSummaries, listKpiObservations } = await import("../src/lib/db/repos/kpi-values");
const { listKpiLabels } = await import("../src/lib/db/repos/forecast");

const ORG = "org-den-cx";
const OTHER = "org-den-cx-other";
const RETAIL = "org-den-retail";
const BANK = "org-den-bank";
const TURN = "retail:inventory_turnover";
const TURN_LABEL = getPack("retail")!.kpis.find((k) => k.id === "inventory_turnover")!.name;
const BACKLOG = "customer_operations:cx_backlog_ratio";
const BACKLOG_LABEL = getPack("customer_operations")!.kpis.find((k) => k.id === "cx_backlog_ratio")!.name;

type Status = {
  contractKey: string;
  issue: string | null;
  definitionId: string | null;
  definitionHash: string | null;
  stockField: string;
  flowFields: string[];
  granularity: string;
  approvedBy: string | null;
  config: { snapshotMaxAgeDays: number | null; rationale: string; granularity: string } | null;
};

async function seedOrg(orgId: string, packId = "customer_operations") {
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [orgId]);
  for (const role of ["ceo", "analyst"]) {
    await getDb().query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      [`u-${orgId}-${role}`, orgId, `${orgId}-${role}@den.test`, `Sentetik ${role}`, role, hashPassword("sentetik-parola-123")]
    );
  }
  // Keşif kanıtı: paketin tüm KPI alanlarını taşıyan sentetik kayıtlar.
  const fields: Record<string, number> = {};
  for (const kpi of getPack(packId)!.kpis) for (const field of kpi.requiredFields) fields[field] = 10 + Object.keys(fields).length;
  await getDb().query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', 'Keşif', '{}'::jsonb, 'test')`,
    [`cfg-disc-${orgId}`, orgId]
  );
  for (let i = 0; i < 3; i++) {
    await getDb().query(
      `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data)
       VALUES ($1, $2, $3, 'measurement', $4, $5::jsonb)`,
      [`rec-disc-${orgId}-${i}`, orgId, `cfg-disc-${orgId}`, `x-${i}`, JSON.stringify({ fields })]
    );
  }
}

async function as(orgId: string, role = "ceo") {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${orgId}-${role}`, orgId));
}

async function statuses(orgId: string): Promise<Status[]> {
  await as(orgId);
  const res = await configRoute.GET(new NextRequest("http://localhost/api/kpi-aggregates/denominator-config"));
  expect(res.status).toBe(200);
  return ((await res.json()) as { items: Status[] }).items;
}

async function post(orgId: string, body: unknown, role = "ceo") {
  await as(orgId, role);
  return configRoute.POST(
    new NextRequest("http://localhost/api/kpi-aggregates/denominator-config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

function backlogConfig(status: Status, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    contractKey: BACKLOG,
    definitionId: status.definitionId,
    definitionHash: status.definitionHash,
    denominatorMode: "period_end_snapshot",
    averaging: "none",
    weightField: null,
    snapshotMaxAgeDays: 3,
    scopeField: "queue_id",
    stockUnit: "adet",
    granularity: status.granularity,
    rationale: "Sentetik: kuyruk başına ay sonu açık talep kesiti",
    ...overrides,
  };
}

type Row = { id: string; at: string; queue: string; open: number; received: number };
const BASE: Row[] = [
  { id: "q1-05", at: "2026-10-05T10:00:00Z", queue: "q1", open: 10, received: 50 },
  { id: "q1-30", at: "2026-10-30T10:00:00Z", queue: "q1", open: 8, received: 40 },
  { id: "q2-30", at: "2026-10-30T10:00:00Z", queue: "q2", open: 4, received: 30 },
];

const DUP: Row = { id: "q2-30-dup", at: "2026-10-30T10:00:00Z", queue: "q2", open: 4, received: 30 };

async function promote(orgId: string, rows: Row[], runId: string, configId = `cfg-cx-${orgId}`) {
  return promoteConnectorRecords({
    orgId,
    configId,
    configName: "Destek masası",
    config: {
      kind: "rest",
      baseUrl: "https://helpdesk.example.test",
      path: "/queues/daily",
      authType: "none",
      entity: "measurement",
      idField: "id",
      fieldMap: {},
      pagination: { type: "none" },
    },
    records: rows.map((row) => ({
      entity: "measurement" as const,
      externalId: row.id,
      sourceUpdatedAt: row.at,
      fields: { queue_id: row.queue, tickets_open_end: row.open, tickets_received: row.received },
    })),
    runId,
  });
}

async function backlogObservations(orgId: string) {
  return (
    await getDb().query<{ period_key: string; status: string; value: string | null; reasons: string[]; records_used: number; detail: Record<string, unknown> }>(
      `SELECT period_key, status, value, reasons, records_used, detail FROM kpi_aggregate_observations
        WHERE org_id = $1 AND contract_key = $2 ORDER BY period_key`,
      [orgId, BACKLOG]
    )
  ).rows;
}

async function backlogValues(orgId: string) {
  return (
    await getDb().query<{ value: string }>(
      "SELECT value FROM kpi_values WHERE org_id = $1 AND label = $2 AND external_id LIKE 'aggregate:%'",
      [orgId, BACKLOG_LABEL]
    )
  ).rows;
}

async function readPoints(orgId: string, label = BACKLOG_LABEL): Promise<number[]> {
  await as(orgId);
  const res = await kpiValuesRoute.GET(new NextRequest(`http://localhost/api/kpi-values?label=${encodeURIComponent(label)}`));
  expect(res.status).toBe(200);
  return ((await res.json()) as { points: { value: number }[] }).points.map((p) => p.value);
}

async function readAggregates(orgId: string): Promise<unknown[]> {
  await as(orgId);
  const res = await kpiAggregatesRoute.GET(new NextRequest(`http://localhost/api/kpi-aggregates?label=${encodeURIComponent(BACKLOG_LABEL)}`));
  expect(res.status).toBe(200);
  return ((await res.json()) as { observations: unknown[] }).observations;
}

beforeAll(async () => {
  await migrate();
  for (const [org, packId] of [[ORG, "customer_operations"], [OTHER, "customer_operations"], [RETAIL, "retail"], [BANK, "banking"]]) {
    await seedOrg(org, packId);
    await as(org);
    const res = await discoveryRoute.POST(
      new NextRequest("http://localhost/api/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ packId, subsectorId: null, acknowledgeConfidence: true }),
      })
    );
    expect(res.status).toBe(201);
  }
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("kesit payda yapılandırması — uçtan uca", () => {
  it("yapılandırma yokken birikim oranı hesaplanmaz; durum 'missing'", async () => {
    await promote(ORG, BASE, "run-1");
    expect(await backlogObservations(ORG)).toEqual([]);
    expect(await backlogValues(ORG)).toEqual([]);
    const items = await statuses(ORG);
    expect(items.map((i) => i.contractKey)).toEqual([BACKLOG]);
    expect(items[0]).toMatchObject({ issue: "missing", stockField: "tickets_open_end", flowFields: ["tickets_received"] });
    expect(items[0].definitionHash).toBeTruthy();
    expect(items[0].granularity).toBe("month");
  });

  it("onay yetkisi olmayan rol yapılandıramaz; geçersiz/başka paket yapılandırması saklanmaz", async () => {
    const [status] = await statuses(ORG);
    expect((await post(ORG, { action: "approve", config: backlogConfig(status) }, "analyst")).status).toBe(403);

    const wrongUnit = await post(ORG, { action: "approve", config: backlogConfig(status, { stockUnit: "kişi" }) });
    expect(wrongUnit.status).toBe(422);
    expect(((await wrongUnit.json()) as { code: string }).code).toBe("unit_mismatch");

    const milk = await post(ORG, { action: "approve", config: backlogConfig(status, { contractKey: "agriculture:agri_milk_yield_per_animal" }) });
    expect(milk.status).toBe(422);
    expect(((await milk.json()) as { code: string }).code).toBe("profile_mismatch");

    const malformed = await post(ORG, { action: "approve", config: { ...backlogConfig(status), denominatorMode: "sum" } });
    expect(((await malformed.json()) as { code: string }).code).toBe("invalid_schema");

    // Tolerans: eksik/0/negatif şema dışı; kesitte null → zorunlu; ortalamada dolu → yasak.
    const { snapshotMaxAgeDays: _omit, ...noAge } = backlogConfig(status);
    void _omit;
    for (const config of [noAge, backlogConfig(status, { snapshotMaxAgeDays: 0 }), backlogConfig(status, { snapshotMaxAgeDays: -1 })]) {
      expect(((await (await post(ORG, { action: "approve", config })).json()) as { code: string }).code).toBe("invalid_schema");
    }
    const nullAge = await post(ORG, { action: "approve", config: backlogConfig(status, { snapshotMaxAgeDays: null }) });
    expect(((await nullAge.json()) as { code: string }).code).toBe("snapshot_max_age_required");
    const avgAge = await post(ORG, { action: "approve", config: backlogConfig(status, { denominatorMode: "period_average", averaging: "arithmetic" }) });
    expect(((await avgAge.json()) as { code: string }).code).toBe("snapshot_max_age_forbidden");

    const events = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'kpi_denominator_config'", [ORG]);
    expect(events.rows[0].n).toBe(0);
    expect((await statuses(ORG))[0].issue).toBe("missing");
  });

  it("geçerli yapılandırma denetim kaydıyla onaylanır; dönemsel sonuç üretilir; kopya kesit tek sayılır", async () => {
    const [status] = await statuses(ORG);
    const res = await post(ORG, { action: "approve", config: backlogConfig(status) });
    expect(res.status).toBe(201);
    const audit = await getDb().query<{ actor: string; summary: string; entry_hash: string | null }>(
      "SELECT actor, summary, entry_hash FROM audit_events WHERE org_id = $1 AND type = 'kpi_denominator_config'",
      [ORG]
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].entry_hash).toBeTruthy();
    expect(audit.rows[0].summary).toContain(status.definitionHash!.slice(0, 8));
    expect((await statuses(ORG))[0]).toMatchObject({
      issue: null,
      approvedBy: "Sentetik ceo",
      config: { snapshotMaxAgeDays: 3, granularity: "month", rationale: "Sentetik: kuyruk başına ay sonu açık talep kesiti" },
    });
    const detail = await getDb().query<{ detail: string }>("SELECT detail FROM audit_events WHERE org_id = $1 AND type = 'kpi_denominator_config'", [ORG]);
    expect(JSON.parse(detail.rows[0].detail).config).toMatchObject({ snapshotMaxAgeDays: 3, definitionHash: status.definitionHash });

    // Aynı kuyruk + aynı zaman + aynı değerlerle farklı kimlikli kopya.
    await promote(ORG, [...BASE, DUP], "run-2");
    const [observation] = await backlogObservations(ORG);
    expect(observation).toMatchObject({ period_key: "2026-10", status: "complete", records_used: 3 });
    expect(Number(observation.value)).toBeCloseTo(10, 9); // (8 + 4) / (50 + 40 + 30)
    expect(observation.detail.stock).toMatchObject({ mode: "period_end_snapshot", snapshotMaxAgeDays: 3, scopes: 2, staleScopes: [] });
    expect((observation.detail.contract as { definitionParams: Record<string, string> }).definitionParams.snapshotMaxAgeDays).toBe("3");
    expect((await backlogValues(ORG)).map((r) => Number(r.value))).toEqual([10]);
  });

  it("başka kurum yapılandırmayı görmez/kullanamaz; kendi tanımına bağlı değilse reddedilir", async () => {
    expect((await statuses(OTHER))[0].issue).toBe("missing");
    await promote(OTHER, BASE, "run-other-1");
    expect(await backlogObservations(OTHER)).toEqual([]);
    const [orgStatus] = await statuses(ORG);
    const foreign = await post(OTHER, { action: "approve", config: backlogConfig(orgStatus) });
    expect(foreign.status).toBe(422);
    expect(((await foreign.json()) as { code: string }).code).toBe("definition_stale");
  });

  it("çelişen kesit (aynı kuyruk ve zaman, farklı değer) → hesaplanamaz; değer geri çekilir", async () => {
    // Promosyon partisi senkronun tam kümesidir (saklı kayıtlar connector_records'tan gelir; testte doğrudan parti).
    await promote(ORG, [...BASE, DUP, { id: "q2-30-bad", at: "2026-10-30T10:00:00Z", queue: "q2", open: 6, received: 30 }], "run-3");
    const [observation] = await backlogObservations(ORG);
    expect(observation).toMatchObject({ status: "not_calculable", value: null, reasons: ["conflicting_snapshot"] });
    expect(await backlogValues(ORG)).toEqual([]);
  });

  it("KPI tanımı değişince yeni senkron olmadan tüm okuma yollarında toplulaştırma gizlenir; manuel değer kalır", async () => {
    // Çelişkiyi kaynakta düzeltilmiş kabul et: hatalı kaydın güncel sürümü kopyayla aynı değeri taşır.
    await promote(ORG, [...BASE, DUP, { id: "q2-30-bad", at: "2026-10-30T10:00:00Z", queue: "q2", open: 4, received: 30 }], "run-4");
    expect((await backlogObservations(ORG))[0].status).toBe("complete");
    await recordKpiValues(ORG, [{ label: BACKLOG_LABEL, value: 33, observedAt: "2026-10-15T00:00:00Z" }]);
    expect(await readPoints(ORG)).toEqual(expect.arrayContaining([10, 33]));
    expect(await readAggregates(ORG)).toHaveLength(1);
    const summaryBefore = (await listKpiObservationSummaries(ORG)).find((k) => k.label === BACKLOG_LABEL)!.observationCount;

    await getDb().query("UPDATE kpi_definitions SET formula_text = formula_text || ' (kurum revizyonu)' WHERE org_id = $1 AND name = $2", [ORG, BACKLOG_LABEL]);
    // Promote YOK: okuma yolları bayat toplulaştırmayı hemen göstermez, manuel kalır.
    const points = await readPoints(ORG);
    expect(points).not.toContain(10);
    expect(points).toContain(33);
    expect(await readAggregates(ORG)).toEqual([]);
    const latest = (await listLatestNumericKpis(ORG)).filter((k) => k.label === BACKLOG_LABEL);
    expect(latest.some((k) => (k.externalId ?? "").startsWith("aggregate:"))).toBe(false);
    expect(latest.some((k) => k.value === 33)).toBe(true);
    expect((await listKpiObservationSummaries(ORG)).find((k) => k.label === BACKLOG_LABEL)?.observationCount).toBe(summaryBefore - 1);
    expect((await listKpiLabels(ORG)).find((k) => k.label === BACKLOG_LABEL)?.totalPoints).toBe(1); // manuel; bayat toplulaştırma sayılmaz
    const raw = (await listKpiObservations(ORG, { label: BACKLOG_LABEL })).map((k) => k.value);
    expect(raw).not.toContain("10");
    expect(raw).toContain("33");

    const [stale] = await statuses(ORG);
    expect(stale.issue).toBe("definition_stale");
    const run = await promote(ORG, BASE, "run-5");
    expect(run.warnings.join(" ")).toContain("definition_stale");
    expect(await backlogObservations(ORG)).toEqual([]);
    expect(await backlogValues(ORG)).toEqual([]);

    expect((await post(ORG, { action: "approve", config: backlogConfig(stale) })).status).toBe(201);
    await promote(ORG, BASE, "run-6");
    expect((await backlogObservations(ORG))[0].status).toBe("complete");
    expect(await readPoints(ORG)).toEqual(expect.arrayContaining([10, 33]));
  });

  it("geri çekme: yeni senkron olmadan tüm konnektörlerin çıktıları hemen silinir; manuel ve diğer kurum kalır", async () => {
    await promote(ORG, BASE, "run-6b", "cfg-cx-second");
    expect(await backlogObservations(ORG)).toHaveLength(2);
    expect(await backlogValues(ORG)).toHaveLength(2);

    const [otherStatus] = await statuses(OTHER);
    expect((await post(OTHER, { action: "approve", config: backlogConfig(otherStatus) })).status).toBe(201);
    await promote(OTHER, BASE, "run-other-2");
    expect(await backlogValues(OTHER)).toHaveLength(1);

    const res = await post(ORG, { action: "revoke", contractKey: BACKLOG });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { retracted: unknown }).retracted).toEqual({ values: 2, observations: 2 });
    // Promote YOK.
    expect(await backlogObservations(ORG)).toEqual([]);
    expect(await backlogValues(ORG)).toEqual([]);
    const after = await readPoints(ORG);
    expect(after).not.toContain(10);
    expect(after).toContain(33);
    expect((await statuses(ORG))[0].issue).toBe("missing");
    expect(await backlogValues(OTHER)).toHaveLength(1);
    expect(await backlogObservations(OTHER)).toHaveLength(1);

    const events = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'kpi_denominator_config'", [ORG]);
    expect(events.rows[0].n).toBe(3); // onay, yeniden onay, geri çekme — geçmiş silinmez
  });

  it("konfigürasyon değişikliği (yeniden onay) eski çıktıları hemen geri çeker", async () => {
    const [status] = await statuses(OTHER);
    const res = await post(OTHER, { action: "approve", config: backlogConfig(status, { snapshotMaxAgeDays: 2 }) });
    expect(res.status).toBe(201);
    expect(((await res.json()) as { retracted: { values: number } }).retracted.values).toBe(1);
    expect(await backlogValues(OTHER)).toEqual([]);
  });

  it("bayat kesit: kuyruğun son kesiti dönem sonuna toleranstan uzaksa dönem hesaplanmaz", async () => {
    const [status] = await statuses(ORG);
    expect((await post(ORG, { action: "approve", config: backlogConfig(status, { snapshotMaxAgeDays: 1 }) })).status).toBe(201);
    await promote(
      ORG,
      [
        { id: "q1-30", at: "2026-10-31T10:00:00Z", queue: "q1", open: 8, received: 40 },
        { id: "q2-30", at: "2026-10-20T10:00:00Z", queue: "q2", open: 4, received: 30 },
        { id: "q1-05", at: "2026-10-05T10:00:00Z", queue: "q1", open: 10, received: 50 },
      ],
      "run-8"
    );
    const [observation] = await backlogObservations(ORG);
    expect(observation).toMatchObject({ status: "not_calculable", value: null, reasons: ["stale_snapshot"] });
    expect(observation.detail.stock).toMatchObject({ snapshotMaxAgeDays: 1, staleScopes: ["q2"] });
    expect(await backlogValues(ORG)).toEqual([]);
  });
});

describe("stok devri (perakende) — ortalama stok konfigürasyonu uçtan uca", () => {
  type InvRow = { id: string; at: string; wh: string; cogs: number; inv: number; currency?: string };
  const ROWS: InvRow[] = [
    { id: "w1-a", at: "2026-10-01T09:00:00Z", wh: "w1", cogs: 300, inv: 100, currency: "TRY" },
    { id: "w1-b", at: "2026-10-31T09:00:00Z", wh: "w1", cogs: 300, inv: 200, currency: "TRY" },
    { id: "w2-a", at: "2026-10-15T09:00:00Z", wh: "w2", cogs: 150, inv: 50, currency: "TRY" },
  ];
  const promoteRetail = (rows: InvRow[], runId: string, configId = "cfg-retail-inv") =>
    promoteConnectorRecords({
      orgId: RETAIL,
      configId,
      configName: "Stok sistemi",
      config: { kind: "rest", baseUrl: "https://erp.example.test", path: "/inventory", authType: "none", entity: "measurement", idField: "id", fieldMap: {}, pagination: { type: "none" } },
      records: rows.map((r) => ({
        entity: "measurement" as const,
        externalId: r.id,
        sourceUpdatedAt: r.at,
        fields: { warehouse: r.wh, cogs: r.cogs, inventory_value: r.inv, ...(r.currency ? { currency: r.currency } : {}) },
      })),
      runId,
    });
  const turnValues = async () =>
    (await getDb().query<{ value: string }>("SELECT value FROM kpi_values WHERE org_id = $1 AND label = $2 AND external_id LIKE 'aggregate:%'", [RETAIL, TURN_LABEL])).rows.map((r) => Number(r.value));
  const turnConfig = (status: Status, overrides: Record<string, unknown> = {}) => ({
    schemaVersion: 1,
    contractKey: TURN,
    definitionId: status.definitionId,
    definitionHash: status.definitionHash,
    denominatorMode: "period_average",
    averaging: "arithmetic",
    weightField: null,
    snapshotMaxAgeDays: null,
    scopeField: "warehouse",
    stockUnit: "currency",
    granularity: status.granularity,
    rationale: "Sentetik: depo başına raporlanan stok değerlerinin aylık aritmetik ortalaması",
    ...overrides,
  });

  it("konfigürasyon yokken hesaplanmaz; yalnız dönem ortalaması sunulur; kesit reddedilir", async () => {
    await promoteRetail(ROWS, "inv-1");
    expect(await turnValues()).toEqual([]);
    const items = (await statuses(RETAIL)) as (Status & { allowedDenominatorModes: string[]; currency: boolean })[];
    const turn = items.find((i) => i.contractKey === TURN)!;
    expect(turn).toMatchObject({ issue: "missing", allowedDenominatorModes: ["period_average"], currency: true });
    const snapshot = await post(RETAIL, { action: "approve", config: turnConfig(turn, { denominatorMode: "period_end_snapshot", averaging: "none", snapshotMaxAgeDays: 3 }) });
    expect(snapshot.status).toBe(422);
    expect(((await snapshot.json()) as { code: string }).code).toBe("mode_mismatch");
  });

  it("onay → SMM / ortalama stok; tanım değişince okuma yolundan gizlenir; geri çekme siler, manuel kalır", async () => {
    const turn = (await statuses(RETAIL)).find((i) => i.contractKey === TURN)!;
    expect((await post(RETAIL, { action: "approve", config: turnConfig(turn) })).status).toBe(201);
    await promoteRetail(ROWS, "inv-2");
    expect(await turnValues()).toEqual([3.75]); // 750 / ((100+200)/2 + 50)
    const [obs] = (
      await getDb().query<{ currency: string; detail: { stock: Record<string, unknown> } }>(
        "SELECT currency, detail FROM kpi_aggregate_observations WHERE org_id = $1 AND contract_key = $2",
        [RETAIL, TURN]
      )
    ).rows;
    expect(obs.currency).toBe("TRY");
    expect(obs.detail.stock).toMatchObject({ mode: "period_average", averaging: "arithmetic", coverageNote: "observed_points_only", scopes: 2 });

    await recordKpiValues(RETAIL, [{ label: TURN_LABEL, value: 4.2, observedAt: "2026-10-20T00:00:00Z" }]);
    expect(await readPoints(RETAIL, TURN_LABEL)).toEqual(expect.arrayContaining([3.75, 4.2]));

    await getDb().query("UPDATE kpi_definitions SET formula_text = formula_text || ' (revize)' WHERE org_id = $1 AND name = $2", [RETAIL, TURN_LABEL]);
    const hidden = await readPoints(RETAIL, TURN_LABEL);
    expect(hidden).not.toContain(3.75);
    expect(hidden).toContain(4.2);

    const res = await post(RETAIL, { action: "revoke", contractKey: TURN });
    expect(((await res.json()) as { retracted: { values: number } }).retracted.values).toBe(1);
    expect(await turnValues()).toEqual([]);
    expect(await readPoints(RETAIL, TURN_LABEL)).toContain(4.2);
  });

  it("para birimi eksik veya karışık kayıtlarla sayı üretilmez", async () => {
    const turn = (await statuses(RETAIL)).find((i) => i.contractKey === TURN)!;
    expect((await post(RETAIL, { action: "approve", config: turnConfig(turn) })).status).toBe(201);
    await promoteRetail(ROWS.map((r) => ({ ...r, id: `nc-${r.id}`, currency: undefined })), "inv-nc", "cfg-retail-nocur");
    await promoteRetail(ROWS.map((r, i) => ({ ...r, id: `mx-${r.id}`, currency: i === 0 ? "USD" : "TRY" })), "inv-mx", "cfg-retail-mixed");
    const rows = (
      await getDb().query<{ config_id: string; status: string; value: string | null; reasons: string[] }>(
        "SELECT config_id, status, value, reasons FROM kpi_aggregate_observations WHERE org_id = $1 AND contract_key = $2 ORDER BY config_id",
        [RETAIL, TURN]
      )
    ).rows;
    expect(rows).toEqual([
      { config_id: "cfg-retail-mixed", status: "not_calculable", value: null, reasons: ["incompatible_currency"] },
      { config_id: "cfg-retail-nocur", status: "not_calculable", value: null, reasons: ["no_valid_records"] },
    ]);
    expect(await turnValues()).toEqual([]);
  });

  it("mağaza başı satış: iki okuma biçimi sunulur; ortalama aktif mağaza ile 300, tanım değişince gizlenir, geri çekme siler", async () => {
    const SALES = "retail:sales_per_store";
    const SALES_LABEL = getPack("retail")!.kpis.find((k) => k.id === "sales_per_store")!.name;
    const status = (await statuses(RETAIL)).find((i) => i.contractKey === SALES)! as Status & { allowedDenominatorModes: string[]; currency: boolean };
    expect(status).toMatchObject({ issue: "missing", allowedDenominatorModes: ["period_end_snapshot", "period_average"], currency: true });
    const promoteSales = (runId: string) =>
      promoteConnectorRecords({
        orgId: RETAIL,
        configId: "cfg-retail-pos",
        configName: "Kasa sistemi",
        config: { kind: "rest", baseUrl: "https://pos.example.test", path: "/daily", authType: "none", entity: "measurement", idField: "id", fieldMap: {}, pagination: { type: "none" } },
        records: [
          ["s1", 1, 100], ["s1", 2, 200], ["s2", 1, 150], ["s2", 2, 150],
        ].map(([store, d, sales]) => ({
          entity: "measurement" as const,
          externalId: `${store}-${d}`,
          sourceUpdatedAt: `2026-10-0${d}T12:00:00Z`,
          fields: { store_id: store, net_sales: sales, active_stores: 1, currency: "TRY" },
        })),
        runId,
      });
    const salesValues = async () =>
      (await getDb().query<{ value: string }>("SELECT value FROM kpi_values WHERE org_id = $1 AND label = $2 AND external_id LIKE 'aggregate:%'", [RETAIL, SALES_LABEL])).rows.map((r) => Number(r.value));

    await promoteSales("pos-1");
    expect(await salesValues()).toEqual([]);
    const approve = await post(RETAIL, {
      action: "approve",
      config: { ...turnConfig(status), contractKey: SALES, scopeField: "store_id", stockUnit: "adet", rationale: "Sentetik: mağaza başına günlük aktif bayrağının aylık ortalaması" },
    });
    expect(approve.status).toBe(201);
    await promoteSales("pos-2");
    expect(await salesValues()).toEqual([300]);
    const [obs] = (await getDb().query<{ currency: string; detail: { stock: Record<string, unknown> } }>(
      "SELECT currency, detail FROM kpi_aggregate_observations WHERE org_id = $1 AND contract_key = $2", [RETAIL, SALES]
    )).rows;
    expect(obs.currency).toBe("TRY");
    expect(obs.detail.stock).toMatchObject({ mode: "period_average", scopeField: "store_id", scopes: 2, stockObservations: 4 });

    await recordKpiValues(RETAIL, [{ label: SALES_LABEL, value: 280, observedAt: "2026-10-20T00:00:00Z" }]);
    await getDb().query("UPDATE kpi_definitions SET formula_text = formula_text || ' (revize)' WHERE org_id = $1 AND name = $2", [RETAIL, SALES_LABEL]);
    const hidden = await readPoints(RETAIL, SALES_LABEL);
    expect(hidden).not.toContain(300);
    expect(hidden).toContain(280);

    const revoke = await post(RETAIL, { action: "revoke", contractKey: SALES });
    expect(((await revoke.json()) as { retracted: { values: number } }).retracted.values).toBe(1);
    expect(await salesValues()).toEqual([]);
    expect(await readPoints(RETAIL, SALES_LABEL)).toContain(280);
  });
});

describe("bankacılık NIM — ortalama varlık konfigürasyonu uçtan uca", () => {
  it("onay → dönem NIM; para birimsiz kayıt sayı üretmez; tanım değişince gizlenir; geri çekme siler, manuel kalır", async () => {
    const NIM = "banking:net_interest_margin";
    const NIM_LABEL = getPack("banking")!.kpis.find((k) => k.id === "net_interest_margin")!.name;
    const promoteBank = (configId: string, runId: string, currency: string | null) =>
      promoteConnectorRecords({
        orgId: BANK,
        configId,
        configName: "Çekirdek bankacılık",
        config: { kind: "rest", baseUrl: "https://core.example.test", path: "/branches", authType: "none", entity: "measurement", idField: "id", fieldMap: {}, pagination: { type: "none" } },
        records: [
          ["b1-a", "2026-10-01T09:00:00Z", "b1", 60, 20, 1000],
          ["b1-b", "2026-10-31T09:00:00Z", "b1", 60, 20, 3000],
          ["b2-a", "2026-10-15T09:00:00Z", "b2", 30, 10, 2000],
        ].map(([id, at, branch, income, expense, assets]) => ({
          entity: "measurement" as const,
          externalId: `${configId}-${id}`,
          sourceUpdatedAt: at as string,
          fields: { branch, interest_income: income, interest_expense: expense, earning_assets: assets, ...(currency ? { currency } : {}) },
        })),
        runId,
      });
    const nimValues = async () =>
      (await getDb().query<{ value: string }>("SELECT value FROM kpi_values WHERE org_id = $1 AND label = $2 AND external_id LIKE 'aggregate:%'", [BANK, NIM_LABEL])).rows.map((r) => Number(r.value));

    const status = (await statuses(BANK)).find((i) => i.contractKey === NIM)!;
    expect(status.issue).toBe("missing");
    await promoteBank("cfg-core", "bank-1", "TRY");
    expect(await nimValues()).toEqual([]);

    const approve = await post(BANK, {
      action: "approve",
      config: {
        schemaVersion: 1, contractKey: NIM, definitionId: status.definitionId, definitionHash: status.definitionHash,
        denominatorMode: "period_average", averaging: "arithmetic", weightField: null, snapshotMaxAgeDays: null,
        scopeField: "branch", stockUnit: "currency", granularity: status.granularity,
        rationale: "Sentetik: şube başına raporlanan faiz getiren varlıkların aylık aritmetik ortalaması",
      },
    });
    expect(approve.status).toBe(201);
    await promoteBank("cfg-core", "bank-2", "TRY");
    await promoteBank("cfg-nocur", "bank-3", null);
    expect(await nimValues()).toEqual([2.5]); // (150 − 50) / ((1000+3000)/2 + 2000) × 100
    const nocur = await getDb().query<{ status: string; value: string | null }>(
      "SELECT status, value FROM kpi_aggregate_observations WHERE org_id = $1 AND config_id = 'cfg-nocur'", [BANK]
    );
    expect(nocur.rows).toEqual([{ status: "not_calculable", value: null }]);

    await recordKpiValues(BANK, [{ label: NIM_LABEL, value: 2.1, observedAt: "2026-10-20T00:00:00Z" }]);
    await getDb().query("UPDATE kpi_definitions SET formula_text = formula_text || ' (revize)' WHERE org_id = $1 AND name = $2", [BANK, NIM_LABEL]);
    const hidden = await readPoints(BANK, NIM_LABEL);
    expect(hidden).not.toContain(2.5);
    expect(hidden).toContain(2.1);

    const revoke = await post(BANK, { action: "revoke", contractKey: NIM });
    expect(((await revoke.json()) as { retracted: { values: number } }).retracted.values).toBe(1);
    expect(await nimValues()).toEqual([]);
    expect(await readPoints(BANK, NIM_LABEL)).toContain(2.1);
  });
});
