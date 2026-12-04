import { describe, expect, it } from "vitest";
import { buildGroundedAnswerPrompt, enforceGroundedNumbers } from "../src/lib/ai/grounded-answer";
import { buildNumberContext, unsupportedClaims } from "../src/lib/ai/number-claims";
import { comparisonStatements, computeKpiComparison, sourceSpreadStatement } from "../src/lib/ai/ask-kpi-evidence";
import { documentMentions } from "../src/lib/db/repos/documents";
import { localizeServerText } from "../src/lib/server-text-i18n";
import type { GroundedEvidenceItem, GroundedQuestionAnswer } from "../src/lib/ai/provider";

/**
 * EVREN kabul testinde (2026-12-04) bulunan Ask açıklarının birim testleri:
 * yanıt dili, sunucuda hesaplanmayan sayıların engellenmesi, hedefe kalan fark
 * ve kaynaklar arası farkın deterministik hesabı, soruda adı geçen belgeler.
 */

const evidence: GroundedEvidenceItem[] = [
  { ref: "E1", source: "kpi:Satış@org", text: "Satış: son değer 80000 (2026-11-30).", kind: "organization" },
  {
    ref: "E2",
    source: "hesap:Satış ← kpi:Satış@org + kpi-tanım:Satış",
    text: "Hesaplanan (sunucu, deterministik): Satış hedef gerçekleşme oranı %80 (80000 / 100000); hedef karşılanmadı.",
    kind: "derived_calculation",
  },
  {
    ref: "E3",
    source: "hesap:Satış ← kpi:Satış@org",
    text: "Hesaplanan (sunucu, deterministik): Satış önceki döneme göre mutlak değişim +10000 TL, yüzde değişim +%14.29; iyileşme.",
    kind: "derived_calculation",
  },
];

/** Route'un kurumun KPI tanımlarından verdiği ad ve birim. */
const UNITS = [{ name: "Satış", unit: "TL" }];

function answer(text: string, statements: [string, string[]][]): GroundedQuestionAnswer {
  return {
    answer: text,
    answerSourceRefs: [statements[0][1][0]],
    statements: statements.map(([t, refs]) => ({ label: "fact", text: t, sourceRefs: refs })),
  };
}

describe("Ask yanıt dili", () => {
  it("EN arayüzde prompt İngilizce yanıt ister, TR arayüzde Türkçe", () => {
    const en = buildGroundedAnswerPrompt({ question: "How are sales?", evidence, locale: "en" });
    const tr = buildGroundedAnswerPrompt({ question: "Satış nasıl?", evidence, locale: "tr" });
    const fallback = buildGroundedAnswerPrompt({ question: "Satış nasıl?", evidence });
    expect(en).toContain("YANIT DİLİ: İngilizce");
    expect(en).not.toContain("YANIT DİLİ: Türkçe");
    expect(tr).toContain("YANIT DİLİ: Türkçe");
    expect(fallback).toContain("YANIT DİLİ: Türkçe");
    expect(tr).not.toContain("Kullanıcı başka dil istemedikçe Türkçe yaz");
  });
});

