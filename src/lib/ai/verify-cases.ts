import type { AiDecisionCase } from "./provider";
import { detectSafetyHazards } from "../safety-hazards";
import { fixedSafetyOption } from "../safety-steps";
import { withoutForeignTerms } from "../plain-turkish";
import type { TextCalculation } from "../text-calculations";
import { buildNumberContext, numbersMissingFromSource, unsupportedClaims, withoutEmergencyNumber, type KpiLabel, type NumberContext, type NumberLocale } from "./number-claims";

/** Kısıt girilmediğinde modele verilen yönerge; model bunu bazen gerekçe diye geri yazar. */
export const NO_CONSTRAINTS_TEXT = "Kısıt bildirilmedi — seçenekleri genel operasyonel makullük içinde değerlendir.";
const PROMPT_LEAK = /kısıt bildirilmedi|genel operasyonel makullük|varmış gibi varsay/iu;

/**
 * Deterministik çıktı doğrulayıcı: "uydurma sayı yasak" kuralını koda taşır.
 *
 * Modelin ürettiği vakalardaki sayısal iddialar, kaynak metinlerde
 * (operasyonel veri + kısıtlar + bilgi paketi + karar hafızası) geçen
 * sayılarla karşılaştırılır. Kaynaklarda bulunmayan sayılar tespit edilirse:
 *  - o kanıt "verified" ise "estimated"a düşürülür,
 *  - vaka güven skoru sınırlandırılır ve gerekçeye not eklenir.
 * Doğrulayıcı içerik SİLMEZ, yalnızca güvenilirlik işaretlerini düzeltir.
 * Tek istisna: modele verilen yönerge gerekçe diye geri yazılmışsa ekrana taşınmaz.
 * Ayrıca yapısal tutarlılığı onarır (güven skoru aralığı, önerilen seçenek
 * rank'inin uygulanabilir bir seçeneğe işaret etmesi).
 */

export interface VerificationSources {
  data: string;
  constraints: string;
  domainKnowledge: string;
  decisionMemory: string;
}

/**
 * Metindeki desteksiz sayı iddiası adedi (aynı değer bir kez sayılır).
 * Kurallar `number-claims.ts`: aynı KPI ve uyumlu birimle kaynakta geçmeyen
 * sayılar ile model hesabı kat/yüzde değişim/fark desteksizdir. Kaynaktaki iki
 * sayının toplamı gibi modelin kendi hesapladığı değerler kabul edilmez.
 */
function textNumbersUnsupported(
  text: string | undefined, context: NumberContext, locale: NumberLocale, calculated: ReadonlySet<number>
): number {
  if (!text) return 0;
  const bad = unsupportedClaims(withoutEmergencyNumber(text), context, locale).filter((claim) => claim.value === null || !calculated.has(claim.value));
  return new Set(bad.map((claim) => `${claim.value ?? claim.raw}|${claim.unit ?? ""}`)).size;
}

/** Kaynakta geçmesi gereken dönem ve olay adları (model bunları varsayımla ekleyebilir). */
const PERIOD_WORDS: Record<string, string> = {
  ocak: "Ocak", şubat: "Şubat", mart: "Mart", nisan: "Nisan", mayıs: "Mayıs", haziran: "Haziran",
  temmuz: "Temmuz", ağustos: "Ağustos", eylül: "Eylül", ekim: "Ekim", kasım: "Kasım", aralık: "Aralık",
  january: "January", february: "February", march: "March", april: "April", june: "June",
  july: "July", august: "August", september: "September", october: "October", november: "November", december: "December",
};
const EVENT_WORDS = ["kampanya", "bayram", "tatil", "yılbaşı", "ramazan", "campaign", "holiday", "black friday"];

function words(text: string): string[] {
  return text.toLocaleLowerCase("tr-TR").split(/[^\p{L}]+/u).filter(Boolean);
}

/**
 * Karşı senaryo ve iş etkisinde geçen, ancak kaynak metinlerde hiç geçmeyen
 * dönem (ay adı) ve olay (kampanya, bayram…) adlarını bulur. Bunlar modelin
 * varsayımıdır; olgu gibi sunulmamalıdır.
 */
export function unsupportedAssumptions(texts: readonly (string | undefined)[], sourceText: string) {
  const source = sourceText.toLocaleLowerCase("tr-TR");
  const sourceWords = new Set(words(sourceText));
  const periods: string[] = [];
  const events: string[] = [];
  for (const text of texts) {
    if (!text) continue;
    const lower = text.toLocaleLowerCase("tr-TR");
    for (const word of words(text)) {
      const period = PERIOD_WORDS[word];
      if (period && !sourceWords.has(word) && !periods.includes(period)) periods.push(period);
    }
    for (const event of EVENT_WORDS) {
      if (lower.includes(event) && !source.includes(event) && !events.includes(event)) events.push(event);
    }
  }
  return { periods, events };
}

