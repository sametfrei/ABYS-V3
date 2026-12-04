import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Uçtan uca KPI kaynak kapsamı: dijital ikiz, karar ölçüm planı, sonuç
 * ölçümü, yönetici brifingi ve Ask ABYS aynı etiketli farklı kaynakları
 * karıştırmaz. Sentetik veri, gerçek repository/kalıcılık akışı.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-kpi-scope-${process.pid}-${randomUUID()}`);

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
const { connectorDatasetId } = await import("../src/lib/db/repos/connector-dataset");
const { resolveLabelScope } = await import("../src/lib/db/repos/kpi-series-scope");
const { upsertKpiSeriesMergeContract, deleteKpiSeriesMergeContract } = await import(
  "../src/lib/db/repos/kpi-series-merge"
);
const { getEnterpriseState } = await import("../src/lib/db/repos/enterprise-state");
const { compareDigitalTwinScenario } = await import("../src/lib/digital-twin-comparison");
const { recordHumanDecision } = await import("../src/lib/db/repos/decision-lifecycle");
const { transitionAction } = await import("../src/lib/db/repos/actions");
const { previewKpiOutcome } = await import("../src/lib/db/repos/kpi-outcomes");
const { measurementPlanFromPayload } = await import("../src/lib/measurement-plan");
const { buildExecutiveBriefingContext } = await import("../src/lib/ai/executive-briefing-context");
const { buildAskKpiEvidence } = await import("../src/lib/ai/ask-kpi-evidence");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");
const { POST: ask } = await import("../src/app/api/ask/route");

const SECTOR = "retail";
const LABEL = "Teslim Gecikmesi";
const DAY = 86_400_000;
const DEFINITION = {
  formulaText: "ortalama(teslim - planlanan_teslim)",
  unit: "dk",
  source: "manual",
  sourceRef: null,
  warn: 15,
  critical: 20,
  target: 10,
};
const DEFINITION_HASH = computeKpiDefinitionHash(DEFINITION)!;

let seq = 0;
const at = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

async function seedOrg(orgId: string) {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, $2)", [orgId, SECTOR]);
  await db.query(
    `INSERT INTO kpi_definitions
       (id, org_id, name, description, unit, formula_text, target, warn_threshold, critical_threshold)
     VALUES ($1, $2, $3, 'Ortalama teslim gecikmesi', 'dk', $4, 10, 15, 20)`,
    [`def-${orgId}`, orgId, LABEL, DEFINITION.formulaText]
  );
}

/** Konnektör veri kümesi: kimlik org + config'ten türetilir (connector-sync ile aynı). */
async function erp(orgId: string, configId: string, sourceLabel: string): Promise<string> {
  const db = getDb();
  await db.query(
    `INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by)
     VALUES ($1, $2, 'rest-generic', $3, '{}', 'test')`,
    [configId, orgId, sourceLabel]
  );
  const datasetId = connectorDatasetId(orgId, configId);
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, $3, $4, '{}', 'connector-sync')`,
    [datasetId, orgId, SECTOR, sourceLabel]
  );
  return datasetId;
}

/** Elle/dosya yüklemesi veri kümesi (konnektör dışı: "org" kapsamı). */
async function upload(orgId: string, id: string, sourceLabel: string): Promise<string> {
  await getDb().query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, $3, $4, '{}', 'test-user')`,
    [id, orgId, SECTOR, sourceLabel]
  );
  return id;
}

async function value(orgId: string, datasetId: string, v: number, createdAt: string) {
  await getDb().query(
    `INSERT INTO kpi_values
       (id, org_id, dataset_id, label, value, created_at, definition_id, definition_hash, definition_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL)`,
    [`kv-scope-${++seq}`, orgId, datasetId, LABEL, String(v), createdAt, `def-${orgId}`, DEFINITION_HASH]
  );
}

/** Vaka → insan kararı (onayda ölçüm planı) → aksiyon tamamlandı. */
async function decideAndComplete(orgId: string, origin: Record<string, unknown>) {
  const caseId = `case-scope-${++seq}`;
  await getDb().query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, title, confidence, payload)
     VALUES ($1, $2, $3, 'kpi_anomaly', 'warning', 'Kapsam vakası', 70, $4)`,
    [caseId, orgId, SECTOR, JSON.stringify({ origin: { kind: "kpi_signal", label: LABEL, ...origin } })]
  );
  const decision = await recordHumanDecision({
    orgId,
    caseId,
    choice: "accepted",
    chosenAction: "Teslim planını düzelt",
    actorId: "user-scope",
    actorName: "Test CEO",
    actorRole: "ceo",
  });
  expect(decision.actionId).toBeTruthy();
  for (const status of ["in_progress", "done"] as const) {
    await transitionAction({
      orgId,
      actionId: decision.actionId!,
      status,
      progressNote: status === "done" ? "Tamamlandı" : undefined,
      actorId: "user-scope",
      actorName: "Test CEO",
    });
  }
  const record = await getDb().query<{ payload: unknown }>(
    "SELECT payload FROM decision_records WHERE id = $1 AND org_id = $2",
    [decision.recordId, orgId]
  );
  return { recordId: decision.recordId, plan: measurementPlanFromPayload(record.rows[0].payload) };
}

