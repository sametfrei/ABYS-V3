import { describe, expect, it } from "vitest";
import { displayNumber, localDateLabel, resolveObservationPeriod } from "../src/lib/ai/ask-kpi-evidence";
import { aggregatePeriodLabel } from "../src/lib/db/repos/forecast";

describe("Ask KPI gösterimi", () => {
  it("kayan nokta kuyruğunu ölçeğe göre kırpar", () => {
    expect(displayNumber(-7.1428571428571646)).toBe("-7.14");
    expect(displayNumber(28.3)).toBe("28.3");
    expect(displayNumber(1234.5678)).toBe("1234.6");
    expect(displayNumber(0.18034)).toBe("0.18");
    expect(displayNumber(0.0123456)).toBe("0.0123");
    expect(displayNumber(0)).toBe("0");
  });

  it("toplulaştırma dönem başlangıcını İstanbul takvim gününe çevirir (UTC bir gün önceyi göstermez)", () => {
    // 1 Kasım 00:00 İstanbul = 31 Ekim 21:00 UTC
    expect(localDateLabel("2026-10-31T21:00:00.000Z")).toBe("2026-11-01");
  });

  it("toplulaştırma satırına yerel ay etiketi verir; Ask önceki ayla karşılaştırabilir", () => {
    expect(aggregatePeriodLabel("aggregate:month", "2026-10-31T21:00:00.000Z")).toBe("2026-11");
    expect(aggregatePeriodLabel("aggregate:quarter", "2026-09-30T21:00:00.000Z")).toBe("2026-Q4");
    expect(aggregatePeriodLabel("SKU-1", "2026-10-31T21:00:00.000Z")).toBeNull();
    expect(aggregatePeriodLabel(null, "2026-10-31T21:00:00.000Z")).toBeNull();
    const current = resolveObservationPeriod({ observedAt: "2026-10-31T21:00:00.000Z", period: "2026-11" }, null);
    const previous = resolveObservationPeriod({ observedAt: "2026-09-30T21:00:00.000Z", period: "2026-10" }, null);
    expect(current!.index - previous!.index).toBe(1);
  });
});

describe("Ask yıllık karşılaştırma", () => {
  it("çeyreklik seride geçen yılın aynı çeyreği verilir", async () => {
    const { computeKpiComparison } = await import("../src/lib/ai/ask-kpi-evidence");
    const obs = ["2024-Q4", "2024-Q3", "2024-Q2", "2024-Q1", "2023-Q4"].map((period, i) => ({
      value: [3773.5, 3468.2, 4246.6, 3394.8, 3659.8][i],
      observedAt: `2024-0${9 - i}-01T00:00:00Z`,
      period,
    }));
    const c = computeKpiComparison({ label: "Net satış", unit: null, seriesRef: "kpi:x", definitionRef: null, observations: obs, target: null, direction: null, frequency: null })!;
    expect(c.yearAgo?.period).toBe("2023-Q4");
    expect(c.yoyPercentChange).toBeCloseTo(3.11, 2);
  });
});
