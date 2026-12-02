import type { AiProvider } from "./provider";
import { activePolicy } from "./provider";
import { EVREN_DEFAULT_MODEL } from "./providers/evren";
import { collectAiUsage, type AiUsage } from "./usage";

/**
 * Sağlayıcı çağrılarını model_runs tablosuna kaydeden sarmalayıcı.
 *
 * Amaç gözlemlenebilirlik: Operasyon ekranı AI durumunu yalnızca gerçek
 * koşulardan türetir. Başarısız çağrılar da (output_valid=false) kaydedilir;
 * aksi halde çöken bir sağlayıcı "veri yok" gibi görünürdü.
 *
 * Kayıt hatası asıl çağrıyı asla bozmaz. Hata mesajı/prompt kaydedilmez
 * (sır veya müşteri verisi sızmasın diye yalnızca meta veri yazılır).
 */
export interface ModelRunLogger {
  (params: {
    orgId: string;
    taskType: string;
    provider: string;
    model?: string;
    policy?: string;
    latencyMs: number;
    outputValid: boolean;
    resultCount?: number;
    actor?: string;
    /** Sağlayıcının bildirdiği token/kredi kullanımı (bildirilmezse null alanlar). */
    usage?: AiUsage;
  }): Promise<void>;
}

type Method =
  | "generateBriefing"
  | "generateDailyBriefing"
  | "extractData"
  | "assessRisk"
  | "analyzeDecisionCases";

/** model_runs.task_type adlandırması (migration 2 yorumu ve /api/trace ile uyumlu). */
export const TASK_TYPES: Record<Method, string> = {
  generateBriefing: "briefing",
  generateDailyBriefing: "daily_briefing",
  extractData: "extract",
  assessRisk: "risk_assessment",
  analyzeDecisionCases: "decision_cases",
};

/** Saf: çıktının "geçerli" sayılıp sayılmadığı ve sonuç adedi. */
export function assessOutput(value: unknown): { valid: boolean; count: number | undefined } {
  if (Array.isArray(value)) return { valid: value.length > 0, count: value.length };
  if (typeof value === "string") return { valid: value.trim().length > 0, count: undefined };
  if (value && typeof value === "object") return { valid: true, count: undefined };
  return { valid: false, count: undefined };
}

export function modelForProvider(providerId: string, env: Record<string, string | undefined> = process.env): string | undefined {
  if (providerId === "ollama") return env.OLLAMA_MODEL || "qwen3:4b-instruct";
  if (providerId === "evren") return (env.EVREN_MODEL || EVREN_DEFAULT_MODEL).trim();
  if (providerId === "gemini") return "gemini-flash-latest";
  if (providerId === "openai_compatible") return env.AI_OPENAI_MODEL?.trim() || undefined;
  return undefined;
}

export function withModelRunLogging(
  provider: AiProvider,
  context: { orgId: string; actor?: string },
  logger: ModelRunLogger,
  now: () => number = Date.now
): AiProvider {
  const wrap = <M extends Method>(method: M): AiProvider[M] => {
    const original = provider[method] as (...args: unknown[]) => Promise<unknown>;
    return (async (...args: unknown[]) => {
      const started = now();
      const record = (outputValid: boolean, usage: AiUsage, resultCount?: number) =>
        logger({
          orgId: context.orgId,
          taskType: TASK_TYPES[method],
          provider: provider.id,
          model: modelForProvider(provider.id),
          policy: activePolicy(),
          latencyMs: Math.max(0, now() - started),
          outputValid,
          resultCount,
          actor: context.actor,
          usage,
        }).catch(() => {});
      // Bir iş birden çok model çağrısı yapabilir (ör. teşhis + seçenekler);
      // kullanım toplamı, başarısız olsa da tek kayıtta saklanır.
      const outcome = await collectAiUsage(() => original.apply(provider, args));
      if (outcome.ok) {
        const { valid, count } = assessOutput(outcome.value);
        await record(valid, outcome.usage, count);
        return outcome.value;
      }
      await record(false, outcome.usage);
      throw outcome.error;
    }) as AiProvider[M];
  };

  const wrapped: AiProvider = {
    id: provider.id,
    generateBriefing: wrap("generateBriefing"),
    generateDailyBriefing: wrap("generateDailyBriefing"),
    extractData: wrap("extractData"),
    assessRisk: wrap("assessRisk"),
    analyzeDecisionCases: wrap("analyzeDecisionCases"),
  };

  if (provider.answerGroundedQuestion) {
    const original = provider.answerGroundedQuestion.bind(provider);
    wrapped.answerGroundedQuestion = async (params) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(params));
      const resultCount = outcome.ok ? outcome.value.statements.length : undefined;
      await logger({
        orgId: context.orgId,
        taskType: "ask_grounded_answer",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok && outcome.value.answer.trim().length > 0 && (resultCount ?? 0) > 0,
        resultCount,
        actor: context.actor,
        usage: outcome.usage,
      }).catch(() => {});
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    };
  }

  return wrapped;
}

/** Oturumlu rotalar için: aktif sağlayıcıyı kayıtlı sarmalayıcıyla döndürür. */
export async function getLoggedProvider(context: { orgId: string; actor?: string }): Promise<AiProvider> {
  const [{ getActiveProvider }, { logModelRun }] = await Promise.all([
    import("./provider"),
    import("@/lib/db/repos/model-runs"),
  ]);
  return withModelRunLogging(await getActiveProvider(), context, logModelRun);
}
