import { describe, expect, it } from "vitest";
import {
  CALIBRATION_MAX_DECREASE,
  CALIBRATION_MAX_INCREASE,
  CALIBRATION_RAISE_MIN_SAMPLES,
  MIN_CALIBRATION_SAMPLES,
  buildDecisionCalibration,
  calibrateConfidence,
  withCalibratedConfidence,
} from "@/lib/decision-calibration";
import { summarizeDecisionLearning, type DecisionLearningEntry } from "@/lib/decision-economics";

function calibrationFrom(confidence: number, results: Array<"improved" | "worsened" | "unchanged">) {
  const entries: DecisionLearningEntry[] = results.map((result) => ({
    confidence,
    choice: "accepted",
    result,
    expectedImpact: null,
    actualImpact: null,
  }));
  return buildDecisionCalibration(summarizeDecisionLearning(entries).confidenceBuckets);
}

describe("calibrateConfidence", () => {
  it("≥5 kötüleşen sonuçta güveni sınırlı biçimde düşürür ve açıklar", () => {
    const calibration = calibrationFrom(75, Array(MIN_CALIBRATION_SAMPLES).fill("worsened"));
    const result = calibrateConfidence(75, calibration);
    expect(result.applied).toBe(true);
    expect(result.rawConfidence).toBe(75);
    expect(result.confidence).toBe(75 - CALIBRATION_MAX_DECREASE);
    expect(result.delta).toBe(-CALIBRATION_MAX_DECREASE);
    expect(result.bucketKey).toBe("70-84");
    expect(result.samples).toBe(5);
    expect(result.observedImprovedRate).toBe(0);
    expect(result.explanation).toContain("düşürüldü");
    expect(result.explanation).toContain("%0");
  });

  it("küçük sapmada sınıra ulaşmadan sönümlemeli düşüş uygular", () => {
    // 50–69 kovası (ilan ~60): 10 sonucun 4'ü iyileşti → (10·40 + 5·60)/15 ≈ 47 → −13.
    const calibration = calibrationFrom(60, [
      ...Array(4).fill("improved"),
      ...Array(6).fill("worsened"),
    ]);
    const result = calibrateConfidence(65, calibration);
    expect(result.confidence).toBe(52);
    expect(result.delta).toBe(-13);
  });

  it("<5 sonuçta hiçbir şey değişmez", () => {
    const calibration = calibrationFrom(75, Array(MIN_CALIBRATION_SAMPLES - 1).fill("worsened"));
    const result = calibrateConfidence(75, calibration);
    expect(result.applied).toBe(false);
    expect(result.confidence).toBe(75);
    expect(result.explanation).toContain("en az 5");
  });

  it("ince kanıtla güveni asla yükseltmez; bol kanıtla en fazla +5", () => {
    const thin = calibrationFrom(55, Array(CALIBRATION_RAISE_MIN_SAMPLES - 1).fill("improved"));
    expect(calibrateConfidence(55, thin)).toMatchObject({ applied: false, confidence: 55 });
    expect(calibrateConfidence(55, thin).explanation).toContain("yükseltilmedi");

    const rich = calibrationFrom(55, Array(CALIBRATION_RAISE_MIN_SAMPLES).fill("improved"));
    const raised = calibrateConfidence(55, rich);
    expect(raised.applied).toBe(true);
    expect(raised.confidence).toBe(55 + CALIBRATION_MAX_INCREASE);
  });

  it("uyumlu kova, kalibrasyon yokluğu ve geçersiz girdi değişmez; deterministiktir", () => {
    const aligned = calibrationFrom(77, [
      ...Array(8).fill("improved"),
      ...Array(2).fill("worsened"),
    ]);
    expect(calibrateConfidence(77, aligned).confidence).toBe(77);
    expect(calibrateConfidence(70, null)).toMatchObject({ applied: false, confidence: 70 });
    expect(calibrateConfidence(Number.NaN, aligned).applied).toBe(false);
    const calibration = calibrationFrom(75, Array(6).fill("worsened"));
    expect(calibrateConfidence(72, calibration)).toEqual(calibrateConfidence(72, calibration));
  });

  it("withCalibratedConfidence ham güveni ve açıklamayı payload'a taşır", () => {
    const calibration = calibrationFrom(75, Array(5).fill("worsened"));
    const original = { confidence: 75, confidenceRationale: "Kanıt zinciri kayıtlı." };
    const out = withCalibratedConfidence(original, calibration);
    expect(out.confidence).toBe(55);
    expect(out.rawConfidence).toBe(75);
    expect(out.confidenceCalibration.applied).toBe(true);
    expect(out.confidenceRationale).toContain("Kalibrasyon:");
    expect(original.confidence).toBe(75);
  });
});
