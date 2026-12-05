import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * P1 WP12 — uçtan uca zincir regresyonu (gerçek route handler'lar + repo'lar):
 * KPI tanımı (onaylı) → dosya yükleme → sinyaller → risk sıralaması → karar
 * vakası (kalibrasyonlu) → insan kararı (ölçüm planı + vadeli aksiyon) →
 * aksiyon tamam → ikinci yükleme → doğrulanmış sonuç → iz → kalibrasyon.
 *
 * Zaman yaklaşımı: aksiyon olayları (action_events.created_at) veritabanı
 * saatiyle (now()) yazılır ve doğrulanmış ölçüm "aksiyon tamamlandıktan
 * SONRAKİ" gözlemi ister. Bu yüzden fixture tarihleri `{{D±n}}` yer
 * tutucularıyla "bugün"e (UTC gün başı) göre bir kez üretilir: ilk dosya
 * D-12..D-1 (onaydan önce, baz = D-1), ikinci dosya D+1..D+3 (aksiyon
 * tamamlandıktan sonra). Aynı render edilmiş içerik tekrar yüklenir, böylece
 * idempotency birebir aynı baytlarla sınanır. Sahte zamanlayıcı kullanılmaz.
 * Not: post-ingest ölçümü measureAfter'ı beklemez (yalnızca aksiyon 'done' +
 * sonraki gözlem); bu yüzden 30 günlük varsayılan vade testi engellemez.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-chain-e2e-${process.pid}-${randomUUID()}`);
delete process.env.EVREN_API_KEY;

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
const { upsertDefinition, validateDefinition, approveDefinition } = await import(
  "../src/lib/db/repos/kpi-registry"
);
const { getConfidenceCalibration } = await import("../src/lib/db/repos/decision-ledger");
const { calibrationForConfidence } = await import("../src/lib/decision-calibration");
const { POST: uploadPOST } = await import("../src/app/api/datasets/upload/route");
const { GET: riskGET } = await import("../src/app/api/risk/route");
const { POST: decisionsPOST } = await import("../src/app/api/decisions/route");
const { PATCH: actionsPATCH } = await import("../src/app/api/actions/route");
const { GET: traceGET } = await import("../src/app/api/trace/[caseId]/route");
const { runPostIngest } = await import("../src/lib/learning/post-ingest");
const { recordVerifiedKpiOutcome } = await import("../src/lib/db/repos/kpi-outcomes");

const ORG_A = "org-chain-a";
const ORG_B = "org-chain-b";
const SECTOR = "retail";
const LABEL = "Teslim Süresi";
const DAY = 86_400_000;
const TODAY = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());

function ddmmyyyy(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

/** Fixture'daki `{{D-3}}` / `{{D+1}}` yer tutucularını bugüne göre tarihe çevirir. */
function renderFixture(name: string): Buffer {
  const raw = readFileSync(path.join(__dirname, "fixtures", "chain", name), "utf8");
  return Buffer.from(
    raw.replace(/\{\{D([+-]\d+)\}\}/g, (_m, offset: string) => ddmmyyyy(TODAY + Number(offset) * DAY)),
    "utf8"
  );
}

const BEFORE_CSV = renderFixture("teslim-oncesi.csv");
const AFTER_CSV = renderFixture("teslim-sonrasi.csv");
const FOLLOW_CSV = Buffer.from("Tarih;KPI;Değer\n" + ddmmyyyy(TODAY + 31 * DAY) + ";Teslim Süresi;22\n", "utf8");

function asCookie(session: string | undefined) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, session);
}

async function upload(name: string, buf: Buffer) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(buf)], name, { type: "text/csv" }));
  form.set("mode", "commit");
  const res = await uploadPOST(new NextRequest("http://localhost/api/datasets/upload", { method: "POST", body: form }));
  return { status: res.status, body: await res.json() };
}

function jsonReq(url: string, method: string, body: unknown) {
  return new NextRequest(url, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

async function trace(id: string) {
  return traceGET(new NextRequest(`http://localhost/api/trace/${id}`), {
    params: Promise.resolve({ caseId: id }),
  });
}

async function n(sql: string, params: unknown[]): Promise<number> {
  return (await getDb().query<{ n: number }>(sql, params)).rows[0].n;
}

