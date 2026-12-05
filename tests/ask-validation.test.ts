import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(
  os.tmpdir(),
  `abys-ask-validation-test-${process.pid}-${randomUUID()}`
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
const { POST: ask } = await import("../src/app/api/ask/route");

const ORG = "org-ask-validation";

function req(body: unknown, cookie?: string) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie) headers.cookie = `${SESSION_COOKIE}=${cookie}`;
  return new NextRequest("http://localhost/api/ask", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("POST /api/ask girdi doğrulaması", () => {
  let session: string;

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [
      ORG,
      "Ask Test Org",
      "aviation",
    ]);
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      ["ask-user", ORG, "ask@test.local", "Ask Kullanıcı", "ceo", hashPassword("parola-123456")]
    );
    session = await createSession("ask-user", ORG);
  });

  afterAll(async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("oturum yoksa 401 döner", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await ask(req({ question: "risk var mı?" }))).status).toBe(401);
  });

  it("sayısal question 500 değil 400 döner", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, session);
    expect((await ask(req({ question: 123 }))).status).toBe(400);
  });

  it("boş/boşluk soru 400 döner", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, session);
    const res = await ask(req({ question: "   " }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("Soru");
  });

  it("kanıtlı kayıtları EVREN ile sentezler ve model koşusunu kaydeder", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, session);
    const db = getDb();
    const signalId = randomUUID();
    await db.query(
      "INSERT INTO signals (id, org_id, sector_id, category_id, severity, title, status, payload) VALUES ($1, $2, 'aviation', 'delivery', 'warning', 'Sevkiyat planı 2 gündür açık', 'open', '{}'::jsonb)",
      [signalId, ORG]
    );

    await db.query(
      `INSERT INTO sector_focus (org_id, nace_code, scale, operating_model, priorities, updated_by)
       VALUES ($1, 'firin-unlu-mamuller', 'small', 'b2b', $2::jsonb, 'test')`,
      [ORG, JSON.stringify(["bakery-input-cost", "bakery-waste"])]
    );

    const oldPolicy = process.env.AI_POLICY;
    const oldKey = process.env.EVREN_API_KEY;
    const oldBase = process.env.EVREN_BASE_URL;
    const oldModel = process.env.EVREN_MODEL;
    const originalFetch = global.fetch;
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = "test-ask-key";
    process.env.EVREN_BASE_URL = "https://evren.example/v1";
    process.env.EVREN_MODEL = "qwen3.8-flash-next";

    global.fetch = vi.fn(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      expect(body.messages[1].content).toContain("Sevkiyat planı 2 gündür açık");
      expect(body.messages[1].content).toContain("Fırın ve unlu mamuller");
      expect(body.messages[1].content).toContain("Kurum sektör odağı");
      expect(body.messages[1].content).toContain("kind\":\"sector_profile");
      const content = JSON.stringify({
        answer: "Açık risk: sevkiyat planı iki gündür tamamlanmamış.",
        answerSourceRefs: ["E1", "E2"],
        statements: [{
          label: "fact",
          text: "Sevkiyat planı 2 gündür açık.",
          sourceRefs: ["E1"],
        }, {
          label: "fact",
          text: "Kurumun kayıtlı sektör odağı Fırın ve unlu mamullerdir.",
          sourceRefs: ["E2"],
        }],
      });
      const frames = [
        { choices: [{ delta: { content }, finish_reason: null }] },
        { choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 105, completion_tokens: 62, total_tokens: 167 } },
        "[DONE]",
      ];
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const frame of frames) {
            const line = frame === "[DONE]" ? "data: [DONE]\n\n" : "data: " + JSON.stringify(frame) + "\n\n";
            controller.enqueue(new TextEncoder().encode(line));
          }
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }) as unknown as typeof fetch;

    try {
      const response = await ask(req({ question: "Bugün açık risk nedir?" }, session));
      expect(response.status).toBe(200);
      const body = await response.json() as {
        answer: string;
        synthesis: string;
        synthesisProvider: string;
        statements: { label: string; text: string; source: string }[];
        sources: { kind: string; ref: string }[];
        answerSources: string[];
      };
      expect(body.synthesis).toBe("llm");
      expect(body.synthesisProvider).toBe("evren");
      expect(body.answer).toContain("sevkiyat planı");
      expect(body.answerSources).toContain("sinyal:" + signalId.slice(0, 8));
      expect(body.answerSources).toContain("Kurum sektör odağı · NACE firin-unlu-mamuller");
      expect(body.statements).toEqual([{
        label: "fact",
        text: "Sevkiyat planı 2 gündür açık.",
        source: "sinyal:" + signalId.slice(0, 8),
      }, {
        label: "fact",
        text: "Kurumun kayıtlı sektör odağı Fırın ve unlu mamullerdir.",
        source: "Kurum sektör odağı · NACE firin-unlu-mamuller",
      }]);
      expect(body.sources.some((source) => source.kind === "signal" && source.ref === signalId)).toBe(true);
      expect(body.sources.some((source) => source.kind === "sector_profile")).toBe(true);

      const runs = await db.query<{ task_type: string; provider: string; output_valid: boolean; prompt_tokens: number; completion_tokens: number }>(
        "SELECT task_type, provider, output_valid, prompt_tokens, completion_tokens FROM model_runs WHERE org_id = $1 AND task_type = 'ask_grounded_answer' ORDER BY created_at DESC LIMIT 1",
        [ORG]
      );
      expect(runs.rows[0]).toMatchObject({
        task_type: "ask_grounded_answer",
        provider: "evren",
        output_valid: true,
        prompt_tokens: 105,
        completion_tokens: 62,
      });
    } finally {
      global.fetch = originalFetch;
      if (oldPolicy === undefined) delete process.env.AI_POLICY; else process.env.AI_POLICY = oldPolicy;
      if (oldKey === undefined) delete process.env.EVREN_API_KEY; else process.env.EVREN_API_KEY = oldKey;
      if (oldBase === undefined) delete process.env.EVREN_BASE_URL; else process.env.EVREN_BASE_URL = oldBase;
      if (oldModel === undefined) delete process.env.EVREN_MODEL; else process.env.EVREN_MODEL = oldModel;
    }
  });

  it("P0.5: ücretli çağrılar kapalıysa EVREN'e istek gitmez; sektör kaynakları korunur", async () => {
    const db = getDb();
    const org = "org-ask-gate";
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [org, "Gate Org"]);
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      ["ask-gate-user", org, "gate@test.local", "Gate", "ceo", hashPassword("parola-123456")]
    );
    await db.query(
      `INSERT INTO sector_focus (org_id, nace_code, scale, operating_model, priorities, updated_by)
       VALUES ($1, 'firin-unlu-mamuller', 'small', 'b2b', '[]'::jsonb, 'test')`,
      [org]
    );
    const gateSession = await createSession("ask-gate-user", org);
    nextHeaders.__setTestCookie(SESSION_COOKIE, gateSession);
    const saved = { ...process.env };
    const originalFetch = global.fetch;
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
    Object.assign(process.env, {
      AI_POLICY: "EVREN_ONLY",
      EVREN_API_KEY: "test-only-not-real",
      EVREN_BASE_URL: "https://evren.example/v1",
      ABYS_AI_PAID_CALLS: "disabled",
    });
    try {
      const response = await ask(req({ question: "Sektörümüzde maliyet baskısı nedir?" }, gateSession));
      expect(response.status).toBe(200);
      const body = (await response.json()) as { synthesis: string; note?: string; sources: { kind: string; ref: string }[] };
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(body.synthesis).toBe("records");
      expect(body.note).toMatch(/Ücretli AI çağrıları/);
      expect(body.sources.some((source) => source.kind === "sector_profile" && /^S\d+$/.test(source.ref))).toBe(true);
      const runs = await db.query("SELECT 1 FROM model_runs WHERE org_id = $1", [org]);
      expect(runs.rows).toHaveLength(0);
    } finally {
      global.fetch = originalFetch;
      for (const key of ["AI_POLICY", "EVREN_API_KEY", "EVREN_BASE_URL", "ABYS_AI_PAID_CALLS"]) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });

  it("P0.5: Ask kurum başına dakikalık AI sınırına tabidir", async () => {
    const db = getDb();
    const org = "org-ask-rate";
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [org, "Rate Org"]);
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      ["ask-rate-user", org, "rate@test.local", "Rate", "ceo", hashPassword("parola-123456")]
    );
    const rateSession = await createSession("ask-rate-user", org);
    nextHeaders.__setTestCookie(SESSION_COOKIE, rateSession);
    const previous = process.env.ABYS_AI_RATE_PER_MINUTE;
    process.env.ABYS_AI_RATE_PER_MINUTE = "2";
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++) statuses.push((await ask(req({ question: "risk var mı?" }, rateSession))).status);
      expect(statuses.slice(0, 2).every((status) => status !== 429)).toBe(true);
      expect(statuses[2]).toBe(429);
    } finally {
      if (previous === undefined) delete process.env.ABYS_AI_RATE_PER_MINUTE;
      else process.env.ABYS_AI_RATE_PER_MINUTE = previous;
    }
  });

  it("2000 karakterden uzun soru 400 döner", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, session);
    expect((await ask(req({ question: "x".repeat(2001) }))).status).toBe(400);
  });
});
