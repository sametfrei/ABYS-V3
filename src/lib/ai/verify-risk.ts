import { buildNumberContext, dropUnsupportedSentences, type KpiLabel, type NumberContext, type NumberLocale } from "./number-claims";
import type { RiskAssessment } from "./provider";

/**
 * Risk değerlendirmesi sayı doğrulayıcısı (tüm sağlayıcılarda aynı, sunucuda).
 *
 * /api/assess-risk serbest metin girdi alır; bu girdiden deterministik risk
 * skoru/seviyesi hesaplayan bir motor mevcut mimaride yoktur (kayıtlı risk
 * motoru yalnızca KPI sinyallerinden çalışır). Bu yüzden model çıktısı "AI
 * taslağı — doğrulanmadı" olarak kalır; bu doğrulayıcı yalnızca şunu garanti
 * eder: açıklama ve öneri metinlerinde girdide aynı KPI ve birimle geçmeyen
 * sayı ile model hesabı yüzde/fark/kat (bağlama duyarlı kurallar:
 * `number-claims.ts`) kullanıcıya gösterilmez. İlgili cümle çıkarılır ve
 * çıkarıldığı açıkça not edilir. Seviye (severity) model sınıflandırmasıdır;
 * bu doğrulayıcı onu değiştirmez.
 */
export interface RiskVerification {
  assessments: RiskAssessment[];
  /** Değerlendirme başına çıkarılan cümle sayısı (telemetri). */
  removedSentences: number[];
}

const NOTE = "[Otomatik doğrulama: kaynak veride bulunmayan sayı içeren {n} cümle çıkarıldı.]";
const EMPTY = "Model açıklaması kaynak veride bulunmayan sayılar içerdiği için gösterilmedi.";
const EMPTY_ACTION = "Model önerisi kaynak veride bulunmayan sayılar içerdiği için gösterilmedi.";

export interface RiskVerificationOptions {
  /** Kurumun KPI tanım adları (girdideki tablo satırı adlarına ek olarak). */
  labels?: readonly KpiLabel[];
  /** Model çıktısının dili (sayı biçimi için); girdi TR biçimiyle okunur. */
  locale?: NumberLocale;
}

function keepSupported(text: string, context: NumberContext, locale: NumberLocale): { text: string; removed: number } {
  return dropUnsupportedSentences(text, context, locale);
}

export function verifyRiskAssessments(
  assessments: readonly RiskAssessment[],
  data: string,
  options: RiskVerificationOptions = {}
): RiskVerification {
  const locale = options.locale ?? "tr";
  const supported = buildNumberContext({ sources: [{ text: data, locale: "tr" }], labels: options.labels });
  const removedSentences: number[] = [];
  const verified = assessments.map((assessment) => {
    const explanation = keepSupported(assessment.explanation ?? "", supported, locale);
    const action = keepSupported(assessment.recommendedAction ?? "", supported, locale);
    const removed = explanation.removed + action.removed;
    removedSentences.push(removed);
    if (removed === 0) return assessment;
    return {
      ...assessment,
      explanation: `${explanation.text || EMPTY} ${NOTE.replace("{n}", String(removed))}`.trim(),
      recommendedAction: action.text || EMPTY_ACTION,
    };
  });
  return { assessments: verified, removedSentences };
}
