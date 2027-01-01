import type { SafetyHazard } from "../safety-hazards";
import type { DecisionReading } from "./decision-reading";
import type { ModelCalculations, ProposedCalculation } from "../model-calculations";
import type { TextCalculation } from "../text-calculations";

export interface Briefing {
  status: string;
  problem: string;
  action: string;
}

export interface BriefingParams {
  roleLabel: string;
  roleFocus: string;
  scenario: string;
  /** Output language follows the user's interface locale; omitted callers retain Turkish. */
  locale?: "tr" | "en";
}

export interface DailyBriefingParams {
  companyName: string;
  sectorLabel: string;
  roleLabel: string;
  roleFocus: string;
  riskCategoryLabels: string[];
  realFindings?: string;
}

export interface ExtractedField {
  label: string;
  value: string;
}

export interface ExtractDataParams {
  rawText: string;
  sectorLabel: string;
}

export interface ExtractDataResult {
  summary: string;
  fields: ExtractedField[];
}

export type AssessedSeverity = "critical" | "warning" | "info" | "healthy";

export interface RiskAssessment {
  categoryId: string;
  categoryLabel: string;
  severity: AssessedSeverity;
  explanation: string;
  recommendedAction: string;
}

export interface AssessRiskParams {
  sectorLabel: string;
  riskCategories: { id: string; label: string; sources: string[] }[];
  data: string;
}

export interface AiEvidenceItem {
  source: string;
  fact: string;
  reliability: "verified" | "estimated" | "unknown";
}

export interface AiCounterfactual {
  narrative: string;
  projectedImpact: string;
  timeHorizon: string;
}

export interface AiActionOption {
  title: string;
  detail: string;
  feasible: boolean;
  feasibilityNote: string;
  tradeoffs: string;
  expectedOutcome: string;
  rank: number;
}

export interface AiDecisionCase {
  categoryId: string;
  categoryLabel: string;
  severity: AssessedSeverity;
  title: string;
  businessImpact: string;
  confidence: number;
  confidenceRationale: string;
  evidence: AiEvidenceItem[];
  assumptions: string[];
  historicalComparison: string;
  counterfactual: AiCounterfactual;
  options: AiActionOption[];
  recommendedOptionRank: number;
  /** Sunucu yazar (model değil): kaynakta geçmeyen sayılar. Varlığı vakanın yapay zekâ önerisi olduğunu gösterir. */
  numbersToCheck?: string[];
  /** Sunucu yazar (model değil): kullanıcının girdisinde kuralla tanınan can güvenliği tehlikeleri. */
  safetyHazards?: SafetyHazard[];
  /** Sunucu yazar: acil olmayan kusur. Kartın başında sabit "kullandırmayın" uyarısı çıkar. */
  safetyDefect?: boolean;
  /** Sunucu yazar (model değil): kullanıcının metnindeki sayılardan kodun yaptığı hesaplar. */
  calculations?: TextCalculation[];
  /** Sunucu yazar: işlemi model kurdu, sonucu kod hesapladı. */
  modelCalculations?: ModelCalculations;
}

export interface AnalyzeCasesParams {
  sectorLabel: string;
  riskCategories: { id: string; label: string; sources: string[] }[];
  constraints: string;
  decisionMemory: string;
  /** Sektör bilgi paketi: eşikler, katsayılar, kodda hesaplanmış referans değerler. */
  domainKnowledge: string;
  data: string;
  /** Öneriden önce sorulan kısa okuma (decision-reading.ts); hazır istem bloğu. */
  decisionReading?: string;
}

export interface GroundedEvidenceItem {
  /** Request-local citation key, e.g. E1. Never accepted from the model as a new source. */
  ref: string;
  source: string;
  text: string;
  /** Distinguishes tenant records from selected sector metadata and generic references. */
  kind?: "organization" | "derived_calculation" | "sector_profile" | "industry_pack" | "sector_reference";
  /** Verified sector source vs dossier inference/hypothesis; never implies company performance. */
  evidenceLevel?: "verified" | "inference" | "hypothesis";
}