beforeAll(async () => {
  await migrate();
  // Ölçüm testleri tanım onay akışını değil kapsamı test eder: tanımlar onaylı
  // fikstürdür (onay işlemi ayrı yönetişim testinde doğrulanır).
  await getDb().exec(`
    CREATE OR REPLACE FUNCTION test_scope_kpi_definition_approved()
    RETURNS trigger AS $$ BEGIN
      NEW.governance_state := 'approved';
      NEW.approved_revision := 1;
      RETURN NEW;
    END; $$ LANGUAGE plpgsql;
    CREATE TRIGGER test_scope_kpi_definition_approved BEFORE INSERT ON kpi_definitions
      FOR EACH ROW EXECUTE FUNCTION test_scope_kpi_definition_approved();
  `);
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("ortak KPI seri kimliği", () => {
  it("iki ERP'den aynı etiket belirsiz; iki dosya veri kümesi ve tek konnektör tek kaynaklıdır", async () => {
    const twoErp = "org-scope-id-erp";
    await seedOrg(twoErp);
    const a = await erp(twoErp, "cfg-id-a", "ERP A");
    const b = await erp(twoErp, "cfg-id-b", "ERP B");
    await value(twoErp, a, 12, at(-3));
    await value(twoErp, b, 30, at(-2));
    const ambiguous = await resolveLabelScope(twoErp, LABEL);
    expect(ambiguous.resolution).toBe("ambiguous");
    expect(ambiguous.sources.map((source) => source.scope).sort()).toEqual([`connector:${a}`, `connector:${b}`].sort());

    const twoFiles = "org-scope-id-files";
    await seedOrg(twoFiles);
    await value(twoFiles, await upload(twoFiles, "ds-id-file-1", "Ocak dosyası"), 12, at(-3));
    await value(twoFiles, await upload(twoFiles, "ds-id-file-2", "Şubat dosyası"), 14, at(-2));
    const files = await resolveLabelScope(twoFiles, LABEL);
    expect(files).toMatchObject({ resolution: "single", soleScope: "org" });

    const legacy = "org-scope-id-legacy";
    await seedOrg(legacy);
    const only = await erp(legacy, "cfg-id-legacy", "Tek ERP");
    await value(legacy, only, 12, at(-3));
    expect(await resolveLabelScope(legacy, LABEL)).toMatchObject({
      resolution: "single",
      soleScope: `connector:${only}`,
    });
  });
});

describe("dijital ikiz kaynak ayrımı", () => {
  const ORG = "org-scope-twin";
  let a: string;
  let b: string;

  beforeAll(async () => {
    await seedOrg(ORG);
    a = await erp(ORG, "cfg-twin-a", "ERP Fabrika A");
    b = await erp(ORG, "cfg-twin-b", "ERP Fabrika B");
    await value(ORG, a, 12, at(-3));
    await value(ORG, a, 25, at(-2));
    await value(ORG, b, 9, at(-1));
  });

  it("sözleşme yokken aynı etiket kaynak başına ayrı satırdır; tek son değere indirgenmez", async () => {
    const state = await getEnterpriseState(ORG);
    const rows = state.kpis.filter((kpi) => kpi.label === LABEL);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.sourceResolution === "ambiguous")).toBe(true);
    const byScope = new Map(rows.map((row) => [row.scope, row]));
    // A'nın kendi son değeri 25 (B'nin daha yeni 9'u A'yı gölgelemez).
    expect(byScope.get(`connector:${a}`)).toMatchObject({ value: 25, sourceLabel: "ERP Fabrika A" });
    expect(byScope.get(`connector:${b}`)).toMatchObject({ value: 9, sourceLabel: "ERP Fabrika B" });
    expect(state.risks.find((risk) => risk.code === "KPI_SOURCE_AMBIGUOUS")?.evidence).toContain(LABEL);
    // Kritik eşik riski hangi kaynağa ait olduğunu söyler.
    const critical = state.risks.find((risk) => risk.code === "KPI_CRITICAL");
    expect(critical?.title).toContain("ERP Fabrika A");
  });

  it("senaryo ayarı belirsiz etikette kaynak kapsamı ister; kapsamla yalnız o kaynak değişir", async () => {
    const state = await getEnterpriseState(ORG);
    expect(() => compareDigitalTwinScenario(state, { kpiAdjustments: [{ label: LABEL, value: 10 }] })).toThrow(
      /kaynak kapsamı/
    );
    const comparison = compareDigitalTwinScenario(state, {
      kpiAdjustments: [{ label: LABEL, value: 10, scope: `connector:${a}` }],
    });
    const delta = comparison.deltas.find((item) => item.category === "kpi");
    expect(delta).toMatchObject({ key: `${LABEL} [connector:${a}]`, baseline: 25, projected: 10 });
    const untouched = comparison.projected.kpis.find((kpi) => kpi.scope === `connector:${b}`);
    expect(untouched?.value).toBe(9);
  });

  it("açık birleştirme sözleşmesi tek birleşik satır üretir; sözleşme kaldırılınca ayrıma döner", async () => {
    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: LABEL,
      method: "union",
      configIds: ["cfg-twin-a", "cfg-twin-b"],
      rationale: "İki fabrika aynı tanımla ölçüyor",
      actor: "test",
    });
    const merged = await getEnterpriseState(ORG);
    const rows = merged.kpis.filter((kpi) => kpi.label === LABEL);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ scope: "merged", sourceResolution: "merged", value: 9 });
    expect(merged.risks.some((risk) => risk.code === "KPI_SOURCE_AMBIGUOUS")).toBe(false);
    expect((await resolveLabelScope(ORG, LABEL)).resolution).toBe("merged");

    expect(await deleteKpiSeriesMergeContract(ORG, LABEL)).toBe(true);
    const separated = await getEnterpriseState(ORG);
    expect(separated.kpis.filter((kpi) => kpi.label === LABEL)).toHaveLength(2);
    expect((await resolveLabelScope(ORG, LABEL)).resolution).toBe("ambiguous");
  });

  it("geçmiş zaman noktası kaynak başına o ana kadarki son değeri kullanır", async () => {
    const state = await getEnterpriseState(ORG, { asOf: new Date(Date.now() - 2.5 * DAY) });
    const rows = state.kpis.filter((kpi) => kpi.label === LABEL);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ scope: `connector:${a}`, value: 12, sourceResolution: "single" });
  });

  it("tek kaynaklı eski kurumda ikiz davranışı değişmez", async () => {
    const legacy = "org-scope-twin-legacy";
    await seedOrg(legacy);
    const manual = await upload(legacy, "ds-twin-manual", "Elle giriş");
    await value(legacy, manual, 11, at(-2));
    await value(legacy, manual, 13, at(-1));
    const state = await getEnterpriseState(legacy);
    expect(state.kpis).toEqual([
      expect.objectContaining({ label: LABEL, value: 13, scope: "org", sourceResolution: "single" }),
    ]);
    expect(state.risks.some((risk) => risk.code === "KPI_SOURCE_AMBIGUOUS")).toBe(false);
    const comparison = compareDigitalTwinScenario(state, { kpiAdjustments: [{ label: LABEL, value: 10 }] });
    expect(comparison.deltas.find((item) => item.category === "kpi")).toMatchObject({ key: LABEL, baseline: 13 });
  });
});

