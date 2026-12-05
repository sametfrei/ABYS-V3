import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ProviderStreamError,
  createChatCompletionsProvider,
  type ChatCompletionsProfile,
} from "../src/lib/ai/providers/chat-completions";
import { collectAiUsage } from "../src/lib/ai/usage";

// Tamamen offline: sahte baseUrl, sahte anahtar yok; gerçek socket testi yalnızca 127.0.0.1:0.
function profile(baseUrl = "http://mock.invalid/v1"): ChatCompletionsProfile {
  return {
    id: "evren",
    label: "EVREN",
    baseUrl: () => baseUrl,
    model: () => "test-model",
    apiKey: () => null,
    maxTokens: () => 4096,
    minTokens: 1024,
  };
}

const briefingParams = {
  companyName: "Test A.Ş.",
  sectorLabel: "Test",
  roleLabel: "CEO",
  roleFocus: "nakit",
  riskCategoryLabels: ["likidite"],
  realFindings: "Sentetik test bulgusu.",
} as never;

const enc = new TextEncoder();
const frame = (value: unknown) =>
  enc.encode(value === "[DONE]" ? "data: [DONE]\n\n" : `data: ${JSON.stringify(value)}\n\n`);

function streamResponse(start: (controller: ReadableStreamDefaultController<Uint8Array>) => void): Response {
  return new Response(new ReadableStream<Uint8Array>({ start }), {
    status: 200,
    headers: { "content-type": "text/event-stream", "x-request-id": "req-test-1" },
  });
}