async function chainCounts(orgId: string) {
  return {
    values: await n("SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1", [orgId]),
    signals: await n("SELECT count(*)::int AS n FROM signals WHERE org_id = $1", [orgId]),
    cases: await n("SELECT count(*)::int AS n FROM decision_cases WHERE org_id = $1", [orgId]),
    caseLinks: await n("SELECT count(*)::int AS n FROM decision_case_signals WHERE org_id = $1", [orgId]),
    measurements: await n("SELECT count(*)::int AS n FROM decision_kpi_measurements WHERE org_id = $1", [orgId]),
    outcomes: await n("SELECT count(*)::int AS n FROM outcomes WHERE org_id = $1", [orgId]),
    actions: await n("SELECT count(*)::int AS n FROM actions WHERE org_id = $1", [orgId]),
  };
}

interface CaseRow {
  id: string;
  confidence: number;
  category_id: string;
  payload: {
    rawConfidence?: number;
    confidenceCalibration?: { bucketKey?: string; applied?: boolean; samples?: number };
    origin?: { kind?: string; label?: string; signalId?: string };
  };
}

let ceoA = "";
let ceoB = "";
let definitionId = "";
let caseId = "";
let rawConfidence = 0;
let decisionId = "";
let actionId = "";
let bucketSamplesBefore = 0;

