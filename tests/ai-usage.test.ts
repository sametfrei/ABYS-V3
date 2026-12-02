import { afterEach, describe, expect, it, vi } from "vitest";
import { collectAiUsage, emptyAiUsage, mergeAiUsage, parseCredit, reportAiUsage } from "../src/lib/ai/usage";
import { evrenProvider } from "../src/lib/ai/providers/evren";
import { openAiCompatibleProvider } from "../src/lib/ai/providers/openai-compatible";
import { withModelRunLogging, type ModelRunLogger } from "../src/lib/ai/instrumented";

function sseResponse(frames: unknown[]): Response {
  const body = frames
    .map((frame) => (frame === "[DONE]" ? "data: [DONE]\n\n" : `data: ${JSON.stringify(frame)}\n\n`))
    .join("");
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );
}

const briefing = { status: "Sentetik durum.", problem: "Sentetik sorun.", action: "Sentetik aksiyon." };

function briefingStream(usage: Record<string, unknown>, model = "qwen3.8-flash-next") {
  return sseResponse([
    { model, choices: [{ delta: { content: JSON.stringify(briefing) }, finish_reason: null }] },
    { model, choices: [{ delta: {}, finish_reason: "stop" }], usage },
    "[DONE]",
  ]);
}

const ENV_KEYS = [
  "EVREN_API_KEY",
  "EVREN_BASE_URL",
  "EVREN_MODEL",
  "EVREN_REASONING_EFFORT",
  "AI_OPENAI_BASE_URL",
  "AI_OPENAI_MODEL",
  "AI_OPENAI_API_KEY",
  "AI_OPENAI_REASONING_EFFORT",
] as const;

describe("AI kullanım toplayıcı (saf)", () => {
  it("token ve krediyi toplar; kalan kredi son bildirimdir; bildirilmeyen alan null kalır", () => {
    let total = emptyAiUsage();
    total = mergeAiUsage(total, { promptTokens: 100, completionTokens: 20, creditsCharged: 0.5, creditsRemaining: 99.5 });
    total = mergeAiUsage(total, { promptTokens: 50, completionTokens: 10, reasoningTokens: 4, creditsCharged: 0.25, creditsRemaining: 99.25 });
    expect(total).toEqual({
      calls: 2,
      promptTokens: 150,
      completionTokens: 30,
      reasoningTokens: 4,
      creditsCharged: 0.75,
      creditsRemaining: 99.25,
      respondedModel: null,
    });
    expect(mergeAiUsage(emptyAiUsage(), {}).promptTokens).toBeNull();
    expect(parseCredit("0.0123")).toBe(0.0123);
    expect(parseCredit("x")).toBeNull();
    expect(parseCredit(undefined)).toBeNull();
  });

  it("bağlam dışında rapor yok sayılır; hata durumunda da toplanan kullanım döner", async () => {
    reportAiUsage({ promptTokens: 999 });
    const failed = await collectAiUsage(async () => {
      reportAiUsage({ promptTokens: 10, creditsCharged: 0.1 });
      throw new Error("model düştü");
    });
    expect(failed.ok).toBe(false);
    expect(failed.usage).toMatchObject({ calls: 1, promptTokens: 10, creditsCharged: 0.1 });
  });
});

