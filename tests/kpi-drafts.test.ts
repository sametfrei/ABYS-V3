import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-kpi-drafts-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { confirmBusinessProfile, activateIndustryPack } = await import(
  "../src/lib/db/repos/business-context"
);
const { upsertDefinition, listDefinitions, validateDefinition, approveDefinition } = await import(
  "../src/lib/db/repos/kpi-registry"
);
const { listPendingKpiDrafts } = await import("../src/lib/understanding/kpi-draft-store");
const { buildKpiDraftSpecs, sanitizeSuggestedThresholds, KPI_DRAFTS_AUDIT_TYPE } = await import(
  "../src/lib/understanding/kpi-drafts"
);
const { getPack } = await import("../src/lib/industry/packs");

const ORG_A = `kpi-drafts-a-${randomUUID()}`;
const ORG_B = `kpi-drafts-b-${randomUUID()}`;
const ORG_C = `kpi-drafts-c-${randomUUID()}`;

const MANUFACTURING_FIELDS = {
  name: "Motor 1",
  machine_id: "M-1",
  work_order: "WO-1",
  planned_production_time: 600,
  downtime_minutes: 60,
  ideal_cycle_time_minutes: 1,
  total_units: 480,
  good_units: 456,
  scrap_units: 24,
};

async function seedOrg(orgId: string, records: number) {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [orgId, orgId]);
  if (records === 0) return;
  const configId = `cfg-${orgId}`;
  await db.query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', 'Üretim', $3, 'test')`,
    [configId, orgId, JSON.stringify({ kind: "rest", entity: "product", idField: "id", fieldMap: {} })]
  );
  for (let i = 0; i < records; i++) await addRecord(orgId, `P-${i}`, MANUFACTURING_FIELDS);
}

async function addRecord(orgId: string, externalId: string, fields: Record<string, unknown>) {
  await getDb().query(
    `INSERT INTO connector_records (id, org_id, config_id, entity, external_id, data, source_updated_at)
     VALUES ($1, $2, $3, 'product', $4, $5, '2026-01-01T00:00:00Z')`,
    [`rec-${orgId}-${externalId}`, orgId, `cfg-${orgId}`, externalId, JSON.stringify({ fields })]
  );
}

async function draftAuditCount(orgId: string): Promise<number> {
  const r = await getDb().query<{ count: number }>(
    "SELECT count(*)::int AS count FROM audit_events WHERE org_id = $1 AND type = $2",
    [orgId, KPI_DRAFTS_AUDIT_TYPE]
  );
  return Number(r.rows[0]?.count ?? 0);
}

let approvedId = "";
let approvedBefore: Record<string, unknown> | undefined;

beforeAll(async () => {
  await migrate();
  await seedOrg(ORG_A, 1);
  await seedOrg(ORG_B, 1);
  await seedOrg(ORG_C, 0);

  // ORG_A'da aynı etiketli, insan tarafından doğrulanıp onaylanmış tanım.
  approvedId = await upsertDefinition({
    orgId: ORG_A,
    name: "Fire oranı",
    formulaText: "operatör formülü: hurda / toplam",
    unit: "%",
    warnThreshold: 3,
    criticalThreshold: 5,
    target: 1,
  });
  await validateDefinition({ orgId: ORG_A, id: approvedId, userId: "v", displayName: "Validator", role: "data_admin" });
  await approveDefinition({ orgId: ORG_A, id: approvedId, userId: "a", displayName: "Approver", role: "ceo" });
  const before = await getDb().query<Record<string, unknown>>(
    "SELECT * FROM kpi_definitions WHERE org_id = $1 AND id = $2",
    [ORG_A, approvedId]
  );
  approvedBefore = before.rows[0];
});

afterAll(async () => {
  await getDb().close();
});

