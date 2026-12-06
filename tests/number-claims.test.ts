import { describe, expect, it } from "vitest";
import {
  buildNumberContext,
  dropUnsupportedSentences,
  parseLocaleNumber,
  unsupportedClaims,
} from "../src/lib/ai/number-claims";
import { enforceGroundedNumbers } from "../src/lib/ai/grounded-answer";
import { verifyRiskAssessments } from "../src/lib/ai/verify-risk";
import { verifyDecisionCases } from "../src/lib/ai/verify-cases";
import type { AiDecisionCase, GroundedEvidenceItem, RiskAssessment } from "../src/lib/ai/provider";

/**
 * Bağlama duyarlı sayı doğrulama. Fikstürler EVREN regresyon testinde
 * (2026-12-04, R5) modelin gerçekten ürettiği cümlelerdir: stok hedefindeki 5
 * "iade oranı hedefin 5 katı" iddiasını, "2,5" değeri "%25" iddiasını
 * doğruluyordu.
 */

const DATA = `SENTETİK TEST VERİSİ — Sentetik Kabul AŞ (TEST), perakende, Kasım 2026
KPI;Ekim 2026;Kasım 2026;Hedef;Yön
Satış (TL);70000;80000;100000;yüksek iyi
Hata oranı (%);3;2;1;düşük iyi
Stok devir hızı (kez);3,5;4;5;yüksek iyi
İade oranı (%);1,05;4,8;1;düşük iyi
Teslimat süresi (gün, ERP İstanbul);-;2,5;2;düşük iyi
Teslimat süresi (gün, WMS Ankara);-;4,2;2;düşük iyi
Not: Kasım'da Ankara deposunda 3 gün WMS kesintisi oldu (sentetik).`;

const ctx = buildNumberContext({ sources: [{ text: DATA, locale: "tr" }] });
const bad = (text: string, locale: "tr" | "en" = "tr") => unsupportedClaims(text, ctx, locale).map((c) => c.raw);

describe("Sayı biçimi: TR ve EN ayrı ve açık kurallarla", () => {
  it("2,5 her zaman 2.5'tir, asla 25 değildir", () => {
    expect(parseLocaleNumber("2,5", "tr")).toBe(2.5);
    expect(parseLocaleNumber("2,5", "en")).toBe(2.5);
    expect(parseLocaleNumber("2,5")).toBe(2.5);
    expect(parseLocaleNumber("2.5", "tr")).toBe(2.5);
  });

  it("binlik ve ondalık birlikte: son ayırıcı ondalıktır", () => {
    expect(parseLocaleNumber("1.234,5", "tr")).toBe(1234.5);
    expect(parseLocaleNumber("1,234.5", "en")).toBe(1234.5);
    expect(parseLocaleNumber("1.234.567", "tr")).toBe(1234567);
    expect(parseLocaleNumber("1,234,567", "en")).toBe(1234567);
    expect(parseLocaleNumber("1.23,4")).toBeNull(); // geçersiz gruplama
  });

  it("tek ayırıcı + üç hane belirsizdir: yerel ayarla çözülür, yoksa çözülmez", () => {
    expect(parseLocaleNumber("80.000", "tr")).toBe(80000);
    expect(parseLocaleNumber("80,000", "en")).toBe(80000);
    expect(parseLocaleNumber("80,000", "tr")).toBe(80);
    expect(parseLocaleNumber("80.000", "en")).toBe(80);
    expect(parseLocaleNumber("80.000")).toBeNull();
    expect(parseLocaleNumber("0,125")).toBe(0.125);
  });

  it("çözülemeyen gösterim doğrulanmamış sayılır", () => {
    const noLocale = buildNumberContext({ sources: [{ text: "Satış (TL);80000;80000;100000" }] });
    expect(unsupportedClaims("Satış 80.000 TL", noLocale).map((c) => c.raw)).toEqual(["80.000"]);
    expect(unsupportedClaims("Satış 80.000 TL", noLocale, "tr")).toEqual([]);
  });
});