describe("karar sonuç ölçümü aynı kaynak kapsamında", () => {
  it("baz ve sonuç sinyalin ERP'sinden seçilir; diğer ERP'nin daha yeni değerleri karışmaz", async () => {
    const ORG = "org-scope-outcome";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-out-a", "ERP A");
    const b = await erp(ORG, "cfg-out-b", "ERP B");
    await value(ORG, a, 40, at(-3));
    await value(ORG, b, 5, at(-2)); // daha yeni ama başka kaynak

    const { recordId, plan } = await decideAndComplete(ORG, { datasetId: a });
    expect(plan).toMatchObject({
      status: "planned",
      baseline: { value: 40, datasetId: a },
      seriesScope: { scope: `connector:${a}`, basis: "signal_dataset", sourceLabel: "ERP A" },
    });

    await value(ORG, a, 12, at(31));
    await value(ORG, b, 50, at(32)); // daha yeni ama başka kaynak
    const preview = await previewKpiOutcome({ orgId: ORG, decisionId: recordId });
    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") return;
    expect(preview.measurement).toMatchObject({
      before: { value: 40, datasetId: a, sourceLabel: "ERP A" },
      after: { value: 12, datasetId: a, sourceLabel: "ERP A" },
      result: "improved",
      seriesScope: { scope: `connector:${a}`, basis: "signal_dataset", sourceLabel: "ERP A" },
    });
    // Gözlem sayısı da yalnız ölçüm kapsamını sayar.
    expect(preview.measurement.after.observationCount).toBe(1);
  });

  it("sonraki gözlem yalnız başka kaynaktan geliyorsa yanlış karşılaştırma engellenir", async () => {
    const ORG = "org-scope-outcome-switch";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-sw-a", "ERP A");
    const b = await erp(ORG, "cfg-sw-b", "ERP B");
    await value(ORG, a, 40, at(-3));
    await value(ORG, b, 30, at(-2));
    const { recordId } = await decideAndComplete(ORG, { datasetId: a });
    await value(ORG, b, 10, at(31));
    const preview = await previewKpiOutcome({ orgId: ORG, decisionId: recordId });
    expect(preview).toMatchObject({ status: "insufficient", reason: "source_scope_changed" });
    if (preview.status === "insufficient") expect(preview.detail).toContain("ERP B");
  });

  it("kaynağı belirsiz etikette baz seçilmez ve ölçüm güvenilirliği açıkça reddedilir", async () => {
    const ORG = "org-scope-outcome-ambiguous";
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-amb-a", "ERP A");
    const b = await erp(ORG, "cfg-amb-b", "ERP B");
    await value(ORG, a, 40, at(-3));
    await value(ORG, b, 30, at(-2));
    const { recordId, plan } = await decideAndComplete(ORG, {}); // sinyal veri kümesi yok
    expect(plan).toMatchObject({
      status: "awaiting_baseline",
      baseline: null,
      seriesScope: { scope: null, basis: "ambiguous_sources" },
    });
    expect(plan?.note).toContain("birden fazla veri kaynağından");
    await value(ORG, a, 12, at(31));
    expect(await previewKpiOutcome({ orgId: ORG, decisionId: recordId })).toMatchObject({
      status: "insufficient",
      reason: "source_ambiguous",
    });
  });

  it("aynı etiketli iki dosya veri kümesi arasında karşılaştırma yapılmaz", async () => {
    const ORG = "org-scope-outcome-files";
    await seedOrg(ORG);
    const first = await upload(ORG, "ds-out-file-1", "Ocak dosyası");
    const second = await upload(ORG, "ds-out-file-2", "Şubat dosyası");
    await value(ORG, first, 40, at(-3));
    const { recordId, plan } = await decideAndComplete(ORG, { datasetId: first });
    expect(plan?.seriesScope).toMatchObject({ scope: "org", basis: "signal_dataset" });
    await value(ORG, second, 12, at(31));
    expect(await previewKpiOutcome({ orgId: ORG, decisionId: recordId })).toMatchObject({
      status: "insufficient",
      reason: "source_mismatch",
    });
  });

  it("kapsam alanı olmayan eski karar kaydı tek kaynaklı kurumda aynı sonucu verir", async () => {
    const ORG = "org-scope-outcome-legacy";
    await seedOrg(ORG);
    const only = await erp(ORG, "cfg-legacy", "Tek ERP");
    await value(ORG, only, 40, at(-3));
    const { recordId, plan } = await decideAndComplete(ORG, {});
    expect(plan?.seriesScope).toMatchObject({ scope: `connector:${only}`, basis: "single_source" });
    // Eski kayıt: ölçüm planında kapsam alanı yok.
    await getDb().query(
      "UPDATE decision_records SET payload = payload #- '{measurementPlan,seriesScope}' WHERE id = $1 AND org_id = $2",
      [recordId, ORG]
    );
    await value(ORG, only, 12, at(31));
    const preview = await previewKpiOutcome({ orgId: ORG, decisionId: recordId });
    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") return;
    expect(preview.measurement).toMatchObject({
      before: { value: 40 },
      after: { value: 12 },
      result: "improved",
      seriesScope: { scope: `connector:${only}`, basis: "single_source" },
    });
  });

  it("başka kurumun veri kümesi kimliği kapsam olarak kullanılamaz (kiracı yalıtımı)", async () => {
    const ORG_A = "org-scope-tenant-a";
    const ORG_B = "org-scope-tenant-b";
    await seedOrg(ORG_A);
    await seedOrg(ORG_B);
    const foreign = await erp(ORG_A, "cfg-tenant-a", "A ERP");
    const own = await erp(ORG_B, "cfg-tenant-b", "B ERP");
    await value(ORG_A, foreign, 99, at(-2));
    await value(ORG_B, own, 40, at(-3));
    const { recordId, plan } = await decideAndComplete(ORG_B, { datasetId: foreign });
    expect(plan).toMatchObject({
      baseline: { value: 40, datasetId: own },
      seriesScope: { scope: `connector:${own}`, basis: "single_source" },
    });
    await value(ORG_A, foreign, 1, at(31));
    await value(ORG_B, own, 12, at(31));
    const preview = await previewKpiOutcome({ orgId: ORG_B, decisionId: recordId });
    expect(preview.status).toBe("ready");
    if (preview.status === "ready") expect(preview.measurement.after).toMatchObject({ value: 12, datasetId: own });

    const twinB = await getEnterpriseState(ORG_B);
    expect(twinB.kpis.map((kpi) => kpi.sourceLabel)).toEqual(["B ERP"]);
    const askB = await buildAskKpiEvidence(ORG_B, `${LABEL} nedir?`);
    expect(JSON.stringify(askB)).not.toContain("A ERP");
  });
});

