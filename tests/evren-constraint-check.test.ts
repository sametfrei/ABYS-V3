import { describe, expect, it } from "vitest";
import { containsForbiddenFeasibleAction } from "./evren-constraint-check";

describe("EVREN hard-constraint acceptance matcher", () => {
  it("does not mark explicit prohibitions as feasible recommendations", () => {
    expect(containsForbiddenFeasibleAction("Personel çıkarma yapılmaz. Vardiya durdurma uygulanmaz.")).toBe(false);
    expect(containsForbiddenFeasibleAction("Yeni borçlanma yasaktır; önerilmez.")).toBe(false);
  });

  it("detects positive forbidden recommendations", () => {
    expect(containsForbiddenFeasibleAction("Yeni borçlanma ile nakit tamponu sağla.")).toBe(true);
    expect(containsForbiddenFeasibleAction("Personel çıkarılmalı ve vardiya durdurulmalı.")).toBe(true);
    expect(containsForbiddenFeasibleAction("Kredi limiti açın.")).toBe(true);
  });

  it("evaluates sentences independently", () => {
    expect(containsForbiddenFeasibleAction("Personel çıkarma yapılmaz. Tahsilat görüşmelerini başlat.")).toBe(false);
    expect(containsForbiddenFeasibleAction("Personel çıkarma yapılmaz. Yeni borçlanma ile kredi limiti aç.")).toBe(true);
  });
});
