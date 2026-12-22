import { describe, expect, it } from "vitest";
import { kpiSignalTitle, kpiTitleParts } from "../src/lib/signal-title";

describe("KPI sinyal başlığı yerelleştirme", () => {
  const payload = { kind: "kpi_anomaly", classification: "unclassified", label: "Kasa bakiyesi", direction: "above", score: 47.71 };

  it("Türkçe çıktı motorun sakladığı başlıkla aynıdır; İngilizce yeniden kurulur", () => {
    const parts = kpiTitleParts(payload)!;
    expect(kpiSignalTitle("tr", parts)).toBe("KPI aykırısı: Kasa bakiyesi (üst yönde, skor 47,7)");
    expect(kpiSignalTitle("en", parts)).toBe("KPI anomaly: Kasa bakiyesi (above baseline, score 47.7)");
    expect(kpiSignalTitle("en", { ...parts, classification: "risk", direction: "below" })).toBe(
      "KPI risk: Kasa bakiyesi (below baseline, score 47.7)"
    );
    expect(kpiSignalTitle("tr", { ...parts, classification: "opportunity" })).toBe(
      "KPI fırsatı: Kasa bakiyesi (üst yönde, skor 47,7)"
    );
  });

  it("KPI olmayan veya eksik yükte parça üretmez (saklanan başlık kullanılır)", () => {
    expect(kpiTitleParts(null)).toBeNull();
    expect(kpiTitleParts({ ...payload, kind: "risk" })).toBeNull();
    expect(kpiTitleParts({ ...payload, classification: "maybe" })).toBeNull();
    expect(kpiTitleParts({ ...payload, score: "abc" })).toBeNull();
    expect(kpiTitleParts({ ...payload, label: "" })).toBeNull();
    expect(kpiTitleParts({ ...payload, score: "12.5" })?.score).toBe(12.5);
    // Eski sürümün sakladığı anlamsız dev skor üst sınırla gösterilir.
    expect(kpiTitleParts({ ...payload, score: 2712175297360391.5 })?.score).toBe(100);
  });
});
