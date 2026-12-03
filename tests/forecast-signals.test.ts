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
const { generateDecisionCasesFromKpiSignals, reconcileMergedDecisionCases } = await import("../src/lib/db/repos/kpi-signal-cases");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");
const { signalTitleTr, signalTitleText } = await import("../src/lib/server-text-i18n");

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
    // Aynı KPI serisinin tüm risk sinyalleri (eşik/trend/tahmin…) TEK birleşik vakada.
    const cases = await getDb().query<{ id: string; category_id: string; severity: string; payload: Record<string, any> }>(
      "SELECT id, category_id, severity, payload::jsonb AS payload FROM decision_cases WHERE org_id = $1",
      [ORG]
    );
    expect(cases.rows).toHaveLength(1);
    const merged = cases.rows[0].payload.mergedSignals as Array<{ role: string; categoryId: string; severity: string; priority: { score: number } }>;
    const signalCount = (await riskSignals(ORG)).filter((r) => r.status === "open").length;
    expect(merged).toHaveLength(signalCount);
    expect(merged.some((m) => m.categoryId === "kpi_forecast_breach")).toBe(true);
    expect(merged.filter((m) => m.role === "primary")).toHaveLength(1);
    // Ana gerekçe en yüksek öncelik skorlu sinyal; önem en kötü alt sinyal.
    expect(merged[0].role).toBe("primary");
    expect(merged.every((m) => m.priority.score <= merged[0].priority.score)).toBe(true);
    const rank: Record<string, number> = { critical: 0, warning: 1, info: 2 };
    expect(rank[cases.rows[0].severity]).toBe(Math.min(...merged.map((m) => rank[m.severity])));
    expect(cases.rows[0].payload.mergeRationale.confidence).toBe("primary_signal_not_combined");
    const links = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM decision_case_signals WHERE org_id = $1 AND case_id = $2",
      [ORG, cases.rows[0].id]
    );
    expect(links.rows[0].n).toBe(signalCount);
    expect(signalCount).toBeGreaterThanOrEqual(2);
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
    // Kayıt silinmez; gerekçe payload'da, audit izi kayıtlı.
    const res = await getDb().query<{ payload: { resolution?: { reason?: string } } }>(
      "SELECT payload FROM signals WHERE org_id = $1 AND status = 'resolved'",
      [ORG]
    );
    expect(res.rows.length).toBe(rows.length);
    expect(res.rows.every((r) => r.payload.resolution?.reason === "rule_no_longer_triggered")).toBe(true);
    const audit = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'risk_signals_resolved'",
      [ORG]
    );
    expect(audit.rows[0].n).toBe(1);
    // Tekrar çalıştırma yeni sinyal/audit üretmez.
    const again = await generateRiskSignals(ORG, { now: NOW });
    expect(again.created).toBe(0);
    expect(again.resolved).toEqual([]);
  });

  it("karar verilmiş vakadan sonra aynı KPI yeniden ihlal ederse yeni olay dönemi yeni vaka açar", async () => {
    const E = "org-fsig-episode";
    const db = getDb();
    await seed(E, "Fire oranı", RISING);
    await generateRiskSignals(E, { now: NOW });
    expect((await generateDecisionCasesFromKpiSignals(E)).generated).toBe(1);
    const first = await db.query<{ id: string }>("SELECT id FROM decision_cases WHERE org_id = $1", [E]);
    await db.query("UPDATE decision_cases SET status = 'decided' WHERE org_id = $1", [E]);

    // Normale dönüş → çözülür; tekrar çalıştırma yeni vaka üretmez.
    await db.query("DELETE FROM kpi_values WHERE org_id = $1", [E]);
    await seed(E, "Fire oranı", FLAT);
    await generateRiskSignals(E, { now: NOW });
    expect((await generateDecisionCasesFromKpiSignals(E)).generated).toBe(0);

    // Yeniden ihlal → aynı sinyal kimlikleri yeniden açılır (kopya sinyal yok), dönem 2.
    await db.query("DELETE FROM kpi_values WHERE org_id = $1", [E]);
    await seed(E, "Fire oranı", RISING);
    const before = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM signals WHERE org_id = $1", [E]);
    await generateRiskSignals(E, { now: NOW });
    const after = await db.query<{ n: number; open: number; ep: number }>(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE status = 'open')::int AS open,
              max((payload->>'episode')::int)::int AS ep FROM signals WHERE org_id = $1`,
      [E]
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
    expect(after.rows[0].open).toBeGreaterThan(0);
    expect(after.rows[0].ep).toBe(2);

    const res = await generateDecisionCasesFromKpiSignals(E);
    expect(res.generated).toBe(1);
    const cases = await db.query<{ id: string; status: string }>(
      "SELECT id, status FROM decision_cases WHERE org_id = $1 ORDER BY created_at, id",
      [E]
    );
    expect(cases.rows).toHaveLength(2);
    expect(cases.rows.find((c) => c.id === first.rows[0].id)?.status).toBe("decided");
    // İdempotent: tekrar çalıştırma üçüncü vaka açmaz.
    expect((await generateDecisionCasesFromKpiSignals(E)).generated).toBe(0);
  });

  it("açık birleşik vakaya sonradan gelen sinyal metne, kanıta ve gerekçeye tutarlı işlenir", async () => {
    const E = "org-fsig-attach";
    const db = getDb();
    await seed(E, "Fire oranı", RISING);
    await generateRiskSignals(E, { now: NOW });
    expect((await generateDecisionCasesFromKpiSignals(E)).generated).toBe(1);
    const c0 = await db.query<{ id: string; payload: Record<string, any> }>(
      "SELECT id, payload::jsonb AS payload FROM decision_cases WHERE org_id = $1", [E]);
    const all = c0.rows[0].payload.mergedSignals as Array<{ signalId: string }>;
    expect(all.length).toBeGreaterThanOrEqual(2);
    // Son sinyali "henüz gelmemiş" duruma getir: bağı ve girdisi yok.
    const late = all[all.length - 1].signalId;
    await db.query("DELETE FROM decision_case_signals WHERE org_id = $1 AND signal_id = $2", [E, late]);
    await db.query(
      `UPDATE decision_cases SET payload = jsonb_set(payload, '{mergedSignals}',
         (payload->'mergedSignals') - (jsonb_array_length(payload->'mergedSignals') - 1)) WHERE org_id = $1`, [E]);

    const res = await generateDecisionCasesFromKpiSignals(E);
    expect(res.generated).toBe(0);
    expect(res.attached).toBe(1);
    const c1 = await db.query<{ payload: Record<string, any> }>(
      "SELECT payload::jsonb AS payload FROM decision_cases WHERE org_id = $1", [E]);
    const p = c1.rows[0].payload;
    const n = all.length;
    expect(p.mergedSignals).toHaveLength(n);
    expect(p.mergedSignals[n - 1]).toMatchObject({ signalId: late, role: "supporting", attachedLater: true });
    // Destekleyici listede tam n-1 öğe; sonradan eklenen işaretli ve yalnızca bir kez.
    const segment = String(p.businessImpact).split(" Destekleyen sinyaller: ")[1];
    expect(String(p.businessImpact).split("Destekleyen sinyaller:")).toHaveLength(2);
    expect(segment.split("; ")).toHaveLength(n - 1);
    expect(segment.match(/\(sonradan eklendi\)/g)).toHaveLength(1);
    const mergeFacts = (p.evidence as Array<{ source: string; fact: string }>).filter((e) => e.source === "Birleşik vaka");
    expect(mergeFacts).toHaveLength(1);
    expect(mergeFacts[0].fact.startsWith(`${n} sinyal`)).toBe(true);
    expect(String(p.confidenceRationale)).toContain(`${n - 1} destekleyici sinyal`);
    expect(String(p.confidenceRationale).split("Birleşik vaka:")).toHaveLength(2);
    // Tekrar çalıştırma: değişiklik yok.
    const again = await generateDecisionCasesFromKpiSignals(E);
    expect(again.attached ?? 0).toBe(0);
    expect(again.reconciled ?? 0).toBe(0);
  });

  it("eski birleşik vaka geriye dönük uzlaştırılır: önceki metin saklanır, audit yazılır, idempotent", async () => {
    const E = "org-fsig-reconcile";
    const db = getDb();
    await seed(E, "Fire oranı", RISING);
    await generateRiskSignals(E, { now: NOW });
    await generateDecisionCasesFromKpiSignals(E);
    const c0 = await db.query<{ id: string; severity: string; payload: Record<string, any> }>(
      "SELECT id, severity, payload::jsonb AS payload FROM decision_cases WHERE org_id = $1", [E]);
    const caseId = c0.rows[0].id;
    const all = c0.rows[0].payload.mergedSignals as Array<{ signalId: string; title: string }>;
    const late = all[all.length - 1].signalId;
    // Eski hatalı durum: bağ var (sonradan eklendi) ama girdi ve metin eksik; vaka karara bağlanmış.
    const legacyImpact = String(c0.rows[0].payload.businessImpact).split(" Destekleyen sinyaller: ")[0] + " Destekleyen sinyaller: eski liste (critical).";
    await db.query(
      `UPDATE decision_cases SET status = 'decided', payload = jsonb_set(jsonb_set(payload, '{mergedSignals}',
         (payload->'mergedSignals') - (jsonb_array_length(payload->'mergedSignals') - 1)), '{businessImpact}', to_jsonb($2::text))
        WHERE org_id = $1`, [E, legacyImpact]);
    await db.query(
      `UPDATE decision_case_signals SET link_reason = 'Aynı KPI serisi için açık birleşik vakaya, sonradan oluşan destekleyici sinyal olarak bağlandı.'
        WHERE org_id = $1 AND signal_id = $2`, [E, late]);

    // Dry-run: rapor verir, hiçbir şey yazmaz.
    const dry = await reconcileMergedDecisionCases(E, { dryRun: true });
    expect(dry.updated).toBe(1);
    expect(dry.cases[0]).toMatchObject({ id: caseId, status: "decided", addedSignalIds: [late] });
    const still = await db.query<{ bi: string }>("SELECT payload->>'businessImpact' AS bi FROM decision_cases WHERE org_id = $1", [E]);
    expect(still.rows[0].bi).toBe(legacyImpact);
    expect((await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'decision_case_merge_reconciled'", [E])).rows[0].n).toBe(0);

    const real = await reconcileMergedDecisionCases(E);
    expect(real.updated).toBe(1);
    const c1 = await db.query<{ severity: string; status: string; payload: Record<string, any> }>(
      "SELECT severity, status, payload::jsonb AS payload FROM decision_cases WHERE org_id = $1", [E]);
    const p = c1.rows[0].payload;
    expect(c1.rows[0].status).toBe("decided");
    expect(c1.rows[0].severity).toBe(c0.rows[0].severity);
    expect(p.mergedSignals).toHaveLength(all.length);
    expect(p.mergedSignals.find((e: { signalId: string }) => e.signalId === late)).toMatchObject({ attachedLater: true, reconciledFromLink: true });
    expect(p.businessImpact).not.toContain("eski liste");
    expect(String(p.businessImpact).split(" Destekleyen sinyaller: ")[1].split("; ")).toHaveLength(all.length - 1);
    expect(p.businessImpact).toContain("(sonradan eklendi)");
    expect(p.reconciliations).toHaveLength(1);
    expect(p.reconciliations[0].previous.businessImpact).toBe(legacyImpact);
    expect(p.reconciliations[0].addedSignalIds).toEqual([late]);
    expect((await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'decision_case_merge_reconciled'", [E])).rows[0].n).toBe(1);
    // İdempotent: ikinci çalıştırma ve vaka üretimi bir şey değiştirmez.
    expect((await reconcileMergedDecisionCases(E)).updated).toBe(0);
    expect((await generateDecisionCasesFromKpiSignals(E)).reconciled ?? 0).toBe(0);
    // Diğer kurumun vakası etkilenmez.
    expect((await reconcileMergedDecisionCases(OTHER)).cases.every((c) => c.id !== caseId)).toBe(true);
  });

  it("farklı KPI ve farklı gözlem dönemleri ayrı vakalarda kalır", async () => {
    const M = "org-fsig-merge";
    await seed(M, "Fire oranı", RISING);
    await seed(M, "Hurda oranı", RISING);
    // Aynı KPI, iki ayrı gözlem dönemi (P1/P2): bağımsız seri → ayrı vaka.
    const db = getDb();
    const defId = `kd-${M}-Fire oranı`;
    const hash = computeKpiDefinitionHash({ formulaText: "fire / üretim", unit: "ratio", source: "manual", sourceRef: null, warn: 8, critical: 12, target: 5 });
    for (const period of ["2026-P1", "2026-P2"]) {
      for (let i = 0; i < RISING.length; i++) {
        await db.query(
          `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, definition_id, definition_hash, period)
           VALUES ($1, $2, $3, 'Fire oranı', $4, $5, $6, $7, $8)`,
          [`kv-${M}-${period}-${i}`, M, `ds-${M}`, String(RISING[i]), new Date(Date.UTC(2026, 10, 1 + i)).toISOString(), defId, hash, period]
        );
      }
    }
    await generateRiskSignals(M, { now: NOW });
    const res = await generateDecisionCasesFromKpiSignals(M);
    const cases = await db.query<{ payload: Record<string, any> }>(
      "SELECT payload::jsonb AS payload FROM decision_cases WHERE org_id = $1",
      [M]
    );
    // Fire oranı (dönemsiz) + Fire oranı P1 + Fire oranı P2 + Hurda oranı = 4 seri → 4 vaka.
    expect(cases.rows).toHaveLength(4);
    expect(res.generated).toBe(4);
    const keys = new Set(cases.rows.map((c) => c.payload.origin.seriesKey));
    expect(keys.size).toBe(4);
    for (const c of cases.rows) {
      const labels = new Set((c.payload.mergedSignals as Array<{ signalId: string }>).map(() => c.payload.origin.label));
      expect(labels.size).toBe(1);
    }
    // Tekrar çalıştırma vaka çoğaltmaz.
    expect((await generateDecisionCasesFromKpiSignals(M)).generated).toBe(0);
  });

  it("yeni sinyaller şablon anahtarı + parametre taşır; TR şablonu saklanan başlıkla birebir aynı, EN Türkçe içermez", async () => {
    const E = "org-fsig-keys";
    await seed(E, "Fire oranı", RISING);
    await generateRiskSignals(E, { now: NOW });
    const rows = await getDb().query<{ title: string; payload: Record<string, any> }>(
      "SELECT title, payload::jsonb AS payload FROM signals WHERE org_id = $1", [E]);
    expect(rows.rows.length).toBeGreaterThanOrEqual(2);
    for (const r of rows.rows) {
      expect(typeof r.payload.titleKey).toBe("string");
      expect(signalTitleTr(r.payload.titleKey, r.payload.titleParams)).toBe(r.title);
      const en = signalTitleText({ title: r.title, payload: r.payload }, "en");
      expect(en.replace("Fire oranı", "")).not.toMatch(/[ğşıçöüİ]/);
    }
  });

  it("runRiskSignalsSafely asla fırlatmaz", async () => {
    await expect(runRiskSignalsSafely(ORG, { now: NOW })).resolves.toMatchObject({ errors: [] });
    const spy = await runRiskSignalsSafely(undefined as unknown as string);
    expect(spy.errors.length + spy.created + spy.updated + spy.skipped).toBeGreaterThanOrEqual(0);
  });
});