export interface GroundedQuestionParams {
  question: string;
  evidence: GroundedEvidenceItem[];
  /** Kullanıcının arayüz dili (abys_lang); yanıt bu dilde yazılır. Varsayılan tr. */
  locale?: "tr" | "en";
}

export type GroundedStatementLabel = "fact" | "inference" | "recommendation";

export interface GroundedAnswerStatement {
  label: GroundedStatementLabel;
  text: string;
  sourceRefs: string[];
}

export interface GroundedQuestionAnswer {
  answer: string;
  answerSourceRefs: string[];
  statements: GroundedAnswerStatement[];
}

export type {
  ExecutiveBriefingDraft,
  ExecutiveBriefingParams,
} from "./executive-briefing";
import type { ExecutiveBriefingDraft, ExecutiveBriefingParams } from "./executive-briefing";

export interface AiProvider {
  id: string;
  generateBriefing(params: BriefingParams): Promise<Briefing>;
  generateDailyBriefing(params: DailyBriefingParams): Promise<string>;
  extractData(params: ExtractDataParams): Promise<ExtractDataResult>;
  assessRisk(params: AssessRiskParams): Promise<RiskAssessment[]>;
  analyzeDecisionCases(params: AnalyzeCasesParams): Promise<AiDecisionCase[]>;
  /** İsteğe bağlı: metinde insan için tehlike var mı? Yalnızca tanır, tavsiye vermez. */
  classifySafety?(text: string): Promise<SafetyHazard[]>;
  /** İsteğe bağlı: modelin tanıdığı tehlike, hemen müdahale istemeyen bir kusur mu? Yalnızca açık "evet" kusurdur. */
  isMinorDefect?(text: string): Promise<boolean>;
  /** İsteğe bağlı: durumu serbestçe düşünür. Not yalnızca sonraki soruların istemine girer, kullanıcıya gösterilmez. */
  thinkThrough?(text: string): Promise<string>;
  /** İsteğe bağlı: hangi işlemler gerekiyor? Sonucu model değil kod bulur. */
  proposeCalculations?(text: string, notes?: string): Promise<ProposedCalculation[]>;
  /** İsteğe bağlı ikinci soru: karar için eksik kalan hesaplar. Var olanı silemez. */
  completeCalculations?(text: string, done: string): Promise<ProposedCalculation[]>;
  /** İsteğe bağlı: durumun kısa okuması ve kararın yönü. */
  readDecision?(text: string, results: string, notes: string): Promise<DecisionReading>;
  /** Optional evidence-bound natural-language synthesis (no new data retrieval). */
  answerGroundedQuestion?(params: GroundedQuestionParams): Promise<GroundedQuestionAnswer>;
  /**
   * Sektör bağlamlı günlük yönetici brifingi (30 Seconds to Clarity). Yalnızca
   * sunucunun verdiği kanıtlara atıf yapan taslak döner; son politika kontrolü
   * her sağlayıcı için sunucuda aynıdır (executive-briefing.ts).
   */
  generateExecutiveBriefing?(params: ExecutiveBriefingParams): Promise<ExecutiveBriefingDraft>;
}

/**
 * AI çalıştırma politikası — kurumsal veri gizliliğinin çekirdek kuralı.
 *
 * LOCAL_ONLY (varsayılan): Sadece Ollama. Yerel model ayakta değilse NET
 *   operasyonel hata döner; hiçbir prompt/veri buluta SESSİZCE gönderilmez.
 * CLOUD_ALLOWED: Önce yerel model; yerel yoksa buluta (Gemini) düşebilir.
 *   Bu, yönetici tarafından .env ile verilmiş AÇIK bir karardır ve her bulut
 *   kullanımı sunucu loguna yazılır; providerId yanıtla birlikte UI'a gider.
 * CLOUD_ONLY: Sadece bulut (Gemini) — demo/hızlı sonuç senaryosu için.
 * EVREN_ONLY: Yalnızca EVREN LLM API; yerel veya Gemini fallback yok.
 * OPENAI_COMPATIBLE: Kurumun yapılandırdığı OpenAI uyumlu /chat/completions
 *   uç noktası (AI_OPENAI_BASE_URL + AI_OPENAI_MODEL); fallback yok.
 *
 * Eski AI_PROVIDER değişkeni geriye dönük desteklenir:
 * ollama→LOCAL_ONLY, auto→CLOUD_ALLOWED, gemini→CLOUD_ONLY.
 */