describe("Kaynak olgusu kendi KPI adı ve birimiyle eşleşir", () => {
  it("stok hedefindeki 5, iade oranının '5 katı' iddiasını doğrulamaz", () => {
    expect(bad("İade oranı Kasım'da %4,8'e yükselmiş; hedef %1'in yaklaşık 5 katı.")).toEqual(["5"]);
  });

  it("kaynaktaki 2,5, '%25' iddiasını doğrulamaz", () => {
    expect(bad("İstanbul teslimat süresi 2,5 gün ile hedefin %25 üzerinde.")).toEqual(["25"]);
  });

  it("kaynakta gerçekten bulunan %4,8, %1, %1,05 ve 2,5 gün korunur", () => {
    expect(bad("İade oranı Kasım'da %4,8'e yükselmiş; hedef %1, Ekim'de %1,05 idi.")).toEqual([]);
    expect(bad("İstanbul teslimat süresi 2,5 gün; hedef 2 gün.")).toEqual([]);
    expect(bad("Stok devir hızı Kasım'da 4,0 olarak gerçekleşmiş; hedef 5,0'ın altında ancak Ekim'deki 3,5'ten iyileşme gösteriyor.")).toEqual([]);
  });

  it("farklı KPI'ların aynı sayısal değeri yanlış eşleşme oluşturmaz", () => {
    // 3,5 yalnızca stok devir hızında; 4,2 yalnızca teslimat süresinde var.
    expect(bad("İade oranı 3,5 seviyesinde.")).toEqual(["3,5"]);
    expect(bad("Stok devir hızı 4,2 oldu.")).toEqual(["4,2"]);
    expect(bad("Hata oranı 5 oldu.")).toEqual(["5"]);
    // Aynı değerler kendi KPI'larında desteklidir.
    expect(bad("Stok devir hızı 3,5 idi; Ankara teslimat süresi 4,2 gün.")).toEqual([]);
    // Aynı KPI ailesi ("satış" / "satış hedefi") eşleşir; "iade oranı" ile "hata oranı" eşleşmez.
    const family = buildNumberContext({ labels: [{ name: "Satış", unit: "TL" }, "Satış hedefi", "Hata oranı", "İade oranı"], sources: [{ text: "Satış hedefi: 100000\nHata oranı: 2,7", locale: "tr" }] });
    expect(unsupportedClaims("Satış 100.000 TL hedefe karşı.", family, "tr")).toEqual([]);
    expect(unsupportedClaims("İade oranı 2,7.", family, "tr").map((c) => c.raw)).toEqual(["2,7"]);
  });

  it("birim uyuşmazlığı desteklemez: %4,8 kaynakta yüzde; '4,8 gün' değil", () => {
    expect(bad("İade oranı 4,8 gün.")).toEqual(["4,8"]);
  });
});

