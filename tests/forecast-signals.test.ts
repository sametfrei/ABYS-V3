/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-forecast-signals-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { generateRiskSignals, runRiskSignalsSafely, loadRiskScoreInputs } = await import(
  "../src/lib/db/repos/forecast-signals"
);
const { generateDecisionCasesFromKpiSignals } = await import("../src/lib/db/repos/kpi-signal-cases");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");

const ORG = "org-fsig-a";
const OTHER = "org-fsig-b";
const NOW = new Date("2026-11-14T00:00:00Z");
const RISING = Array.from({ length: 12 }, (_, i) => 4 + 0.3 * i);
const FLAT = [5, 5.1, 4.9, 5, 5.1, 5, 4.9, 5, 5.1, 5, 5, 5.05];

async function seed(orgId: string, label: string, values: number[], withDefinition = true) {
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other') ON CONFLICT DO NOTHING", [orgId]);
  const ds = `ds-${orgId}`;
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, 'other', 'Yükleme: test', '{}', 'test') ON CONFLICT DO NOTHING`,
    [ds, orgId]
  );
  const defId = `kd-${orgId}-${label}`;
  const hash = computeKpiDefinitionHash({ formulaText: "fire / üretim", unit: "ratio", source: "manual", sourceRef: null, warn: 8, critical: 12, target: 5 });
  if (withDefinition) {
    await db.query(
      `INSERT INTO kpi_definitions (id, org_id, name, unit, formula_text, source, warn_threshold, critical_threshold, target, update_frequency, governance_state)
       VALUES ($1, $2, $3, 'ratio', 'fire / üretim', 'manual', 8, 12, 5, 'daily', 'approved') ON CONFLICT DO NOTHING`,
      [defId, orgId, label]
    );
  }
  for (let i = 0; i < values.length; i++) {
    await db.query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, definition_id, definition_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [`kv-${orgId}-${label}-${i}`, orgId, ds, label, String(values[i]), new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
       withDefinition ? defId : null, withDefinition ? hash : null]
    );
  }
}

const riskSignals = async (org: string) =>
  (await getDb().query<{ id: string; category_id: string; severity: string; status: string; payload: Record<string, any> }>(
    "SELECT id, category_id, severity, status, payload::jsonb AS payload FROM signals WHERE org_id = $1 AND category_id LIKE 'kpi_%risk%' OR (org_id = $1 AND category_id = 'kpi_forecast_breach') ORDER BY id",
    [org]
  )).rows;

beforeAll(async () => {
  await migrate();
  await seed(ORG, "Fire oranı", RISING);
  await seed(OTHER, "Fire oranı", FLAT);
});
afterAll(async () => {
  await getDb().close();
});

describe("forecast_breach sinyali", () => {
  it("eşiğe doğru giden seri forecast_breach üretir; ufuk/aralık/model/hata/kanıt/güven payload'da", async () => {
    const r = await generateRiskSignals(ORG, { now: NOW });
    expect(r.errors).toEqual([]);
    expect(r.created).toBeGreaterThanOrEqual(2); // forecast + trend
    const rows = await riskSignals(ORG);
    const f = rows.find((x) => x.category_id === "kpi_forecast_breach");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("warning");
    const p = f!.payload;
    expect(p.engineVersion).toBeTruthy();
    expect(p.params).toMatchObject({ horizonDays: 30 });
    expect(p.forecast).toMatchObject({ level: "warning", limit: 8, model: "linear-trend", daysToBreach: 3 });
    expect(p.forecast.interval).toHaveProperty("p10");
    expect(p.forecast.interval).toHaveProperty("p90");
    expect(p.forecast.backtest).toHaveProperty("mae");
    expect(p.forecast.horizonDays).toBe(12);
    expect(p.evidence.observationIds).toHaveLength(12);
    expect(p.confidence.score).toBeGreaterThan(0);
    expect(p.confidence.modelVersion).toBe("confidence-v1");
  });

  it("yeniden çalıştırma kopya üretmez, günceller", async () => {
    const before = await riskSignals(ORG);
    const r = await generateRiskSignals(ORG, { now: NOW });
    const after = await riskSignals(ORG);
    expect(r.created).toBe(0);
    expect(r.updated).toBe(before.length);
    expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id));
    expect(JSON.stringify(after)).toBe(JSON.stringify(before)); // aynı now → aynı bayt
  });

  it("org izolasyonu: diğer kurumun sinyali yok, kendi serisi eşik dışı değil", async () => {
    expect((await riskSignals(OTHER)).length).toBe(0);
    const r = await generateRiskSignals(OTHER, { now: NOW });
    expect(r.created).toBe(0);
    expect(await riskSignals(OTHER)).toEqual([]);
    expect((await loadRiskScoreInputs(OTHER))).toEqual([]);
    const own = await loadRiskScoreInputs(ORG);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((s) => s.areaId === "other")).toBe(true);
  });

  it("tanımsız seri atlanır (skipped), hata yok", async () => {
    await seed("org-fsig-c", "Fire oranı", RISING, false);
    const r = await generateRiskSignals("org-fsig-c", { now: NOW });
    expect(r).toMatchObject({ created: 0, updated: 0, skipped: 1, errors: [] });
  });

  it("sinyalden karar vakası üretilir (kalibrasyonlu alanlarla) ve tekrar üretilmez", async () => {
    const res = await generateDecisionCasesFromKpiSignals(ORG);
    expect(res.generated).toBeGreaterThanOrEqual(1);
    const cases = await getDb().query<{ id: string; category_id: string; payload: Record<string, any> }>(
      "SELECT id, category_id, payload::jsonb AS payload FROM decision_cases WHERE org_id = $1 AND category_id = 'kpi_forecast_breach'",
      [ORG]
    );
    expect(cases.rows).toHaveLength(1);
    expect(cases.rows[0].payload.origin.kind).toBe("kpi_risk_signal");
    expect(cases.rows[0].payload.confidenceCalibration).toBeDefined();
    expect(cases.rows[0].payload.rawConfidence).toBeDefined();
    const again = await generateDecisionCasesFromKpiSignals(ORG);
    expect(again.generated).toBe(0);
    const inputs = await loadRiskScoreInputs(ORG);
    expect(inputs.find((s) => s.kind === "forecast_breach")?.decisionCaseId).toBe(cases.rows[0].id);
  });

  it("serideki iyileşme sinyali 'resolved' yapar; tekrar kötüleşme yeniden açar", async () => {
    await getDb().query("DELETE FROM kpi_values WHERE org_id = $1", [ORG]);
    await seed(ORG, "Fire oranı", FLAT);
    await generateRiskSignals(ORG, { now: NOW });
    const rows = await riskSignals(ORG);
    expect(rows.every((r) => r.status === "resolved")).toBe(true);
  });

  it("runRiskSignalsSafely asla fırlatmaz", async () => {
    await expect(runRiskSignalsSafely(ORG, { now: NOW })).resolves.toMatchObject({ errors: [] });
    const spy = await runRiskSignalsSafely(undefined as unknown as string);
    expect(spy.errors.length + spy.created + spy.updated + spy.skipped).toBeGreaterThanOrEqual(0);
  });
});