describe("Sunucuda hesaplanmayan sayılar gösterilmez", () => {
  it("S1 davranışı: kanıtta olmayan 'kalan fark 20.000 TL' ifadesi düşer", () => {
    const result = enforceGroundedNumbers(
      answer("Satış hedefin %80'inde. Kalan fark 20.000 TL.", [
        ["Kasım satışı 80.000 TL; gerçekleşme %80.", ["E1", "E2"]],
        ["Hedefe kalan fark 20.000 TL.", ["E2"]],
      ]),
      evidence,
      "Satış hedefe göre nasıl?",
      "tr",
      UNITS
    );
    expect(result.statements.map((s) => s.text)).toEqual(["Kasım satışı 80.000 TL; gerçekleşme %80."]);
    expect(result.answer).toBe("Satış hedefin %80'inde.");
    expect(result.droppedForNumbers).toBe(2);
  });

  it("sunucu farkı kanıt olarak verdiyse aynı ifade gösterilir", () => {
    const withGap = [
      ...evidence,
      {
        ref: "E4",
        source: "hesap:Satış ← kpi:Satış@org + kpi-tanım:Satış",
        text: "Hesaplanan (sunucu, deterministik): Satış hedefe kalan fark 20000 TL (100000 - 80000); hedef karşılanmadı.",
        kind: "derived_calculation" as const,
      },
    ];
    const result = enforceGroundedNumbers(answer("Kalan fark 20.000 TL.", [["Hedefe kalan fark 20.000 TL.", ["E4"]]]), withGap, "x", "tr", UNITS);
    expect(result.statements).toHaveLength(1);
    expect(result.droppedForNumbers).toBe(0);
  });

  it("TR ve EN sayı biçimleri; yeniden yuvarlama ve model hesabı fark kabul edilmez", () => {
    const ctx = buildNumberContext({
      labels: UNITS,
      sources: evidence.map((item) => ({ text: item.text, serverDerived: item.kind === "derived_calculation", locale: "tr" as const })),
    });
    const bad = (text: string, locale: "tr" | "en" = "tr") => unsupportedClaims(text, ctx, locale).map((c) => c.raw);
    expect(bad("Satış 80.000 TL, +%14,29, +10.000 TL")).toEqual([]);
    expect(bad("Sales 80,000 TL, +14.29%, 80% of target", "en")).toEqual([]);
    expect(bad("Satış aylık %14 iyileşme")).toEqual(["14"]);
    expect(bad("1,7 günlük fark")).toEqual(["1,7"]);
    // "2 kaynak" adet olarak serbest; "3 gün" süre ölçümüdür, kanıtta yoksa desteksiz.
    expect(bad("2 kaynak, 3 gün")).toEqual(["3"]);
  });

  it("ölçü/çarpan birimli küçük sayılar istisna değildir: '5 katı', '%3', '2 puan', '4 TL'", () => {
    const ctx = buildNumberContext({ labels: ["Satış", "İade oranı"], sources: [{ text: "Satış 80000 TL; İade oranı %4,8; hedef %1.", locale: "tr" }] });
    const bad = (text: string, locale: "tr" | "en" = "tr") => unsupportedClaims(text, ctx, locale).map((c) => c.raw);
    expect(bad("İade oranı hedefin 5 katı")).toEqual(["5"]);
    expect(bad("hedefin 5 katına çıktı")).toEqual(["5"]);
    expect(bad("%3 artış")).toEqual(["3"]);
    expect(bad("3% increase, 2x higher", "en")).toEqual(["3", "2"]);
    expect(bad("2 puan düştü; 4 TL fark")).toEqual(["2", "4"]);
    // Kanıtta geçen küçük değer birimli yazılsa da desteklidir.
    expect(bad("İade oranı hedef %1")).toEqual([]);
    // Adet/sıra anlamındaki küçük sayılar serbest kalır.
    expect(bad("2 kaynak, 3 öneri, 1. öncelik")).toEqual([]);
  });

  it("hiç desteklenen ifade kalmazsa hata (rota kayıt cevabına döner)", () => {
    expect(() =>
      enforceGroundedNumbers(answer("Ortalama 75.000 TL.", [["Ortalama 75.000 TL.", ["E1"]]]), evidence, "x")
    ).toThrow(/kanıtta olmayan sayı/);
  });

  it("kullanıcının sorusundaki sayı kurum verisi değildir; yalnızca açık varsayım olarak aktarılır", () => {
    const result = enforceGroundedNumbers(
      answer("Satış 80.000 TL. Sorunuzdaki varsayım: 120.000 TL hedef; kayıtlarda bu hedef yok.", [
        ["Sorunuzdaki varsayım: 120.000 TL hedef; kurum kayıtlarında bu hedef yok.", ["E1"]],
        ["Satış hedefi 120.000 TL.", ["E1"]],
        ["Kasım satışı 80.000 TL.", ["E1"]],
      ]),
      evidence,
      "120.000 TL hedefine göre durum nedir?",
      "tr",
      UNITS
    );
    expect(result.statements.map((s) => s.text)).toEqual([
      "Sorunuzdaki varsayım: 120.000 TL hedef; kurum kayıtlarında bu hedef yok.",
      "Kasım satışı 80.000 TL.",
    ]);
    expect(result.answer).toBe("Satış 80.000 TL. Sorunuzdaki varsayım: 120.000 TL hedef; kayıtlarda bu hedef yok.");
  });
});

