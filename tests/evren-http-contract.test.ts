import { afterEach, describe, expect, it, vi } from "vitest";
import { evrenProvider } from "../src/lib/ai/providers/evren";
import { ProviderCapacityError } from "../src/lib/ai/gate";

/**
 * EVREN HTTP sözleşmesi (sahte uç nokta; gerçek ağ çağrısı yok):
 * 401/403 → erişim hatası, 429/503 → ProviderCapacityError (geri çekilme, başka modele geçmez),
 * 5xx → genel hata. Hata mesajı, sağlayıcının yanıtta geri yansıttığı API anahtarını taşımaz.
 */
const KEY = "sk-test-evren-0123456789abcdef";
const ENV = ["EVREN_API_KEY", "EVREN_BASE_URL", "EVREN_MODEL", "AI_POLICY"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const originalFetch = global.fetch;

function respond(status: number, body: unknown) {
  process.env.EVREN_API_KEY = KEY;
  process.env.EVREN_BASE_URL = "https://evren.example/v1";
  process.env.EVREN_MODEL = "qwen3.8-flash-next";
  const calls: string[] = [];
  global.fetch = vi.fn(async (input: unknown) => {
    calls.push(String(input));
    if (!String(input).startsWith("https://evren.example/v1/")) throw new Error("beklenmeyen ağ çağrısı");
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return calls;
}

const briefing = () =>
  evrenProvider.generateDailyBriefing({ companyName: "Test AŞ", sectorLabel: "Üretim", roleLabel: "CEO", roleFocus: "Genel", riskCategoryLabels: [] });

afterEach(() => {
  global.fetch = originalFetch;
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("EVREN HTTP sözleşmesi", () => {
  it.each([401, 403])("HTTP %i → erişim reddi; yansıtılan anahtar mesajda yok", async (status) => {
    respond(status, { error: { message: `Incorrect API key provided: ${KEY}` } });
    const err = (await briefing().catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ProviderCapacityError);
    expect(err.message).toContain(`HTTP ${status}`);
    expect(err.message).not.toContain(KEY);
    expect(err.message).not.toContain("0123456789abcdef");
  });

  it.each([429, 503])("HTTP %i → ProviderCapacityError; tek çağrı, başka modele geçilmez", async (status) => {
    const calls = respond(status, { error: "rate limited" });
    const err = await briefing().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderCapacityError);
    expect((err as ProviderCapacityError).status).toBe(status);
    expect(calls).toHaveLength(1);
  });

  it("HTTP 500 → genel hata; JSON olmayan gövde kısaltılır ve anahtar sızmaz", async () => {
    respond(500, `<html>upstream failure ${KEY} ${"x".repeat(2000)}</html>`);
    const err = (await briefing().catch((e: unknown) => e)) as Error;
    expect(err.message).toContain("HTTP 500");
    expect(err.message).not.toContain(KEY);
    expect(err.message.length).toBeLessThan(1000);
  });
});
