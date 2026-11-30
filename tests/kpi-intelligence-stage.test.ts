import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signals: vi.fn(),
  cases: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/db/repos/kpi-signals", () => ({ generateKpiAnomalySignals: mocks.signals }));
vi.mock("@/lib/db/repos/kpi-signal-cases", () => ({ generateDecisionCasesFromKpiSignals: mocks.cases }));
vi.mock("@/lib/db/repos/audit", () => ({ recordAuditEvent: mocks.audit }));

const { runKpiIntelligencePipeline, KpiIntelligenceStageError } = await import(
  "../src/lib/connectors/kpi-intelligence"
);

describe("KPI zekâ hattı aşama raporlaması", () => {
  beforeEach(() => {
    mocks.signals.mockReset();
    mocks.cases.mockReset();
    mocks.audit.mockReset().mockResolvedValue(undefined);
  });

  it("sinyal aşaması hatasını kpi_anomaly_signals olarak etiketler ve vaka aşamasını çalıştırmaz", async () => {
    mocks.signals.mockRejectedValue(new Error("seri okunamadı"));
    const error = await runKpiIntelligencePipeline("org", "actor").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KpiIntelligenceStageError);
    expect(error).toMatchObject({ stage: "kpi_anomaly_signals", message: "seri okunamadı" });
    expect(mocks.cases).not.toHaveBeenCalled();
  });

  it("vaka aşaması hatasını decision_cases olarak etiketler; üretilen sinyal sayısını korur", async () => {
    mocks.signals.mockResolvedValue({ generated: 2, existing: 0, scannedLabels: 1, signals: [{ id: "a" }, { id: "b" }] });
    mocks.cases.mockRejectedValue(new Error("vaka yazılamadı"));
    const error = await runKpiIntelligencePipeline("org", "actor").catch((e: unknown) => e);
    expect(error).toMatchObject({ stage: "decision_cases", completed: { signalsGenerated: 2 } });
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("başarılı akışta iki aşamanın sonucunu döndürür", async () => {
    mocks.signals.mockResolvedValue({ generated: 0, existing: 1, scannedLabels: 1, signals: [] });
    mocks.cases.mockResolvedValue({ generated: 0, existing: 1, scannedSignals: 1, skipped: 0 });
    await expect(runKpiIntelligencePipeline("org", "actor")).resolves.toMatchObject({
      signals: { existing: 1 },
      decisionCases: { existing: 1 },
    });
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
