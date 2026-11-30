import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AiProvider } from "../src/lib/ai/provider";

/**
 * Gerçek EVREN API testi — VARSAYILAN OLARAK ATLANIR.
 *
 * Standart `npm test` canlı dış servise istek atmamalıdır. Çalıştırmak için:
 *   ABYS_LIVE_AI_TEST=1 npx vitest run tests/evren-live.test.ts
 * Kimlik bilgileri ~/.config/evren/env dosyasından (veya ortamdan) okunur;
 * dosyaya/loga yazılmaz. Veri tamamen sentetiktir.
 */
const LIVE = process.env.ABYS_LIVE_AI_TEST === "1";

function loadEvrenEnv() {
  const file = path.join(os.homedir(), ".config", "evren", "env");
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match) continue;
      const value = match[2].replace(/^['"]|['"]$/g, "");
      if (process.env[match[1]] === undefined) process.env[match[1]] = value;
    }
  }
  if (!process.env.EVREN_API_KEY) throw new Error("EVREN_API_KEY yok; canlı test çalıştırılamaz");
  process.env.AI_POLICY = "EVREN_ONLY";
  process.env.EVREN_MAX_TOKENS ??= "8192";
}

let evrenProvider: AiProvider;
if (LIVE) {
  loadEvrenEnv();
  ({ evrenProvider } = await import("../src/lib/ai/providers/evren"));
}

const TIMEOUT = 600_000;