describe("uçtan uca zincir: veri → sinyal → risk → vaka → karar → aksiyon → sonuç → kalibrasyon", () => {
  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [[ORG_A, "Zincir A"], [ORG_B, "Zincir B"]]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [id, name, SECTOR]);
    }
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org] of [["chain-ceo-a", ORG_A], ["chain-ceo-b", ORG_B]] as const) {
      await db.query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'ceo', $5)",
        [id, org, `${id}@chain.test`, id === "chain-ceo-a" ? "CEO A" : "CEO B", pw]
      );
    }
    ceoA = await createSession("chain-ceo-a", ORG_A);
    ceoB = await createSession("chain-ceo-b", ORG_B);
  });

  afterAll(async () => {
    asCookie(undefined);
    await getDb().close();
  });

  it("1. KPI tanımı oluşturulur, doğrulanır ve onaylanır (düşük iyidir)", async () => {
    definitionId = await upsertDefinition({
      orgId: ORG_A,
      name: LABEL,
      unit: "saat",
      formulaText: "ortalama(teslim - sipariş)",
      target: 24,
      warnThreshold: 36,
      criticalThreshold: 48,
      actorId: "chain-ceo-a",
      actorName: "CEO A",
    });
    await validateDefinition({ orgId: ORG_A, id: definitionId, userId: "chain-ceo-a", displayName: "CEO A", role: "ceo" });
    await approveDefinition({ orgId: ORG_A, id: definitionId, userId: "chain-ceo-a", displayName: "CEO A", role: "ceo" });
    const def = await getDb().query<{ governance_state: string }>(
      "SELECT governance_state FROM kpi_definitions WHERE org_id = $1 AND id = $2",
      [ORG_A, definitionId]
    );
    expect(def.rows[0].governance_state).toBe("approved");
  });

  it("2. ilk dosya yüklenir: satırlar yazılır, post-ingest sinyal ve vaka üretir", async () => {
    asCookie(ceoA);
    const res = await upload("teslim-oncesi.csv", BEFORE_CSV);
    expect(res.status).toBe(200);
    expect(res.body.written).toBe(12);
    expect(res.body.postIngest.errors).toEqual([]);
    expect(res.body.postIngest.riskSignalsCreated).toBeGreaterThan(0);
    // Aykırılık vakası KPI zekâ hattında, risk vakaları post-ingest'te üretilir.
    expect(res.body.intelligence.status).toBe("success");
    expect(res.body.postIngest.casesGenerated).toBeGreaterThan(0);
    expect(res.body.postIngest.snapshotsCaptured).toBe(1);
    const values = await getDb().query<{ definition_id: string | null; definition_hash: string | null }>(
      "SELECT DISTINCT definition_id, definition_hash FROM kpi_values WHERE org_id = $1",
      [ORG_A]
    );
    expect(values.rows).toHaveLength(1);
    expect(values.rows[0].definition_id).toBe(definitionId);
    expect(values.rows[0].definition_hash).toBeTruthy();
  });

  it("3. sinyaller, sıralı risk ve kalibrasyonlu vakalar mevcut", async () => {
    const signals = await getDb().query<{ id: string; category_id: string; status: string }>(
      "SELECT id, category_id, status FROM signals WHERE org_id = $1 ORDER BY id",
      [ORG_A]
    );
    const categories = new Set(signals.rows.map((s) => s.category_id));
    expect(categories.has("kpi_risk_threshold") || categories.has("kpi_forecast_breach")).toBe(true);
    expect(categories.has("kpi_anomaly")).toBe(true);

    asCookie(ceoA);
    const riskRes = await riskGET(new Request("http://localhost/api/risk"));
    expect(riskRes.status).toBe(200);
    const risk = await riskRes.json();
    expect(risk.empty).toBe(false);
    expect(risk.items.length).toBeGreaterThan(0);
    const top = risk.items[0];
    expect(top.rank).toBe(1);
    expect(top.kpiLabel).toBe(LABEL);
    expect(top.score).toBeGreaterThan(0);
    for (let i = 1; i < risk.items.length; i++) {
      expect(risk.items[i - 1].score).toBeGreaterThanOrEqual(risk.items[i].score);
    }
    const signalIds = new Set(signals.rows.map((s) => s.id));
    const linkedSignals = top.evidenceLinks.filter((l: { type: string }) => l.type === "signal");
    expect(linkedSignals.length).toBeGreaterThan(0);
    for (const link of linkedSignals) expect(signalIds.has(link.id)).toBe(true);
    expect(top.evidenceLinks.some((l: { type: string }) => l.type === "observation")).toBe(true);
    expect(top.decisionCaseId).toBeTruthy();

    const cases = await getDb().query<CaseRow>(
      "SELECT id, confidence, category_id, payload FROM decision_cases WHERE org_id = $1 ORDER BY id",
      [ORG_A]
    );
    expect(cases.rows.length).toBeGreaterThan(0);
    for (const c of cases.rows) {
      expect(typeof c.payload.rawConfidence).toBe("number");
      expect(c.payload.confidenceCalibration).toMatchObject({ applied: false, samples: 0 });
    }
    // Aynı KPI + gözlem dönemi: eşik/trend/anomali/KPI aykırılığı TEK birleşik vakada.
    expect(cases.rows).toHaveLength(1);
    const measurable = cases.rows[0];
    const merged = (measurable.payload as { mergedSignals?: Array<{ signalId: string; categoryId: string; role: string }> })
      .mergedSignals ?? [];
    expect(merged.length).toBe(signals.rows.length);
    expect(new Set(merged.map((m) => m.signalId))).toEqual(signalIds);
    expect(merged.some((m) => m.categoryId === "kpi_anomaly")).toBe(true);
    expect(merged.some((m) => m.categoryId !== "kpi_anomaly")).toBe(true);
    expect(merged.filter((m) => m.role === "primary")).toHaveLength(1);
    expect(top.decisionCaseId).toBe(measurable.id);
    caseId = measurable!.id;
    rawConfidence = measurable!.payload.rawConfidence!;
    const calibration = await getConfidenceCalibration(ORG_A);
    bucketSamplesBefore = calibrationForConfidence(rawConfidence, calibration)?.withOutcome ?? 0;
    expect(bucketSamplesBefore).toBe(0);
  });

  it("4. vaka POST /api/decisions ile kabul edilir: plan 'planned', baz = son gözlem, vadeli aksiyon", async () => {
    asCookie(ceoA);
    const res = await decisionsPOST(
      jsonReq("http://localhost/api/decisions", "POST", {
        caseId,
        sectorId: SECTOR,
        choice: "accepted",
        reason: "Teslim süresi kritik eşiği aştı",
        chosenAction: "Sevkiyat rotasını yeniden planla",
      })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { recordId: string; actionId: string };
    decisionId = body.recordId;
    actionId = body.actionId;
    expect(actionId).toBeTruthy();

    const rec = await getDb().query<{ payload: { measurementPlan: Record<string, unknown> } }>(
      "SELECT payload FROM decision_records WHERE org_id = $1 AND id = $2",
      [ORG_A, decisionId]
    );
    const plan = rec.rows[0].payload.measurementPlan;
    expect(plan).toMatchObject({
      status: "planned",
      kpiLabel: LABEL,
      definitionId,
      direction: "lower_is_better",
      baseline: { value: 52, observedAt: new Date(TODAY - DAY).toISOString() },
    });
    const action = await getDb().query<{ due_at: string | Date | null; status: string }>(
      "SELECT due_at, status FROM actions WHERE org_id = $1 AND id = $2",
      [ORG_A, actionId]
    );
    expect(action.rows[0].status).toBe("open");
    expect(action.rows[0].due_at).not.toBeNull();
    expect(new Date(action.rows[0].due_at!).toISOString()).toBe(plan.actionDueAt);

    // Aynı vakaya ikinci insan onayı reddedilir.
    const again = await decisionsPOST(
      jsonReq("http://localhost/api/decisions", "POST", { caseId, sectorId: SECTOR, choice: "accepted" })
    );
    expect(again.status).toBe(409);
  });

  it("5. aksiyon PATCH /api/actions ile tamamlanır; ikinci yükleme sonucu doğrulanmış ölçer", async () => {
    asCookie(ceoA);
    for (const status of ["in_progress", "done"] as const) {
      const res = await actionsPATCH(
        jsonReq("http://localhost/api/actions", "PATCH", {
          actionId,
          status,
          ...(status === "done" ? { progressNote: "Rota güncellendi" } : {}),
        })
      );
      expect(res.status).toBe(200);
    }
    expect(await n("SELECT count(*)::int AS n FROM decision_kpi_measurements WHERE org_id = $1", [ORG_A])).toBe(0);

    const res = await upload("teslim-sonrasi.csv", AFTER_CSV);
    expect(res.status).toBe(200);
    expect(res.body.written).toBe(3);
    expect(res.body.postIngest.errors).toEqual([]);
    // Resmî ölçüm vadesi (onay + 30 gün) gelmedi: erken veri sonuç/kalibrasyon olmaz.
    expect(res.body.postIngest.outcomesMeasured).toBe(0);
    expect(await n("SELECT count(*)::int AS n FROM decision_kpi_measurements WHERE org_id = $1", [ORG_A])).toBe(0);
    expect(await n("SELECT count(*)::int AS n FROM outcomes WHERE org_id = $1", [ORG_A])).toBe(0);

    // Ara değerlendirme izde görünür ama kaydedilmez.
    const early = await (await trace(caseId)).json();
    expect(early.trace.steps.outcome.status).toBe("missing");
    expect(early.trace.interim).toMatchObject({ status: "ready", result: "improved", before: { value: 52 }, after: { value: 25 } });
    expect(early.trace.steps.calibration.data?.outcomeCounted ?? false).toBe(false);

    // Manuel resmî kayıt da vadeden önce reddedilir.
    await expect(recordVerifiedKpiOutcome({ orgId: ORG_A, decisionId, recordedBy: "CEO A" })).rejects.toMatchObject({
      reason: "measurement_not_due",
    });

    // Vade sonrası gözlem gelir; vade geldiğinde post-ingest resmî ölçümü yapar.
    const dueRes = await upload("teslim-izleme.csv", FOLLOW_CSV);
    expect(dueRes.status).toBe(200);
    expect(dueRes.body.postIngest.outcomesMeasured).toBe(0); // gerçek saat: vade henüz gelmedi
    const later = await runPostIngest(ORG_A, { actor: "Zamanlayıcı", now: new Date(TODAY + 32 * DAY) });
    expect(later.errors).toEqual([]);
    expect(later.outcomesMeasured).toBe(1);

    const m = await getDb().query<{ outcome_id: string }>(
      "SELECT outcome_id FROM decision_kpi_measurements WHERE org_id = $1 AND decision_id = $2",
      [ORG_A, decisionId]
    );
    expect(m.rows).toHaveLength(1);
    const outcome = await getDb().query<{ result: string }>(
      "SELECT result FROM outcomes WHERE org_id = $1 AND id = $2",
      [ORG_A, m.rows[0].outcome_id]
    );
    expect(outcome.rows[0].result).toBe("improved");
  });

  it("6. GET /api/trace: tüm adımlar mevcut, sonuç kalibrasyon kovasında sayılır", async () => {
    asCookie(ceoA);
    const res = await trace(caseId);
    expect(res.status).toBe(200);
    const { trace: t } = await res.json();
    expect(t.caseId).toBe(caseId);
    for (const step of ["data", "signals", "case", "decision", "action", "outcome", "calibration"]) {
      expect(t.steps[step]?.status, step).toBe("present");
    }
    // Yükleme yolu önce post-ingest (tahmin anlık görüntüsü), sonra anomali zekâ hattını
    // çalıştırır: anomali vakasının izinde tahmin adımı da bulunur (etiket eşleşmesi).
    expect(t.missingSteps).toEqual([]);
    expect(t.steps.forecast.status).toBe("present");
    expect(t.steps.forecast.data.linkage).toBe("label_match");
    expect(t.steps.data.data.datasets.length).toBeGreaterThan(0);
    expect(t.steps.signals.data.signals.length).toBeGreaterThan(0);
    expect(t.steps.decision.data).toMatchObject({ id: decisionId, choice: "accepted" });
    expect(t.steps.action.data).toMatchObject({ id: actionId, status: "done" });
    expect(t.steps.outcome.data).toMatchObject({
      verified: true,
      result: "improved",
      kpiLabel: LABEL,
      before: { value: 52 },
      after: { value: 22 },
    });
    expect(t.interim).toBeNull();
    expect(t.steps.calibration.data).toMatchObject({ outcomeCounted: true, outcomeResult: "improved" });
    expect(t.steps.calibration.data.bucketSamples).toBe(bucketSamplesBefore + 1);

    const calibration = await getConfidenceCalibration(ORG_A);
    const bucket = calibrationForConfidence(rawConfidence, calibration);
    expect(bucket?.key).toBe(t.steps.calibration.data.bucketKey);
    expect(bucket?.withOutcome).toBe(bucketSamplesBefore + 1);
  });

  it("7. ikinci dosyanın tekrar yüklenmesi idempotent: yazım yok, yeni ölçüm/vaka/sinyal yok", async () => {
    asCookie(ceoA);
    const before = await chainCounts(ORG_A);
    const res = await upload("teslim-sonrasi.csv", AFTER_CSV);
    expect(res.status).toBe(200);
    expect(res.body.written).toBe(0);
    expect(res.body.summary.alreadyPresent).toBe(3);
    expect(await chainCounts(ORG_A)).toEqual(before);
    expect(before.measurements).toBe(1);
  });

  it("6b. birleşik vakanın izinde tüm alt sinyaller ve tahmin adımı bulunur", async () => {
    asCookie(ceoA);
    const res = await trace(caseId);
    expect(res.status).toBe(200);
    const { trace: t } = await res.json();
    expect(t.steps.signals.status).toBe("present");
    expect(t.steps.signals.data.signals.length).toBeGreaterThanOrEqual(2);
    expect(t.steps.forecast).toMatchObject({ status: "present", data: { linkage: "label_match", label: LABEL } });
  });

  it("8. kurum izolasyonu: B boş risk görür, A'nın izine 404 alır", async () => {
    asCookie(ceoB);
    const riskRes = await riskGET(new Request("http://localhost/api/risk"));
    expect(riskRes.status).toBe(200);
    const risk = await riskRes.json();
    expect(risk).toMatchObject({ empty: true, items: [], total: 0, emptyReason: "no_open_risk_signals" });
    expect((await trace(caseId)).status).toBe(404);
    expect((await trace(decisionId)).status).toBe(404);
    expect(await chainCounts(ORG_B)).toEqual({
      values: 0, signals: 0, cases: 0, caseLinks: 0, measurements: 0, outcomes: 0, actions: 0,
    });
  });

  it("9. birleşik vaka kabul edildiğinde ölçüm planı 'planned' (risk motoru kökenli vaka da ölçülebilir)", async () => {
    const rec = await getDb().query<{ payload: { measurementPlan?: Record<string, unknown> } }>(
      "SELECT payload FROM decision_records WHERE org_id = $1 AND id = $2",
      [ORG_A, decisionId]
    );
    expect(rec.rows[0].payload.measurementPlan).toMatchObject({ status: "planned", kpiLabel: LABEL });
  });
});
