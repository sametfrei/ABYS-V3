import { describe, expect, it } from "vitest";
import type { ModelCalculations } from "@/lib/model-calculations";
import { unstartedLossForPrompt } from "@/lib/unstarted-work";

const calc = (...rows: [string, number, string?][]): ModelCalculations => ({
  items: rows.map(([label, result, unit = "TL"]) => ({ label, result, unit, expression: "" })),
  unusedAmounts: [],
});
const PLAN = "Yeni bir kurye motoru ayda 9.000 TL. Günde 5 paket daha götürürüz, paketten 40 TL kalıyor.";

describe("başlanmamış zararlı iş", () => {
  it("plan ve net zarar birlikteyse söylenir", () => {
    expect(unstartedLossForPrompt(PLAN, calc(["Aylık kazanç", 5000], ["Aylık net kâr/zarar", -4000]))).toContain("BAŞLAMADI");
    expect(unstartedLossForPrompt("Cumartesi de açarsak 6.000 TL gider olur.", calc(["Net sonuç", -900]))).toContain("BAŞLAMADI");
    expect(unstartedLossForPrompt("İkinci şube açmayı düşünüyoruz.", calc(["Aylık net zarar", -12000]))).toContain("BAŞLAMADI");
  });
  it("kâr eden planda, süren işte ve belirsiz hesapta susar", () => {
    expect(unstartedLossForPrompt(PLAN, calc(["Aylık net kâr", 3000]))).toBe("");
    expect(unstartedLossForPrompt("Kurye motoru ayda 9.000 TL, günde 5 paket götürüyoruz.", calc(["Aylık net kâr", -4000]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc(["Teklifler arası fark", -800]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc(["Birinci yol net kâr", -800], ["İkinci yol net kâr", 500]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc(["Net süre sonucu", -20, "dakika"]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc())).toBe("");
    expect(unstartedLossForPrompt("Borcu bugün ödersek kasada para kalmaz.", calc(["Net sonuç", -500]))).toBe("");
  });
});
