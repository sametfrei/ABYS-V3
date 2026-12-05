import { describe, expect, it } from "vitest";
import { getTemplates, runComparison } from "../src/lib/scenario-engine";
import { runMonteCarlo } from "../src/lib/scenario-simulation";
import { SECTORS } from "../src/lib/sectors";
import {
  SCENARIO_UNIT_EN,
  scenarioRunName,
  scenarioSensitivityEffect,
  scenarioSimulationNote,
  scenarioTexts,
  scenarioUnit,
} from "../src/lib/scenario-i18n";

/**
 * Senaryo Laboratuvarı TR/EN görünüm metinleri: her sektörün her şablonu için
 * İngilizce katman tam, Türkçe karakter içermez ve hesap etiketleriyle birebir
 * eşleşir. Hesap değişmez; yalnızca dil.
 */

const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;

const allTemplates = [...new Map(SECTORS.flatMap((s) => getTemplates(s.id)).map((tpl) => [tpl.id, tpl])).values()];

function sampleInputs(tpl: (typeof allTemplates)[number]) {
  return Object.fromEntries(tpl.variables.map((v) => [v.id, Math.max(v.min, Math.min(v.max, v.value || v.min + v.step || 1))]));
}

describe("senaryo şablonları — İngilizce katman tamlığı", () => {
  it("tüm sektörlerden en az 12 benzersiz şablon toplanır", () => {
    expect(allTemplates.length).toBeGreaterThanOrEqual(12);
  });

  for (const tpl of allTemplates) {
    it(`${tpl.id}: başlık, açıklama, formül, sınırlar, değişkenler, sonuçlar ve birimler İngilizce`, () => {
      const en = tpl.en!;
      expect(en, tpl.id).toBeDefined();
      for (const text of [en.label, en.description, en.formulaText, ...en.limitations]) {
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(TURKISH);
      }
      expect(en.limitations).toHaveLength(tpl.limitations.length);
      expect(Object.keys(en.variables).sort()).toEqual(tpl.variables.map((v) => v.id).sort());
      for (const label of Object.values(en.variables)) expect(label).not.toMatch(TURKISH);

      const results = tpl.compute(sampleInputs(tpl));
      expect(Object.keys(en.results).sort()).toEqual(results.map((r) => r.label).sort());
      for (const label of Object.values(en.results)) expect(label).not.toMatch(TURKISH);

      for (const unit of [...tpl.variables.map((v) => v.unit), ...results.map((r) => r.unit)]) {
        expect(SCENARIO_UNIT_EN[unit], `${tpl.id}: birim "${unit}"`).toBeDefined();
        expect(SCENARIO_UNIT_EN[unit]).not.toMatch(TURKISH);
      }
    });
  }
});

describe("senaryo görünüm yardımcıları", () => {
  const tpl = getTemplates("customerops").find((x) => x.id === "ticket-backlog")!;

  it("TR'de metin aynen kalır, EN'de katman kullanılır", () => {
    const tr = scenarioTexts(tpl, "tr");
    expect(tr.label).toBe(tpl.label);
    expect(tr.variableLabel("agents", "Aktif temsilci sayısı")).toBe("Aktif temsilci sayısı");
    expect(tr.resultLabel("Kapasite kullanımı")).toBe("Kapasite kullanımı");

    const en = scenarioTexts(tpl, "en");
    expect(en.label).toBe("Ticket backlog and team capacity");
    expect(en.variableLabel("agents", "x")).toBe("Active agents");
    expect(en.variableLabelFromTr("Aktif temsilci sayısı")).toBe("Active agents");
    expect(en.resultLabel("Kapasite kullanımı")).toBe("Capacity utilisation");
    expect(en.limitation(tpl.limitations[0])).toBe(tpl.en!.limitations[0]);
    expect(en.limitation("Bilinmeyen sınır")).toBe("Bilinmeyen sınır");
  });

  it("EN katmanı yoksa (eski istemci verisi) Türkçe gösterilir; uydurma çeviri yok", () => {
    const en = scenarioTexts({ ...tpl, en: null }, "en");
    expect(en.label).toBe(tpl.label);
    expect(en.resultLabel("Kapasite kullanımı")).toBe("Kapasite kullanımı");
  });

  it("çalıştırma adları, birimler ve duyarlılık metni dile göre", () => {
    const { runs, sensitivity } = runComparison(tpl, { ticketsPerDay: 1_000, agents: 20, ticketsPerAgentDay: 40, days: 5 });
    expect(runs.map((r) => scenarioRunName(r.name, "en"))).toEqual(["Base", "Optimistic (−30%)", "Pessimistic (+50%)"]);
    expect(runs.map((r) => scenarioRunName(r.name, "tr"))).toEqual(runs.map((r) => r.name));
    expect(scenarioUnit("adet/gün", "en")).toBe("units/day");
    expect(scenarioUnit("adet/gün", "tr")).toBe("adet/gün");
    expect(scenarioUnit("bilinmeyen", "en")).toBe("bilinmeyen");
    for (const s of sensitivity) {
      const en = scenarioSensitivityEffect(s.effect, "en");
      expect(en).toMatch(/^\+10% → total [+-]?\d/);
      expect(en).not.toMatch(TURKISH);
      expect(scenarioSensitivityEffect(s.effect, "tr")).toBe(s.effect);
    }
  });

  it("Monte Carlo notu EN'de çevrilir (simülasyonun gerçek notuyla)", () => {
    const sim = runMonteCarlo(tpl, { ticketsPerDay: 1_000, agents: 20, ticketsPerAgentDay: 40, days: 5 }, { samples: 200, seed: 7 });
    expect(scenarioSimulationNote(sim.note, "tr")).toBe(sim.note);
    const en = scenarioSimulationNote(sim.note, "en");
    expect(en).not.toBe(sim.note);
    expect(en).not.toMatch(TURKISH);
  });
});
