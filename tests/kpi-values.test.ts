import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(
  os.tmpdir(),
  `abys-kpi-values-test-${process.pid}-${randomUUID()}`
);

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
const { createSession, hashPassword } = await import("../src/lib/auth/core");
const { SESSION_COOKIE } = await import("../src/lib/auth/core");
const kpiRoute = await import("../src/app/api/kpi-values/route");
const { GET: forecastGET } = await import("../src/app/api/forecast/route");
const { GET: commandCenterGET } = await import("../src/app/api/command-center/route");
const kpiDefinitionsRoute = await import("../src/app/api/kpi-definitions/route");
const { POST: validateDefinitionPOST } = await import("../src/app/api/kpi-definitions/[id]/validate/route");
const { POST: approveDefinitionPOST } = await import("../src/app/api/kpi-definitions/[id]/approve/route");

const ORG_A = "org-kv-a";
const ORG_B = "org-kv-b";

function kpiReq(method: string, body?: unknown, url = "http://localhost/api/kpi-values") {
  const req = new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  (req as unknown as { nextUrl: URL }).nextUrl = new URL(url);
  return req as unknown as Parameters<typeof kpiRoute.GET>[0];
}

describe("KPI değer girişi ve tahmin entegrasyonu", () => {
  let ceoA: string;
  let dataA: string;
  let guestA: string;
  let ceoB: string;
  let dataB: string;

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [
      [ORG_A, "A"],
      [ORG_B, "B"],
    ]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'aviation')", [id, name]);
    }
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [
      ["kv-ceo-a", ORG_A, "ceo"],
      ["kv-data-a", ORG_A, "data_admin"],
      ["kv-guest-a", ORG_A, "guest"],
      ["kv-ceo-b", ORG_B, "ceo"],
      ["kv-data-b", ORG_B, "data_admin"],
    ] as const) {
      await db.query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, org, `${id}@kv.test`, id, role, pw]
      );
    }
    ceoA = await createSession("kv-ceo-a", ORG_A);
    dataA = await createSession("kv-data-a", ORG_A);
    guestA = await createSession("kv-guest-a", ORG_A);
    ceoB = await createSession("kv-ceo-b", ORG_B);
    dataB = await createSession("kv-data-b", ORG_B);
  });

  afterAll(async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("oturum yoksa 401, okuma/yazma izni ayrı uygulanır", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await kpiRoute.GET(kpiReq("GET"))).status).toBe(401);

    nextHeaders.__setTestCookie(SESSION_COOKIE, guestA);
    expect((await kpiRoute.GET(kpiReq("GET"))).status).toBe(403);
    const post = await kpiRoute.POST(
      kpiReq("POST", { label: "Gelir", entries: [{ value: 1, observedAt: "2026-01-01T00:00:00Z" }] })
    );
    expect(post.status).toBe(403);
  });

  it("geçersiz tarih ve boş girdi 400 döner", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, dataA);
    expect(
      (
        await kpiRoute.POST(
          kpiReq("POST", { label: "Gelir", entries: [{ value: 1, observedAt: "geçersiz" }] })
        )
      ).status
    ).toBe(400);
    expect((await kpiRoute.POST(kpiReq("POST", { label: "Gelir", entries: [] }))).status).toBe(400);
  });

  it("noktalar kaydedilir, sıralı okunur ve tahmin üretilir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, dataA);
    const entries = Array.from({ length: 8 }, (_, i) => ({
      value: 100 + i * 10,
      observedAt: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
      period: `2026-W${String(i + 1).padStart(2, "0")}`,
    }));
    const post = await kpiRoute.POST(kpiReq("POST", { label: "Haftalık gelir", entries }));
    const postText = await post.text();
    expect(post.status, postText).toBe(200);
    expect((JSON.parse(postText) as { written: number }).written).toBe(8);

    const get = await kpiRoute.GET(kpiReq("GET", undefined, "http://localhost/api/kpi-values?label=Haftal%C4%B1k%20gelir"));
    const body = (await get.json()) as { points: { value: number; observedAt: string; period: string | null }[] };
    expect(body.points.map((p) => p.value)).toEqual([100, 110, 120, 130, 140, 150, 160, 170]);
    expect(body.points.map((p) => p.period)).toEqual(entries.map((entry) => entry.period));
    expect(body.points[0].observedAt).toContain("2026-01-01");

    const forecast = await forecastGET({
      nextUrl: new URL("http://localhost/api/forecast?label=Haftal%C4%B1k%20gelir&horizon=2"),
    } as unknown as Parameters<typeof forecastGET>[0]);
    expect(forecast.status).toBe(200);
    const fbody = (await forecast.json()) as {
      insufficientData: boolean;
      forecast: { points: unknown[]; model: string } | null;
      history: { values: number[] };
    };
    expect(fbody.insufficientData).toBe(false);
    expect(fbody.history.values).toHaveLength(8);
    expect(fbody.forecast?.points).toHaveLength(2);
  });

  it("silme yalnızca kendi org'unun noktasını etkiler", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const get = await kpiRoute.GET(kpiReq("GET", undefined, "http://localhost/api/kpi-values?label=Haftal%C4%B1k%20gelir"));
    const body = (await get.json()) as { points: { id: string }[] };
    const target = body.points[0].id;

    nextHeaders.__setTestCookie(SESSION_COOKIE, dataB);
    const foreign = await kpiRoute.DELETE(kpiReq("DELETE", { id: target }));
    expect(foreign.status).toBe(404);

    nextHeaders.__setTestCookie(SESSION_COOKIE, dataA);
    const own = await kpiRoute.DELETE(kpiReq("DELETE", { id: target }));
    expect(own.status).toBe(200);

    const after = await kpiRoute.GET(kpiReq("GET", undefined, "http://localhost/api/kpi-values?label=Haftal%C4%B1k%20gelir"));
    expect(((await after.json()) as { points: unknown[] }).points).toHaveLength(7);
  });

  it("etiket özeti org izolasyonuna uyar", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const res = await kpiRoute.GET(kpiReq("GET"));
    const body = (await res.json()) as { labels: unknown[] };
    expect(body.labels).toHaveLength(0);
  });

  it("KPI girişi zekâ hattını tetikler: sinyal → karar vakası → Komuta Merkezi (idempotent, org kapsamlı)", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, dataA);
    const values = [100, 102, 98, 101, 99, 100, 103, 97, 100, 101, 260];
    const entries = values.map((value, i) => ({
      value,
      observedAt: new Date(Date.UTC(2026, 1, i + 1)).toISOString(),
    }));
    const post = await kpiRoute.POST(kpiReq("POST", { label: "Günlük iade adedi", entries }));
    const postText = await post.text();
    expect(post.status, postText).toBe(200);
    const body = JSON.parse(postText) as {
      written: number;
      intelligence: { status: string; signals?: { generated: number }; decisionCases?: { generated: number } };
    };
    expect(body.written).toBe(values.length);
    expect(body.intelligence.status).toBe("success");
    expect(body.intelligence.signals?.generated).toBeGreaterThanOrEqual(1);

    const db = getDb();
    const signals = await db.query<{ org_id: string; title: string }>(
      "SELECT org_id, title FROM signals WHERE title LIKE '%Günlük iade adedi%'"
    );
    expect(signals.rows.length).toBeGreaterThanOrEqual(1);
    expect(signals.rows.every((row) => row.org_id === ORG_A)).toBe(true);

    // Aynı veri yeniden işlendiğinde çift sinyal üretilmez.
    const again = await kpiRoute.POST(
      kpiReq("POST", { label: "Başka metrik", entries: [{ value: 1, observedAt: "2026-03-01T00:00:00Z" }] })
    );
    const againBody = (await again.json()) as { intelligence: { status: string; signals?: { generated: number; existing: number } } };
    expect(againBody.intelligence.status).toBe("success");
    expect(againBody.intelligence.signals?.generated).toBe(0);
    expect(againBody.intelligence.signals?.existing).toBeGreaterThanOrEqual(1);

    // Komuta Merkezi aynı sinyali sayar; diğer kurum görmez.
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const ccA = (await (await commandCenterGET()).json()) as {
      signals: { total: number; top: { kpi?: { label: string; classification: string } | null }[] };
    };
    expect(ccA.signals.total).toBeGreaterThanOrEqual(1);
    // Başlık parçaları KPI sinyali için döner (arayüz başlığı kullanıcının dilinde kurar).
    expect(ccA.signals.top.some((item) => item.kpi?.label === "Günlük iade adedi")).toBe(true);
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const ccB = (await (await commandCenterGET()).json()) as { signals: { total: number } };
    expect(ccB.signals.total).toBe(0);
  });

  it("tanımsız metrik → tanım oluştur → doğrula → onayla → yeni gözlem risk olarak sınıflanır", async () => {
    const label = "Günlük iade adedi";
    type CC = { dataStatus?: { undefinedKpis?: { total: number; labels: string[] } } };
    // Önceki testin aykırılığı tanımsız: Komuta Merkezi tanım akışına yönlendirir.
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const before = (await (await commandCenterGET()).json()) as CC;
    expect(before.dataStatus?.undefinedKpis?.labels).toContain(label);
    const unclassified = await getDb().query<{ payload: { classification: string } }>(
      "SELECT payload FROM signals WHERE org_id = $1 AND payload->>'label' = $2",
      [ORG_A, label]
    );
    expect(unclassified.rows.every((row) => row.payload.classification === "unclassified")).toBe(true);

    // Okuma yetkili ama KPI düzenleme yetkisiz rol tanım oluşturamaz.
    nextHeaders.__setTestCookie(SESSION_COOKIE, guestA);
    const definitionBody = {
      name: label,
      formulaText: "iade kayıtları / gün",
      unit: "adet",
      target: 90,
      warnThreshold: 150,
      criticalThreshold: 200,
      updateFrequency: "günlük",
    };
    const definitionReq = () =>
      new Request("http://localhost/api/kpi-definitions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(definitionBody),
      }) as unknown as Parameters<typeof kpiDefinitionsRoute.POST>[0];
    expect((await kpiDefinitionsRoute.POST(definitionReq())).status).toBe(403);

    // CEO (edit_kpi) tanımı oluşturur; KPI ekranındaki form bu yolu kullanır.
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const created = await kpiDefinitionsRoute.POST(definitionReq());
    const createdText = await created.text();
    expect(created.status, createdText).toBe(200);
    const { id } = JSON.parse(createdText) as { id: string };
    const params = { params: Promise.resolve({ id }) };

    // Henüz onaylı değil: Komuta Merkezi hâlâ tanımsız sayar.
    const pending = (await (await commandCenterGET()).json()) as CC;
    expect(pending.dataStatus?.undefinedKpis?.labels).toContain(label);

    nextHeaders.__setTestCookie(SESSION_COOKIE, dataA);
    const validated = await validateDefinitionPOST(new Request("http://localhost", { method: "POST" }), params);
    expect(validated.status, await validated.clone().text()).toBe(200);
    // data_admin onaylayamaz; onay ayrı yetkidir.
    expect((await approveDefinitionPOST(new Request("http://localhost", { method: "POST" }), params)).status).toBe(403);

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const approved = await approveDefinitionPOST(new Request("http://localhost", { method: "POST" }), params);
    expect(approved.status, await approved.clone().text()).toBe(200);

    const after = (await (await commandCenterGET()).json()) as CC;
    expect(after.dataStatus?.undefinedKpis?.labels ?? []).not.toContain(label);

    // Onaydan sonraki gözlemler tanım sürümüyle damgalanır; kritik eşiği aşan
    // aykırılık risk/kritik olarak sınıflanır. Geçmiş gözlemler yeniden etiketlenmez.
    nextHeaders.__setTestCookie(SESSION_COOKIE, dataA);
    const values = [100, 102, 98, 101, 99, 100, 103, 97, 100, 101, 260];
    const entries = values.map((value, i) => ({
      value,
      observedAt: new Date(Date.UTC(2026, 3, i + 1)).toISOString(),
    }));
    const post = await kpiRoute.POST(kpiReq("POST", { label, entries }));
    const postText = await post.text();
    expect(post.status, postText).toBe(200);
    expect((JSON.parse(postText) as { intelligence: { status: string } }).intelligence.status).toBe("success");

    const classified = await getDb().query<{ severity: string; category_id: string; payload: { classification: string; crossed: string | null } }>(
      `SELECT severity, category_id, payload FROM signals
        WHERE org_id = $1 AND payload->>'label' = $2 AND payload->>'classification' = 'risk'
          AND category_id = 'kpi_anomaly'`,
      [ORG_A, label]
    );
    expect(classified.rows).toHaveLength(1);
    expect(classified.rows[0]).toMatchObject({ severity: "critical", category_id: "kpi_anomaly" });
    expect(classified.rows[0].payload.crossed).toBe("critical");
    const oldValues = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1 AND label = $2 AND definition_id IS NULL",
      [ORG_A, label]
    );
    expect(oldValues.rows[0].n).toBe(values.length);
  });

  it("toplu KPI girişi atomiktir: veritabanı bir satırı reddederse hiçbiri yazılmaz", async () => {
    const { recordKpiValues } = await import("../src/lib/db/repos/kpi-values");
    await expect(
      recordKpiValues(ORG_A, [
        { label: "Atomik seri", value: 1, observedAt: "2026-04-01T00:00:00Z", period: null },
        // Route doğrulamasını atlayan bozuk zaman damgası: Postgres reddeder.
        { label: "Atomik seri", value: 2, observedAt: "bozuk-zaman", period: null },
      ])
    ).rejects.toThrow();
    const count = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1 AND label = 'Atomik seri'",
      [ORG_A]
    );
    expect(count.rows[0]?.n).toBe(0);
  });

  it("yetersiz veride tahmin uydurmaz; eksik gözlem sayısını söyler", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, dataA);
    const entries = [1, 2, 3].map((value, i) => ({ value, observedAt: `2026-05-0${i + 1}T00:00:00Z` }));
    expect((await kpiRoute.POST(kpiReq("POST", { label: "Kısa seri", entries }))).status).toBe(200);
    const res = await forecastGET({
      nextUrl: new URL("http://localhost/api/forecast?label=K%C4%B1sa%20seri&horizon=2"),
    } as unknown as Parameters<typeof forecastGET>[0]);
    const body = (await res.json()) as {
      insufficientData: boolean;
      forecast: unknown;
      insufficiency: { have: number; need: number; missing: number } | null;
    };
    expect(body.insufficientData).toBe(true);
    expect(body.forecast).toBeNull();
    expect(body.insufficiency).toMatchObject({ have: 3, need: 6, missing: 3 });
  });
});
