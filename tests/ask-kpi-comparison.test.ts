import { describe, expect, it } from "vitest";
import {
  comparisonStatements,
  computeKpiComparison,
  parsePeriodLabel,
  definitionDirection,
  resolveObservationPeriod,
} from "../src/lib/ai/ask-kpi-evidence";
import { extractInlineCitations, validateGroundedQuestionAnswer } from "../src/lib/ai/grounded-answer";
import type { GroundedEvidenceItem } from "../src/lib/ai/provider";
import type { KpiDefinition } from "../src/lib/db/repos/kpi-registry";
import { kpiSpecDirection } from "../src/lib/industry/kpi-directions";
import { INDUSTRY_PACKS, packDefinitionEnglish } from "../src/lib/industry/packs";
import { localizeServerText } from "../src/lib/server-text-i18n";

/**
 * Ask KPI karşılaştırması: hedef gerçekleşme ve önceki döneme göre değişim
 * sunucuda deterministik hesaplanır; model yalnızca yorumlar. Kaynak ref'leri
 * metinden yapılandırılmış alana taşınır. Model çağrısı yoktur.
 */

const obs = (value: number, observedAt: string, period: string | null = null) => ({ value, observedAt, period });

const base = {
  label: "Satış",
  unit: "TL",
  seriesRef: "kpi:Satış@org",
  definitionRef: "kpi-tanım:Satış",
  target: 100000,
  direction: "higher_is_better" as const,
  frequency: "monthly",
};

describe("1. kontrol örneği: 80.000 güncel, 100.000 hedef, 70.000 önceki dönem", () => {
  const c = computeKpiComparison({
    ...base,
    observations: [obs(80000, "2026-11-30T12:00:00Z", "2026-11"), obs(70000, "2026-10-31T12:00:00Z", "2026-10")],
  })!;

  it("hedef gerçekleşme %80, mutlak +10.000, yüzde +%14,29", () => {
    expect(c.targetAttainmentPct).toBe(80);
    expect(c.targetGap).toBe(-20000);
    expect(c.targetStatus).toBe("not_met");
    expect(c.absoluteChange).toBe(10000);
    expect(c.percentChange).toBe(14.29);
    expect(c.changeAssessment).toBe("improved");
    expect(c.omissions).toEqual([]);
    expect(c.current).toMatchObject({ value: 80000, period: "2026-11", periodBasis: "recorded" });
    expect(c.previous).toMatchObject({ value: 70000, period: "2026-10" });
    expect(c.targetPeriod).toBeNull();
  });

  it("kaynak olguları ve türetilmiş hesaplar ayrı işaretlenir; kaynak referansı korunur", () => {
    const statements = comparisonStatements(c);
    const facts = statements.filter((s) => !s.derived);
    const derived = statements.filter((s) => s.derived);
    expect(facts.map((s) => s.text)).toEqual([
      "Satış hedefi (KPI tanımı): 100000 TL; tanımda hedef için ayrı dönem belirtilmemiş.",
      "Satış önceki dönem (2026-10, veri tarihi 2026-10-31): 70000 TL; güncel dönem 2026-11 (veri tarihi 2026-11-30).",
    ]);
    expect(facts.map((s) => s.source)).toEqual(["kpi-tanım:Satış", "kpi:Satış@org"]);
    expect(derived.map((s) => s.text)).toEqual([
      "Hesaplanan (sunucu, deterministik): Satış hedef gerçekleşme oranı %80 (80000 / 100000); hedef karşılanmadı.",
      "Hesaplanan (sunucu, deterministik): Satış hedefe kalan fark 20000 TL (100000 - 80000); hedef karşılanmadı.",
      "Hesaplanan (sunucu, deterministik): Satış önceki döneme göre mutlak değişim +10000 TL, yüzde değişim +%14.29; iyileşme.",
    ]);
    expect(derived[0].source).toBe("hesap:Satış ← kpi:Satış@org + kpi-tanım:Satış");
    expect(derived[1].source).toBe("hesap:Satış ← kpi:Satış@org + kpi-tanım:Satış");
    expect(derived[2].source).toBe("hesap:Satış ← kpi:Satış@org");
  });

  it("TR arayüzde ondalık virgülle, EN arayüzde doğal İngilizceyle gösterilir", () => {
    const [, , change] = comparisonStatements(c).filter((s) => s.derived);
    expect(localizeServerText(change.text, "tr")).toContain("+%14,29");
    expect(comparisonStatements(c).map((s) => localizeServerText(s.text, "en"))).toEqual([
      "Target for Satış (KPI definition): 100000 TL; the definition specifies no separate target period.",
      "Satış previous period (2026-10, data date 2026-10-31): 70000 TL; current period 2026-11 (data date 2026-11-30).",
      "Calculated (server, deterministic): Satış target attainment 80% (80000 / 100000); target not met.",
      "Calculated (server, deterministic): Satış remaining gap to target 20000 TL (100000 - 80000); target not met.",
      "Calculated (server, deterministic): Satış absolute change vs previous period +10000 TL, percentage change +14.29%; improved.",
    ]);
  });
});