describe("Hedefe kalan fark (yüksek iyi KPI) sunucuda hesaplanır", () => {
  const base = {
    label: "Satış",
    unit: "TL",
    seriesRef: "kpi:Satış@org",
    definitionRef: "kpi-tanım:Satış",
    target: 100000,
    frequency: "monthly",
  };
  const observations = (current: number) => [
    { value: current, observedAt: "2026-11-30T12:00:00Z", period: "2026-11" },
    { value: 70000, observedAt: "2026-10-31T12:00:00Z", period: "2026-10" },
  ];

  it("hedef karşılanmadıysa kalan fark, karşılandıysa aşan miktar", () => {
    const below = comparisonStatements(computeKpiComparison({ ...base, direction: "higher_is_better", observations: observations(80000) })!);
    expect(below.map((s) => s.text)).toContain(
      "Hesaplanan (sunucu, deterministik): Satış hedefe kalan fark 20000 TL (100000 - 80000); hedef karşılanmadı."
    );
    const above = comparisonStatements(computeKpiComparison({ ...base, direction: "higher_is_better", observations: observations(105000) })!);
    const text = above.find((s) => s.text.includes("hedefin 5000 TL üzerinde"))!;
    expect(text.derived).toBe(true);
    expect(localizeServerText(text.text, "en")).toBe(
      "Calculated (server, deterministic): Satış is 5000 TL above target (105000 - 100000); target met."
    );
  });

  it("yön bilinmiyorsa kalan fark yazılmaz (yanlış yorum riski)", () => {
    const unknown = comparisonStatements(computeKpiComparison({ ...base, direction: null, observations: observations(80000) })!);
    expect(unknown.some((s) => s.text.includes("hedefe kalan fark"))).toBe(false);
  });
});

describe("Kaynaklar arası fark (S4) sunucuda hesaplanır", () => {
  it("aynı veri tarihindeki iki kaynak: fark 1.7 gün, birleştirme yok", () => {
    const s = sourceSpreadStatement("Teslimat süresi", "gün", [
      { name: "ERP İstanbul", value: 2.5, date: "2026-11-30" },
      { name: "WMS Ankara", value: 4.2, date: "2026-11-30" },
    ]);
    expect(s.derived).toBe(true);
    expect(s.text).toBe(
      "Hesaplanan (sunucu, deterministik): Teslimat süresi kaynaklar arası fark 1.7 gün (en yüksek WMS Ankara: 4.2; en düşük ERP İstanbul: 2.5; veri tarihi 2026-11-30); kaynaklar birleştirilmedi."
    );
    expect(localizeServerText(s.text, "en")).toBe(
      "Calculated (server, deterministic): Teslimat süresi difference between sources 1.7 gün (highest WMS Ankara: 4.2; lowest ERP İstanbul: 2.5; data date 2026-11-30); sources were not merged."
    );
  });

  it("farklı veri tarihleri karşılaştırılmaz; tek kaynakta fark yok", () => {
    expect(
      sourceSpreadStatement("Teslimat süresi", "gün", [
        { name: "A", value: 2.5, date: "2026-11-30" },
        { name: "B", value: 4.2, date: "2026-10-31" },
      ]).text
    ).toContain("farklı veri tarihlerine ait; kaynaklar arası fark hesaplanmadı");
    expect(sourceSpreadStatement("X", null, [{ name: "A", value: 1, date: "2026-11-30" }]).text).toContain(
      "ikinci kaynak değeri yok"
    );
  });
});

describe("Soruda adı geçen belgeler", () => {
  it("S6 sorusundaki üç belge adlandırması bulunur", () => {
    const mentions = documentMentions(
      "Kasım 2026 itibarıyla satış nasıl; Ekim 2026 satış özeti, tedarikçi toplantı notu ve pazarlama planı taslağı bu tabloyu nasıl etkiliyor?"
    );
    expect(mentions.map((m) => m.text)).toEqual(["2026 satış özeti", "tedarikçi toplantı notu", "pazarlama planı taslağı"]);
  });

  it("niteleyicisi olmayan genel kullanımlar ve İngilizce 'not' adlandırma sayılmaz", () => {
    expect(documentMentions("Raporda ne var?")).toEqual([]);
    expect(documentMentions("Why are sales not growing?")).toEqual([]);
    expect(documentMentions("What does the operations report say?").map((m) => m.text)).toEqual(["operations report"]);
  });

  it("açık belge türü (rapor, tutanak, not, özet, taslak) ile kavram olarak da kullanılan isim (plan) ayrılır", () => {
    expect(documentMentions("Satış planı nasıl?").map((m) => [m.text, m.explicit])).toEqual([["satış planı", false]]);
    expect(documentMentions("Pazarlama planı taslağı ne diyor?").map((m) => [m.text, m.explicit])).toEqual([["pazarlama planı taslağı", true]]);
    expect(documentMentions("Bütçe toplantı tutanağı").map((m) => m.explicit)).toEqual([true]);
  });
});
