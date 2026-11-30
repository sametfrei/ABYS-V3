import { describe, expect, it, vi } from "vitest";

const getMarketPulse = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/market-pulse", () => ({ getMarketPulse }));

const { GET } = await import("../src/app/api/market-pulse/route");

describe("GET /api/market-pulse", () => {
  it("oturumsuz isteği reddeder ve dış çağrı tetiklemez", async () => {
    const res = await GET();
    expect(res.status).toBe(401);
    expect(getMarketPulse).not.toHaveBeenCalled();
  });
});
