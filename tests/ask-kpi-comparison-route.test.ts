import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Uçtan uca (gerçek /api/ask rotası + gerçek EVREN sağlayıcı kodu, izole PGlite,
 * sentetik veri). Ağ çağrısı yoktur: `fetch` taklit edilir ve modele giden
 * istek denetlenir. Doğrulanan: hedef ve önceki dönem gerçek KPI tanımı/serisinden
 * gelir, yüzdeler sunucuda hesaplanır ve `derived_calculation` olarak ayrı
 * işaretlenir; modelin metne yazdığı ref etiketleri kullanıcıya ulaşmaz,
 * kaynakları yapılandırılmış alanda kalır.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-ask-cmp-${process.pid}-${randomUUID()}`);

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
const { upsertDefinition } = await import("../src/lib/db/repos/kpi-registry");
const { recordKpiValues } = await import("../src/lib/db/repos/kpi-values");
const { POST: ask } = await import("../src/app/api/ask/route");

const ORG = "org-ask-cmp";
const ENV_KEYS = ["AI_POLICY", "EVREN_API_KEY", "EVREN_BASE_URL", "EVREN_MODEL", "EVREN_REASONING_EFFORT"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = global.fetch;

interface AskBody {
  answer: string;
  synthesis: string;
  answerSources?: string[];
  statements: { label: string; text: string; source: string; derived?: boolean }[];
  sources: { kind: string; ref: string; title: string }[];
  kpiComparisons?: Array<Record<string, unknown>>;
}

function req(question: string) {
  return new NextRequest("http://localhost/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question }),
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
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [ORG, "Sentetik Test AŞ"]);
  await db.query(
    "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'ceo', $5)",
    ["u-ask-cmp", ORG, "ceo@ask-cmp.test", "Sentetik CEO", hashPassword("sentetik-parola-123")]
  );
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("u-ask-cmp", ORG));
  // Yüksek iyi: kritik < uyarı < hedef. Düşük iyi: hedef < uyarı < kritik.
  await upsertDefinition({ orgId: ORG, name: "Satış", unit: "TL", target: 100000, warnThreshold: 85000, criticalThreshold: 70000, updateFrequency: "monthly" });
  await upsertDefinition({ orgId: ORG, name: "Hata oranı", unit: "%", target: 1, warnThreshold: 2.5, criticalThreshold: 4, updateFrequency: "monthly" });
  await recordKpiValues(ORG, [
    { label: "Satış", value: 70000, observedAt: "2026-10-31T12:00:00Z", period: "2026-10" },
    { label: "Satış", value: 80000, observedAt: "2026-11-30T12:00:00Z", period: "2026-11" },
    { label: "Hata oranı", value: 3, observedAt: "2026-10-31T12:00:00Z", period: "2026-10" },
    { label: "Hata oranı", value: 2, observedAt: "2026-11-30T12:00:00Z", period: "2026-11" },
  ]);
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

describe("Ask KPI karşılaştırması — gerçek rota", () => {
  it("kayıt modu: hedef tanımdan, önceki dönem seriden; hesaplar ayrı işaretli", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const res = await ask(req("Satış hedefimize göre durumumuz nedir ve önceki aya göre nasıl değişmiş?"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as AskBody;
    expect(body.synthesis).toBe("records");
    expect(body.kpiComparisons).toHaveLength(1);
    expect(body.kpiComparisons![0]).toMatchObject({
      label: "Satış",
      unit: "TL",
      seriesRef: "kpi:Satış@org",
      definitionRef: "kpi-tanım:Satış",
      target: 100000,
      targetPeriod: null,
      direction: "higher_is_better",
      targetAttainmentPct: 80,
      targetStatus: "not_met",
      absoluteChange: 10000,
      percentChange: 14.29,
      changeAssessment: "improved",
      current: { value: 80000, period: "2026-11" },
      previous: { value: 70000, period: "2026-10" },
    });
    const derived = body.statements.filter((s) => s.derived);
    expect(derived.map((s) => s.text)).toEqual([
      "Hesaplanan (sunucu, deterministik): Satış hedef gerçekleşme oranı %80 (80000 / 100000); hedef karşılanmadı.",
      "Hesaplanan (sunucu, deterministik): Satış hedefe kalan fark 20000 TL (100000 - 80000); hedef karşılanmadı.",
      "Hesaplanan (sunucu, deterministik): Satış önceki döneme göre mutlak değişim +10000 TL, yüzde değişim +%14.29; iyileşme.",
    ]);
    expect(body.statements.find((s) => s.source === "kpi-tanım:Satış")?.text).toContain("hedefi (KPI tanımı): 100000 TL");
    expect(body.sources).toContainEqual({ kind: "kpi_definition", ref: "kpi-tanım:Satış", title: "Satış · KPI tanımı (hedef)" });
  });

  it("düşük iyi KPI: hata oranı %3 → %2 iyileşmedir, hedef (%1) karşılanmadı", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await ask(req("Hata oranı önceki aya göre nasıl?"))).json()) as AskBody;
    expect(body.kpiComparisons![0]).toMatchObject({
      label: "Hata oranı",
      direction: "lower_is_better",
      absoluteChange: -1,
      percentChange: -33.33,
      changeAssessment: "improved",
      targetStatus: "not_met",
    });
  });

  it("LLM modu: türetilmiş kanıt modele ayrı türle gider; metindeki ref etiketleri kullanıcıya ulaşmaz", async () => {
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = "test-evren-key";
    process.env.EVREN_BASE_URL = "https://evren.example/v1";
    process.env.EVREN_MODEL = "qwen3.8-flash-next";
    process.env.EVREN_REASONING_EFFORT = "low";
    let prompt = "";
    let calls = 0;
    global.fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
      if (!String(input).startsWith("https://evren.example/v1/")) throw new Error(`beklenmeyen ağ çağrısı: ${String(input)}`);
      calls++;
      const sent = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      prompt = sent.messages[1].content;
      const refs = new Map([...prompt.matchAll(/"ref":"(E\d+)","source":"([^"]+)"/g)].map((m) => [m[2], m[1]]));
      const series = refs.get("kpi:Satış@org")!;
      const attainment = [...refs].find(([source]) => source.includes("+ kpi-tanım:Satış"))![1];
      return sse(
        JSON.stringify({
          answer: `Satış hedefin %80'inde (${attainment}); önceki aya göre +%14,29 arttı (${series}) (E99).`,
          answerSourceRefs: [attainment],
          statements: [
            { label: "fact", text: `Kasım satışı 80.000 TL (${series}).`, sourceRefs: [series] },
            { label: "inference", text: "Hedefin %80'i gerçekleşti.", sourceRefs: [attainment] },
          ],
        })
      );
    }) as unknown as typeof fetch;

    const res = await ask(req("Satış hedefimize göre durumumuz nedir ve önceki aya göre nasıl değişmiş?"));
    global.fetch = originalFetch;
    const body = (await res.json()) as AskBody;

    expect(calls).toBe(1);
    // Modele giden kanıt: hesaplar derived_calculation türünde ve hazır sayılarla.
    expect(prompt).toContain('"kind":"derived_calculation"');
    expect(prompt).toContain("hedef gerçekleşme oranı %80 (80000 / 100000)");
    expect(prompt).toContain("yüzde değişim +%14.29");
    expect(prompt).toContain("kind=derived_calculation");

    expect(body.synthesis).toBe("llm");
    expect(body.answer).toBe("Satış hedefin %80'inde; önceki aya göre +%14,29 arttı.");
    expect(JSON.stringify(body.answer)).not.toMatch(/\bE\d+\b/);
    for (const statement of body.statements) expect(statement.text).not.toMatch(/\(E\d+\)/);
    // İzlenebilirlik: ref'ler gerçek kaynak adlarına çözülür; geçersiz ref (E99) hiçbir yerde yok.
    expect(body.answerSources).toEqual(["hesap:Satış ← kpi:Satış@org + kpi-tanım:Satış", "kpi:Satış@org"]);
    expect(body.statements.map((s) => s.source)).toEqual(["kpi:Satış@org", "hesap:Satış ← kpi:Satış@org + kpi-tanım:Satış"]);
    expect(JSON.stringify(body)).not.toContain("E99");
    expect(body.kpiComparisons![0]).toMatchObject({ targetAttainmentPct: 80, percentChange: 14.29 });
  });
});
