import { afterEach, describe, expect, it } from "vitest";
import { aiRateLimitPerMinute, enforceAiRate } from "@/lib/ai/rate";
import { resetRateLimits } from "@/lib/rate-limit";

afterEach(() => {
  delete process.env.ABYS_AI_RATE_PER_MINUTE;
  resetRateLimits();
});

describe("Oturumlu AI hız sınırı", () => {
  it("varsayılan 30/dk; ortamdan güvenli aralıkta ayarlanır", () => {
    expect(aiRateLimitPerMinute({})).toBe(30);
    expect(aiRateLimitPerMinute({ ABYS_AI_RATE_PER_MINUTE: "5" })).toBe(5);
    expect(aiRateLimitPerMinute({ ABYS_AI_RATE_PER_MINUTE: "0" })).toBe(30);
    expect(aiRateLimitPerMinute({ ABYS_AI_RATE_PER_MINUTE: "abc" })).toBe(30);
    expect(aiRateLimitPerMinute({ ABYS_AI_RATE_PER_MINUTE: "99999" })).toBe(600);
  });

  it("sınır aşılınca 429 + Retry-After döner; kurumlar birbirini etkilemez", async () => {
    process.env.ABYS_AI_RATE_PER_MINUTE = "2";
    expect(await enforceAiRate("org-1", "analyze")).toBeNull();
    expect(await enforceAiRate("org-1", "analyze")).toBeNull();
    const limited = await enforceAiRate("org-1", "analyze");
    expect(limited?.status).toBe(429);
    expect(limited?.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(await enforceAiRate("org-2", "analyze")).toBeNull();
  });
});