describe("saf eşleme: paket → KPI taslak spesifikasyonu", () => {
  it("kavram kimliği, birim, yön ve köken üretir; paket tanımlamadıkça eşik önermez", () => {
    const pack = getPack("manufacturing")!;
    const specs = buildKpiDraftSpecs({ pack, source: "business_profile", profileVersion: 4 });
    expect(specs).toHaveLength(pack.kpis.length);
    const scrap = specs.find((spec) => spec.kpiId === "scrap_rate")!;
    expect(scrap).toMatchObject({
      conceptId: "manufacturing:scrap_rate",
      label: "Fire oranı",
      unit: "%",
      direction: "lower_is_better",
      suggestedThresholds: null,
      provenance: { source: "business_profile", packId: "manufacturing", packVersion: pack.version, profileVersion: 4 },
    });
    const direct = buildKpiDraftSpecs({ pack, source: "industry_pack", profileVersion: 9 });
    expect(direct[0].provenance.profileVersion).toBeNull();
    // Hedef bandlı oranın yönü uydurulmaz.
    const banking = buildKpiDraftSpecs({ pack: getPack("banking")!, source: "industry_pack" });
    expect(banking.find((spec) => spec.kpiId === "loan_to_deposit")?.direction).toBeNull();
  });

  it("paket eşiğini yalnızca yönle tutarlıysa kabul eder", () => {
    expect(sanitizeSuggestedThresholds({ warn: 3, critical: 5 }, "lower_is_better")).toEqual({ warn: 3, critical: 5 });
    expect(sanitizeSuggestedThresholds({ warn: 3, critical: 5 }, "higher_is_better")).toBeNull();
    expect(sanitizeSuggestedThresholds({ warn: 4, critical: 4 }, null)).toBeNull();
    expect(sanitizeSuggestedThresholds(undefined, "higher_is_better")).toBeNull();

    const pack = getPack("manufacturing")!;
    const withThresholds = {
      ...pack,
      kpis: pack.kpis.map((kpi) =>
        kpi.id === "oee" ? { ...kpi, suggestedThresholds: { warn: 75, critical: 60 } } : kpi
      ),
    };
    const oee = buildKpiDraftSpecs({ pack: withThresholds, source: "industry_pack" }).find(
      (spec) => spec.kpiId === "oee"
    );
    expect(oee?.suggestedThresholds).toEqual({ warn: 75, critical: 60 });
  });
});

