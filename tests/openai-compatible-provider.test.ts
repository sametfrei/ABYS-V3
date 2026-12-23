import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openAiCompatibleProvider,
  readOpenAiCompatibleConfig,
} from "../src/lib/ai/providers/openai-compatible";
import { describeAiProviderConfig } from "../src/lib/operations/status";

/**
 * Genel OpenAI uyumlu sağlayıcı — tamamen sahte fetch ile; hiçbir canlı
 * servise istek gönderilmez.
 */
function sseResponse(frames: unknown[]): Response {
  const body = frames
    .map((frame) => (frame === "[DONE]" ? "data: [DONE]\n\n" : `data: ${JSON.stringify(frame)}\n\n`))
    .join("");
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

const KEYS = ["AI_OPENAI_BASE_URL", "AI_OPENAI_MODEL", "AI_OPENAI_API_KEY", "AI_OPENAI_MAX_TOKENS", "AI_POLICY"];
const saved: Record<string, string | undefined> = {};
const originalFetch = global.fetch;

beforeEach(() => {
  for (const key of KEYS) saved[key] = process.env[key];
  for (const key of KEYS) delete process.env[key];
});

afterEach(() => {
  global.fetch = originalFetch;
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe("bağlantı kopması", () => {
  const failing = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) });
  const ask = () => openAiCompatibleProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "y", locale: "tr" } as never);
  beforeEach(() => {
    process.env.AI_OPENAI_BASE_URL = "https://llm.example.com/v1";
    process.env.AI_OPENAI_MODEL = "m";
    process.env.AI_OPENAI_API_KEY = "sk-test-not-real";
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("sunucuya hiç ulaşılamadıysa bir kez yeniden dener", async () => {
    const mock = vi.fn()
      .mockRejectedValueOnce(failing("ECONNREFUSED"))
      .mockResolvedValueOnce(sseResponse([{ choices: [{ delta: { content: '{"status":"tamam","problem":"p","action":"a"}' }, finish_reason: "stop" }] }, "[DONE]"]));
    global.fetch = mock as never;
    expect(JSON.stringify(await ask())).toContain("tamam");
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("ikinci deneme de başarısızsa durur; istek gitmiş olabilecek kopmada hiç yinelemez (çift ücret yok)", async () => {
    const down = vi.fn().mockRejectedValue(failing("ENOTFOUND"));
    global.fetch = down as never;
    await expect(ask()).rejects.toThrow(/ulaşılamadı/);
    expect(down).toHaveBeenCalledTimes(2);
    for (const code of ["ECONNRESET", "UND_ERR_SOCKET"]) {
      const cut = vi.fn().mockRejectedValue(failing(code));
      global.fetch = cut as never;
      await expect(ask()).rejects.toThrow();
      expect(cut).toHaveBeenCalledTimes(1);
    }
  });
});

describe("OpenAI uyumlu sağlayıcı", () => {
  it("yapılandırılmış uç nokta ve modelle yapılandırılmış çıktı ister; EVREN'e gitmez", async () => {
    process.env.AI_OPENAI_BASE_URL = "https://llm.example.com/v1/";
    process.env.AI_OPENAI_MODEL = "kurum-model-1";
    process.env.AI_OPENAI_API_KEY = "sk-test-not-real";
    const expected = { status: "Durum", problem: "Sorun", action: "Aksiyon" };
    let url = "";
    let headers: Headers | undefined;
    let body: Record<string, unknown> | undefined;
    global.fetch = vi.fn(async (input, init) => {
      url = String(input);
      headers = new Headers(init?.headers);
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return sseResponse([
        { choices: [{ delta: { content: JSON.stringify(expected) }, finish_reason: "stop" }] },
        "[DONE]",
      ]);
    }) as unknown as typeof fetch;

    const result = await openAiCompatibleProvider.generateBriefing({
      roleLabel: "CEO",
      roleFocus: "Strateji",
      scenario: "Test",
    });

    expect(result).toEqual(expected);
    expect(url).toBe("https://llm.example.com/v1/chat/completions");
    expect(url).not.toContain("evren");
    expect(headers?.get("Authorization")).toBe("Bearer sk-test-not-real");
    expect(body?.model).toBe("kurum-model-1");
    expect((body?.response_format as { type: string }).type).toBe("json_schema");
    const messages = body?.messages as { role: string; content: string }[];
    expect(messages[0].content).toContain("güvenilmeyen VERİ");
    expect(openAiCompatibleProvider.id).toBe("openai_compatible");
  });

  it("İngilizce locale istendiğinde brifing alanlarını İngilizce üretmesini ister", async () => {
    process.env.AI_OPENAI_BASE_URL = "https://llm.example.com/v1";
    process.env.AI_OPENAI_MODEL = "test-model";
    let prompt = "";
    global.fetch = vi.fn(async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      prompt = request.messages.map((message) => message.content).join("\n");
      return sseResponse([
        { choices: [{ delta: { content: JSON.stringify({ status: "Status", problem: "Problem", action: "Action" }) }, finish_reason: "stop" }] },
        "[DONE]",
      ]);
    }) as unknown as typeof fetch;

    const result = await openAiCompatibleProvider.generateBriefing({
      roleLabel: "CEO",
      roleFocus: "Strategy",
      scenario: "Revenue is falling.",
      locale: "en",
    });

    expect(result).toEqual({ status: "Status", problem: "Problem", action: "Action" });
    expect(prompt).toContain("Write all three fields in English.");
    expect(prompt).not.toContain("Türkçe yaz.");
  });

  it("anahtar yoksa Authorization başlığı göndermez (yerel sunucular)", async () => {
    process.env.AI_OPENAI_BASE_URL = "http://127.0.0.1:8000/v1";
    process.env.AI_OPENAI_MODEL = "yerel-model";
    let headers: Headers | undefined;
    global.fetch = vi.fn(async (_input, init) => {
      headers = new Headers(init?.headers);
      return sseResponse([{ choices: [{ delta: { content: "Metin" }, finish_reason: "stop" }] }, "[DONE]"]);
    }) as unknown as typeof fetch;
    await openAiCompatibleProvider.generateDailyBriefing({
      companyName: "A",
      sectorLabel: "B",
      roleLabel: "CEO",
      roleFocus: "C",
      riskCategoryLabels: [],
    });
    expect(headers?.has("Authorization")).toBe(false);
  });

  it("model tanımlı değilse istek göndermeden açık hata verir (model adı uydurulmaz)", async () => {
    process.env.AI_OPENAI_BASE_URL = "https://llm.example.com/v1";
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      openAiCompatibleProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "y" })
    ).rejects.toThrow(/AI_OPENAI_MODEL tanımlı değil/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("HTTP hatalarını sağlayıcı etiketiyle raporlar", async () => {
    process.env.AI_OPENAI_BASE_URL = "https://llm.example.com/v1";
    process.env.AI_OPENAI_MODEL = "m";
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: "invalid model" } }), { status: 404 })
    ) as unknown as typeof fetch;
    await expect(
      openAiCompatibleProvider.generateBriefing({ roleLabel: "CEO", roleFocus: "x", scenario: "y" })
    ).rejects.toThrow(/OpenAI uyumlu sağlayıcı LLM API hatası \(HTTP 404\): invalid model/);
  });

  it("operasyon durumu eksik yapılandırmayı açıkça söyler, anahtar değerini döndürmez", () => {
    expect(readOpenAiCompatibleConfig({})).toEqual({ baseUrl: null, model: null, apiKeyConfigured: false });
    const missing = describeAiProviderConfig({}, "OPENAI_COMPATIBLE");
    expect(missing.configured).toBe(false);
    expect(missing.issue).toMatch(/AI_OPENAI_BASE_URL ve AI_OPENAI_MODEL/);
    const ok = describeAiProviderConfig(
      { AI_OPENAI_BASE_URL: "https://x/v1", AI_OPENAI_MODEL: "m", AI_OPENAI_API_KEY: "sk-secret-123" },
      "OPENAI_COMPATIBLE"
    );
    expect(ok.configured).toBe(true);
    expect(ok.providers[0]).toMatchObject({ id: "openai_compatible", model: "m", credentialConfigured: true });
    expect(JSON.stringify(ok)).not.toContain("sk-secret-123");
  });
});