export type AiPolicy =
  | "LOCAL_ONLY"
  | "CLOUD_ALLOWED"
  | "CLOUD_ONLY"
  | "EVREN_ONLY"
  | "OPENAI_COMPATIBLE"
  | "DEMO_DETERMINISTIC";

export function activePolicy(): AiPolicy {
  const p = (process.env.AI_POLICY || "").toUpperCase();
  if (
    p === "LOCAL_ONLY" ||
    p === "CLOUD_ALLOWED" ||
    p === "CLOUD_ONLY" ||
    p === "EVREN_ONLY" ||
    p === "OPENAI_COMPATIBLE" ||
    p === "DEMO_DETERMINISTIC"
  )
    return p;
  // Geriye dönük uyumluluk — eski değişken varsa politikaya çevir.
  switch (process.env.AI_PROVIDER) {
    case "gemini":
      return "CLOUD_ONLY";
    case "auto":
      return "CLOUD_ALLOWED";
    default:
      return "LOCAL_ONLY";
  }
}

async function localProvider(): Promise<AiProvider> {
  const { ollamaProvider } = await import("./providers/ollama");
  return ollamaProvider;
}

async function cloudProvider(): Promise<AiProvider> {
  const { geminiProvider } = await import("./providers/gemini");
  return geminiProvider;
}

async function evrenCloudProvider(): Promise<AiProvider> {
  const { evrenProvider } = await import("./providers/evren");
  return evrenProvider;
}

export async function getActiveProvider(): Promise<AiProvider> {
  const policy = activePolicy();

  if (policy === "EVREN_ONLY") {
    console.info("[ai-policy] EVREN_ONLY: tüm AI istekleri EVREN LLM API'ye gönderiliyor; Ollama/Gemini fallback kapalı.");
    return evrenCloudProvider();
  }

  if (policy === "OPENAI_COMPATIBLE") {
    console.info("[ai-policy] OPENAI_COMPATIBLE: istekler yapılandırılmış OpenAI uyumlu uç noktaya gidiyor; fallback kapalı.");
    const { openAiCompatibleProvider } = await import("./providers/openai-compatible");
    return openAiCompatibleProvider;
  }

  if (policy === "DEMO_DETERMINISTIC") {
    console.info("[ai-policy] DEMO_DETERMINISTIC: model çağrılmadı, deterministik çıktı üretiliyor.");
    const { deterministicProvider } = await import("./providers/deterministic");
    return deterministicProvider;
  }

  if (policy === "CLOUD_ONLY") {
    console.info("[ai-policy] CLOUD_ONLY: istek bulut sağlayıcıya (gemini) gidiyor.");
    return cloudProvider();
  }

  const { isOllamaAvailable } = await import("./providers/ollama");
  const localUp = await isOllamaAvailable();

  if (localUp) return localProvider();

  if (policy === "CLOUD_ALLOWED") {
    console.warn(
      "[ai-policy] CLOUD_ALLOWED: yerel model kapalı, istek BULUT sağlayıcıya (gemini) yönlendirildi. Bu geçiş yönetici politikasıyla açıktır."
    );
    return cloudProvider();
  }

  // LOCAL_ONLY: sessiz bulut geçişi YOK — net hata dön.
  throw new Error(
    "Yerel AI motoru (Ollama) çalışmıyor ve kurum politikası LOCAL_ONLY. Veri gizliliği gereği bulut sağlayıcıya geçilmedi. Ollama'yı başlatın ya da yönetici olarak AI_POLICY=CLOUD_ALLOWED ayarlayın."
  );
}
