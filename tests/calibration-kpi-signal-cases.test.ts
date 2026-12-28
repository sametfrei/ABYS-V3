import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(
  os.tmpdir(),
  `abys-calibration-kpi-cases-${process.pid}-${randomUUID()}`
);

const { migrate, getDb } = await import("../src/lib/db/client");
const { generateKpiAnomalySignals } = await import("../src/lib/db/repos/kpi-signals");
const { generateDecisionCasesFromKpiSignals } = await import(
  "../src/lib/db/repos/kpi-signal-cases"
);
const { getConfidenceCalibration } = await import("../src/lib/db/repos/decision-ledger");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");

const ORG_MEASURED = "org-calib-measured";
const ORG_CLEAN = "org-calib-clean";
const ORG_THIN = "org-calib-thin";
const FIRE_SPIKE = [5, 5.2, 4.9, 5.1, 5, 5.2, 5, 5.1, 5, 5, 15];
/** Fire oranı sinyali için ham motor güveni: 55 + 10 (≥10 gözlem) + 10 (eşik). */
const RAW = 75;

async function seedKpiSignal(orgId: string) {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [orgId]);
  const datasetId = `ds-${orgId}`;
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, 'other', $3, '{}', 'test')`,
    [datasetId, orgId, `Konnektör: ${orgId}`]
  );
  const definitionId = `kd-${orgId}`;
  await db.query(
    `INSERT INTO kpi_definitions
       (id, org_id, name, unit, formula_text, source, source_ref,
        warn_threshold, critical_threshold, target, update_frequency, governance_state)
     VALUES ($1, $2, 'Fire oranı', 'ratio', 'fire / üretim', 'manual', NULL, 8, 12, 5, 'daily', 'approved')`,
    [definitionId, orgId]
  );
  const hash = computeKpiDefinitionHash({
    formulaText: "fire / üretim",
    unit: "ratio",
    source: "manual",
    sourceRef: null,
    warn: 8,
    critical: 12,
    target: 5,
  });
  for (let i = 0; i < FIRE_SPIKE.length; i++) {
    await db.query(
      `INSERT INTO kpi_values
         (id, org_id, dataset_id, label, value, created_at,
          definition_id, definition_hash, entity, external_id)
       VALUES ($1, $2, $3, 'Fire oranı', $4, $5, $6, $7, 'product', 'P-1')`,
      [
        `kv-${orgId}-${i}`,
        orgId,
        datasetId,
        String(FIRE_SPIKE[i]),
        `2026-02-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
        definitionId,
        hash,
      ]
    );
  }
  expect((await generateKpiAnomalySignals(orgId)).generated).toBe(1);
}

/** Geçmiş: aynı güven kovasında karar + ölçülmüş sonuç. */
async function seedHistory(orgId: string, count: number, result: "worsened" | "improved") {
  const db = getDb();
  for (let i = 0; i < count; i++) {
    const caseId = `hist-${orgId}-${i}`;
    const recordId = `rec-${orgId}-${i}`;
    await db.query(
      `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, title, confidence, payload)
       VALUES ($1, $2, 'other', 'kpi_anomaly', 'warning', 'Geçmiş', $3, '{}'::jsonb)`,
      [caseId, orgId, RAW]
    );
    await db.query(
      `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload)
       VALUES ($1, $2, $3, 'other', 'accepted', 'Test CEO', '{}'::jsonb)`,
      [recordId, orgId, caseId]
    );
    await db.query(
      `INSERT INTO outcomes (id, org_id, decision_id, result, note, recorded_by)
       VALUES ($1, $2, $3, $4, 'ölçüldü', 'Test CEO')`,
      [`out-${orgId}-${i}`, orgId, recordId, result]
    );
  }
}

async function generatedCase(orgId: string) {
  const result = await generateDecisionCasesFromKpiSignals(orgId);
  expect(result.generated).toBe(1);
  const rows = await getDb().query<{ confidence: number; payload: Record<string, unknown> }>(
    "SELECT confidence, payload FROM decision_cases WHERE org_id = $1 AND id = $2",
    [orgId, result.cases[0].id]
  );
  return rows.rows[0];
}

