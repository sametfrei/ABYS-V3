import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AiGateError,
  ProviderCapacityError,
  aiGateConfig,
  aiGateSnapshot,
  noteProviderCapacity,
  PUBLIC_DEMO_ORG_ID,
  publicUsageLast24h,
  resetAiGateForTests,
  runThroughAiGate,
} from "../src/lib/ai/gate";
import { withAiGate, withModelRunLogging } from "../src/lib/ai/instrumented";
import { createChatCompletionsProvider } from "../src/lib/ai/providers/chat-completions";
import type { AiProvider } from "../src/lib/ai/provider";

const free = { calls: 0, credits: 0 };
const usage = (u = free) => async () => u;

beforeEach(() => resetAiGateForTests());
afterEach(() => vi.unstubAllGlobals());

describe("P0.5 — AI kapısı", () => {
  it("varsayılanlar: eşzamanlılık 2, bütçe 300 çağrı, ücretli açık", () => {
    expect(aiGateConfig({})).toMatchObject({ maxConcurrency: 2, dailyCallBudget: 300, paidCallsEnabled: true, dailyCreditBudget: null });
    expect(aiGateConfig({ ABYS_AI_MAX_CONCURRENCY: "99" }).maxConcurrency).toBe(8);
  });

  it("ücretli çağrı anahtarı kapalıyken sağlayıcıya hiç gidilmez", async () => {
    const call = vi.fn(async () => "x");
    await expect(
      runThroughAiGate({ orgId: "o", providerId: "evren" }, { usageLast24h: usage(), env: { ABYS_AI_PAID_CALLS: "disabled" } }, call)
    ).rejects.toMatchObject({ reason: "paid_disabled" });
    expect(call).not.toHaveBeenCalled();
  });

  it("deterministik ve yerel sağlayıcı kapıdan etkilenmez", async () => {
    const call = vi.fn(async () => "ok");
    const env = { ABYS_AI_PAID_CALLS: "disabled" };
    await expect(runThroughAiGate({ orgId: "o", providerId: "deterministic" }, { usageLast24h: usage(), env }, call)).resolves.toBe("ok");
    await expect(runThroughAiGate({ orgId: "o", providerId: "ollama" }, { usageLast24h: usage(), env }, call)).resolves.toBe("ok");
  });

  it("24 saatlik çağrı ve kredi bütçesi aşılınca çağrı yapılmaz", async () => {
    const call = vi.fn(async () => "x");
    await expect(
      runThroughAiGate({ orgId: "o", providerId: "evren" }, { usageLast24h: usage({ calls: 300, credits: 0 }), env: {} }, call)
    ).rejects.toMatchObject({ reason: "budget_calls" });
    await expect(
      runThroughAiGate(
        { orgId: "o", providerId: "evren" },
        { usageLast24h: usage({ calls: 1, credits: 50 }), env: { ABYS_AI_DAILY_CREDIT_BUDGET: "50" } },
        call
      )
    ).rejects.toMatchObject({ reason: "budget_credits" });
    expect(call).not.toHaveBeenCalled();
  });

  it("eşzamanlı en fazla 2 çağrı; kuyruk zaman aşımında reddedilir", async () => {
    let active = 0;
    let peak = 0;
    const release: Array<() => void> = [];
    const slow = () =>
      new Promise<string>((resolve) => {
        active += 1;
        peak = Math.max(peak, active);
        release.push(() => {
          active -= 1;
          resolve("done");
        });
      });
    const deps = { usageLast24h: usage(), env: { ABYS_AI_QUEUE_TIMEOUT_MS: "40" } };
    const a = runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, slow);
    const b = runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, slow);
    const c = runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, slow);
    await expect(c).rejects.toMatchObject({ reason: "concurrency" });
    expect(peak).toBe(2);
    release.forEach((r) => r());
    await expect(Promise.all([a, b])).resolves.toEqual(["done", "done"]);
    expect(aiGateSnapshot().active).toBe(0);
  });

  it("bekleyen çağrı yer açılınca çalışır", async () => {
    let releaseFirst!: () => void;
    const deps = { usageLast24h: usage(), env: { ABYS_AI_MAX_CONCURRENCY: "1" } };
    const first = runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, () => new Promise<string>((r) => (releaseFirst = () => r("1"))));
    const second = runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, async () => "2");
    await new Promise((r) => setTimeout(r, 5));
    expect(aiGateSnapshot()).toMatchObject({ active: 1, queued: 1 });
    releaseFirst();
    await expect(Promise.all([first, second])).resolves.toEqual(["1", "2"]);
  });

  it("429 sonrası üstel geri çekilme: sonraki çağrı sağlayıcıya gitmez, süre dolunca gider", async () => {
    let t = 1_000_000;
    const deps = { usageLast24h: usage(), env: {}, now: () => t };
    await expect(
      runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, async () => {
        throw new ProviderCapacityError("evren", 429, "HTTP 429");
      })
    ).rejects.toBeInstanceOf(ProviderCapacityError);
    const call = vi.fn(async () => "ok");
    await expect(runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, call)).rejects.toMatchObject({ reason: "provider_backoff" });
    expect(call).not.toHaveBeenCalled();
    t += 31_000;
    await expect(runThroughAiGate({ orgId: "o", providerId: "evren" }, deps, call)).resolves.toBe("ok");
  });

  it("kapı reddi model koşusu olarak kaydedilmez ve sağlayıcıyı çağırmaz", async () => {
    const answerGroundedQuestion = vi.fn(async () => ({ answer: "a", answerSourceRefs: [], statements: [] }));
    const provider = { id: "evren", answerGroundedQuestion } as unknown as AiProvider;
    const logger = vi.fn(async () => {});
    const gated = withAiGate(withModelRunLogging(provider, { orgId: "o" }, logger), { orgId: "o" }, {
      usageLast24h: usage({ calls: 999, credits: 0 }),
    });
    await expect(gated.answerGroundedQuestion!({ question: "q", evidence: [] })).rejects.toBeInstanceOf(AiGateError);
    expect(answerGroundedQuestion).not.toHaveBeenCalled();
    expect(logger).not.toHaveBeenCalled();
  });
});

