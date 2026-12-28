import { describe, expect, it } from "vitest";
import { SECTOR_CALCULATORS, calculatorFieldIssue, type CalculatorDef } from "../src/lib/calculators";
import { buildKnowledgeBlock } from "../src/lib/domain-knowledge";

/**
 * Tarım, müşteri operasyonları ve enerji: eski hesaplayıcı ve bilgi paketi
 * akışlarında kaynağı olmayan sayısal benchmark/eşik/maliyet/varsayılan yok.
 * Hesap yalnızca açık girilen değerlerle yapılır; boş, sıfır payda, negatif
 * veya parça > bütün durumunda sonuç üretilmez. Diğer sektörler değişmez.
 */

const SECTORS = ["agri", "customerops", "energy"] as const;

function calc(sector: (typeof SECTORS)[number], id: string): CalculatorDef {
  const def = SECTOR_CALCULATORS[sector].find((c) => c.id === id);
  if (!def) throw new Error(`${sector}/${id} yok`);
  return def;
}

describe("bilgi paketi: sayısal hüküm yok", () => {
  for (const sector of SECTORS) {
    it(`${sector}: maliyet katsayısı/referans hesap yok, rakam içermez, kurum verisine yönlendirir`, () => {
      const block = buildKnowledgeBlock(sector);
      expect(block.length).toBeGreaterThan(0);
      expect(block).not.toContain("Maliyet katsayıları");
      expect(block).not.toContain("REFERANS HESAPLAR");
      expect(block).not.toMatch(/\d/);
      expect(block).toContain("kurumun kendi KPI tanımı veya ölçülmüş verisiyle");
    });
  }
});

