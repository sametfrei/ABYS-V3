import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Üç sektör ailesinde uçtan uca yönetici yolculuğu (gerçek route + repo):
 * kurum/sektör → KPI tanımı (onaylı) → dosya ile sentetik veri → doğrulama/
 * normalizasyon → KPI gözlemi → risk → tahmin → Executive Briefing + Ask ABYS
 * + Dijital İkiz (aynı gerçek değerle, çelişkisiz) → karar ve onay → aksiyon →
 * doğrulanmış sonuç ölçümü. Sentetik veri; model/EVREN/dış çağrı yok
 * (Ask DEMO_DETERMINISTIC, brifing kayıt modu).
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-sector-journeys-${process.pid}-${randomUUID()}`);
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
const { upsertDefinition, validateDefinition, approveDefinition } = await import("../src/lib/db/repos/kpi-registry");
const { POST: uploadPOST } = await import("../src/app/api/datasets/upload/route");
const { GET: riskGET } = await import("../src/app/api/risk/route");
const { GET: forecastGET } = await import("../src/app/api/forecast/route");
const { POST: briefingPOST } = await import("../src/app/api/briefing/route");
const { POST: askPOST } = await import("../src/app/api/ask/route");
const { GET: twinGET } = await import("../src/app/api/digital-twin/route");
const { POST: decisionsPOST } = await import("../src/app/api/decisions/route");
const { PATCH: actionsPATCH } = await import("../src/app/api/actions/route");
const { runPostIngest } = await import("../src/lib/learning/post-ingest");

const DAY = 86_400_000;
const TODAY = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());

function ddmmyyyy(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

function csv(label: string, rows: [number, number][]): Buffer {
  return Buffer.from(
    "Tarih;KPI;Değer\n" + rows.map(([offset, value]) => `${ddmmyyyy(TODAY + offset * DAY)};${label};${value}`).join("\n") + "\n",
    "utf8"
  );
}

interface Journey {
  family: string;
  org: string;
  sector: string;
  label: string;
  unit: string;
  target: number;
  warn: number;
  critical: number;
  /** D-12..D-1 bozulan seri; son gözlem kritik eşiği aşar. */
  before: number[];
  after: number[];
  follow: number;
  action: string;
}

const JOURNEYS: Journey[] = [
  {
    family: "Gıda / Unlu mamuller",
    org: "org-journey-bakery",
    sector: "manufacturing",
    label: "Hammadde Fire Oranı",
    unit: "%",
    target: 3,
    warn: 5,
    critical: 7,
    before: [3.1, 3.2, 3.0, 3.3, 3.4, 3.3, 3.6, 3.7, 3.9, 4.1, 4.2, 9.5],
    after: [4.4, 3.9, 3.4],
    follow: 3.1,
    action: "Hamur hazırlama reçetesini ve fırın sıcaklık profilini yeniden ayarla",
  },
  {
    family: "Bankacılık",
    org: "org-journey-bank",
    sector: "finance",
    label: "Takipteki Kredi Oranı",
    unit: "%",
    target: 2,
    warn: 3,
    critical: 4,
    before: [2.0, 2.1, 2.0, 2.2, 2.3, 2.2, 2.4, 2.5, 2.6, 2.8, 2.9, 6.1],
    after: [3.6, 3.0, 2.6],
    follow: 2.2,
    action: "Riskli segmentte kredi kullandırım kriterlerini sıkılaştır",
  },
  {
    family: "Lojistik",
    org: "org-journey-logistics",
    sector: "logistics",
    label: "Boş Km Oranı",
    unit: "%",
    target: 10,
    warn: 14,
    critical: 18,
    before: [10, 11, 10, 12, 12, 12, 13, 13, 14, 15, 15, 26],
    after: [16, 14, 12],
    follow: 11,
    action: "Dönüş yüklerini birleştir ve rota planını güncelle",
  },
];

function json(url: string, method: string, body: unknown) {
  return new NextRequest(url, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
}

async function as(journey: Journey) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`ceo-${journey.org}`, journey.org));
}

async function upload(name: string, buf: Buffer) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(buf)], name, { type: "text/csv" }));
  form.set("mode", "commit");
  const res = await uploadPOST(new NextRequest("http://localhost/api/datasets/upload", { method: "POST", body: form }));
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  const pw = hashPassword("sentetik-parola-123");
  for (const journey of JOURNEYS) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [
      journey.org,
      `Sentetik ${journey.family}`,
      journey.sector,
    ]);
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'CEO', 'ceo', $4)",
      [`ceo-${journey.org}`, journey.org, `${journey.org}@journey.test`, pw]
    );
  }
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe.each(JOURNEYS)("yönetici yolculuğu: $family", (journey) => {
  let definitionId = "";
  let caseId = "";
  let decisionId = "";
  let actionId = "";
  const latest = journey.before[journey.before.length - 1];

  it("1–4. KPI tanımı onaylanır; dosya doğrulanır, normalize edilir ve KPI gözlemine dönüşür", async () => {
    const actor = { userId: `ceo-${journey.org}`, displayName: "CEO", role: "ceo" as const };
    definitionId = await upsertDefinition({
      orgId: journey.org,
      name: journey.label,
      unit: journey.unit,
      formulaText: "dönemsel oran",
      target: journey.target,
      warnThreshold: journey.warn,
      criticalThreshold: journey.critical,
      actorId: actor.userId,
      actorName: actor.displayName,
    });
    await validateDefinition({ orgId: journey.org, id: definitionId, ...actor });
    await approveDefinition({ orgId: journey.org, id: definitionId, ...actor });

    await as(journey);
    const res = await upload(
      "once.csv",
      csv(journey.label, journey.before.map((value, i) => [i - 12, value] as [number, number]))
    );
    expect(res.status).toBe(200);
    expect(res.body.written).toBe(12);
    expect(res.body.postIngest.errors).toEqual([]);
    expect(res.body.postIngest.snapshotsCaptured).toBe(1);

    const values = await getDb().query<{ value: string; definition_id: string | null }>(
      "SELECT value, definition_id FROM kpi_values WHERE org_id = $1 ORDER BY created_at DESC",
      [journey.org]
    );
    expect(values.rows).toHaveLength(12);
    expect(Number(values.rows[0].value)).toBe(latest);
    expect(new Set(values.rows.map((row) => row.definition_id))).toEqual(new Set([definitionId]));
  });

  it("5. risk: kanıtlı, sıralı ve karar vakasına bağlı", async () => {
    await as(journey);
    const risk = await (await riskGET(new Request("http://localhost/api/risk"))).json();
    expect(risk.empty).toBe(false);
    const top = risk.items[0];
    expect(top.kpiLabel).toBe(journey.label);
    expect(top.evidenceLinks.some((link: { type: string }) => link.type === "signal")).toBe(true);
    expect(top.evidenceLinks.some((link: { type: string }) => link.type === "observation")).toBe(true);
    expect(top.decisionCaseId).toBeTruthy();
    caseId = top.decisionCaseId;
  });

  it("6. tahmin: geçmiş veriye dayalı, belirsizlik aralıklı", async () => {
    await as(journey);
    const res = await forecastGET(
      new NextRequest(`http://localhost/api/forecast?label=${encodeURIComponent(journey.label)}`)
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.history.values).toHaveLength(12);
    expect(body.history.values[11]).toBe(latest);
    const first = body.forecast.points[0];
    expect(first.p10).toBeLessThanOrEqual(first.value);
    expect(first.value).toBeLessThanOrEqual(first.p90);
  });

  it("7. Brifing, Ask ABYS ve Dijital İkiz aynı gerçek değere dayanır; birbirleriyle çelişmez", async () => {
    await as(journey);
    const twin = await (await twinGET(new NextRequest("http://localhost/api/digital-twin"))).json();
    const twinKpi = twin.kpis.find((kpi: { label: string }) => kpi.label === journey.label);
    expect(twinKpi).toMatchObject({ value: latest, sourceResolution: "single" });
    expect(twinKpi.thresholdStatus).toMatch(/critical/);

    const briefingRes = await briefingPOST(json("http://localhost/api/briefing", "POST", { mode: "records", locale: "tr" }));
    expect(briefingRes.status).toBe(200);
    const briefing = await briefingRes.json();
    expect(briefing.briefing).toContain(journey.label);

    const oldPolicy = process.env.AI_POLICY;
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    try {
      const askRes = await askPOST(json("http://localhost/api/ask", "POST", { question: `${journey.label} ne durumda?` }));
      expect(askRes.status).toBe(200);
      const ask = (await askRes.json()) as { answer: string; sources: { kind: string; ref: string }[] };
      expect(ask.answer).toContain(journey.label);
      expect(ask.sources.length).toBeGreaterThan(0);
      // Sayısal tutarlılık: Ask ve brifing son değeri ikizle aynı sayıyla verir.
      const shown = String(latest).replace(".", ",");
      expect(ask.answer.includes(shown) || ask.answer.includes(String(latest))).toBe(true);
      expect(briefing.briefing.includes(shown) || briefing.briefing.includes(String(latest))).toBe(true);

      // Kayıtlı olmayan KPI sorulursa sayı uydurulmaz; eşleşme olmadığı ve
      // kurumun gerçekten kayıtlı KPI'ları açıkça söylenir.
      const missing = await askPOST(json("http://localhost/api/ask", "POST", { question: "Müşteri edinme maliyeti ne durumda?" }));
      const missingBody = (await missing.json()) as { answer: string; sources: { kind: string }[] };
      expect(missingBody.answer).toContain("eşleşen kayıtlı KPI verisi bulunamadı");
      expect(missingBody.answer).toContain(journey.label);
      expect(missingBody.answer).not.toMatch(/son değeri/);
      expect(missingBody.sources.map((source) => source.kind)).toEqual(["kpi_catalog"]);
    } finally {
      if (oldPolicy === undefined) delete process.env.AI_POLICY;
      else process.env.AI_POLICY = oldPolicy;
    }
  });

  it("8–9. karar onaylanır (ölçüm planı + baz), aksiyon atanır ve tamamlanır", async () => {
    await as(journey);
    const res = await decisionsPOST(
      json("http://localhost/api/decisions", "POST", {
        caseId,
        sectorId: journey.sector,
        choice: "accepted",
        reason: `${journey.label} kritik eşiği aştı`,
        chosenAction: journey.action,
      })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { recordId: string; actionId: string };
    decisionId = body.recordId;
    actionId = body.actionId;
    const rec = await getDb().query<{ payload: { measurementPlan: Record<string, unknown> } }>(
      "SELECT payload FROM decision_records WHERE org_id = $1 AND id = $2",
      [journey.org, decisionId]
    );
    expect(rec.rows[0].payload.measurementPlan).toMatchObject({
      status: "planned",
      kpiLabel: journey.label,
      definitionId,
      direction: "lower_is_better",
      baseline: { value: latest },
    });
    for (const status of ["in_progress", "done"] as const) {
      const patched = await actionsPATCH(
        json("http://localhost/api/actions", "PATCH", { actionId, status, ...(status === "done" ? { progressNote: "Uygulandı" } : {}) })
      );
      expect(patched.status).toBe(200);
    }
  });

  it("10. sonuç aynı veri kapsamında ölçülür ve kurumsal öğrenmeye düşer", async () => {
    await as(journey);
    const after = await upload("sonra.csv", csv(journey.label, journey.after.map((value, i) => [i + 1, value] as [number, number])));
    expect(after.status).toBe(200);
    const follow = await upload("izleme.csv", csv(journey.label, [[31, journey.follow]]));
    expect(follow.status).toBe(200);
    const due = await runPostIngest(journey.org, { actor: "Zamanlayıcı", now: new Date(TODAY + 32 * DAY) });
    expect(due.errors).toEqual([]);
    expect(due.outcomesMeasured).toBe(1);
    const outcome = await getDb().query<{ result: string }>(
      `SELECT o.result FROM outcomes o JOIN decision_kpi_measurements m ON m.outcome_id = o.id AND m.org_id = o.org_id
        WHERE o.org_id = $1 AND m.decision_id = $2`,
      [journey.org, decisionId]
    );
    expect(outcome.rows).toEqual([{ result: "improved" }]);
  });
});

describe("yolculuklar arası yalıtım", () => {
  it("her kurumun riski, ikizi ve sonucu yalnızca kendi verisinden gelir", async () => {
    for (const journey of JOURNEYS) {
      await as(journey);
      const twin = await (await twinGET(new NextRequest("http://localhost/api/digital-twin"))).json();
      expect(twin.kpis.map((kpi: { label: string }) => kpi.label)).toEqual([journey.label]);
      // KPI'larla beslenen ikiz "veri yok" demez; eksik olan kanonik varlık kaydıdır.
      const noData = twin.risks.find((risk: { code: string }) => risk.code === "NO_BUSINESS_DATA");
      expect(noData.title).toContain("yalnızca KPI gözlemlerinden");
      expect(noData.title).not.toBe("Kanıtlanmış kurumsal durum verisi yok");
      const risk = await (await riskGET(new Request("http://localhost/api/risk"))).json();
      for (const item of risk.items) expect(item.kpiLabel).toBe(journey.label);
    }
  });
});