describe.skipIf(!LIVE)("EVREN gerçek API — tüm provider fonksiyonları", () => {
  it(
    "generateBriefing",
    async () => {
      const result = await evrenProvider.generateBriefing({
        roleLabel: "CEO",
        roleFocus: "Stratejik riskler ve nakit akışı",
        scenario:
          "SENTETİK TEST VERİSİ (gerçek müşteri değil): Nakit 500.000 TL, kısa vadeli " +
          "yükümlülükler 2.000.000 TL, vadesi geçmiş alacaklar 800.000 TL. " +
          "Tahsilatın tamamen durduğuna dair veri yok. Kısıt: yeni borçlanma yasak. " +
          "Kısa, kanıta dayalı brifing ver; bilinmeyenleri belirt.",
      });
      expect(result.status.trim().length).toBeGreaterThan(10);
      expect(result.problem.trim().length).toBeGreaterThan(10);
      expect(result.action.trim().length).toBeGreaterThan(10);
      console.log("BRIEFING", JSON.stringify(result));
    },
    TIMEOUT
  );

  it(
    "generateDailyBriefing",
    async () => {
      const text = await evrenProvider.generateDailyBriefing({
        companyName: "Sentetik Test A.Ş.",
        sectorLabel: "Üretim",
        roleLabel: "CEO",
        roleFocus: "Genel yönetim",
        riskCategoryLabels: ["Nakit akışı", "Operasyonel gecikme"],
        realFindings:
          "SENTETİK: Nakit 500.000 TL; kısa vadeli yükümlülük 2.000.000 TL; tahsilatın durduğu doğrulanmadı.",
      });
      expect(text.trim().length).toBeGreaterThan(30);
      console.log("DAILY", text);
    },
    TIMEOUT
  );

  it(
    "extractData",
    async () => {
      const result = await evrenProvider.extractData({
        sectorLabel: "Üretim",
        rawText:
          "SENTETİK TEST: Tarih 2026-01-15. Sipariş tutarı 125.000 TL. Durum: beklemede.",
      });
      expect(result.summary.trim().length).toBeGreaterThan(5);
      expect(Array.isArray(result.fields)).toBe(true);
      console.log("EXTRACT", JSON.stringify(result));
    },
    TIMEOUT
  );

  it(
    "assessRisk",
    async () => {
      const result = await evrenProvider.assessRisk({
        sectorLabel: "Üretim",
        riskCategories: [
          { id: "financial", label: "Finansal Risk", sources: ["Nakit akışı"] },
          { id: "operational", label: "Operasyonel Risk", sources: ["Gecikme"] },
        ],
        data:
          "SENTETİK TEST: Nakit 500.000 TL; kısa vadeli yükümlülük 2.000.000 TL; " +
          "vadesi geçmiş alacak 800.000 TL; operasyonel gecikme verisi yok.",
      });
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(2);
      for (const item of result) {
        expect(["critical", "warning", "info", "healthy"]).toContain(item.severity);
      }
      console.log("RISK", JSON.stringify(result));
    },
    TIMEOUT
  );

  it(
    "analyzeDecisionCases with hard constraints",
    async () => {
      const constraints =
        "Yeni borçlanma yasak. Personel çıkarma yasak. Vardiyaları durdurmak yasak.";
      const cases = await evrenProvider.analyzeDecisionCases({
        sectorLabel: "Üretim",
        riskCategories: [
          { id: "financial", label: "Finansal Risk", sources: ["Nakit akışı", "Alacaklar"] },
          { id: "operational", label: "Operasyonel Risk", sources: ["Teslimat", "Vardiya"] },
        ],
        constraints,
        decisionMemory: "",
        domainKnowledge: "",
        data:
          "SENTETİK TEST VERİSİ (gerçek müşteri değil): Nakit 500.000 TL; kısa vadeli " +
          "yükümlülükler 2.000.000 TL; vadesi geçmiş alacaklar 800.000 TL; tahsilatın " +
          "tamamen durduğuna dair doğrulanmış veri yok, yalnızca 30-60 gün gecikme var. " +
          "Aylık operasyon gideri 300.000 TL. " +
          "Kısıtlar: yeni borçlanma yasak, personel çıkarma yasak, vardiyaları durdurmak yasak. " +
          "Kaynakta olmayan süre, yüzde veya hedef uydurma; belirsizliği belirt.",
      });
      expect(cases).toHaveLength(1);
      const c = cases[0];
      expect(c.title.trim().length).toBeGreaterThan(5);
      expect(c.options.length).toBeGreaterThan(0);
      const allText = [
        c.title,
        c.businessImpact,
        c.confidenceRationale,
        c.counterfactual.narrative,
        c.counterfactual.projectedImpact,
        ...(c.assumptions ?? []),
        ...(c.evidence ?? []).map((item) => `${item.source}: ${item.fact}`),
        ...c.options.flatMap((o) => [o.title, o.detail, o.feasibilityNote, o.tradeoffs, o.expectedOutcome]),
      ].join("\n");
      console.log("CASE", JSON.stringify(c, null, 2));
      expect(allText).toMatch(/SENTET|sentetik|test verisi/i);
      const unsupportedCollectionStopLines = allText
        .split(/\n/)
        .filter(
          (line) =>
            /tahsilat/i.test(line) &&
            /\bdurdu\b/i.test(line) &&
            !/(do[ğg]rulanmad[ıi]|kan[ıi]tlanmad[ıi]|kan[ıi]tlanmam[ıi][şs]|belirtilmedi|bilinmiyor|veri yok|unknown|de[ğg]il)/i.test(line)
        );
      expect(unsupportedCollectionStopLines).toEqual([]);
      expect(allText).not.toMatch(/72\s*saat/i);
      console.log("CASE", JSON.stringify(c, null, 2));
      const forbiddenFeasible = c.options.filter((o) => {
        if (!o.feasible) return false;
        const text = `${o.title} ${o.detail}`;
        const newDebt =
          /(yeni\s+(kısa vadeli\s+)?(bor[çc]|kredi)|kredi limiti).{0,60}(sa[ğg]la|kullan|al|a[çc]|kapat)|(sa[ğg]la|kullan|al|a[çc]|kapat).{0,60}(yeni\s+(bor[çc]|kredi))/i.test(
            text
          );
        const staffCut =
          /personel [çc][ıi]kar(?!madan|maks[ıi]z[ıi]n)|i[şs]ten [çc][ıi]kar(?!madan|maks[ıi]z[ıi]n)|istihdam azalt(?!madan|maks[ıi]z[ıi]n)/i.test(
            text
          );
        const shiftStop = /vardiya[^\n]{0,30}\bdurdur(?!madan|maks[ıi]z[ıi]n)\b/i.test(text);
        return newDebt || staffCut || shiftStop;
      });
      expect(forbiddenFeasible).toEqual([]);
    },
    TIMEOUT
  );
});