function assumptionNote(periods: readonly string[], events: readonly string[]): string {
  const parts = [
    periods.length ? `${periods.map((p) => `«${p}»`).join(", ")} dönemine` : "",
    events.length ? `${events.map((e) => `«${e}»`).join(", ")} olayına` : "",
  ].filter(Boolean);
  return `Varsayım (kaynakta yok, doğrulanmadı): karşı senaryo ${parts.join(" ve ")} dayanıyor; bu bilgiler girdi verisinde yer almıyor.`;
}

const ASSUMPTION_PREFIX = "[Varsayım — kaynakta yok] ";

export interface VerificationResult {
  cases: AiDecisionCase[];
  /** Vaka başına kaynaklarda bulunamayan sayı adedi (telemetri/log için). */
  unsupportedCounts: number[];
}

export function verifyDecisionCases(
  cases: AiDecisionCase[],
  sources: VerificationSources,
  options: { labels?: readonly KpiLabel[]; locale?: NumberLocale; calculations?: readonly TextCalculation[] } = {}
): VerificationResult {
  const sourceText = [sources.data, sources.constraints, sources.domainKnowledge, sources.decisionMemory].join("\n");
  const locale = options.locale ?? "tr";
  const context = buildNumberContext({
    labels: options.labels,
    sources: [sources.data, sources.constraints, sources.domainKnowledge, sources.decisionMemory].map((text) => ({ text, locale: "tr" as const })),
  });

  // ABYS'in kendi hesabı ve girdileri "kaynakta yok" sayılmaz ("180 bin" = 180.000 dahil).
  // Küçük tam sayılar çok yaygındır; onlar normal kaynak denetiminde kalır.
  const calculated = new Set(
    (options.calculations ?? []).flatMap((c) => Object.values(c.values)).filter((v) => v >= 10 || !Number.isInteger(v))
  );
  const unsupportedCounts: number[] = [];
  // Tehlike kullanıcının kendi metninden okunur: model onu özetten düşürse de uyarı kalır.
  const safetyHazards = detectSafetyHazards(sources.data);
  const sourceTexts = [sources.data, sources.constraints, sources.domainKnowledge, sources.decisionMemory];

  const plain = (text: string) => (locale === "tr" ? withoutForeignTerms(text, sources.data) : text);

  const verified = cases.map((written) => {
    const raw: AiDecisionCase = {
      ...written,
      title: plain(written.title ?? ""),
      businessImpact: plain(written.businessImpact ?? ""),
      options: written.options?.map((o) => ({
        ...o, title: plain(o.title ?? ""), detail: plain(o.detail ?? ""), feasibilityNote: plain(o.feasibilityNote ?? ""),
        tradeoffs: plain(o.tradeoffs ?? ""), expectedOutcome: plain(o.expectedOutcome ?? ""),
      })),
    };
    // Yapısal tamamlama: token limitinde kesilip onarılan JSON'da alfabetik
    // sırada sona kalan alanlar (severity, title...) düşmüş olabilir.
    const validSeverities = ["critical", "warning", "info", "healthy"] as const;
    const c: AiDecisionCase = {
      ...raw,
      // Can güvenliği tehlikesinde önemi model değil kural belirler: vaka listelerin başına gelir.
      severity: safetyHazards.length > 0 ? "critical" : validSeverities.includes(raw.severity) ? raw.severity : "warning",
      title:
        raw.title?.trim() ||
        raw.businessImpact?.split(/(?<=[.!?])\s/)[0]?.slice(0, 140) ||
        `${raw.categoryLabel ?? "Operasyonel"} vakası`,
      evidence: raw.evidence ?? [],
      assumptions: raw.assumptions ?? [],
      // Tehlikede modelin seçenekleri atılır; yerine sabit adım konur (rota tehlikede modeli hiç çağırmaz; bu ikinci settir).
      options: safetyHazards.length > 0 ? [fixedSafetyOption(safetyHazards)] : raw.options ?? [],
      historicalComparison: raw.historicalComparison ?? "Geçmiş veri sağlanmadı.",
      counterfactual: raw.counterfactual ?? { narrative: "", projectedImpact: "", timeHorizon: "" },
    };

    let unsupported = 0;

    // Kanıt zinciri: kaynağı doğrulanamayan sayı içeren "verified" kanıtları düşür.
    const evidence = (c.evidence ?? []).map((e) => {
      const bad = textNumbersUnsupported(e.fact, context, locale, calculated);
      unsupported += bad;
      if (bad > 0 && e.reliability === "verified") {
        return { ...e, reliability: "estimated" as const };
      }
      return e;
    });

    // Başlık ve anlatı alanlarındaki desteksiz sayılar
    unsupported += textNumbersUnsupported(c.title, context, locale, calculated);
    unsupported += textNumbersUnsupported(c.businessImpact, context, locale, calculated);
    unsupported += textNumbersUnsupported(c.historicalComparison, context, locale, calculated);
    unsupported += textNumbersUnsupported(c.counterfactual?.narrative, context, locale, calculated);
    unsupported += textNumbersUnsupported(c.counterfactual?.projectedImpact, context, locale, calculated);
    for (const o of c.options ?? []) {
      unsupported += textNumbersUnsupported(o.detail, context, locale, calculated);
      unsupported += textNumbersUnsupported(o.tradeoffs, context, locale, calculated);
      unsupported += textNumbersUnsupported(o.expectedOutcome, context, locale, calculated);
    }

    // Güven skoru: aralık + desteksiz sayı cezası
    let confidence = Math.max(0, Math.min(100, Math.round(c.confidence ?? 0)));
    let confidenceRationale = c.confidenceRationale ?? "";
    if (unsupported > 0) {
      const cap = unsupported >= 3 ? 70 : 85;
      confidence = Math.min(confidence, cap);
      confidenceRationale = `${confidenceRationale} [Otomatik doğrulama: çıktıdaki ${unsupported} sayısal değer kaynak veri/bilgi paketinde bulunamadı; ilgili kanıtlar tahmini olarak işaretlendi, güven skoru ${cap} ile sınırlandı.]`;
    }

    // Kaynakta olmayan dönem/olay varsayımları: olgu gibi sunulmaz, açıkça
    // varsayım olarak etiketlenir ve güven sınırlanır (içerik silinmez).
    const counterfactualTexts = [c.counterfactual?.narrative, c.counterfactual?.projectedImpact, c.counterfactual?.timeHorizon];
    const { periods, events } = unsupportedAssumptions([...counterfactualTexts, c.businessImpact], sourceText);
    let assumptions = c.assumptions ?? [];
    let counterfactual = c.counterfactual;
    if (periods.length > 0 || events.length > 0) {
      assumptions = [...assumptions, assumptionNote(periods, events)];
      const inCounterfactual = unsupportedAssumptions(counterfactualTexts, sourceText);
      if (
        (inCounterfactual.periods.length > 0 || inCounterfactual.events.length > 0) &&
        counterfactual?.narrative &&
        !counterfactual.narrative.startsWith(ASSUMPTION_PREFIX)
      ) {
        counterfactual = { ...counterfactual, narrative: `${ASSUMPTION_PREFIX}${counterfactual.narrative}` };
      }
      confidence = Math.min(confidence, 85);
      confidenceRationale = `${confidenceRationale} [Otomatik doğrulama: karşı senaryo kaynakta bulunmayan varsayım içeriyor; güven skoru 85 ile sınırlandı.]`;
    }

    // Önerilen seçenek uygulanabilir bir seçeneğe işaret etmeli
    const options = (c.options ?? []).map((o) =>
      PROMPT_LEAK.test(o.feasibilityNote ?? "")
        ? { ...o, feasibilityNote: o.feasible ? "" : "Yapay zekâ bu seçeneği uygun bulmadı ama somut bir gerekçe göstermedi." }
        : o
    );
    const feasible = options.filter((o) => o.feasible);
    let recommendedOptionRank = c.recommendedOptionRank;
    if (feasible.length > 0 && !feasible.some((o) => o.rank === recommendedOptionRank)) {
      recommendedOptionRank = Math.min(...feasible.map((o) => o.rank));
    }

    const numbersToCheck = numbersMissingFromSource(
      [
        c.title,
        c.businessImpact,
        ...evidence.map((e) => e.fact),
        ...assumptions,
        c.historicalComparison,
        c.counterfactual?.narrative,
        c.counterfactual?.projectedImpact,
        ...options.flatMap((o) => [o.title, o.detail, o.feasibilityNote, o.tradeoffs, o.expectedOutcome]),
      ],
      sourceTexts,
      { locale }
    );

    unsupportedCounts.push(unsupported);
    return {
      ...c, options, evidence, assumptions, counterfactual, confidence, confidenceRationale, recommendedOptionRank,
      numbersToCheck, safetyHazards,
    };
  });

  return { cases: verified, unsupportedCounts };
}