describe("kalibrasyon KPI sinyal vakalarının güvenini gerçekten değiştirir", () => {
  beforeAll(async () => {
    await migrate();
    for (const org of [ORG_MEASURED, ORG_CLEAN, ORG_THIN]) await seedKpiSignal(org);
    await seedHistory(ORG_MEASURED, 5, "worsened");
    await seedHistory(ORG_THIN, 4, "worsened");
  });

  afterAll(async () => {
    await getDb().close();
  });

  it("≥5 kötüleşen sonuçta yeni vakanın güveni düşer ve payload nedenini açıklar", async () => {
    const row = await generatedCase(ORG_MEASURED);
    expect(row.confidence).toBe(55);
    expect(row.payload.confidence).toBe(55);
    expect(row.payload.rawConfidence).toBe(RAW);
    const calibration = row.payload.confidenceCalibration as Record<string, unknown>;
    expect(calibration).toMatchObject({ applied: true, delta: -20, bucketKey: "70-84", samples: 5 });
    expect(String(calibration.explanation)).toContain("düşürüldü");
    expect(String(row.payload.confidenceRationale)).toContain("Kalibrasyon:");
  });

  it("<5 ölçülmüş sonuçta güven değişmez", async () => {
    const row = await generatedCase(ORG_THIN);
    expect(row.confidence).toBe(RAW);
    expect(row.payload.rawConfidence).toBe(RAW);
    expect(row.payload.confidenceCalibration).toMatchObject({ applied: false, delta: 0, samples: 4 });
  });

  it("kurum izolasyonu: başka kurumun sonuçları bu kurumu etkilemez", async () => {
    const row = await generatedCase(ORG_CLEAN);
    expect(row.confidence).toBe(RAW);
    expect(row.payload.confidenceCalibration).toMatchObject({ applied: false, samples: 0 });
    const clean = await getConfidenceCalibration(ORG_CLEAN);
    expect(clean.totalWithOutcome).toBe(0);
  });

  it("kalibrasyon kovası ham güvenle kurulur (düzeltme kendini beslemez)", async () => {
    const db = getDb();
    const generated = await db.query<{ id: string }>(
      "SELECT id FROM decision_cases WHERE org_id = $1 AND payload ? 'rawConfidence'",
      [ORG_MEASURED]
    );
    const caseId = generated.rows[0].id;
    await db.query(
      `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload)
       VALUES ('rec-calibrated', $1, $2, 'other', 'accepted', 'Test CEO', '{}'::jsonb)`,
      [ORG_MEASURED, caseId]
    );
    await db.query(
      `INSERT INTO outcomes (id, org_id, decision_id, result, note, recorded_by)
       VALUES ('out-calibrated', $1, 'rec-calibrated', 'worsened', 'ölçüldü', 'Test CEO')`,
      [ORG_MEASURED]
    );
    const calibration = await getConfidenceCalibration(ORG_MEASURED);
    const high = calibration.buckets.find((bucket) => bucket.key === "70-84")!;
    const mid = calibration.buckets.find((bucket) => bucket.key === "50-69")!;
    expect(high.withOutcome).toBe(6);
    expect(mid.withOutcome).toBe(0);
  });

  it("can güvenliği kartının sabit güveni kalibrasyona girmez", async () => {
    const org = "org-calib-safety";
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [org]);
    await seedHistory(org, 5, "worsened");
    const samples = async () => (await getConfidenceCalibration(org)).buckets.reduce((sum, b) => sum + b.withOutcome, 0);
    expect(await samples()).toBe(5);
    const { getLedgerSummary, getLedgerEntries } = await import("../src/lib/db/repos/decision-ledger");
    await getDb().query(
      `UPDATE decision_cases SET payload = '{"safetyHazards":["fire"]}'::jsonb WHERE org_id = $1 AND id = $2`,
      [org, `hist-${org}-0`]
    );
    await getDb().query(
      `UPDATE decision_cases SET payload = '{"safetyHazards":[]}'::jsonb WHERE org_id = $1 AND id = $2`,
      [org, `hist-${org}-1`]
    );
    expect(await samples()).toBe(4);
    const summary = await getLedgerSummary(org);
    expect(summary.totalDecisions).toBe(5);
    expect(summary.learning.choices.total).toBe(5);
    expect(summary.calibration.buckets.reduce((sum, b) => sum + b.withOutcome, 0)).toBe(4);
    const entries = await getLedgerEntries(org);
    expect(entries.filter((e) => e.confidence === null).map((e) => e.caseId)).toEqual([`hist-${org}-0`]);
  });
});
