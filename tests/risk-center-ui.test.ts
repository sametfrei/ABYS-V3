import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  caseHref,
  evidenceHref,
  formatScore,
  kindKey,
  loadStateFromStatus,
  nearestDaysToBreach,
  scoreBarPercent,
  severityKey,
  sortAreas,
  uniqueKinds,
} from "../src/app/dashboard/risk/view-model";
import { shellKeys, t } from "../src/lib/i18n";
import type { RiskApiItem, RiskApiSignal } from "../src/lib/risk/response";

const root = path.join(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

function sig(over: Partial<RiskApiSignal> = {}): RiskApiSignal {
  return {
    signalId: "s", kind: "threshold", categoryId: "c", severity: "warning", title: "t", score: 10,
    components: { severityWeight: 1, confidence: 1, imminence: 1, impact: 1, product: 1, score: 10 },
    confidence: 50, daysToBreach: null, horizonDays: null, datasetId: null, observationIds: [], decisionCaseId: null, forecast: null,
    ...over,
  };
}

describe("Risk Merkezi görünüm modeli", () => {
  it("HTTP durumunu ekran durumuna çevirir", () => {
    expect(loadStateFromStatus(401).status).toBe("unauthorized");
    expect(loadStateFromStatus(403).status).toBe("forbidden");
    expect(loadStateFromStatus(500).status).toBe("error");
    expect(loadStateFromStatus(200).status).toBe("ready");
  });

  it("skor çubuğunu kıstırır, sayı uydurmaz", () => {
    expect(scoreBarPercent(140)).toBe(100);
    expect(scoreBarPercent(-5)).toBe(0);
    expect(scoreBarPercent(NaN)).toBe(0);
    expect(scoreBarPercent(42.5)).toBe(42.5);
    expect(formatScore(NaN, "tr")).toBe("—");
  });

  it("kanıt bağlantıları doğru hedefe gider", () => {
    expect(evidenceHref({ type: "decision_case", id: "a b" })).toBe("/dashboard/decision-ledger/a%20b");
    expect(evidenceHref({ type: "signal", id: "x" })).toBe("/dashboard/alerts");
    expect(evidenceHref({ type: "dataset", id: "d" })).toBeNull();
    expect(evidenceHref({ type: "observation", id: "o" })).toBeNull();
    expect(caseHref(null)).toBeNull();
  });

  it("tür, şiddet ve gün özetleri", () => {
    expect(kindKey("forecast_breach")).toBe("risk.kind.forecast_breach");
    expect(kindKey("zzz")).toBeNull();
    expect(severityKey("bogus")).toBe("alerts.severity.warning");
    const item = {
      signals: [sig({ kind: "forecast_breach", daysToBreach: 9 }), sig({ kind: "forecast_breach", daysToBreach: 4 }), sig({ kind: "trend" })],
    } as RiskApiItem;
    expect(uniqueKinds(item)).toEqual(["forecast_breach", "trend"]);
    expect(nearestDaysToBreach(item)).toBe(4);
    expect(nearestDaysToBreach({ signals: [sig({})] } as RiskApiItem)).toBeNull();
  });

  it("alanları skora göre sıralar", () => {
    expect(sortAreas([{ areaId: "a", score: 1 }, { areaId: "b", score: 9 }]).map((x) => x.areaId)).toEqual(["b", "a"]);
  });

  it("risk.* i18n anahtarları tr+en dolu", () => {
    const keys = shellKeys().filter((k) => k.startsWith("risk."));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) {
      expect(t("tr", k).trim().length).toBeGreaterThan(0);
      expect(t("en", k).trim().length).toBeGreaterThan(0);
    }
  });
});

describe("Risk Merkezi sayfası (statik)", () => {
  const page = read("src/app/dashboard/risk/page.tsx");
  it("/api/risk kullanır, 401'de girişe yönlendirir, sert kodlu skor yok", () => {
    expect(read("src/app/dashboard/risk/view-model.ts")).toContain('"/api/risk"');
    expect(page).toContain("RISK_API_PATH");
    expect(page).toContain("/login");
    expect(page).not.toMatch(/localStorage|sessionStorage/);
    expect(page).not.toMatch(/score\s*[:=]\s*\d|Math\.(round|random)/);
  });
  it("gezinme ve Komuta Merkezi bağlantısı var", () => {
    expect(read("src/lib/navigation.ts")).toContain("/dashboard/risk");
    expect(read("src/components/CommandCenter.tsx")).toContain("/dashboard/risk");
  });
});