describe("P0.5 — sağlayıcı 429'da hızlı tekrar denemez", () => {
  it("teşhisten sonra seçenek üretimi 429 alırsa ikinci (kompakt) deneme yapılmaz", async () => {
    const sse = (content: string) =>
      new Response(
        `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sse("{}"))
      .mockResolvedValue(new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createChatCompletionsProvider({
      id: "test-paid",
      label: "TEST",
      baseUrl: () => "http://llm.invalid/v1",
      model: () => "m",
      apiKey: () => null,
      maxTokens: () => 4096,
      minTokens: 1024,
    });
    await expect(
      provider.analyzeDecisionCases({
        sectorLabel: "Genel",
        riskCategories: [{ id: "r", label: "Risk", sources: ["kayıt"] }],
        constraints: "",
        decisionMemory: "",
        domainKnowledge: "",
        data: "Nakit 100",
      })
    ).rejects.toThrow(/429/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("P0.5 — kapı atlanamaz", () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
  }

  it("ham sağlayıcıyı yalnızca AI katmanı alır (rotalar getLoggedProvider/getGated* kullanır)", () => {
    const root = path.resolve(__dirname, "../src");
    const offenders = files(root).filter((file) => {
      const rel = path.relative(root, file);
      if (rel === path.join("lib", "ai", "provider.ts") || rel === path.join("lib", "ai", "instrumented.ts")) return false;
      if (rel.startsWith(path.join("lib", "ai", "providers"))) return false;
      const src = readFileSync(file, "utf8");
      return (
        /\bgetActiveProvider\b|\bevrenProvider\b|\bgeminiProvider\b|\bopenAiCompatibleProvider\b|createChatCompletionsProvider\(/.test(src) ||
        [...src.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'][^"']*\/providers\/[^"']+["']|import\(\s*["'][^"']*\/providers\/[^"']+["']\s*\)\s*;?[^\n]*?\{([^}]*)\}/g)].some(
          (m) => /\b\w*Provider\b/.test(m[1] ?? m[2] ?? "")
        )
      );
    });
    expect(offenders).toEqual([]);
  });

  it("kuyruk sonrası yeniden denetim oturumsuz çağrıyı iki kez saymaz (yük altında saat ilerler)", async () => {
    // Gerileme: tam pakette yük altında 1 ms ilerleyince yeniden denetim sayaca
    // ikinci kayıt ekliyor, bütçe 2 iken ikinci çağrı reddediliyordu.
    let t = 1_000_000;
    const clock = () => (t += 1);
    const env = { ABYS_AI_PUBLIC_DAILY_CALL_BUDGET: "2" };
    const deps = { usageLast24h: publicUsageLast24h(env, clock), env, now: clock };
    const call = vi.fn(async () => "ok");
    await runThroughAiGate({ orgId: "public-demo", providerId: "evren" }, deps, call);
    await runThroughAiGate({ orgId: "public-demo", providerId: "evren" }, deps, call);
    await expect(runThroughAiGate({ orgId: "public-demo", providerId: "evren" }, deps, call)).rejects.toMatchObject({ reason: "budget_calls" });
    expect(call).toHaveBeenCalledTimes(2);
    expect(globalThis.__abysAiPublicCalls).toHaveLength(2);
  });

  it("oturumsuz çağrılar süreç içi genel bütçeye tabidir", async () => {
    const env = { ABYS_AI_PUBLIC_DAILY_CALL_BUDGET: "2" };
    const deps = { usageLast24h: publicUsageLast24h(env), env };
    const call = vi.fn(async () => "ok");
    await runThroughAiGate({ orgId: "public-demo", providerId: "evren" }, deps, call);
    await runThroughAiGate({ orgId: "public-demo", providerId: "evren" }, deps, call);
    await expect(runThroughAiGate({ orgId: "public-demo", providerId: "evren" }, deps, call)).rejects.toMatchObject({ reason: "budget_calls" });
    expect(call).toHaveBeenCalledTimes(2);
    // Bütçe doluyken gelen denemeler sayacı büyütmez.
    for (let i = 0; i < 5; i++) {
      await runThroughAiGate({ orgId: "public-demo", providerId: "evren" }, deps, call).catch(() => {});
    }
    expect(globalThis.__abysAiPublicCalls).toHaveLength(2);
  });

  it("ardışık 429'da geri çekilme iki katına çıkar ve 10 dakikada sınırlanır", () => {
    let t = 0;
    const delays: number[] = [];
    for (let i = 0; i < 8; i++) {
      noteProviderCapacity("evren", t);
      const until = aiGateSnapshot().backoff.find((b) => b.id === "evren")!.until;
      delays.push(until - t);
      t = until;
    }
    expect(delays.slice(0, 4)).toEqual([30_000, 60_000, 120_000, 240_000]);
    expect(Math.max(...delays)).toBe(600_000);
  });
});

describe("P0.5 sertleştirme — kurulum tavanı, uçuştaki çağrılar, ret sayaçları", () => {
  beforeEach(() => resetAiGateForTests());

  it("kurulum geneli tavan dolunca budget_global ile reddeder ve sayaç artar", async () => {
    const env = { ABYS_AI_GLOBAL_DAILY_CALL_BUDGET: "10" };
    const deps = { usageLast24h: async () => ({ calls: 0, credits: 0 }), globalUsageLast24h: async () => 10, env };
    await expect(runThroughAiGate({ orgId: "o1", providerId: "evren" }, deps, async () => "x")).rejects.toMatchObject({ reason: "budget_global" });
    expect(aiGateSnapshot().rejections.budget_global).toBe(1);
  });

  it("uçuştaki çağrılar kurum bütçesine sayılır (eşzamanlı aşım yok)", async () => {
    const env = { ABYS_AI_DAILY_CALL_BUDGET: "2", ABYS_AI_MAX_CONCURRENCY: "4" };
    const deps = { usageLast24h: async () => ({ calls: 0, credits: 0 }), env };
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const a = runThroughAiGate({ orgId: "o2", providerId: "evren" }, deps, async () => hold);
    const b = runThroughAiGate({ orgId: "o2", providerId: "evren" }, deps, async () => hold);
    await new Promise((r) => setTimeout(r, 0));
    await expect(runThroughAiGate({ orgId: "o2", providerId: "evren" }, deps, async () => undefined)).rejects.toMatchObject({ reason: "budget_calls" });
    // Başka kurum etkilenmez.
    await expect(runThroughAiGate({ orgId: "o3", providerId: "evren" }, deps, async () => "ok")).resolves.toBe("ok");
    release();
    await Promise.all([a, b]);
  });

  it("kuyrukta bekleyen çağrı slot alınca bütçeyi yeniden denetler", async () => {
    let t = 0;
    let used = 0;
    const env = { ABYS_AI_DAILY_CALL_BUDGET: "1", ABYS_AI_MAX_CONCURRENCY: "1" };
    const deps = { usageLast24h: async () => ({ calls: used, credits: 0 }), now: () => t, env };
    let release!: () => void;
    const first = runThroughAiGate({ orgId: "o4", providerId: "evren" }, deps, () => new Promise<void>((r) => (release = r)));
    await new Promise((r) => setTimeout(r, 0));
    // İkinci çağrı, ilki uçuştayken kuyrukta değil bütçede reddedilir; uçuştaki çağrı sayılır.
    await expect(runThroughAiGate({ orgId: "o4", providerId: "evren" }, deps, async () => "x")).rejects.toMatchObject({ reason: "budget_calls" });
    t = 5;
    used = 1;
    release();
    await first;
    expect(aiGateSnapshot().rejections.budget_calls).toBe(1);
  });
});

describe("M5 — oturumsuz demo havuzu kurum kapasitesini tüketmez", () => {
  beforeEach(() => resetAiGateForTests());

  it("anonim çağrılar dolu olsa bile kurum çağrısı slot alır; anonim fazlası hızla reddedilir", async () => {
    const env = { ABYS_AI_MAX_CONCURRENCY: "1", ABYS_AI_PUBLIC_MAX_CONCURRENCY: "1", ABYS_AI_PUBLIC_QUEUE_TIMEOUT_MS: "0" };
    const deps = { usageLast24h: async () => ({ calls: 0, credits: 0 }), env };
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const anon = runThroughAiGate({ orgId: PUBLIC_DEMO_ORG_ID, providerId: "evren" }, deps, () => hold);
    await new Promise((r) => setTimeout(r, 0));
    expect(aiGateSnapshot().publicActive).toBe(1);
    // İkinci anonim çağrı bekletilmeden reddedilir.
    await expect(runThroughAiGate({ orgId: PUBLIC_DEMO_ORG_ID, providerId: "evren" }, deps, async () => "x")).rejects.toMatchObject({ reason: "concurrency" });
    // Kurum çağrısı etkilenmez.
    await expect(runThroughAiGate({ orgId: "org-a", providerId: "evren" }, deps, async () => "ok")).resolves.toBe("ok");
    release();
    await anon;
    expect(aiGateSnapshot().publicActive).toBe(0);
  });

  it("anonim demo çağrıları kurulum geneli tavana sayılır", async () => {
    globalThis.__abysAiPublicCalls = [Date.now(), Date.now()];
    const env = { ABYS_AI_GLOBAL_DAILY_CALL_BUDGET: "5" };
    const deps = { usageLast24h: async () => ({ calls: 0, credits: 0 }), globalUsageLast24h: async () => 3, env };
    await expect(runThroughAiGate({ orgId: "org-b", providerId: "evren" }, deps, async () => "x")).rejects.toMatchObject({ reason: "budget_global" });
  });
});
