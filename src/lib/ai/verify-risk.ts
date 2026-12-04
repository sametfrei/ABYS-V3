import { numericForms, unsupportedNumbers } from "./grounded-answer";
import type { RiskAssessment } from "./provider";

/**
 * Risk değerlendirmesi sayı doğrulayıcısı (tüm sağlayıcılarda aynı, sunucuda).
 *
 * /api/assess-risk serbest metin girdi alır; bu girdiden deterministik risk
 * skoru/seviyesi hesaplayan bir motor mevcut mimaride yoktur (kayıtlı risk
 * motoru yalnızca KPI sinyallerinden çalışır). Bu yüzden model çıktısı "AI
 * taslağı — doğrulanmadı" olarak kalır; bu doğrulayıcı yalnızca şunu garanti
 * eder: açıklama ve öneri metinlerinde girdide geçmeyen sayı (model hesabı
 * yüzde, fark, kat vb.) kullanıcıya gösterilmez. İlgili cümle çıkarılır ve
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

function keepSupported(text: string, supported: ReadonlySet<number>): { text: string; removed: number } {
  const sentences = text.split(/(?<=[.!?])\s+/u).filter((sentence) => sentence.trim());
  const kept = sentences.filter((sentence) => unsupportedNumbers(sentence, supported).length === 0);
  return { text: kept.join(" ").trim(), removed: sentences.length - kept.length };
}

export function verifyRiskAssessments(assessments: readonly RiskAssessment[], data: string): RiskVerification {
  const supported = numericForms(data);
  const removedSentences: number[] = [];
  const verified = assessments.map((assessment) => {
    const explanation = keepSupported(assessment.explanation ?? "", supported);
    const action = keepSupported(assessment.recommendedAction ?? "", supported);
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