describe("2. önceki dönem değeri sıfır", () => {
  it("mutlak değişim var, yüzde değişim üretilmez ve nedeni söylenir", () => {
    const c = computeKpiComparison({
      ...base,
      observations: [obs(500, "2026-11-30T12:00:00Z", "2026-11"), obs(0, "2026-10-31T12:00:00Z", "2026-10")],
    })!;
    expect(c.absoluteChange).toBe(500);
    expect(c.percentChange).toBeNull();
    expect(c.omissions).toContain("previous_zero");
    const texts = comparisonStatements(c).map((s) => s.text).join("\n");
    expect(texts).toContain("önceki dönem değeri 0 olduğu için yüzde değişim hesaplanmadı");
    expect(texts).not.toMatch(/yüzde değişim [+-]?%/);
  });

  it("negatif önceki değerde de yüzde üretilmez", () => {
    const c = computeKpiComparison({
      ...base,
      observations: [obs(10, "2026-11-30T12:00:00Z", "2026-11"), obs(-5, "2026-10-31T12:00:00Z", "2026-10")],
    })!;
    expect(c.absoluteChange).toBe(15);
    expect(c.percentChange).toBeNull();
    expect(c.omissions).toContain("previous_negative");
  });
});

describe("3. önceki dönem verisi eksik", () => {
  it("tek gözlem: değişim hesaplanmaz, hedef oranı yine hesaplanır", () => {
    const c = computeKpiComparison({ ...base, observations: [obs(80000, "2026-11-30T12:00:00Z", "2026-11")] })!;
    expect(c.previous).toBeNull();
    expect(c.absoluteChange).toBeNull();
    expect(c.percentChange).toBeNull();
    expect(c.omissions).toEqual(["no_previous"]);
    expect(c.targetAttainmentPct).toBe(80);
    expect(comparisonStatements(c).map((s) => s.text)).toContain(
      "Hesaplanan (sunucu, deterministik): Satış: önceki dönem verisi yok; dönemsel değişim hesaplanmadı."
    );
  });

  it("aynı dönemin düzeltme kaydı önceki dönem sayılmaz", () => {
    const c = computeKpiComparison({
      ...base,
      observations: [
        obs(80000, "2026-11-30T15:00:00Z", "2026-11"),
        obs(78000, "2026-11-30T09:00:00Z", "2026-11"),
        obs(70000, "2026-10-31T12:00:00Z", "2026-10"),
      ],
    })!;
    expect(c.previous?.value).toBe(70000);
    expect(c.percentChange).toBe(14.29);
  });
});