describe("Türetilmiş sayılar yalnızca sunucu hesabından gelir", () => {
  it("modelin hesapladığı %20, %110 ve 5 katı engellenir", () => {
    expect(bad("Kasım satışı 80.000 TL ile 100.000 TL hedefin %20 altında.")).toEqual(["20"]);
    expect(bad("Ankara WMS teslimat süresi 4,2 gün ile 2 günlük hedefin %110 üzerinde.")).toEqual(["110"]);
    expect(bad("İade oranı hedefin 5 katına çıktı.")).toEqual(["5"]);
    expect(bad("Return rate is 4.8 times the target.", "en")).toEqual(["4.8"]);
  });

  it("kaynakta değeri geçse bile model hesabı kat/fark kabul edilmez (ör. 4,8 katı, 1,7 gün fark)", () => {
    expect(bad("İade oranı hedefin 4,8 katına yükseldi.")).toEqual(["4,8"]);
    const withTwo = buildNumberContext({ sources: [{ text: "Teslimat süresi (gün, A);1,7;2;2", locale: "tr" }] });
    expect(unsupportedClaims("Teslimat süresi kaynaklar arası fark 1,7 gün.", withTwo, "tr").map((c) => c.raw)).toEqual(["1,7"]);
  });

  it("sunucunun hesapladığı +%14,29, +10.000 TL ve kalan fark korunur", () => {
    const server = buildNumberContext({
      labels: ["Satış"],
      sources: [
        { text: "Satış: son değer 80000 (2026-11-30).", locale: "tr" },
        {
          text: "Hesaplanan (sunucu, deterministik): Satış önceki döneme göre mutlak değişim +10000 TL, yüzde değişim +%14.29; iyileşme.",
          serverDerived: true,
          locale: "tr",
        },
        {
          text: "Hesaplanan (sunucu, deterministik): Satış hedefe kalan fark 20000 TL (100000 - 80000); hedef karşılanmadı.",
          serverDerived: true,
          locale: "tr",
        },
      ],
    });
    expect(unsupportedClaims("Satış önceki aya göre +10.000 TL (+%14,29) arttı; hedefe kalan fark 20.000 TL.", server, "tr")).toEqual([]);
    expect(unsupportedClaims("Sales changed by +10,000 TL (+14.29%); remaining gap 20,000 TL.", server, "en")).toEqual([]);
    // Yuvarlanmış ya da başka KPI'ya atfedilmiş değişim kabul edilmez.
    expect(unsupportedClaims("Satış +%14 arttı.", server, "tr").map((c) => c.raw)).toEqual(["14"]);
  });

  it("kullanıcı verisinde aynı KPI için yazılmış türetilmiş ifade desteklenir, başka KPI'nınki desteklemez", () => {
    const typed = buildNumberContext({
      labels: ["Satış", "İade oranı"],
      sources: [{ text: "Satış geçen yıla göre %12 arttı.", locale: "tr" }],
    });
    expect(unsupportedClaims("Satış %12 arttı.", typed, "tr")).toEqual([]);
    expect(unsupportedClaims("İade oranı %12 arttı.", typed, "tr").map((c) => c.raw)).toEqual(["12"]);
  });
});

describe("Tarih, referans ve liste numaraları bozulmaz", () => {
  it("ISO tarih, saat, kaynak referansı, kod ve liste numarası iddia sayılmaz", () => {
    expect(bad("1. Satış 80000 TL (2026-11-30, E1, kpi:Satış@connector:9f3a2b).")).toEqual([]);
    expect(bad("2) Rapor 30.11.2026 18:45'te güncellendi; uçuş TK-2043.")).toEqual([]);
    expect(bad("Kasım 2026 verisi; 30 Kasım itibarıyla.")).toEqual([]);
    expect(bad("2027 yılında hedef karşılanır.")).toEqual(["2027"]);
  });

  it("cümle çıkarma metni yeniden yazmaz; desteklenen cümleler aynen kalır", () => {
    const text = "1. İade oranı %4,8 (2026-11-30). Hedefin 5 katı. 2 kaynak var.";
    expect(dropUnsupportedSentences(text, ctx, "tr")).toEqual({
      text: "1. İade oranı %4,8 (2026-11-30). 2 kaynak var.",
      removed: 1,
    });
  });
});

