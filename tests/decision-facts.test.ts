import { describe, expect, it } from "vitest";
import { completeWorkCalculations, decisionFactsForPrompt, unstartedLossForPrompt } from "@/lib/decision-facts";
import { modelCalculationLine, runModelCalculations, type ModelCalculations } from "@/lib/model-calculations";

const calc = (...rows: [string, number, string?][]): ModelCalculations => ({
  items: rows.map(([label, result, unit = "TL"]) => ({ label, result, unit, expression: "" })),
  unusedAmounts: [],
});
const PLAN = "Yeni bir kurye motoru ayda 9.000 TL. Günde 5 paket daha götürürüz, paketten 40 TL kalıyor.";

describe("başlanmamış zararlı iş", () => {
  it("plan ve net zarar birlikteyse söylenir", () => {
    expect(unstartedLossForPrompt(PLAN, calc(["Aylık kazanç", 5000], ["Aylık net kâr/zarar", -4000]))).toContain("BAŞLAMADI");
    expect(unstartedLossForPrompt("Cumartesi de açarsak 6.000 TL gider olur.", calc(["Net sonuç", -900]))).toContain("BAŞLAMADI");
    expect(unstartedLossForPrompt("İkinci şube açmayı düşünüyoruz.", calc(["Aylık net zarar", -12000]))).toContain("BAŞLAMADI");
  });
  it("kâr eden planda, süren işte ve belirsiz hesapta susar", () => {
    expect(unstartedLossForPrompt(PLAN, calc(["Aylık net kâr", 3000]))).toBe("");
    expect(unstartedLossForPrompt("Kurye motoru ayda 9.000 TL, günde 5 paket götürüyoruz.", calc(["Aylık net kâr", -4000]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc(["Teklifler arası fark", -800]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc(["Birinci yol net kâr", -800], ["İkinci yol net kâr", 500]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc(["Net süre sonucu", -20, "dakika"]))).toBe("");
    expect(unstartedLossForPrompt(PLAN, calc())).toBe("");
    expect(unstartedLossForPrompt("Borcu bugün ödersek kasada para kalmaz.", calc(["Net sonuç", -500]))).toBe("");
  });
});

const run = (text: string, ...steps: [string, string, string, string][]) =>
  completeWorkCalculations(text, runModelCalculations(steps.map(([name, expression, unit, label]) => ({ name, expression, unit, label })), text));
const lines = (calculations: ModelCalculations) => calculations.items.map((item) => modelCalculationLine(item, "tr"));

describe("bölünmeyen iş", () => {
  const steps: [string, string, string, string][] = [["a", "7 * 40", "dakika", "Toplam iş"], ["b", "150 * 2", "dakika", "Toplam süre"], ["c", "b - a", "dakika", "Kalan süre"]];
  it("toplam süre yetse de en çok iş düşen kişi geç kalıyorsa söylenir", () => {
    const text = "7 koltuk yıkanacak, biri 40 dakika sürüyor. İki kişiyiz, 150 dakikamız var.";
    const result = run(text, ...steps);
    expect(lines(result)).toEqual(["Toplam iş: 7 × 40 = 280 dakika", "En çok iş düşen kişinin süresi: 4 × 40 = 160 dakika", "Verilen süreden taşan: 160 − 150 = 10 dakika"]);
    expect(decisionFactsForPrompt(text, result)).toContain("YETİŞMEZ, 10 dakika");
  });
  it("yetişiyorsa ya da kişi sayısı yazmıyorsa hesaba dokunulmaz", () => {
    const fits = "6 koltuk yıkanacak, biri 40 dakika sürüyor. İki kişiyiz, 150 dakikamız var.";
    expect(run(fits, ["a", "6 * 40", "dakika", "Toplam iş"], ["b", "150 * 2", "dakika", "Toplam süre"]).items).toHaveLength(2);
    expect(decisionFactsForPrompt("7 koltuk var, biri 40 dakika sürüyor.", calc(["Toplam iş", 280, "dakika"]))).toBe("");
  });
});

describe("yarıda kalan iş", () => {
  const steps: [string, string, string, string][] = [["a", "4 * 10", "adam-gün", "Toplam iş"], ["b", "4 - 1", "kişi", "Kalan işçi"]];
  it("yapılan gün düşülür, gecikme yazılır", () => {
    const text = "Dört işçi çatıyı 10 günde bitiriyor. İki gün çalıştılar, 1 işçi ayrıldı.";
    const result = run(text, ...steps);
    expect(lines(result).slice(2)).toEqual(["Kalan iş: 40 − 4 × 2 = 32 adamgün", "Kalan işin süresi: 32 ÷ 3 = 10,67 gün", "Gecikme: 2 + 10,67 − 10 = 2,67 gün"]);
    expect(decisionFactsForPrompt(text, result)).toContain("kalan işi");
  });
  it("iş başlamadıysa eklenmez", () => {
    expect(run("Dört işçi çatıyı 10 günde bitiriyor, 1 işçi ayrıldı.", ...steps).items).toHaveLength(2);
  });
});

describe("kararı belirleyen olgular", () => {
  it("sefer sayısı bulunup süre atlanınca toplam süre eklenir ve aşım söylenir", () => {
    const text = "250 koli taşınacak, araç 60 koli alıyor, gidiş dönüş 40 dakika. 3 saatimiz var.";
    const trips: [string, string, string, string] = ["a", "250 / 60", "sefer", "Sefer sayısı"];
    const short = run(text, trips, ["b", "3 * 60", "dakika", "Eldeki süre"]);
    expect(lines(short).at(-1)).toBe("Bütün seferlerin süresi: 5 × 40 = 200 dakika");
    expect(decisionFactsForPrompt(text, short)).toContain("süre YETMİYOR");
    expect(run(text, trips, ["b", "a * 40", "dakika", "Toplam"]).items).toHaveLength(2);
    const long = text.replace("3 saatimiz", "4 saatimiz");
    expect(decisionFactsForPrompt(long, run(long, trips, ["b", "4 * 60", "dakika", "Eldeki süre"]))).toBe("");
  });
  it("aynı anda sığmayan müşteri saatlere bölünür; hepsi sığıyorsa susar", () => {
    const facts = (booked: number) => {
      const text = `10 masa var, ${booked} masa ayrıldı. 5 saat açığız, müşteri 2 saat oturuyor.`;
      return decisionFactsForPrompt(text, run(text, ["a", "5 / 2", "tur", "Masa başına tur sayısı"], ["b", "10 * a", "masa", "Toplam"], ["c", `b - ${booked}`, "masa", "Kalan"]));
    };
    expect(facts(14)).toContain("2 ayrı saate");
    expect(facts(9)).toBe("");
  });
  it("uzun sürede çıkan yenileme ertelenir, kısa süren önerilir", () => {
    const facts = (saving: number) => {
      const text = `Fırının tamiri yılda ${saving} TL tutuyor, yenisi 180000 TL.`;
      return decisionFactsForPrompt(text, run(text, ["a", `180000 / ${saving}`, "yıl", "Amorti süresi"]));
    };
    expect(facts(20000)).toContain("eldekiyle devam");
    expect(facts(90000)).toBe("");
  });
  it("zamanı geçen malda teklif alış fiyatıyla ölçülmez", () => {
    expect(decisionFactsForPrompt("Bayram geçti, elimizde 60 kutu şeker kaldı. Bakkal hepsine 2.000 TL veriyor.", calc())).toContain("GEÇTİ");
    expect(decisionFactsForPrompt("Bayram geçti, satışlar düştü.", calc())).toBe("");
    expect(decisionFactsForPrompt("Elimizde 60 kutu şeker kaldı, bakkal 2.000 TL veriyor.", calc())).toBe("");
  });
});
