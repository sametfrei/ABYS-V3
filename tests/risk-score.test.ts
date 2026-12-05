import { describe, expect, it } from "vitest";
import {
  aggregateAreas,
  scoreKpis,
  scoreSignal,
  type RiskScoreSignalInput,
} from "../src/lib/risk/score";
import { detectForecastBreach, medianCadenceDays } from "../src/lib/risk/forecast-breach";

const base: RiskScoreSignalInput = {
  signalId: "s1",
  kpiKey: "k1",
  kpiLabel: "Fire oranı",
  areaId: "ops",
  kind: "threshold",
  severity: "critical",
  confidence: 80,
};

describe("risk skoru", () => {
  it("fixture'dan yeniden türetilebilir (kritik, güven 80, yakınlık 1, etki 1 → 80)", () => {
    const s = scoreSignal(base);
    expect(s.components).toMatchObject({ severityWeight: 1, confidence: 0.8, imminence: 1, impact: 1, score: 80 });
  });

  it("tahmin yakınlığı: 10/30 gün → 1 − 1/3; taban 0.1", () => {
    const f = scoreSignal({ ...base, kind: "forecast_breach", severity: "warning", confidence: 100, daysToBreach: 10, horizonDays: 30 });
    expect(f.components.imminence).toBe(0.67);
    expect(f.components.score).toBe(40); // 100 × 0.6 × 1 × 0.6667 ≈ 40
    const far = scoreSignal({ ...base, kind: "forecast_breach", daysToBreach: 30, horizonDays: 30 });
    expect(far.components.imminence).toBe(0.1);
    const unknown = scoreSignal({ ...base, kind: "forecast_breach", daysToBreach: null, horizonDays: 30 });
    expect(unknown.components.imminence).toBe(0.1);
  });

  it("iş etkisi [0,1] aralığına kırpılır, varsayılan 1; güven kırpılır", () => {
    expect(scoreSignal({ ...base, impactWeight: 5 }).components.impact).toBe(1);
    expect(scoreSignal({ ...base, impactWeight: 0.5 }).components.score).toBe(40);
    expect(scoreSignal({ ...base, confidence: 500 }).components.score).toBe(100);
    expect(scoreSignal({ ...base, confidence: Number.NaN }).components.score).toBe(0);
  });

  it("KPI başına en yüksek sinyal belirler; sıralama doğru ve girdi sırasından bağımsız", () => {
    const inputs: RiskScoreSignalInput[] = [
      { ...base, signalId: "a1", kpiKey: "A", kpiLabel: "A", severity: "warning", confidence: 50 },
      { ...base, signalId: "a2", kpiKey: "A", kpiLabel: "A", kind: "trend", severity: "critical", confidence: 70 },
      { ...base, signalId: "b1", kpiKey: "B", kpiLabel: "B", severity: "critical", confidence: 90 },
      { ...base, signalId: "c1", kpiKey: "C", kpiLabel: "C", severity: "info", confidence: 90 },
    ];
    const r1 = scoreKpis(inputs);
    const r2 = scoreKpis([...inputs].reverse());
    expect(r1.map((k) => [k.kpiKey, k.score, k.topSignalId])).toEqual([
      ["B", 90, "b1"],
      ["A", 70, "a2"],
      ["C", 18, "c1"],
    ]);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(r1[1].signals.map((s) => s.signalId)).toEqual(["a2", "a1"]);
    expect(r1[1].severity).toBe("critical");
  });

  it("alan toplamı noisy-OR: 1 − (1−0.9)(1−0.7) = 97", () => {
    const kpis = scoreKpis([
      { ...base, signalId: "b1", kpiKey: "B", confidence: 90 },
      { ...base, signalId: "a2", kpiKey: "A", confidence: 70 },
      { ...base, signalId: "x", kpiKey: "X", areaId: "fin", confidence: 30 },
    ]);
    const areas = aggregateAreas(kpis);
    expect(areas.map((a) => [a.areaId, a.score, a.kpiCount])).toEqual([
      ["ops", 97, 2],
      ["fin", 30, 1],
    ]);
  });

  it("boş girdi boş sonuç verir", () => {
    expect(scoreKpis([])).toEqual([]);
    expect(aggregateAreas([])).toEqual([]);
  });
});

const day = (i: number) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString();

describe("tahmin eşik aşımı (saf)", () => {
  const rising = Array.from({ length: 12 }, (_, i) => 4 + 0.3 * i);
  const ts = rising.map((_, i) => day(i));

  it("medyan aralık gün cinsinden", () => {
    expect(medianCadenceDays(ts)).toBe(1);
    expect(medianCadenceDays([day(0)])).toBeNull();
  });

  it("yükselen seri uyarı eşiğini ufuk içinde aşar; ufuk, aralık, model, hata döner", () => {
    const r = detectForecastBreach({ values: rising, timestamps: ts, direction: "lower_is_better", warn: 8, critical: 12, horizonDays: 30 });
    expect(r.status).toBe("breach");
    if (r.status !== "breach") return;
    expect(r.level).toBe("warning");
    expect(r.severity).toBe("warning");
    expect(r.daysToBreach).toBe(3);
    expect(r.horizonDays).toBe(12); // en çok 12 adım
    expect(r.model).toBe("linear-trend");
    expect(r.p10).toBeLessThanOrEqual(r.predicted);
    expect(r.p90).toBeGreaterThanOrEqual(r.predicted);
    expect(r.backtest.points).toBeGreaterThan(0);
    expect(r.limits.some((l) => l.includes("doğruluğu"))).toBe(true);
  });

  it("deterministik: aynı girdi aynı çıktı", () => {
    const a = detectForecastBreach({ values: rising, timestamps: ts, direction: "lower_is_better", warn: 8, critical: 12 });
    const b = detectForecastBreach({ values: rising, timestamps: ts, direction: "lower_is_better", warn: 8, critical: 12 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("iyi yöne giden, kısa, yönsüz veya zaten aşılmış seri sinyal üretmez", () => {
    const falling = rising.map((v) => 12 - v);
    expect(detectForecastBreach({ values: falling, timestamps: ts, direction: "lower_is_better", warn: 8, critical: 12 })).toMatchObject({ reason: "no_breach" });
    expect(detectForecastBreach({ values: rising.slice(0, 4), timestamps: ts.slice(0, 4), direction: "lower_is_better", warn: 8, critical: 12 })).toMatchObject({ reason: "insufficient_points" });
    expect(detectForecastBreach({ values: rising, timestamps: ts, direction: null, warn: 8, critical: 12 })).toMatchObject({ reason: "no_direction" });
    expect(detectForecastBreach({ values: rising, timestamps: ts, direction: "lower_is_better", warn: null, critical: null })).toMatchObject({ reason: "no_thresholds" });
    expect(detectForecastBreach({ values: rising, timestamps: ts, direction: "lower_is_better", warn: 5, critical: 6 })).toMatchObject({ reason: "already_breached" });
  });

  it("higher_is_better: düşen seri alt eşiğe yaklaşır", () => {
    const falling = Array.from({ length: 12 }, (_, i) => 100 - 2 * i);
    const r = detectForecastBreach({ values: falling, timestamps: ts, direction: "higher_is_better", warn: 70, critical: 60, horizonDays: 12 });
    expect(r.status).toBe("breach");
    if (r.status === "breach") expect(r.level).toBe("critical");
  });
});