describe("Risk, Ask ve karar doğrulayıcıları aynı kuralı uygular", () => {
  const R5_SENTENCE = "İade oranı Kasım'da %4,8'e yükselmiş; hedef %1'in yaklaşık 5 katı.";
  const R5_SPLIT = "İstanbul teslimat süresi 2,5 gün ile hedefin %25 üzerinde.";

  it("risk: R5 canlı cümleleri çıkarılır, desteklenen cümle kalır", () => {
    const assessment: RiskAssessment = {
      categoryId: "cx",
      categoryLabel: "Müşteri",
      severity: "critical",
      explanation: `${R5_SENTENCE} ${R5_SPLIT} Şikayet verisi sağlanmamış.`,
      recommendedAction: "Kasım iadelerini ürün bazında inceleyin.",
    };
    const { assessments, removedSentences } = verifyRiskAssessments([assessment], DATA);
    expect(removedSentences).toEqual([2]);
    expect(assessments[0].explanation).toContain("Şikayet verisi sağlanmamış.");
    expect(assessments[0].explanation).not.toContain("5 katı");
    expect(assessments[0].explanation).not.toContain("%25");
    expect(assessments[0].severity).toBe("critical"); // seviye model sınıflandırması; doğrulayıcı değiştirmez
  });

  it("Ask: aynı cümleler kanıtta yalnızca ham KPI değerleri varken gösterilmez", () => {
    const evidence: GroundedEvidenceItem[] = [
      { ref: "E1", source: "kpi:İade oranı@org", text: "İade oranı: son değer 4.8 (2026-11-30); hedef 1.", kind: "organization" },
      { ref: "E2", source: "kpi:Stok devir hızı@org", text: "Stok devir hızı: son değer 4; hedef 5.", kind: "organization" },
      { ref: "E3", source: "kpi:Teslimat süresi@org", text: "Teslimat süresi: son değer 2.5 (2026-11-30); hedef 2.", kind: "organization" },
    ];
    const result = enforceGroundedNumbers(
      {
        answer: `İade oranı %4,8. ${R5_SENTENCE}`,
        answerSourceRefs: ["E1"],
        statements: [
          { label: "fact", text: "İade oranı %4,8; hedef %1.", sourceRefs: ["E1"] },
          { label: "inference", text: R5_SENTENCE, sourceRefs: ["E1", "E2"] },
          { label: "inference", text: R5_SPLIT, sourceRefs: ["E3"] },
        ],
      },
      evidence,
      "İade oranı nasıl?",
      "tr",
      [{ name: "İade oranı", unit: "%" }, { name: "Stok devir hızı", unit: null }, { name: "Teslimat süresi", unit: "gün" }]
    );
    expect(result.statements.map((s) => s.text)).toEqual(["İade oranı %4,8; hedef %1."]);
    expect(result.answer).toBe("İade oranı %4,8.");
    expect(result.droppedForNumbers).toBe(3);
  });

  it("karar: aynı iddialar desteksiz sayılır, kaynaktaki değerler sayılmaz", () => {
    const base = {
      categoryId: "cx",
      categoryLabel: "Müşteri",
      severity: "critical",
      title: "İade oranı Kasım'da hedefin 4,8 katına yükseldi",
      businessImpact: `${R5_SENTENCE} ${R5_SPLIT}`,
      confidence: 80,
      confidenceRationale: "",
      evidence: [{ source: "veri", fact: "İade oranı %4,8; hedef %1", reliability: "verified" }],
      assumptions: [],
      options: [],
      recommendedOptionRank: 1,
      historicalComparison: "İade oranı Ekim'de %1,05 idi.",
      counterfactual: { narrative: "", projectedImpact: "", timeHorizon: "" },
    } as unknown as AiDecisionCase;
    const { unsupportedCounts, cases } = verifyDecisionCases([base], {
      data: DATA,
      constraints: "",
      domainKnowledge: "",
      decisionMemory: "",
    });
    // başlık 4,8 kat + 5 kat + %25
    expect(unsupportedCounts[0]).toBe(3);
    expect(cases[0].evidence[0].reliability).toBe("verified");
    expect(cases[0].confidence).toBeLessThanOrEqual(70);
  });
});

