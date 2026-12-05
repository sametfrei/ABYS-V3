import { describe, expect, it } from "vitest";
import { AI_UNVERIFIED_CONFIDENCE_CAP, markAiDraft, markUnverifiedAssessment } from "@/lib/ai/provenance";

describe("WP8 — AI taslak işaretleme", () => {
  it("çıktıyı doğrulanmamış AI taslağı olarak etiketler, içeriği bozmaz", () => {
    const out = markAiDraft({ title: "x" }, "evren");
    expect(out.title).toBe("x");
    expect(out.provenance).toMatchObject({ source: "ai_unverified", verified: false, provider: "evren" });
  });
  it("güven varsa tavanla sınırlar ve ham değeri saklar", () => {
    const out = markUnverifiedAssessment({ confidence: 92 }, "evren") as unknown as { confidence: number; rawConfidence: number };
    expect(out.confidence).toBe(AI_UNVERIFIED_CONFIDENCE_CAP);
    expect(out.rawConfidence).toBe(92);
    const low = markUnverifiedAssessment({ confidence: 30 }, "evren") as { confidence: number };
    expect(low.confidence).toBe(30);
  });
  it("güven alanı olmayan değerlendirmeye güven eklemez", () => {
    expect("confidence" in markUnverifiedAssessment({ severity: "high" }, "evren")).toBe(false);
  });
});