describe("eski hesaplayıcılar: varsayılan ve benchmark yok", () => {
  for (const sector of SECTORS) {
    it(`${sector}: hiçbir alanda varsayılan yok; her alan doğrulama kısıtı taşır`, () => {
      for (const def of SECTOR_CALCULATORS[sector]) {
        for (const field of def.fields) {
          expect(field.defaultValue, `${def.id}.${field.key}`).toBeUndefined();
          expect(field.constraint, `${def.id}.${field.key}`).toBeDefined();
        }
      }
    });

    it(`${sector}: boş, sıfır payda, negatif veya sayı olmayan girdide sonuç üretilmez`, () => {
      for (const def of SECTOR_CALCULATORS[sector]) {
        const valid = Object.fromEntries(def.fields.map((f, i) => [f.key, 1_000 * (def.fields.length - i)]));
        expect(def.compute(valid).length, def.id).toBeGreaterThan(0);
        for (const field of def.fields) {
          expect(def.compute({ ...valid, [field.key]: Number.NaN }), `${def.id}.${field.key}=NaN`).toEqual([]);
          const { [field.key]: _omit, ...without } = valid;
          void _omit;
          expect(def.compute(without), `${def.id}.${field.key} eksik`).toEqual([]);
          expect(def.compute({ ...valid, [field.key]: -1 }), `${def.id}.${field.key}=-1`).toEqual([]);
          if (field.constraint === "positive") {
            expect(def.compute({ ...valid, [field.key]: 0 }), `${def.id}.${field.key}=0`).toEqual([]);
          }
        }
      }
    });
  }

  it("müşteri operasyonları: huni oranları nötr; parça bütünü aşarsa sonuç yok", () => {
    const funnel = calc("customerops", "funnel");
    expect(funnel.compute({ toplamData: 1_000, ulasilanData: 600, kayitData: 30 })).toEqual([
      { label: "Ulaşma Oranı", value: "%60.0", tone: "neutral" },
      { label: "Toplam Dönüşüm Oranı", value: "%3.0", tone: "neutral" },
      { label: "Ulaşılandan Dönüşüm Oranı", value: "%5.0", tone: "neutral" },
    ]);
    expect(funnel.compute({ toplamData: 1_000, ulasilanData: 1_200, kayitData: 30 })).toEqual([]);
    expect(funnel.compute({ toplamData: 1_000, ulasilanData: 600, kayitData: 700 })).toEqual([]);
  });

  it("müşteri operasyonları: kapasite sapması yalnızca kurumun girdiği sınırla karşılaştırılır", () => {
    const capacity = calc("customerops", "agent-capacity");
    const field = capacity.fields.find((f) => f.key === "onerilenMaxKapasite")!;
    expect(field.label).toContain("Kurum Tanımlı");
    expect(capacity.compute({ toplamData: 6_000, danismanSayisi: 10, onerilenMaxKapasite: 500 })).toEqual([
      { label: "Kişi Başı Ortalama Data", value: "600", tone: "neutral" },
      { label: "Kurum Tanımlı Kapasiteye Göre Sapma", value: "%20.0", tone: "bad" },
    ]);
    expect(capacity.compute({ toplamData: 4_000, danismanSayisi: 10, onerilenMaxKapasite: 500 })[1]).toEqual({
      label: "Kurum Tanımlı Kapasiteye Göre Sapma",
      value: "%-20.0",
      tone: "good",
    });
  });

  it("enerji: arz/talep %100 karşılaştırması tanımsal; kesinti maliyeti nötr", () => {
    const supply = calc("energy", "supply-demand");
    expect(supply.compute({ uretimKapasitesi: 90, tahminiTalep: 100 })).toEqual([
      { label: "Talebi Karşılama Oranı", value: "%90.0", tone: "bad" },
    ]);
    expect(supply.compute({ uretimKapasitesi: 120, tahminiTalep: 100 })[0].tone).toBe("good");
    expect(calc("energy", "outage-cost").compute({ kesintiSuresi: 3, saatlikKayip: 50_000 })).toEqual([
      { label: "Toplam Kesinti Maliyeti", value: `${(150_000).toLocaleString("tr-TR")} ₺`, tone: "neutral" },
    ]);
  });

  it("tarım: birim maliyet/kâr ve sulama karşılama oranı açık değerlerle doğru", () => {
    expect(calc("agri", "yield-cost").compute({ toplamMaliyet: 100_000, uretimMiktari: 10_000, satisFiyati: 12 })).toEqual([
      { label: "Birim Maliyet", value: "10.00 ₺", tone: "neutral" },
      { label: "Tahmini Toplam Kâr", value: `${(20_000).toLocaleString("tr-TR")} ₺`, tone: "good" },
    ]);
    expect(calc("agri", "yield-cost").compute({ toplamMaliyet: 150_000, uretimMiktari: 10_000, satisFiyati: 12 })[1].tone).toBe("bad");
    expect(calc("agri", "irrigation").compute({ mevcutKapasite: 800, ihtiyac: 1_000 })).toEqual([
      { label: "Karşılama Oranı", value: "%80.0", tone: "bad" },
    ]);
  });

  it("alan doğrulaması: boş → missing; sayı değil/kısıt dışı → invalid", () => {
    const positive = { key: "x", label: "X", constraint: "positive" as const };
    const nonNegative = { key: "y", label: "Y", constraint: "nonNegative" as const };
    expect(calculatorFieldIssue(positive, "")).toBe("missing");
    expect(calculatorFieldIssue(positive, "  ")).toBe("missing");
    expect(calculatorFieldIssue(positive, undefined)).toBe("missing");
    expect(calculatorFieldIssue(positive, "abc")).toBe("invalid");
    expect(calculatorFieldIssue(positive, "0")).toBe("invalid");
    expect(calculatorFieldIssue(positive, "2.5")).toBeNull();
    expect(calculatorFieldIssue(nonNegative, "0")).toBeNull();
    expect(calculatorFieldIssue(nonNegative, -3)).toBe("invalid");
  });
});

describe("diğer sektörler değişmedi", () => {
  it("havacılık gecikme hesaplayıcısı varsayılanını ve kısıtsız alanlarını korur", () => {
    const delay = SECTOR_CALCULATORS.aviation.find((c) => c.id === "delay-cost")!;
    expect(delay.fields.find((f) => f.key === "dakikaMaliyet")?.defaultValue).toBe(85);
    expect(delay.fields.every((f) => f.constraint === undefined)).toBe(true);
  });

  it("üç sektör dışında hiçbir hesaplayıcı alanına kısıt eklenmedi", () => {
    for (const [sector, defs] of Object.entries(SECTOR_CALCULATORS)) {
      if ((SECTORS as readonly string[]).includes(sector)) continue;
      for (const def of defs) expect(def.fields.every((f) => f.constraint === undefined), `${sector}/${def.id}`).toBe(true);
    }
  });

  it("havacılık bilgi paketi maliyet katsayılarını korur (bu düzeltme kapsamı dışı)", () => {
    expect(buildKnowledgeBlock("aviation")).toContain("Maliyet katsayıları");
  });
});

describe("sektörü seçilmemiş kurum", () => {
  it("modele kaynaksız ceza veya doluluk oranı verilmez", () => {
    expect(buildKnowledgeBlock("other")).not.toMatch(/%\s?\d|Cezalı|doluluğu/);
  });
});