describe("Sıkılaştırma (94f6c60 incelemesi): soru, birim ve KPI eşleşmesi", () => {
  const evidence: GroundedEvidenceItem[] = [
    { ref: "E1", source: "kpi:İade oranı@org", text: "İade oranı: son değer 4.8 (2026-11-30); hedef 1.", kind: "organization" },
    { ref: "E2", source: "kpi:Stok devir hızı@org", text: "Stok devir hızı: son değer 3.5; hedef 5.", kind: "organization" },
  ];
  const UNITS = [
    { name: "İade oranı", unit: "%" },
    { name: "Stok devir hızı", unit: null },
  ];
  const ask = (statements: [string, string[]][], question: string, locale: "tr" | "en" = "tr") =>
    enforceGroundedNumbers(
      {
        answer: statements[statements.length - 1][0],
        answerSourceRefs: statements[statements.length - 1][1],
        statements: statements.map(([text, sourceRefs]) => ({ label: "fact" as const, text, sourceRefs })),
      },
      evidence,
      question,
      locale,
      UNITS
    );

  it("kullanıcının sorusundaki %25 gerçekleşmiş şirket verisi olarak gösterilemez", () => {
    const result = ask(
      [
        ["İade oranı %25 seviyesinde.", ["E1"]],
        ["İade oranı %4,8.", ["E1"]],
      ],
      "Şirketimizin iade oranı %25 mi?"
    );
    expect(result.statements.map((s) => s.text)).toEqual(["İade oranı %4,8."]);
    expect(result.droppedForNumbers).toBe(1);
  });

  it("kullanıcının açıkça verdiği değer varsayım olarak etiketlenirse aktarılabilir", () => {
    const result = ask(
      [
        ["Sorunuzdaki varsayım: iade oranı %25; kurum kaydındaki değer %4,8.", ["E1"]],
        ["Your assumption of 25% is not in the records; the return rate is 4.8%.", ["E1"]],
      ],
      "Şirketimizin iade oranı %25 mi?"
    );
    expect(result.statements).toHaveLength(2);
    expect(result.droppedForNumbers).toBe(0);
  });

  it("%4,8 kaynak değeri birimsiz 4,8 iddiasını doğrulamaz", () => {
    expect(ask([["İade oranı 4,8.", ["E1"]], ["İade oranı %4,8.", ["E1"]]], "İade oranı?").statements.map((s) => s.text)).toEqual([
      "İade oranı %4,8.",
    ]);
    // Tek tanımlı istisna: açık işlem ifadesinin birimsiz işleneni (aynı KPI, aynı değer).
    expect(ask([["İade oranı Ekim'den Kasım'a yükseldi (1 → 4,8).", ["E1"]]], "İade oranı?").statements).toHaveLength(1);
    expect(ask([["İade oranı 4,8 ve 1.", ["E1"]], ["İade oranı %4,8.", ["E1"]]], "İade oranı?").statements).toHaveLength(1);
    // Birimi bilinmeyen kaynakla birimli iddia da eşleşmez.
    const unknownUnit = buildNumberContext({ labels: ["Hata oranı"], sources: [{ text: "Hata oranı: son değer 2.7", locale: "tr" }] });
    expect(unsupportedClaims("Hata oranı %2,7.", unknownUnit, "tr").map((c) => c.raw)).toEqual(["2,7"]);
  });

  it("farklı KPI'daki aynı sayı başka KPI iddiasını desteklemez (KPI'sız iddia dahil)", () => {
    const result = ask(
      [
        ["İade oranı 3,5.", ["E1"]],
        ["Değer 3,5 oldu.", ["E1", "E2"]],
        ["Stok devir hızı 3,5.", ["E2"]],
      ],
      "Durum ne?"
    );
    expect(result.statements.map((s) => s.text)).toEqual(["Stok devir hızı 3,5."]);
  });

  it("İngilizce Return Rate ile Türkçe İade oranı doğru eşleşir", () => {
    const result = ask(
      [
        ["Return rate is 4.8% against a 1% target.", ["E1"]],
        ["Return rate is 3.5.", ["E1"]],
        ["Inventory turnover is 3.5.", ["E2"]],
      ],
      "How is our return rate?",
      "en"
    );
    expect(result.statements.map((s) => s.text)).toEqual(["Return rate is 4.8% against a 1% target.", "Inventory turnover is 3.5."]);
  });

  it("KPI eşleşmesi yapılamayan sayısal iddia güvenli biçimde engellenir", () => {
    // Atıf iki farklı KPI'ya: sayı tek bir KPI'ya bağlanamaz.
    const result = ask(
      [
        ["The figure was 4.8%.", ["E1", "E2"]],
        ["Gross margin is 4.8%.", ["E1", "E2"]],
        ["Return rate is 4.8%.", ["E1"]],
      ],
      "Summary?",
      "en"
    );
    expect(result.statements.map((s) => s.text)).toEqual(["Return rate is 4.8%."]);
    // KPI'sız kaynak değeri yalnızca aynı bağlam sözcüğüyle eşleşir.
    const free = buildNumberContext({ sources: [{ text: "Kasım'da Ankara deposunda 3 gün WMS kesintisi oldu.", locale: "tr" }] });
    expect(unsupportedClaims("Kasım'da 3 günlük WMS kesintisi yaşandı.", free, "tr")).toEqual([]);
    expect(unsupportedClaims("Teslimat 3 gün gecikti.", free, "tr").map((c) => c.raw)).toEqual(["3"]);
  });
});