describe("4. hedef tanımı eksik", () => {
  it("hedef oranı ve hedef durumu üretilmez; değişim yine hesaplanır", () => {
    const c = computeKpiComparison({
      ...base,
      target: null,
      observations: [obs(80000, "2026-11-30T12:00:00Z", "2026-11"), obs(70000, "2026-10-31T12:00:00Z", "2026-10")],
    })!;
    expect(c.targetAttainmentPct).toBeNull();
    expect(c.targetStatus).toBeNull();
    expect(c.definitionRef).toBeNull();
    expect(c.omissions).toEqual(["no_target"]);
    expect(c.percentChange).toBe(14.29);
    const statements = comparisonStatements(c);
    expect(statements.some((s) => s.text.includes("hedef gerçekleşme oranı"))).toBe(false);
    expect(statements.some((s) => s.text.includes("hedefi (KPI tanımı)"))).toBe(false);
    expect(statements.map((s) => s.text)).toContain(
      "Hesaplanan (sunucu, deterministik): Satış: KPI tanımında hedef yok; hedef gerçekleşme hesaplanmadı."
    );
  });

  it("sıfır veya negatif hedefle oran üretilmez", () => {
    const c = computeKpiComparison({ ...base, target: 0, observations: [obs(5, "2026-11-30T12:00:00Z", "2026-11")] })!;
    expect(c.targetAttainmentPct).toBeNull();
    expect(c.omissions).toContain("target_not_positive");
  });
});

describe("5. düşük değerin daha iyi olduğu KPI (hata oranı)", () => {
  const c = computeKpiComparison({
    label: "Hata oranı",
    unit: "%",
    seriesRef: "kpi:Hata oranı@org",
    definitionRef: "kpi-tanım:Hata oranı",
    target: 1,
    direction: "lower_is_better",
    frequency: "monthly",
    observations: [obs(2, "2026-11-30T12:00:00Z", "2026-11"), obs(3, "2026-10-31T12:00:00Z", "2026-10")],
  })!;

  it("düşüş iyileşmedir; hedefin üstünde kalmak hedefi karşılamamaktır", () => {
    expect(c.absoluteChange).toBe(-1);
    expect(c.percentChange).toBe(-33.33);
    expect(c.changeAssessment).toBe("improved");
    // "Gerçekleşme %200" yanıltıcı olurdu: düşük iyi KPI'da oran yerine sapma.
    expect(c.targetAttainmentPct).toBeNull();
    expect(c.targetDeviationPct).toBe(100);
    expect(c.targetGap).toBe(1);
    expect(c.targetStatus).toBe("not_met");
  });

  it("yüzde birimli KPI'da mutlak değişim yüzde puandır", () => {
    const texts = comparisonStatements(c).map((s) => s.text);
    expect(texts).toContain(
      "Hesaplanan (sunucu, deterministik): Hata oranı önceki döneme göre mutlak değişim -1 yüzde puan, yüzde değişim -%33.33; iyileşme."
    );
    expect(texts).toContain("Hata oranı hedefi (KPI tanımı): %1; tanımda hedef için ayrı dönem belirtilmemiş.");
    expect(texts).toContain(
      "Hesaplanan (sunucu, deterministik): Hata oranı hedefe göre fark +1 yüzde puan (hedefin %100 üzerinde; düşük değer daha iyi); hedef karşılanmadı."
    );
    expect(texts.some((t) => t.includes("hedef gerçekleşme oranı"))).toBe(false);
    expect(localizeServerText(texts.find((t) => t.includes("hedefe göre fark"))!, "en")).toBe(
      "Calculated (server, deterministic): Hata oranı gap to target +1 percentage points (100% above target; lower is better); target not met."
    );
    expect(localizeServerText(texts.find((t) => t.includes("mutlak değişim"))!, "en")).toBe(
      "Calculated (server, deterministic): Hata oranı absolute change vs previous period -1 percentage points, percentage change -33.33%; improved."
    );
  });

  it("yön bilinmiyorsa sayılar aynı, değerlendirme yok", () => {
    const unknown = computeKpiComparison({ ...base, direction: null, observations: [obs(2, "2026-11-30T12:00:00Z", "2026-11"), obs(3, "2026-10-31T12:00:00Z", "2026-10")] })!;
    expect(unknown.absoluteChange).toBe(-1);
    expect(unknown.changeAssessment).toBeNull();
    expect(unknown.targetStatus).toBeNull();
  });
});

