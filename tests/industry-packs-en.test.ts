import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INDUSTRY_PACKS, packDefinitionEnglish } from "../src/lib/industry/packs";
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
  it("on iki paketin tamamı kapsanıyor", () => {
    expect(INDUSTRY_PACKS.map((p) => p.id).sort()).toEqual(Object.keys(PACKS_EN).sort());
    expect(INDUSTRY_PACKS).toHaveLength(12);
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

  describe("KPI kayıtları: yalnızca değiştirilmemiş paket kaynaklı tanımlar çevrilir", () => {
    const pack = (id: string) => INDUSTRY_PACKS.find((p) => p.id === id)!;

    it("dokuz paketin her KPI'sı için paketten oluşturulan tanımın adı ve formülü İngilizce döner", () => {
      for (const p of INDUSTRY_PACKS) {
        for (const kpi of p.kpis) {
          const en = packDefinitionEnglish({
            source: "industry-pack",
            sourceRef: `${p.id}@${p.version}`,
            name: kpi.name,
            formulaText: kpi.formula,
          });
          expect(en, `${p.id}:${kpi.id}`).toEqual({ nameEn: kpi.nameEn, formulaTextEn: kpi.formulaEn });
        }
      }
    });

    it("örnek: gıda birim üretim maliyeti", () => {
      const food = pack("food_bakery");
      expect(
        packDefinitionEnglish({
          source: "industry-pack",
          sourceRef: `food_bakery@${food.version}`,
          name: "Birim üretim maliyeti (gıda)",
          formulaText: "toplam üretim maliyeti / üretilen birim",
        })
      ).toEqual({ nameEn: "Unit production cost (food)", formulaTextEn: "total production cost / units produced" });
    });

    it("kullanıcının oluşturduğu tanım (manual) paket adıyla aynı olsa bile çevrilmez", () => {
      expect(
        packDefinitionEnglish({
          source: "manual",
          sourceRef: null,
          name: "Birim üretim maliyeti (gıda)",
          formulaText: "toplam üretim maliyeti / üretilen birim",
        })
      ).toEqual({});
    });

    it("adı değiştirilmiş paket tanımı çevrilmez; formülü değiştirilmişse yalnızca ad çevrilir", () => {
      const ref = `food_bakery@${pack("food_bakery").version}`;
      expect(
        packDefinitionEnglish({ source: "industry-pack", sourceRef: ref, name: "Bizim birim maliyetimiz", formulaText: "toplam üretim maliyeti / üretilen birim" })
      ).toEqual({});
      expect(
        packDefinitionEnglish({ source: "industry-pack", sourceRef: ref, name: "Birim üretim maliyeti (gıda)", formulaText: "toplam maliyet / net birim" })
      ).toEqual({ nameEn: "Unit production cost (food)" });
    });

    it("paket sürümü eşleşmiyorsa (eski/yeni/eksik/bozuk sürüm) çevrilmez", () => {
      const food = pack("food_bakery");
      const base = { source: "industry-pack", name: "Birim üretim maliyeti (gıda)", formulaText: "toplam üretim maliyeti / üretilen birim" };
      for (const sourceRef of [
        `food_bakery@${food.version - 1}`,
        `food_bakery@${food.version + 1}`,
        "food_bakery",
        "food_bakery@",
        `food_bakery@${food.version}@x`,
        `food_bakery@${food.version}.0`,
      ]) {
        expect(packDefinitionEnglish({ ...base, sourceRef }), sourceRef).toEqual({});
      }
      expect(packDefinitionEnglish({ ...base, sourceRef: `food_bakery@${food.version}` }).nameEn).toBe("Unit production cost (food)");
    });

    it("sürümü 1'den büyük paket (manufacturing) yalnızca güncel sürümle eşleşir", () => {
      const mfg = pack("manufacturing");
      expect(mfg.version).toBeGreaterThan(1);
      const kpi = mfg.kpis[0];
      const def = { source: "industry-pack", name: kpi.name, formulaText: kpi.formula };
      expect(packDefinitionEnglish({ ...def, sourceRef: `manufacturing@${mfg.version}` }).nameEn).toBe(kpi.nameEn);
      expect(packDefinitionEnglish({ ...def, sourceRef: "manufacturing@1" })).toEqual({});
    });

    it("kaynak referansı başka pakete işaret ediyorsa veya yoksa çevrilmez", () => {
      expect(
        packDefinitionEnglish({ source: "industry-pack", sourceRef: "retail@1", name: "Birim üretim maliyeti (gıda)", formulaText: null })
      ).toEqual({});
      expect(
        packDefinitionEnglish({ source: "industry-pack", sourceRef: null, name: "Birim üretim maliyeti (gıda)", formulaText: null })
      ).toEqual({});
    });
  });

  it("arayüz EN formül, kavram ve ipucu alanlarını kullanır", () => {
    const discovery = read("src/app/dashboard/discovery/page.tsx");
    expect(discovery).toContain("k.kpi.formulaEn");
    expect(discovery).toContain("concept.labelEn");
    expect(discovery).toContain("hint.evidenceEn");
    const kpiPage = read("src/app/dashboard/kpi/page.tsx");
    expect(kpiPage).toContain("item.formulaTextEn");
    expect(kpiPage).toContain('locale === "en" && item.nameEn');
    expect(read("src/app/api/kpi-definitions/route.ts")).toContain("packDefinitionEnglish(definition)");
  });
});
