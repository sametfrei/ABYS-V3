import { describe, expect, it } from "vitest";
import { detectRiskSignals, ols, type KpiObservationSeries } from "@/lib/intelligence/risk-signals";

const ASOF = "2026-03-01T00:00:00Z";
const pts = (vals: number[]) =>
  vals.map((value, i) => ({ id: `o${i}`, value, at: new Date(Date.UTC(2026, 1, 1 + i)).toISOString() }));
const mk = (vals: number[], extra: Partial<KpiObservationSeries> = {}): KpiObservationSeries => ({
  kpiId: "k1", label: "Hata oranı", datasetId: "d1", unit: "%", points: pts(vals),
  definition: { unit: "%", target: 2, warnThreshold: 5, criticalThreshold: 8 }, ...extra,
});

describe("detectRiskSignals", () => {
  it("is deterministic and carries version/params", () => {
    const a = detectRiskSignals([mk([3, 4, 4, 5, 6, 9])], ASOF);
    expect(JSON.stringify(a)).toBe(JSON.stringify(detectRiskSignals([mk([3, 4, 4, 5, 6, 9])], ASOF)));
    expect(a.engineVersion).toBeTruthy();
  });
  it("threshold: critical breach with evidence refs and confidence", () => {
    const r = detectRiskSignals([mk([3, 4, 4, 5, 6, 9])], ASOF);
    const t = r.signals.find((s) => s.rule === "threshold")!;
    expect(t.severity).toBe("critical");
    expect(t.evidence).toEqual({ datasetId: "d1", kpiId: "k1", observationIds: ["o5"] });
    expect(t.observed.limit).toBe(8);
    expect(t.confidence.score).toBeGreaterThan(0);
    expect(t.ruleId).toBe("threshold.latest_vs_limit");
  });
  it("threshold: warning band, and higher_is_better direction", () => {
    expect(detectRiskSignals([mk([6])], ASOF).signals[0].severity).toBe("warning");
    const hib = mk([60], { definition: { warnThreshold: 70, criticalThreshold: 50, target: 90 } });
    expect(detectRiskSignals([hib], ASOF).signals[0].severity).toBe("warning");
  });
  it("healthy value produces no signal", () => {
    expect(detectRiskSignals([mk([1, 1.2, 1])], ASOF).signals).toEqual([]);
  });
  it("trend: adverse slope flagged, improving slope is info only", () => {
    const up = detectRiskSignals([mk([1, 1.5, 2, 2.5, 3, 3.5], { definition: { warnThreshold: 10, criticalThreshold: 20, target: 1 } })], ASOF);
    expect(up.signals.find((s) => s.rule === "trend")?.severity).toBe("critical");
    const down = detectRiskSignals([mk([3.5, 3, 2.5, 2, 1.5, 1], { definition: { warnThreshold: 10, criticalThreshold: 20, target: 1 } })], ASOF);
    expect(down.signals.find((s) => s.rule === "trend")?.severity).toBe("info");
  });
  it("ols matches analytic slope", () => {
    expect(ols([1, 3, 5, 7]).slope).toBeCloseTo(2, 10);
  });
  it("anomaly: z-score against baseline matches analytic value", () => {
    const r = detectRiskSignals([mk([10, 11, 10, 9, 10, 11, 9, 10, 30], { definition: { warnThreshold: 50, criticalThreshold: 100, target: 5 } })], ASOF);
    const a = r.signals.find((s) => s.rule === "anomaly")!;
    expect(a.severity).toBe("critical");
    const base = [10, 11, 10, 9, 10, 11, 9, 10];
    const m = base.reduce((x, y) => x + y) / base.length;
    const sd = Math.sqrt(base.reduce((x, y) => x + (y - m) ** 2, 0) / 7);
    expect(a.observed.z).toBeCloseTo((30 - m) / sd, 3);
  });
  it("flat series: no trend/anomaly (zero variance)", () => {
    const r = detectRiskSignals([mk([1, 1, 1, 1, 1, 1, 1], { definition: { warnThreshold: 5, criticalThreshold: 8, target: 2 } })], ASOF);
    expect(r.signals).toEqual([]);
  });
  it("single point: only threshold can fire; empty series skipped", () => {
    expect(detectRiskSignals([mk([9])], ASOF).signals.map((s) => s.rule)).toEqual(["threshold"]);
    const r = detectRiskSignals([mk([])], ASOF);
    expect(r.skipped[0].reason).toBe("no_points");
    expect(r.signals).toEqual([]);
  });
  it("unit mismatch is skipped, not evaluated", () => {
    const r = detectRiskSignals([mk([9], { unit: "TRY" })], ASOF);
    expect(r.signals).toEqual([]);
    expect(r.skipped[0].reason).toBe("unit_mismatch");
  });
  it("unknown direction yields at most info and is stated in limits", () => {
    const r = detectRiskSignals([mk([1, 2, 3, 4, 5, 6], { definition: { unit: "%" } })], ASOF);
    expect(r.signals.every((s) => s.severity === "info")).toBe(true);
    expect(r.signals[0].limits.join(" ")).toContain("yönü bilinmiyor");
  });
  it("non-finite values are skipped; input order does not matter", () => {
    expect(detectRiskSignals([mk([1, NaN])], ASOF).skipped[0].reason).toBe("non_finite_values");
    const s = mk([3, 4, 4, 5, 6, 9]);
    const shuffled = { ...s, points: [...s.points].reverse() };
    expect(detectRiskSignals([shuffled], ASOF).signals).toEqual(detectRiskSignals([s], ASOF).signals);
  });
  it("stale data and unverified scope lower confidence", () => {
    const fresh = detectRiskSignals([mk([3, 4, 4, 5, 6, 9])], ASOF).signals[0].confidence.score;
    expect(detectRiskSignals([mk([3, 4, 4, 5, 6, 9])], "2027-03-01T00:00:00Z").signals[0].confidence.score).toBeLessThan(fresh);
    expect(detectRiskSignals([mk([3, 4, 4, 5, 6, 9], { scopeVerified: false })], ASOF).signals[0].confidence.score).toBeLessThan(fresh);
  });
});
