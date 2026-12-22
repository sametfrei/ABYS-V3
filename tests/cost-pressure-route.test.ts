import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  session: null as null | { role: string; orgId: string; userId: string; displayName: string },
  orgsQueried: [] as string[],
  externalFails: false,
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "x" }) }) }));
vi.mock("@/lib/auth/core", () => ({ SESSION_COOKIE: "abys_session", getSession: async () => state.session }));
vi.mock("@/lib/db/repos/cost-pressure", () => ({
  listCostPressureSources: async (orgId: string) => {
    state.orgsQueried.push(orgId);
    return [{ configId: "a".repeat(32), name: "ERP12", saleRecords: 60 }];
  },
  loadCostPressureInputs: async (orgId: string, configId: string) => {
    state.orgsQueried.push(orgId);
    if (configId !== "a".repeat(32)) return null;
    const asOf = Date.parse("2026-06-30T00:00:00Z");
    return {
      configId,
      configName: "ERP12",
      products: [{ productId: "P", name: "Çikolata", category: "Kakao", currentUnitCost: 60 }],
      stock: [{ productId: "P", quantity: 0 }],
      sales: Array.from({ length: 60 }, (_, i) => ({
        productId: "P",
        date: new Date(asOf - i * 86_400_000).toISOString(),
        quantity: 10,
        lineAmount: 1000,
        unitCost: 60,
      })),
      latestSaleAt: new Date(asOf).toISOString(),
      truncated: false,
    };
  },
}));

vi.mock("@/lib/db/repos/external-cost-signals", () => ({
  loadExternalCostSignals: async (orgId: string) => {
    state.orgsQueried.push(orgId);
    if (state.externalFails) throw new Error("dış veri okunamadı");
    return { inputsConfigured: false, signals: [{ seriesKey: "pink_sheet:crude_oil_average", label: "Ham petrol" }] };
  },
}));

import { GET } from "../src/app/api/cost-pressure/route";

const req = (q: string) => new NextRequest(`http://localhost/api/cost-pressure${q}`);

beforeEach(() => {
  state.session = { role: "ceo", orgId: "org-a", userId: "u1", displayName: "C" };
  state.orgsQueried = [];
  state.externalFails = false;
});

describe("GET /api/cost-pressure", () => {
  it("oturum ister", async () => {
    state.session = null;
    expect((await GET(req(""))).status).toBe(401);
  });

  it("senaryo şokunu uygular ve yalnızca oturumdaki kurumu okur", async () => {
    const res = await GET(req("?shock=Kakao:50&horizon=2"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.currentMarginPct).toBe(40);
    expect(body.result.steadyStateMarginPct).toBe(10); // 60*1.5=90 → %10
    expect(body.result.timeline).toHaveLength(2);
    expect(state.orgsQueried.every((o) => o === "org-a")).toBe(true);
  });

  it("geçersiz parametreleri reddeder", async () => {
    for (const q of ["?shock=Kakao", "?shock=x:-100", "?horizon=0", "?window=3", "?configId=../x"]) {
      expect((await GET(req(q))).status, q).toBe(400);
    }
  });

  it("dış fiyat uyarılarını marj sonucundan ayrı döner; okunamazsa analiz yine çalışır", async () => {
    const body = await (await GET(req(""))).json();
    expect(body.external.signals[0].seriesKey).toBe("pink_sheet:crude_oil_average");
    expect(body.result.currentMarginPct).toBe(40);
    state.externalFails = true;
    const res = await GET(req(""));
    expect(res.status).toBe(200);
    const fallback = await res.json();
    expect(fallback.external).toBeNull();
    expect(fallback.result.currentMarginPct).toBe(40);
  });

  it("bilinmeyen bağlantı 404", async () => {
    expect((await GET(req(`?configId=${"b".repeat(32)}`))).status).toBe(404);
    // Gerçek bağlantı kimlikleri 16 haneli (veya bitrix24:<kurum>): biçim nedeniyle 400 değil, kurumda yoksa 404.
    expect((await GET(req(`?configId=${"c".repeat(16)}`))).status).toBe(404);
    expect((await GET(req("?configId=bitrix24:org-x"))).status).toBe(404);
  });
});