describe("Sağlayıcı çekirdeği: düşünme eforu ve kullanım kaydı", () => {
  const originalFetch = global.fetch;
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

  afterEach(() => {
    global.fetch = originalFetch;
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it("EVREN varsayılan olarak reasoning_effort=low gönderir; kredi ve yanıtlayan model kaydedilir", async () => {
    process.env.EVREN_API_KEY = "test-key";
    process.env.EVREN_MODEL = "qwen3.8-flash-next";
    delete process.env.EVREN_REASONING_EFFORT;
    let body: Record<string, unknown> = {};
    global.fetch = vi.fn(async (_input, init) => {
      body = JSON.parse(String(init?.body));
      return briefingStream({
        prompt_tokens: 120,
        completion_tokens: 30,
        completion_tokens_details: { reasoning_tokens: 12 },
        evren: { credits_charged_cr: "0.0042", credits_remaining_cr: "99.9958", routed_model: "qwen3.8-flash-next" },
      });
    }) as typeof fetch;

    const outcome = await collectAiUsage(() =>
      evrenProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "nakit", scenario: "Sentetik test verisi." })
    );
    expect(outcome.ok).toBe(true);
    expect(body.reasoning_effort).toBe("low");
    expect(body.model).toBe("qwen3.8-flash-next");
    expect(outcome.usage).toEqual({
      calls: 1,
      promptTokens: 120,
      completionTokens: 30,
      reasoningTokens: 12,
      creditsCharged: 0.0042,
      creditsRemaining: 99.9958,
      respondedModel: "qwen3.8-flash-next",
    });
  });

  it("EVREN_MODEL tanımsızsa gerçek testlerle seçilen varsayılan model kullanılır", async () => {
    process.env.EVREN_API_KEY = "test-key";
    delete process.env.EVREN_MODEL;
    let body: Record<string, unknown> = {};
    global.fetch = vi.fn(async (_input, init) => {
      body = JSON.parse(String(init?.body));
      return briefingStream({ prompt_tokens: 1, completion_tokens: 1 });
    }) as typeof fetch;
    await evrenProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "Sentetik." });
    expect(body.model).toBe("qwen3.8-flash-next");
  });

  it("geçersiz efor değeri gönderilmez; OpenAI uyumlu profilde yalnızca açıkça ayarlanırsa gönderilir", async () => {
    process.env.EVREN_API_KEY = "test-key";
    process.env.EVREN_REASONING_EFFORT = "ultra";
    const bodies: Record<string, unknown>[] = [];
    global.fetch = vi.fn(async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return briefingStream({ prompt_tokens: 1, completion_tokens: 1 });
    }) as typeof fetch;
    await evrenProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "Sentetik." });
    expect("reasoning_effort" in bodies[0]).toBe(false);

    process.env.AI_OPENAI_BASE_URL = "https://llm.example/v1";
    process.env.AI_OPENAI_MODEL = "test-model";
    delete process.env.AI_OPENAI_REASONING_EFFORT;
    await openAiCompatibleProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "Sentetik." });
    expect("reasoning_effort" in bodies[1]).toBe(false);
    process.env.AI_OPENAI_REASONING_EFFORT = "minimal";
    await openAiCompatibleProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "Sentetik." });
    expect(bodies[2].reasoning_effort).toBe("minimal");
  });

  it("grounded Ask çağrısını ask_grounded_answer olarak ve prompt içeriği olmadan kaydeder", async () => {
    process.env.EVREN_API_KEY = "gizli-ask-anahtari";
    global.fetch = vi.fn(async () =>
      sseResponse([
        {
          choices: [{
            delta: {
              content: JSON.stringify({
                answer: "Açık sevkiyat aksiyonu gecikiyor.",
                answerSourceRefs: ["E1"],
                statements: [{
                  label: "fact",
                  text: "Sevkiyat planı 2 gündür açık.",
                  sourceRefs: ["E1"],
                }],
              }),
            },
            finish_reason: "stop",
          }],
          usage: { prompt_tokens: 90, completion_tokens: 55, total_tokens: 145 },
        },
        "[DONE]",
      ])
    ) as typeof fetch;
    const logged: Parameters<ModelRunLogger>[0][] = [];
    const provider = withModelRunLogging(evrenProvider, { orgId: "org-x", actor: "test" }, async (params) => {
      logged.push(params);
    });
    const result = await provider.answerGroundedQuestion!({
      question: "Hangi aksiyon açık?",
      evidence: [{ ref: "E1", source: "aksiyon:12345678", text: "Sevkiyat planı 2 gündür açık." }],
    });
    expect(result.statements).toHaveLength(1);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      taskType: "ask_grounded_answer",
      provider: "evren",
      outputValid: true,
      resultCount: 1,
    });
    expect(logged[0].usage).toMatchObject({ calls: 1, promptTokens: 90, completionTokens: 55 });
    expect(JSON.stringify(logged)).not.toContain("gizli-ask-anahtari");
    expect(JSON.stringify(logged)).not.toContain("Sevkiyat planı");
  });

  it("model_runs kaydı başarısız çağrıda da kullanımı içerir; API anahtarı kayda girmez", async () => {
    process.env.EVREN_API_KEY = "gizli-anahtar-degeri";
    global.fetch = vi.fn(async () =>
      sseResponse([
        { choices: [{ delta: { content: "json değil" }, finish_reason: "stop" }], usage: { prompt_tokens: 40, completion_tokens: 5, evren: { credits_charged_cr: "0.001" } } },
        "[DONE]",
      ])
    ) as typeof fetch;
    const logged: Parameters<ModelRunLogger>[0][] = [];
    const logger: ModelRunLogger = async (params) => {
      logged.push(params);
    };
    const provider = withModelRunLogging(evrenProvider, { orgId: "org-x", actor: "test" }, logger);
    await expect(
      provider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "Sentetik." })
    ).rejects.toThrow(/geçerli JSON/);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ outputValid: false, taskType: "briefing", provider: "evren" });
    expect(logged[0].usage).toMatchObject({ calls: 1, promptTokens: 40, completionTokens: 5, creditsCharged: 0.001 });
    expect(JSON.stringify(logged)).not.toContain("gizli-anahtar-degeri");
  });
});