describe("8. farklı ölçüm dönemleri yanlış karşılaştırılmaz", () => {
  const run = (current: string | null, previous: string | null, frequency: string | null = null) =>
    computeKpiComparison({
      ...base,
      frequency,
      observations: [obs(80000, "2026-11-30T12:00:00Z", current), obs(70000, "2026-09-30T12:00:00Z", previous)],
    })!;

  it("aylık ile çeyreklik karşılaştırılmaz", () => {
    const c = run("2026-11", "2026-Q3");
    expect(c.absoluteChange).toBeNull();
    expect(c.omissions).toContain("period_not_comparable");
  });

  it("ardışık olmayan aylar (Eylül → Kasım) karşılaştırılmaz", () => {
    const c = run("2026-11", "2026-09");
    expect(c.absoluteChange).toBeNull();
    expect(c.omissions).toContain("period_not_comparable");
  });

  it("dönem etiketi ve tanım sıklığı yoksa dönem bilinmez; hesap yapılmaz", () => {
    const c = run(null, null, null);
    expect(c.absoluteChange).toBeNull();
    expect(c.omissions).toContain("period_unknown");
  });

  it("çözülemeyen dönem etiketi tarihten tahmin edilmez", () => {
    expect(resolveObservationPeriod(obs(1, "2026-11-30T12:00:00Z", "Kasım 2026"), "monthly")).toBeNull();
  });

  it("etiket yoksa aylık tanım sıklığı ve gözlem tarihi (İstanbul) kullanılır", () => {
    const c = computeKpiComparison({
      ...base,
      observations: [obs(80000, "2026-11-30T22:30:00Z"), obs(70000, "2026-10-31T12:00:00Z")],
    })!;
    // 30 Kas 22:30 UTC = 1 Ara 01:30 İstanbul → Aralık; Ekim ile ardışık değil.
    expect(c.current.period).toBe("2026-12");
    expect(c.omissions).toContain("period_not_comparable");
    const ok = computeKpiComparison({
      ...base,
      observations: [obs(80000, "2026-11-30T12:00:00Z"), obs(70000, "2026-10-31T12:00:00Z")],
    })!;
    expect(ok.current).toMatchObject({ period: "2026-11", periodBasis: "observation_date" });
    expect(ok.percentChange).toBe(14.29);
  });

  it("çeyrek ve yıl sınırı ardışıklığı doğru çözülür", () => {
    expect(parsePeriodLabel("2026-Q1")!.index - parsePeriodLabel("2025-Q4")!.index).toBe(1);
    expect(parsePeriodLabel("2026-01")!.index - parsePeriodLabel("2025-12")!.index).toBe(1);
    expect(parsePeriodLabel("2026-13")).toBeNull();
    expect(parsePeriodLabel("2026-02-30")).toBeNull();
  });
});