describe("brifing ve Ask ABYS kaynak kanıtı", () => {
  const ORG = "org-scope-evidence";
  const SINGLE = "org-scope-evidence-single";

  beforeAll(async () => {
    await seedOrg(ORG);
    const a = await erp(ORG, "cfg-ev-a", "ERP İstanbul");
    const b = await erp(ORG, "cfg-ev-b", "ERP Ankara");
    await value(ORG, a, 25, at(-2));
    await value(ORG, b, 9, at(-1));
    await seedOrg(SINGLE);
    await value(SINGLE, await upload(SINGLE, "ds-ev-single", "Elle giriş"), 13, at(-1));
  });

  const briefing = (orgId: string) =>
    buildExecutiveBriefingContext({
      orgId,
      locale: "tr",
      companyName: "Test",
      roleLabel: "CEO",
      roleFocus: "genel",
    });

  it("brifing birden fazla kaynaklı etiketi tek kurumsal değer olarak sunmaz", async () => {
    const context = await briefing(ORG);
    const scope = context.params.evidence.find((item) => item.source === "KPI kaynak kapsamı (kayıt)");
    expect(scope?.text).toContain(LABEL);
    expect(scope?.text).toContain("ERP İstanbul");
    expect(scope?.text).toContain("ERP Ankara");
    expect(scope?.text).toContain("tek kurumsal değer gibi sunulamaz");

    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: LABEL,
      method: "union",
      configIds: ["cfg-ev-a", "cfg-ev-b"],
      rationale: "test",
      actor: "test",
    });
    const merged = (await briefing(ORG)).params.evidence.find((item) => item.source === "KPI kaynak kapsamı (kayıt)");
    expect(merged?.text).toContain("Açık birleştirme sözleşmesiyle");
    expect(merged?.text).not.toContain("tek kurumsal değer gibi sunulamaz");
    await deleteKpiSeriesMergeContract(ORG, LABEL);
  });

  it("tek kaynaklı kurumun brifingine kapsam kanıtı eklenmez (geriye uyumluluk)", async () => {
    const context = await briefing(SINGLE);
    expect(context.params.evidence.some((item) => item.source === "KPI kaynak kapsamı (kayıt)")).toBe(false);
  });

  it("Ask KPI kanıtı kaynakları ayrı listeler ve belirsizliği söyler; sözleşmede birleşik olduğunu belirtir", async () => {
    const ambiguous = await buildAskKpiEvidence(ORG, `${LABEL.toLocaleLowerCase("tr-TR")} ne durumda?`);
    expect(ambiguous?.statements.filter((statement) => statement.label === "fact").map((s) => s.text)).toEqual(
      expect.arrayContaining([expect.stringContaining("ERP İstanbul: son değer 25"), expect.stringContaining("ERP Ankara: son değer 9")])
    );
    expect(ambiguous?.statements.find((statement) => statement.label === "inference")?.text).toContain(
      "tek bir kurumsal değer olarak birleştirilmedi"
    );
    expect(ambiguous?.answer).toContain("tek kurumsal değer yok");

    await upsertKpiSeriesMergeContract({
      orgId: ORG,
      label: LABEL,
      method: "union",
      configIds: ["cfg-ev-a", "cfg-ev-b"],
      rationale: "test",
      actor: "test",
    });
    const merged = await buildAskKpiEvidence(ORG, `${LABEL} ne durumda?`);
    // Birleşik seride dönemsel karşılaştırma yapılmaz ve bu ayrı işaretli bir notla söylenir.
    expect(merged?.statements).toHaveLength(2);
    expect(merged?.statements[0].text).toContain("birleştirme sözleşmesi (union)");
    expect(merged?.statements[1]).toMatchObject({
      derived: true,
      text: expect.stringContaining("birden fazla kaynaktan oluşan seride dönemsel karşılaştırma hesaplanmadı"),
    });
    expect(merged?.comparisons).toEqual([]);
    await deleteKpiSeriesMergeContract(ORG, LABEL);

    const single = await buildAskKpiEvidence(SINGLE, `${LABEL} ne durumda?`);
    // Tek kaynak: son değer kaynak olgusu; hedef tanımdan, hesaplar ayrı işaretli.
    expect(single?.statements[0]).toEqual(
      expect.objectContaining({ label: "fact", text: expect.stringContaining("son değer 13") })
    );
    expect(single?.statements.slice(1).filter((s) => !s.derived).map((s) => s.source)).toEqual([`kpi-tanım:${LABEL}`]);
    expect(single?.comparisons).toHaveLength(1);
    expect(single?.comparisons[0]).toMatchObject({ seriesRef: `kpi:${LABEL}@org`, current: { value: 13 } });
    expect(await buildAskKpiEvidence(ORG, "Açık aksiyonlar kimde?")).toBeNull();
  });

  it("Ask ABYS API yanıtı kaynak kanıtını ve belirsizliği taşır", async () => {
    await getDb().query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      ["scope-ask-user", ORG, "scope-ask@test.local", "Ask CEO", "ceo", hashPassword("parola-123456")]
    );
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("scope-ask-user", ORG));
    const oldPolicy = process.env.AI_POLICY;
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    try {
      const res = await ask(
        new NextRequest("http://localhost/api/ask", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: `${LABEL} ne durumda?` }),
        })
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        answer: string;
        statements: { text: string; source: string }[];
        sources: { kind: string; ref: string }[];
      };
      expect(body.answer).toContain("tek kurumsal değer yok");
      expect(body.statements.map((statement) => statement.text).join("\n")).toContain("ERP Ankara");
      expect(body.sources.filter((source) => source.kind === "kpi_series")).toHaveLength(2);
    } finally {
      if (oldPolicy === undefined) delete process.env.AI_POLICY;
      else process.env.AI_POLICY = oldPolicy;
      nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    }
  });
});
