/**
 * P1 WP8 — Dürüst AI yolları: kayıt/KPI kanıtına bağlanmamış model çıktıları
 * "AI taslağı" olarak etiketlenir. UI ve sonraki adımlar bu etiketi görür;
 * doğrulanmış kurum verisiyle karıştırılmaz.
 */
export const AI_DRAFT_PROVENANCE = {
  source: "ai_unverified",
  verified: false,
  label: "AI taslağı — kayıtlı veri kanıtıyla doğrulanmadı",
} as const;

/** Doğrulanmamış AI risk sinyallerinin güveni bu değeri aşamaz. */
export const AI_UNVERIFIED_CONFIDENCE_CAP = 50;

export function markAiDraft<T extends object>(value: T, providerId: string): T & { provenance: typeof AI_DRAFT_PROVENANCE & { provider: string } } {
  return { ...value, provenance: { ...AI_DRAFT_PROVENANCE, provider: providerId } };
}

/** Risk değerlendirmesini AI taslağı olarak işaretler ve varsa güvenini sınırlar. */
export function markUnverifiedAssessment<T extends object>(assessment: T, providerId: string) {
  const marked = markAiDraft(assessment, providerId);
  const confidence = (assessment as { confidence?: unknown }).confidence;
  if (typeof confidence === "number") {
    return { ...marked, rawConfidence: confidence, confidence: Math.min(confidence, AI_UNVERIFIED_CONFIDENCE_CAP) };
  }
  return marked;
}