function mockFetch(impl: () => Promise<Response>) {
  const fn = vi.fn(impl);
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

function failureLogs(warn: ReturnType<typeof vi.spyOn>): Record<string, unknown>[] {
  return warn.mock.calls
    .map((call: unknown[]) => String(call[0]))
    .filter((line: string) => line.startsWith("[evren-stream-failure] "))
    .map((line: string) => JSON.parse(line.slice("[evren-stream-failure] ".length)) as Record<string, unknown>);
}

function successLog(info: ReturnType<typeof vi.spyOn>): Record<string, unknown> {
  const line = info.mock.calls
    .map((call: unknown[]) => String(call[0]))
    .find((l: string) => l.startsWith("[evren-stream-diagnostic] "));
  expect(line).toBeDefined();
  return JSON.parse(String(line).slice("[evren-stream-diagnostic] ".length)) as Record<string, unknown>;
}

async function catchError(promise: Promise<unknown>): Promise<ProviderStreamError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(ProviderStreamError);
    return err as ProviderStreamError;
  }
  throw new Error("hata bekleniyordu");
}

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("chat-completions stream transport diagnostics", () => {
  it("normal SSE with usage and [DONE] succeeds with usageMissing=false", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const fetchFn = mockFetch(async () =>
      streamResponse((c) => {
        c.enqueue(frame({ choices: [{ delta: { reasoning: "düşün" }, finish_reason: null }] }));
        c.enqueue(frame({ choices: [{ delta: { content: "Brifing metni." }, finish_reason: null }] }));
        c.enqueue(frame({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
        c.enqueue(frame("[DONE]"));
        c.close();
      })
    );
    const result = await collectAiUsage(() =>
      createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams)
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe("Brifing metni.");
    expect(result.usage.promptTokens).toBe(10);
    const log = successLog(info);
    expect(log.usageMissing).toBe(false);
    expect(log.sawDone).toBe(true);
    expect(log.bytes).toBeGreaterThan(0);
    expect(typeof log.elapsedMs).toBe("number");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("missing usage event with [DONE] succeeds, usageMissing=true and usage fields stay null", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const fetchFn = mockFetch(async () =>
      streamResponse((c) => {
        c.enqueue(frame({ choices: [{ delta: { content: "Metin." }, finish_reason: null }] }));
        c.enqueue(frame("[DONE]"));
        c.close();
      })
    );
    const result = await collectAiUsage(() =>
      createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams)
    );
    expect(result.ok).toBe(true);
    expect(result.usage.promptTokens).toBeNull();
    expect(result.usage.completionTokens).toBeNull();
    expect(successLog(info).usageMissing).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("TypeError terminated with UND_ERR_SOCKET cause mid-stream -> socket_closed with diagnostics", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchFn = mockFetch(async () =>
      streamResponse((c) => {
        c.enqueue(frame({ choices: [{ delta: { reasoning: "uzun düşünme" }, finish_reason: null }] }));
        c.enqueue(frame({ choices: [{ delta: { content: "{\"kısmi\":" }, finish_reason: null }] }));
        setTimeout(() =>
          c.error(
            new TypeError("terminated", {
              cause: { name: "SocketError", code: "UND_ERR_SOCKET", message: "other side closed", socket: { bytesRead: 4321 } },
            })
          )
        );
      })
    );
    const err = await catchError(createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams));
    expect(err.kind).toBe("socket_closed");
    expect(err.message.startsWith("EVREN yanıt akışı okunamadı: terminated")).toBe(true);
    expect((err.cause as TypeError).message).toBe("terminated");
    expect(err.diagnostic).toMatchObject({
      causeCode: "UND_ERR_SOCKET",
      causeName: "SocketError",
      socketBytesRead: 4321,
      chunks: 2,
      lastEventKind: "content",
      sawDone: false,
      responseHeaders: { "x-request-id": "req-test-1", "content-type": "text/event-stream" },
    });
    expect(err.diagnostic.bytes as number).toBeGreaterThan(0);
    expect(typeof err.diagnostic.elapsedMs).toBe("number");
    expect(failureLogs(warn)[0]).toMatchObject({ kind: "socket_closed", causeCode: "UND_ERR_SOCKET" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("socket error after a usage event still reports that usage exactly once", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchFn = mockFetch(async () =>
      streamResponse((c) => {
        c.enqueue(frame({ choices: [{ delta: { content: "{\"kısmi\":" }, finish_reason: null }] }));
        c.enqueue(
          frame({
            choices: [],
            usage: {
              prompt_tokens: 13,
              completion_tokens: 21,
              completion_tokens_details: { reasoning_tokens: 8 },
              evren: { credits_charged_cr: "0.004" },
            },
          })
        );
        setTimeout(() => c.error(new TypeError("terminated", { cause: { code: "UND_ERR_SOCKET" } })));
      })
    );
    const result = await collectAiUsage(() =>
      createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams)
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(ProviderStreamError);
      expect((result.error as ProviderStreamError).kind).toBe("socket_closed");
    }
    expect(result.usage).toMatchObject({
      calls: 1,
      promptTokens: 13,
      completionTokens: 21,
      reasoningTokens: 8,
      creditsCharged: 0.004,
      creditsRemaining: null,
      respondedModel: null,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("TimeoutError DOMException in stream -> kind timeout with the existing timeout message", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchFn = mockFetch(async () =>
      streamResponse((c) => {
        c.enqueue(frame({ choices: [{ delta: { reasoning: "x" }, finish_reason: null }] }));
        setTimeout(() => c.error(new DOMException("The operation was aborted due to timeout", "TimeoutError")));
      })
    );
    const err = await catchError(createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams));
    expect(err.kind).toBe("timeout");
    expect(err.message).toBe(
      "EVREN yanıt akışı zaman aşımına uğradı. İsteği daha küçük bir analiz dilimine bölerek tekrar deneyin."
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("clean close after partial content without [DONE]/finish -> kind incomplete", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const fetchFn = mockFetch(async () =>
      streamResponse((c) => {
        c.enqueue(frame({ choices: [{ delta: { content: "Kesik met" }, finish_reason: null }] }));
        c.close();
      })
    );
    const err = await catchError(createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams));
    expect(err.kind).toBe("incomplete");
    expect(err.diagnostic).toMatchObject({ sawDone: false, finishReason: null, lastEventKind: "content" });
    expect(failureLogs(warn)[0]).toMatchObject({ kind: "incomplete" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("cancellation failure on the error path does not mask the original cause", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(frame({ choices: [{ delta: { content: "a" }, finish_reason: null }] }));
        setTimeout(() => c.error(new TypeError("terminated", { cause: { code: "UND_ERR_SOCKET" } })));
      },
    });
    const response = new Response(body, { status: 200 });
    const realGetReader = body.getReader.bind(body);
    Object.defineProperty(response, "body", {
      value: {
        getReader: () => {
          const reader = realGetReader();
          reader.cancel = () => Promise.reject(new Error("cancel failed"));
          return reader;
        },
      },
    });
    const fetchFn = mockFetch(async () => response);
    const err = await catchError(createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams));
    expect(err.kind).toBe("socket_closed");
    expect((err.cause as Error).message).toBe("terminated");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("pre-header fetch rejection logs the transport code (ECONNRESET)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchFn = mockFetch(async () => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
    });
    const err = await catchError(createChatCompletionsProvider(profile()).generateDailyBriefing(briefingParams));
    expect(err.kind).toBe("unknown");
    expect(err.message).toBe("EVREN LLM API'ye ulaşılamadı: fetch failed");
    expect(failureLogs(warn)[0]).toMatchObject({ phase: "request", causeCode: "ECONNRESET" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  describe("real local TCP socket (127.0.0.1, port 0)", () => {
    let server: Server | undefined;
    afterEach(async () => {
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
      server = undefined;
    });

    it("server destroying the socket mid-stream yields undici TypeError terminated with cause.code UND_ERR_SOCKET", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      server = createServer((_req, res) => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(frame({ choices: [{ delta: { reasoning: "düşün" }, finish_reason: null }] }));
        res.write(frame({ choices: [{ delta: { content: "{\"kısmi\":" }, finish_reason: null }] }));
        setTimeout(() => res.socket?.destroy(), 50);
      });
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", () => resolve()));
      const { port } = server.address() as AddressInfo;
      expect([3100, 3101, 3102, 3103]).not.toContain(port);

      const realFetch = originalFetch;
      const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input).startsWith(`http://127.0.0.1:${port}/`)).toBe(true);
        return realFetch(input, init);
      });
      global.fetch = fetchFn as unknown as typeof fetch;

      const err = await catchError(
        createChatCompletionsProvider(profile(`http://127.0.0.1:${port}/v1`)).generateDailyBriefing(briefingParams)
      );
      const cause = err.cause as { name?: string; message?: string; cause?: { code?: string } };
      expect(cause.name).toBe("TypeError");
      expect(cause.message).toBe("terminated");
      expect(cause.cause?.code).toBe("UND_ERR_SOCKET");
      expect(err.kind).toBe("socket_closed");
      expect(err.diagnostic.causeCode).toBe("UND_ERR_SOCKET");
      expect(err.diagnostic.bytes as number).toBeGreaterThan(0);
      expect(failureLogs(warn)[0]).toMatchObject({ kind: "socket_closed", causeCode: "UND_ERR_SOCKET" });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });
  });
});
