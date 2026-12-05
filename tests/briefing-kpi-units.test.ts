import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * EVREN kabul testi S7 bulgusu: brifing "İade oranı 4,8" diye birimsiz yazdı.
 * KPI birimi tanımdan kanıta eklenir ve sunucu politikası (tüm sağlayıcılar)
 * bilinen KPI değerlerine birimi ekler. Kanıtta olmayan sayı içeren ifade yine
 * atılır. İzole PGlite, sentetik veri; ağ çağrısı yok (fetch taklit edilir).
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-brief-units-${process.pid}-${randomUUID()}`);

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
const { applyKpiUnits } = await import("../src/lib/ai/executive-briefing");
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { upsertDefinition, validateDefinition, approveDefinition } = await import("../src/lib/db/repos/kpi-registry");
const { recordKpiValues } = await import("../src/lib/db/repos/kpi-values");
const { runKpiIntelligenceSafely } = await import("../src/lib/connectors/kpi-intelligence");
const { POST: briefing } = await import("../src/app/api/briefing/route");

const ORG = "org-brief-units";
const ENV_KEYS = ["AI_POLICY", "EVREN_API_KEY", "EVREN_BASE_URL", "EVREN_MODEL", "EVREN_REASONING_EFFORT"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = global.fetch;

interface BriefingBody {
  executive: { synthesis: string; statements: { slot: string; text: string; sources: { ref: string; source: string }[] }[] };
}

function req(locale: "tr" | "en" = "tr") {
  return new NextRequest("http://localhost/api/briefing", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify({ mode: "ai", locale }),
  });
}

function sse(content: string): Response {
  const frames = [
    { choices: [{ delta: { content }, finish_reason: null }] },
    { choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } },
  ];
  const body = frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [ORG, "Sentetik Test AŞ"]);
  for (const [id, role] of [["u-bu-ceo", "ceo"], ["u-bu-data", "data_admin"]] as const) {
    await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [
      id,
      ORG,
      `${id}@brief-units.test`,
      id,
      role,
      hashPassword("sentetik-parola-123"),
    ]);
  }
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("u-bu-ceo", ORG));
  const id = await upsertDefinition({ orgId: ORG, name: "İade oranı", unit: "%", target: 1, warnThreshold: 2, criticalThreshold: 3, formulaText: "iade / satış", updateFrequency: "monthly", owner: "ceo" });
  await validateDefinition({ orgId: ORG, id, userId: "u-bu-data", displayName: "data", role: "data_admin" });
  await approveDefinition({ orgId: ORG, id, userId: "u-bu-ceo", displayName: "ceo", role: "ceo" });
  const months = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  const values = [1.0, 1.1, 0.9, 1.0, 1.2, 1.1, 1.0, 0.9, 1.1, 1.0, 1.05, 4.8];
  const written = await recordKpiValues(
    ORG,
    months.map((month, i) => ({ label: "İade oranı", value: values[i], observedAt: `${month}-28T12:00:00Z`, period: null }))
  );
  const intelligence = await runKpiIntelligenceSafely(ORG, "test", written);
  expect(intelligence.status).toBe("success");
});

afterAll(async () => {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("applyKpiUnits — birim onarımı", () => {
  const hints = [{ label: "İade oranı", unit: "%", values: [4.8, 1.02, 1, 2, 3] }];

  it("bilinen KPI değerine birim eklenir; skor, güven ve birimli değerler değişmez", () => {
    expect(applyKpiUnits("İade oranı 4,8 (baz çizgi 1,02); risk motoru skoru 83/100.", hints, "tr")).toBe(
      "İade oranı %4,8 (baz çizgi %1,02); risk motoru skoru 83/100."
    );
    expect(applyKpiUnits("İade oranı %4,8; güven %75.", hints, "tr")).toBe("İade oranı %4,8; güven %75.");
    expect(applyKpiUnits("Return rate (İade oranı) is 4.8 vs baseline 1.02.", hints, "en")).toBe(
      "Return rate (İade oranı) is 4.8% vs baseline 1.02%."
    );
  });

  it("KPI adı geçmeyen cümle parçasındaki aynı sayı değişmez (ör. '1 kritik sinyal')", () => {
    expect(applyKpiUnits("1 kritik sinyal açık; İade oranı 4,8.", hints, "tr")).toBe("1 kritik sinyal açık; İade oranı %4,8.");
    expect(applyKpiUnits("İade oranı aykırılık skoru 4,8.", hints, "tr")).toBe("İade oranı aykırılık skoru 4,8.");
  });

  it("yüzde dışı birimler sayıdan sonra yazılır", () => {
    expect(applyKpiUnits("Teslimat süresi 4,2; hedef 2.", [{ label: "Teslimat süresi", unit: "gün", values: [4.2, 2] }], "tr")).toBe(
      "Teslimat süresi 4,2 gün; hedef 2 gün."
    );
  });
});

describe("POST /api/briefing (AI modu) — KPI birimi regresyonu", () => {
  it("model birimsiz yazsa da kullanıcıya %'li değer ulaşır; kanıtta olmayan sayı atılır", async () => {
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = "test-evren-key";
    process.env.EVREN_BASE_URL = "https://evren.example/v1";
    process.env.EVREN_MODEL = "qwen3.8-flash-next";
    process.env.EVREN_REASONING_EFFORT = "low";
    let prompt = "";
    global.fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
      if (!String(input).startsWith("https://evren.example/v1/")) throw new Error(`beklenmeyen ağ çağrısı: ${String(input)}`);
      prompt = (JSON.parse(String(init?.body)) as { messages: { content: string }[] }).messages[1].content;
      const refs = new Map([...prompt.matchAll(/"ref":"(E\d+)","source":"([^"]+)"/g)].map((m) => [m[2].split(" · ")[0], m[1]]));
      const caseRef = refs.get("Karar vakası (kayıt)")!;
      const riskRef = refs.get("Risk motoru (kodda hesaplanmış)")!;
      return sse(
        JSON.stringify({
          statements: [
            { slot: "risk", label: "fact", text: "İade oranı 4,8 (baz çizgi 1,02); risk motoru skoru 83/100.", sourceRefs: [caseRef, riskRef] },
            { slot: "impact", label: "inference", text: "İade oranı yükselişi aylık 12.500 TL kayıp yaratır.", sourceRefs: [caseRef] },
          ],
        })
      );
    }) as unknown as typeof fetch;

    const res = await briefing(req());
    global.fetch = originalFetch;
    expect(res.status).toBe(200);
    const body = (await res.json()) as BriefingBody;
    expect(prompt).toContain("KPI birimi (tanım): İade oranı = %");
    expect(body.executive.synthesis).toBe("llm");
    const risk = body.executive.statements.find((s) => s.slot === "risk")!;
    expect(risk.text).toMatch(/^İade oranı %4,8 \(baz çizgi %1,02\); risk motoru skoru \d+\/100\.$/);
    // 12.500 TL kanıtta yok: etki ifadesi atılır.
    expect(JSON.stringify(body)).not.toContain("12.500");
  });

  it("kayıt modu (deterministik) etki ifadesinde de birim gösterilir", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await briefing(req())).json()) as BriefingBody;
    const impact = body.executive.statements.find((s) => s.slot === "impact");
    expect(impact?.text).toContain("İade oranı değeri %4.8; baz çizgi %1.02");
  });
});
