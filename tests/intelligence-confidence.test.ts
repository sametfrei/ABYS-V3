import { describe, expect, it } from "vitest";
import { computeConfidence } from "@/lib/intelligence/confidence";
import { buildSolutionCase } from "@/lib/sector-intel/solution-case";
import type { DecisionCalibration } from "@/lib/decision-calibration";
import type { SolutionRun } from "@/lib/db/repos/sector-intel";

const org = (n: number, reliability: "verified" | "inference" | "hypothesis" = "verified") =>
  Array.from({ length: n }, () => ({ reliability, scope: "organization" as const }));
const sector = (n: number) => Array.from({ length: n }, () => ({ reliability: "verified" as const, scope: "sector" as const }));

describe("computeConfidence", () => {
  it("is deterministic", () => {
    const i = { evidence: org(4), coverage: { requiredKpis: 4, presentKpis: 4 }, dataAgeDays: 3, agreement: { supports: 2, contradicts: 0 } };
    expect(JSON.stringify(computeConfidence(i))).toBe(JSON.stringify(computeConfidence(i)));
  });
  it("no evidence is capped at 20", () => {
    const r = computeConfidence({ evidence: [], coverage: { requiredKpis: 3, presentKpis: 3 }, dataAgeDays: 0 });
    expect(r.score).toBeLessThanOrEqual(20);
    expect(r.band).toBe("low");
  });
  it("sector-only evidence is capped at 45", () => {
    const r = computeConfidence({ evidence: sector(10), coverage: { requiredKpis: 2, presentKpis: 2 }, dataAgeDays: 0, agreement: { supports: 5, contradicts: 0 } });
    expect(r.score).toBeLessThanOrEqual(45);
    expect(r.factors.caps.map((c) => c.id)).toContain("sector_only");
    expect(r.rationale.join(" ")).toContain("sektör düzeyinde");
  });
  it("strong organization evidence scores high and never exceeds 95", () => {
    const r = computeConfidence({ evidence: org(8), coverage: { requiredKpis: 3, presentKpis: 3 }, dataAgeDays: 0, agreement: { supports: 3, contradicts: 0 } });
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.score).toBeLessThanOrEqual(95);
    expect(r.band).toBe("high");
  });
  it("hypothesis-only is capped at 50 and ranks below verified", () => {
    const base = { coverage: { requiredKpis: 1, presentKpis: 1 }, dataAgeDays: 0 };
    const h = computeConfidence({ evidence: org(6, "hypothesis"), ...base });
    const v = computeConfidence({ evidence: org(6), ...base });
    expect(h.score).toBeLessThanOrEqual(50);
    expect(h.score).toBeLessThan(v.score);
  });
  it("low coverage caps at 60; staleness and contradictions lower the score", () => {
    const strong = { evidence: org(6), coverage: { requiredKpis: 4, presentKpis: 4 }, dataAgeDays: 0, agreement: { supports: 2, contradicts: 0 } };
    const low = computeConfidence({ ...strong, coverage: { requiredKpis: 4, presentKpis: 1 } });
    expect(low.score).toBeLessThanOrEqual(60);
    expect(computeConfidence({ ...strong, dataAgeDays: 120 }).score).toBeLessThan(computeConfidence(strong).score);
    expect(computeConfidence({ ...strong, agreement: { supports: 1, contradicts: 2 } }).score).toBeLessThan(computeConfidence(strong).score);
  });
  it("zero required KPIs / zero rows used give zero coverage", () => {
    expect(computeConfidence({ evidence: org(4), coverage: { requiredKpis: 0, presentKpis: 0 } }).factors.coverage).toBe(0);
    expect(computeConfidence({ evidence: org(4), coverage: { requiredKpis: 2, presentKpis: 2, rowsUsed: 0, rowsRejected: 0 } }).factors.coverage).toBe(0);
  });
  it("applies measured calibration by blending, ignores insufficient calibration", () => {
    const input = { evidence: org(8), coverage: { requiredKpis: 3, presentKpis: 3 }, dataAgeDays: 0, agreement: { supports: 3, contradicts: 0 } };
    const plain = computeConfidence(input);
    const cal = {
      status: "measured", totalWithOutcome: 20, threshold: 5, note: "",
      buckets: [{ key: "high", label: "80-100", min: 0, max: 100, statedConfidence: 50, withOutcome: 20, improvedRate: 0.4, rangeHitRate: null, status: "measured", gap: -0.1, direction: "overconfident", adjustedConfidence: 40, samplesNeeded: 0 }],
    } as DecisionCalibration;
    const adj = computeConfidence({ ...input, calibration: cal });
    expect(adj.factors.calibration.applied).toBe(true);
    expect(adj.score).toBe(Math.round((plain.factors.rawScore + 40) / 2));
    const insufficient = computeConfidence({ ...input, calibration: { ...cal, status: "insufficient_evidence" } });
    expect(insufficient.score).toBe(plain.score);
  });
});

function run(over: Partial<SolutionRun>, rowsRejected = 0): SolutionRun {
  return {
    id: "r1", toolId: "unknown-tool", naceCode: null, problemId: null, dataSource: "upload", sourceName: "x.csv",
    rowsUsed: 100, rowsRejected, ok: true, caseId: null, baselineRunId: null, outcomeId: null, createdBy: "u", createdAt: "2026-01-01T00:00:00Z",
    result: {
      method: "m", rowsUsed: 100, rowsRejected,
      findings: [{ severity: "warning", title: "t", detail: "d" }, { severity: "info", title: "t2", detail: "d2" }],
      metrics: [{ id: "a", label: "A", value: 1 }, { id: "b", label: "B", value: null }],
      recommendation: { title: "R", detail: "D", ownerRole: "o", dueInDays: 7, successKpi: "k" },
      financialImpact: null,
    },
    ...over,
  } as unknown as SolutionRun;
}

describe("buildSolutionCase confidence", () => {
  it("no longer uses a fixed 80 and exposes the rationale", () => {
    const c = buildSolutionCase(run({}));
    expect(c.confidence).not.toBe(80);
    expect(c.confidenceRationale).toContain("kanıt");
    expect(c.confidenceRationale).toContain("kapsam");
  });
  it("sample data is sector-level only and capped", () => {
    expect(buildSolutionCase(run({ dataSource: "sample" })).confidence).toBeLessThanOrEqual(45);
  });
  it("rejected rows reduce confidence", () => {
    expect(buildSolutionCase(run({}, 100)).confidence).toBeLessThan(buildSolutionCase(run({})).confidence);
  });
});
