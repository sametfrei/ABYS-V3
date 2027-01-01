import type { Severity } from "./signals";
import type { Entity } from "./entities";
import type { SafetyHazard } from "./safety-hazards";
import type { ModelCalculations } from "./model-calculations";
import type { TextCalculation } from "./text-calculations";

/**
 * ABYS karar motoru veri modeli.
 *
 * Bir "DecisionCase" tek bir operasyonel vakayı temsil eder ve
 * yöneticinin 3 saniyede okuyacağı ilk ekran + tek tıkla açılan
 * kanıt katmanından oluşur:
 *  - ne oluyor / neden önemli / ne yapılmalı / güven skoru
 *  - kanıt zinciri (doğrulanmış / tahmini / bilinmeyen ayrımıyla)
 *  - karşı senaryo (aksiyon alınmazsa ne olur)
 *  - kısıt-farkındalıklı, uygulanabilirliğe göre sıralanmış seçenekler
 */

export type EvidenceReliability = "verified" | "estimated" | "unknown";

export interface EvidenceItem {
  source: string;
  fact: string;
  reliability: EvidenceReliability;
}

export interface Counterfactual {
  narrative: string;
  projectedImpact: string;
  timeHorizon: string;
}

export interface ActionOption {
  id: string;
  title: string;
  detail: string;
  feasible: boolean;
  feasibilityNote: string;
  tradeoffs: string;
  expectedOutcome: string;
  rank: number;
}

export interface DecisionCase extends Entity {
  /** Sunucu karar kaydı kimliği; yalnızca kurumsal TAIS görünümünde kullanılır. */
  decisionId?: string;
  sectorId: string;
  categoryId: string;
  categoryLabel: string;
  severity: Severity;
  title: string;
  businessImpact: string;
  confidence: number;
  confidenceRationale: string;
  evidence: EvidenceItem[];
  assumptions: string[];
  historicalComparison: string;
  counterfactual: Counterfactual;
  options: ActionOption[];
  recommendedOptionId: string;
  /** Yalnızca yapay zekâ önerisinde vardır (boş olabilir): kaynakta geçmeyen sayılar. */
  numbersToCheck?: string[];
  safetyHazards?: SafetyHazard[];
  safetyDefect?: boolean;
  calculations?: TextCalculation[];
  modelCalculations?: ModelCalculations;
  status: "open" | "decided";
  /** Sunucu: karar sahibi özeti (yalnız ad, son tarih, oturum sahibine atanmış mı). */
  owner?: CaseOwnerSummary | null;
}

export interface CaseOwnerSummary {
  name: string;
  decideBy: string | null;
  assignedToMe: boolean;
}

/** "Bana atananlar" filtresi: yalnız oturum sahibine atanmış vakalar. */
export function casesAssignedToMe<T extends { owner?: CaseOwnerSummary | null }>(cases: T[]): T[] {
  return cases.filter((c) => c.owner?.assignedToMe === true);
}

export type DecisionChoice = "accepted" | "rejected" | "modified";

export type OutcomeResult = "improved" | "unchanged" | "worsened";

export interface DecisionOutcome {
  recordedAt: string;
  result: OutcomeResult;
  note: string;
}

export interface DecisionRecord extends Entity {
  caseId: string;
  caseTitle: string;
  sectorId: string;
  categoryLabel: string;
  severity: Severity;
  recommendedAction: string;
  choice: DecisionChoice;
  chosenAction: string;
  reason: string;
  decidedBy: string;
  confidence: number;
  outcome?: DecisionOutcome;
}

export type AuditEventType =
  | "analysis_run"
  | "case_generated"
  | "decision_made"
  | "outcome_recorded"
  | "data_ingested";

export interface AuditEvent extends Entity {
  type: AuditEventType;
  actor: string;
  summary: string;
  detail?: string;
}

export const CHOICE_META: Record<DecisionChoice, { label: string; color: string }> = {
  accepted: { label: "Kabul edildi", color: "var(--abys-healthy)" },
  rejected: { label: "Reddedildi", color: "var(--abys-critical)" },
  modified: { label: "Değiştirilerek uygulandı", color: "var(--abys-warning)" },
};

export const RELIABILITY_META: Record<EvidenceReliability, { label: string; color: string }> = {
  verified: { label: "Doğrulanmış veri", color: "var(--abys-healthy)" },
  estimated: { label: "Tahmini", color: "var(--abys-warning)" },
  unknown: { label: "Bilinmiyor", color: "var(--abys-muted, #8a8578)" },
};

export const AUDIT_TYPE_META: Record<AuditEventType, string> = {
  analysis_run: "Analiz çalıştırıldı",
  case_generated: "Vaka üretildi",
  decision_made: "Karar verildi",
  outcome_recorded: "Sonuç kaydedildi",
  data_ingested: "Veri alındı",
};