describe("6–7. iç ref etiketleri gösterilmez; kaynak izlenebilirliği korunur", () => {
  const evidence: GroundedEvidenceItem[] = [
    { ref: "E1", source: "kpi:Satış@org", text: "Satış: son değer 80000", kind: "organization" },
    { ref: "E2", source: "hesap:Satış ← kpi:Satış@org", text: "hedef gerçekleşme %80", kind: "derived_calculation" },
    { ref: "E3", source: "Belge · parça 1", text: "sentetik belge", kind: "organization" },
  ];
  const allowed = new Set(evidence.map((e) => e.ref));

  it("yalnızca atıf grupları işlenir; düz metindeki E5 gibi ifadelere dokunulmaz", () => {
    expect(extractInlineCitations("Satış 80.000 TL (E1). Hedefin %80'i [kaynak: E2, E3].", allowed)).toEqual({
      text: "Satış 80.000 TL. Hedefin %80'i.",
      validRefs: ["E1", "E2", "E3"],
      invalidRefs: [],
    });
    expect(extractInlineCitations("Sevkiyat E5 otoyolu üzerinden yapılır.", allowed).text).toBe(
      "Sevkiyat E5 otoyolu üzerinden yapılır."
    );
    expect(extractInlineCitations("Değer (E9) arttı.", allowed)).toEqual({ text: "Değer arttı.", validRefs: [], invalidRefs: ["E9"] });
  });

  it("doğrulayıcı geçerli satır içi ref'leri yapılandırılmış alana taşır, geçersizleri göstermez", () => {
    const result = validateGroundedQuestionAnswer(
      {
        answer: "Kasım satışı 80.000 TL (E1); hedefin %80'i gerçekleşti (E2) (E9).",
        answerSourceRefs: ["E1"],
        statements: [
          { label: "fact", text: "Son satış 80.000 TL (E1).", sourceRefs: ["E1"] },
          { label: "fact", text: "Hedef gerçekleşme %80 (E2, E7).", sourceRefs: ["E1"] },
        ],
      },
      evidence
    );
    expect(result.answer).toBe("Kasım satışı 80.000 TL; hedefin %80'i gerçekleşti.");
    expect(result.answer).not.toMatch(/\bE\d+\b/);
    expect(result.answerSourceRefs).toEqual(["E1", "E2"]);
    expect(result.statements.map((s) => s.text)).toEqual(["Son satış 80.000 TL.", "Hedef gerçekleşme %80."]);
    expect(result.statements[1].sourceRefs).toEqual(["E1", "E2"]);
    expect(JSON.stringify(result)).not.toContain("E7");
    expect(JSON.stringify(result)).not.toContain("E9");
  });

  it("yalnızca ref etiketinden oluşan statement reddedilir", () => {
    expect(() =>
      validateGroundedQuestionAnswer(
        { answer: "Cevap.", answerSourceRefs: ["E1"], statements: [{ label: "fact", text: "(E1)", sourceRefs: ["E1"] }] },
        evidence
      )
    ).toThrow(/yalnızca ref/);
  });
});

describe("definitionDirection — paket eşleştirmesi packDefinitionEnglish ile aynı sözleşme", () => {
  const pack = INDUSTRY_PACKS.find((p) => p.kpis.some((k) => kpiSpecDirection(k)))!;
  const spec = pack.kpis.find((k) => kpiSpecDirection(k))!;
  const base: KpiDefinition = {
    id: "d1",
    orgId: "o1",
    name: spec.name,
    description: null,
    unit: null,
    formulaText: spec.formula,
    owner: null,
    department: null,
    target: null,
    warnThreshold: null,
    criticalThreshold: null,
    updateFrequency: null,
    source: "industry-pack",
    sourceRef: `${pack.id}@${pack.version}`,
    createdAt: "2026-12-07T00:00:00.000Z",
    governanceState: "discovered",
    approvedRevision: null,
  };

  it("güncel paket sürümüyle eşleşen değiştirilmemiş tanımın yönünü paketten alır", () => {
    expect(definitionDirection(base)).toBe(kpiSpecDirection(spec));
    expect(packDefinitionEnglish(base).nameEn).toBe(spec.nameEn);
  });

  it("eski sürüm, bilinmeyen paket, fazladan @, değiştirilmiş ad veya manual kaynakta paket yönü kullanılmaz", () => {
    for (const variant of [
      { sourceRef: `${pack.id}@${pack.version - 1}` },
      { sourceRef: `yok@${pack.version}` },
      { sourceRef: `${pack.id}@${pack.version}@x` },
      { name: `${spec.name} (bizim)` },
      { source: "manual" },
      { sourceRef: null },
    ]) {
      const definition = { ...base, ...variant };
      expect(definitionDirection(definition), JSON.stringify(variant)).toBeNull();
      expect(packDefinitionEnglish(definition), JSON.stringify(variant)).toEqual({});
    }
  });
});