describe("profil onayı → onay bekleyen KPI taslakları", () => {
  it("onay, kökenli taslaklar üretir; hiçbiri onaylı doğmaz ve onaylı tanım ezilmez", async () => {
    const confirmed = await confirmBusinessProfile({
      orgId: ORG_A,
      packId: "manufacturing",
      acknowledgeConfidence: true,
      actor: "CEO",
    });
    const pack = getPack("manufacturing")!;
    expect(confirmed.idempotent).toBe(false);
    expect(confirmed.activation).toMatchObject({ createdCount: pack.kpis.length - 1, preservedCount: 1 });

    const drafts = await listPendingKpiDrafts(ORG_A);
    expect(drafts).toHaveLength(pack.kpis.length - 1);
    for (const draft of drafts) {
      expect(draft.governanceState).toBe("discovered");
      expect(draft.provenance).toEqual({
        source: "business_profile",
        packId: "manufacturing",
        packVersion: pack.version,
        profileVersion: confirmed.profile.version,
      });
      expect(draft.conceptId).toMatch(/^manufacturing:/);
    }
    expect(drafts.find((draft) => draft.name === "Fire oranı")).toBeUndefined();

    const definitions = await listDefinitions(ORG_A);
    expect(definitions.filter((definition) => definition.governanceState === "approved")).toHaveLength(1);
    const after = await getDb().query<Record<string, unknown>>(
      "SELECT * FROM kpi_definitions WHERE org_id = $1 AND id = $2",
      [ORG_A, approvedId]
    );
    expect(after.rows[0]).toEqual(approvedBefore);
    expect(after.rows[0]).toMatchObject({ governance_state: "approved", source: "manual" });

    expect(await draftAuditCount(ORG_A)).toBe(1);
  });

  it("ikinci onay ve veri değişimi sonrası yeniden onay çoğaltma üretmez", async () => {
    const before = (await listDefinitions(ORG_A)).length;
    const again = await confirmBusinessProfile({
      orgId: ORG_A,
      packId: "manufacturing",
      acknowledgeConfidence: true,
      actor: "CEO",
    });
    expect(again.idempotent).toBe(true);

    // Parmak izi değişir → yeni profil sürümü, ama taslaklar zaten var.
    await addRecord(ORG_A, "P-extra", { ...MANUFACTURING_FIELDS, defect_count: 2 });
    const reconfirmed = await confirmBusinessProfile({
      orgId: ORG_A,
      packId: "manufacturing",
      acknowledgeConfidence: true,
      actor: "CEO",
    });
    expect(reconfirmed.idempotent).toBe(false);
    expect(reconfirmed.profile.version).toBeGreaterThan(again.profile.version);
    expect(reconfirmed.activation.createdCount).toBe(0);
    expect((await listDefinitions(ORG_A)).length).toBe(before);
    expect(await draftAuditCount(ORG_A)).toBe(1);

    const names = (await listDefinitions(ORG_A)).map((definition) => definition.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("başka org etkilenmez; kendi onayı kendi taslaklarını üretir", async () => {
    expect(await listDefinitions(ORG_B)).toHaveLength(0);
    expect(await listPendingKpiDrafts(ORG_B)).toHaveLength(0);
    expect(await draftAuditCount(ORG_B)).toBe(0);

    const confirmed = await confirmBusinessProfile({
      orgId: ORG_B,
      packId: "manufacturing",
      acknowledgeConfidence: true,
      actor: "CEO B",
    });
    const pack = getPack("manufacturing")!;
    expect(confirmed.activation.createdCount).toBe(pack.kpis.length);
    const draftsB = await listPendingKpiDrafts(ORG_B);
    expect(draftsB).toHaveLength(pack.kpis.length);
    const idsA = new Set((await listDefinitions(ORG_A)).map((definition) => definition.id));
    expect(draftsB.some((draft) => idsA.has(draft.id))).toBe(false);
    // ORG_A'nın onaylı tanımı hâlâ yerinde.
    expect((await listDefinitions(ORG_A)).find((d) => d.id === approvedId)?.governanceState).toBe("approved");
  });
});

describe("paket aktivasyonu → taslaklar", () => {
  it("doğrudan paket aktivasyonu industry_pack kökenli taslak üretir ve tekrarında çoğaltmaz", async () => {
    const pack = getPack("retail")!;
    const first = await activateIndustryPack(ORG_C, pack, { actor: "Admin" });
    expect(first.createdCount).toBe(pack.kpis.length);

    const drafts = await listPendingKpiDrafts(ORG_C);
    expect(drafts).toHaveLength(pack.kpis.length);
    expect(drafts.every((draft) => draft.governanceState === "discovered")).toBe(true);
    expect(drafts.every((draft) => draft.provenance?.source === "industry_pack")).toBe(true);
    expect(drafts.every((draft) => draft.provenance?.profileVersion === null)).toBe(true);
    expect(drafts.find((draft) => draft.name === "İade oranı")?.direction).toBe("lower_is_better");
    expect(drafts.every((draft) => draft.warnThreshold === null && draft.criticalThreshold === null)).toBe(true);

    const second = await activateIndustryPack(ORG_C, pack);
    expect(second).toMatchObject({ createdCount: 0, preservedCount: pack.kpis.length });
    expect(await listDefinitions(ORG_C)).toHaveLength(pack.kpis.length);
    expect(await draftAuditCount(ORG_C)).toBe(1);
  });

  it("kullanıcının düzenlediği taslak artık taslak sayılmaz ve yeniden aktivasyon onu ezmez", async () => {
    const pack = getPack("retail")!;
    await upsertDefinition({
      orgId: ORG_C,
      name: "İade oranı",
      formulaText: "iade adedi / satış adedi (operatör)",
      unit: "%",
      warnThreshold: 4,
      criticalThreshold: 8,
    });
    await activateIndustryPack(ORG_C, pack);
    const edited = (await listDefinitions(ORG_C)).find((definition) => definition.name === "İade oranı");
    expect(edited).toMatchObject({ source: "manual", formulaText: "iade adedi / satış adedi (operatör)", warnThreshold: 4 });
    expect((await listPendingKpiDrafts(ORG_C)).find((draft) => draft.name === "İade oranı")).toBeUndefined();
  });
});
