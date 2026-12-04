import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INDUSTRY_PACKS, packFormulaEnglish } from "../src/lib/industry/packs";
import { PACKS_EN } from "../src/lib/industry/packs-en";
import { BUSINESS_CONCEPTS, BUSINESS_MODEL_RULES, detectBusinessConcepts, inferBusinessModelHints } from "../src/lib/industry/concepts";

/**
 * Dokuz sektör paketinin İngilizce içeriği eksiksiz ve TR tanımla aynı hesabı
 * anlatır. Yeni KPI veya metin eklenip EN karşılığı unutulursa bu test kırılır.
 */

const TURKISH = /[çğıöşüÇĞİÖŞÜ]|\b(ve|toplam|birim|oranı|sayısı|dönem|kayıt)\b/;
const read = (p: string) => readFileSync(path.join(__dirname, "..", p), "utf8");

/** Formülün hesap iskeleti: operatörler ve parantezler (dil bağımsız). */
function skeleton(formula: string): string {
  return formula.replace(/[^/×−+()]/g, "");
}

describe("sektör paketleri — İngilizce içerik tamlığı", () => {
  it("dokuz paketin tamamı kapsanıyor", () => {
    expect(INDUSTRY_PACKS.map((p) => p.id).sort()).toEqual(Object.keys(PACKS_EN).sort());
    expect(INDUSTRY_PACKS).toHaveLength(9);
  });

  for (const pack of INDUSTRY_PACKS) {
    describe(pack.id, () => {
      it("paket adı, açıklaması ve alt sektörleri İngilizce", () => {
        expect(pack.labelEn, "labelEn").toBeTruthy();
        expect(pack.noteEn, "noteEn").toBeTruthy();
        expect(pack.noteEn).not.toMatch(TURKISH);
        for (const sub of pack.subsectors) {
          expect(sub.labelEn, sub.id).toBeTruthy();
          expect(sub.labelEn).not.toMatch(TURKISH);
        }
      });

      for (const kpi of pack.kpis) {
        it(`${kpi.id}: ad, formül, not, veri koşulu ve tanım kaynağı İngilizce`, () => {
          expect(kpi.nameEn, "nameEn").toBeTruthy();
          expect(kpi.formulaEn, "formulaEn").toBeTruthy();
          expect(Boolean(kpi.noteEn)).toBe(Boolean(kpi.note));
          expect(Boolean(kpi.dataConditionsEn)).toBe(Boolean(kpi.dataConditions));
          expect(Boolean(kpi.definitionSourceEn)).toBe(Boolean(kpi.definitionSource));
          for (const text of [kpi.nameEn, kpi.formulaEn, kpi.noteEn, kpi.dataConditionsEn, kpi.definitionSourceEn]) {
            if (text) expect(text).not.toMatch(TURKISH);
          }
          // Aynı hesap: bölme, çarpma, çıkarma, toplama ve gruplama birebir aynı.
          expect(skeleton(kpi.formulaEn!)).toBe(skeleton(kpi.formula));
          // Sayısal sabitler (× 100, × 1000, 30 gün vb.) korunur.
          expect(kpi.formulaEn!.match(/\d+/g) ?? []).toEqual(kpi.formula.match(/\d+/g) ?? []);
        });
      }
    });
  }

  it("EN veri dosyasında var olmayan pakete/KPI'ya ait eski anahtar yok", () => {
    for (const [packId, en] of Object.entries(PACKS_EN)) {
      const pack = INDUSTRY_PACKS.find((p) => p.id === packId)!;
      for (const kpiId of Object.keys(en.kpis)) {
        expect(pack.kpis.some((k) => k.id === kpiId), `${packId}:${kpiId}`).toBe(true);
      }
    }
  });

  it("kavram ve iş modeli etiketleri İngilizce; ipucu kanıtı EN etiketlerle döner", () => {
    for (const c of [...BUSINESS_CONCEPTS, ...BUSINESS_MODEL_RULES]) {
      expect(c.labelEn, c.id).toBeTruthy();
      expect(c.labelEn).not.toMatch(TURKISH);
    }
    const concepts = detectBusinessConcepts({
      fieldNames: ["order_id", "inventory_qty", "price", "revenue"],
      entityCounts: { order: 5, inventory: 3 },
    });
    const retail = inferBusinessModelHints(concepts).find((h) => h.id === "retail")!;
    expect(retail.labelEn).toBe("Retail / sales from stock");
    expect(retail.evidenceEn).toHaveLength(retail.evidence.length);
    expect(retail.evidenceEn.join(" ")).not.toMatch(TURKISH);
  });

  it("saklı paket formülü EN'e çevrilir; kullanıcının düzenlediği formül çevrilmez", () => {
    expect(packFormulaEnglish("fire birim / toplam üretim")).toBe("scrapped units / total production");
    // Aynı TR formül iki pakette aynı EN karşılığa sahip.
    expect(packFormulaEnglish("satılan malın maliyeti / ortalama stok değeri")).toBe(
      "cost of goods sold / average inventory value"
    );
    expect(packFormulaEnglish("fire birim / toplam üretim (düzeltilmiş)")).toBeNull();
    expect(packFormulaEnglish(null)).toBeNull();
  });

  it("arayüz EN formül, kavram ve ipucu alanlarını kullanır", () => {
    const discovery = read("src/app/dashboard/discovery/page.tsx");
    expect(discovery).toContain("k.kpi.formulaEn");
    expect(discovery).toContain("concept.labelEn");
    expect(discovery).toContain("hint.evidenceEn");
    expect(read("src/app/dashboard/kpi/page.tsx")).toContain("item.formulaTextEn");
    expect(read("src/app/api/kpi-definitions/route.ts")).toContain("packFormulaEnglish");
  });
});