describe("Doğrulanmış KPI takma adları (sektör paketi İngilizce adı)", () => {
  const ctx = (labels: Parameters<typeof buildNumberContext>[0]["labels"], text: string) =>
    buildNumberContext({ labels, sources: [{ text, locale: "tr" }] });
  const badEn = (claim: string, context: ReturnType<typeof buildNumberContext>) =>
    unsupportedClaims(claim, context, "en").map((c) => c.raw);
  const SRC = "İlk geçiş verimi: %92\nHurda oranı: %4";

  it("takma ad İngilizce iddiayı TR kaynak değerine bağlar; takma ad yoksa bağlanmaz", () => {
    const aliased = ctx([{ name: "İlk geçiş verimi", unit: "%", aliases: ["First pass yield"] }, { name: "Hurda oranı", unit: "%" }], SRC);
    const plain = ctx([{ name: "İlk geçiş verimi", unit: "%" }, { name: "Hurda oranı", unit: "%" }], SRC);
    expect(badEn("First pass yield was 92%.", aliased)).toEqual([]);
    expect(badEn("First pass yield was 92%.", plain)).toEqual(["92"]);
    // TR adı ve birimi aynen geçerli.
    expect(unsupportedClaims("İlk geçiş verimi %92 oldu.", aliased, "tr")).toEqual([]);
  });

  it("çapraz KPI koruması: takma adlı KPI başka KPI'nın değerini sahiplenmez", () => {
    const aliased = ctx([{ name: "İlk geçiş verimi", unit: "%", aliases: ["First pass yield"] }, { name: "Hurda oranı", unit: "%" }], SRC);
    expect(badEn("First pass yield was 4%.", aliased)).toEqual(["4"]);
    expect(badEn("First pass yield was 92 days.", aliased)).toEqual(["92"]);
  });

  it("başka KPI'nın küratörlü eş anlamlısıyla çakışan takma ad ifadeyi bu bağlamda devre dışı bırakır", () => {
    // "sales" küratörlü olarak "Satış"a, takma ad olarak "Net ciro"ya düşer: belirsiz.
    const conflict = ctx([{ name: "Satış", unit: "TL" }, { name: "Net ciro", unit: "TL", aliases: ["Sales"] }], "Satış: 100000 TL\nNet ciro: 80000 TL");
    expect(badEn("Sales were 80,000 TL.", conflict)).toEqual(["80,000"]);
    expect(badEn("Sales were 100,000 TL.", conflict)).toEqual(["100,000"]);
    // Doğrudan TR adlar yetkili kalır.
    expect(unsupportedClaims("Satış 100.000 TL oldu.", conflict, "tr")).toEqual([]);
    expect(unsupportedClaims("Net ciro 80.000 TL oldu.", conflict, "tr")).toEqual([]);
    // Aynı KPI'ya ait eş anlamlı ve takma ad çakışması sorun değildir.
    const same = ctx([{ name: "Satış", unit: "TL", aliases: ["Sales"] }], "Satış: 100000 TL");
    expect(badEn("Sales were 100,000 TL.", same)).toEqual([]);
  });

  it("başka KPI'nın doğrudan adıyla çakışan takma ad yok sayılır; ad sahibinde kalır", () => {
    const canonical = ctx(
      [{ name: "Fire oranı", unit: "%" }, { name: "İlk geçiş verimi", unit: "%", aliases: ["Fire oranı"] }],
      "Fire oranı: %3\nİlk geçiş verimi: %92"
    );
    expect(unsupportedClaims("Fire oranı %92 oldu.", canonical, "tr").map((c) => c.raw)).toEqual(["92"]);
    expect(unsupportedClaims("Fire oranı %3 oldu.", canonical, "tr")).toEqual([]);
  });

  it("iki farklı KPI'ya düşen takma ad belirsizdir ve atılır", () => {
    const ambiguous = ctx(
      [
        { name: "Brüt satış", unit: "TL", aliases: ["Gross sales"] },
        { name: "Toplam satış", unit: "TL", aliases: ["Gross sales"] },
      ],
      "Brüt satış: 50 TL\nToplam satış: 70 TL"
    );
    expect(badEn("Gross sales were 70 TL.", ambiguous)).toEqual(["70"]);
    expect(badEn("Gross sales were 50 TL.", ambiguous)).toEqual(["50"]);
  });
});
