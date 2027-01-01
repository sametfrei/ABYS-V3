import type { AiProvider } from "./provider";
import { activePolicy } from "./provider";
import { EVREN_DEFAULT_MODEL } from "./providers/evren";
import { collectAiUsage, type AiUsage } from "./usage";
import { PUBLIC_DEMO_ORG_ID, publicUsageLast24h, runThroughAiGate, type AiGateDeps } from "./gate";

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
  if (providerId === "evren") return env.EVREN_MODEL?.trim() || EVREN_DEFAULT_MODEL;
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

  if (provider.classifySafety) {
    const original = provider.classifySafety.bind(provider);
    wrapped.classifySafety = async (text) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(text));
      await logger({
        orgId: context.orgId,
        taskType: "safety_check",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok,
        resultCount: outcome.ok ? outcome.value.length : undefined,
        actor: context.actor,
        usage: outcome.usage,
      }).catch(() => {});
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    };
  }

  if (provider.isMinorDefect) {
    const original = provider.isMinorDefect.bind(provider);
    wrapped.isMinorDefect = async (text) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(text));
      await logger({
        orgId: context.orgId,
        taskType: "safety_check",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok,
        resultCount: outcome.ok ? 1 : undefined,
        actor: context.actor,
        usage: outcome.usage,
      }).catch(() => {});
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    };
  }

  if (provider.thinkThrough) {
    const original = provider.thinkThrough.bind(provider);
    wrapped.thinkThrough = async (text) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(text));
      await logger({
        orgId: context.orgId,
        taskType: "case_thinking",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok,
        resultCount: outcome.ok ? 1 : undefined,
        actor: context.actor,
        usage: outcome.usage,
      }).catch(() => {});
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    };
  }

  if (provider.proposeCalculations) {
    const original = provider.proposeCalculations.bind(provider);
    wrapped.proposeCalculations = async (text, notes) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(text, notes));
      await logger({
        orgId: context.orgId,
        taskType: "calculation_plan",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok,
        resultCount: outcome.ok ? outcome.value.length : undefined,
        actor: context.actor,
        usage: outcome.usage,
      }).catch(() => {});
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    };
  }

  if (provider.completeCalculations) {
    const original = provider.completeCalculations.bind(provider);
    wrapped.completeCalculations = async (text, done) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(text, done));
      await logger({
        orgId: context.orgId,
        taskType: "calculation_completion",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok,
        resultCount: outcome.ok ? outcome.value.length : undefined,
        actor: context.actor,
        usage: outcome.usage,
      }).catch(() => {});
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    };
  }

  if (provider.readDecision) {
    const original = provider.readDecision.bind(provider);
    wrapped.readDecision = async (text, results, notes) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(text, results, notes));
      await logger({
        orgId: context.orgId,
        taskType: "decision_reading",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok,
        resultCount: outcome.ok ? 1 : undefined,
        actor: context.actor,
        usage: outcome.usage,
      }).catch(() => {});
      if (!outcome.ok) throw outcome.error;
      return outcome.value;
    };
  }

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

  if (provider.generateExecutiveBriefing) {
    const original = provider.generateExecutiveBriefing.bind(provider);
    wrapped.generateExecutiveBriefing = async (params) => {
      const started = now();
      const outcome = await collectAiUsage(() => original(params));
      const resultCount = outcome.ok ? outcome.value.statements.length : undefined;
      await logger({
        orgId: context.orgId,
        taskType: "executive_briefing",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Math.max(0, now() - started),
        outputValid: outcome.ok && (resultCount ?? 0) > 0,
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

/**
 * Sağlayıcının her model yöntemini AI kapısından geçirir (P0.5). Kapı, kayıt
 * sarmalayıcısının DIŞINDADIR: reddedilen çağrı sağlayıcıya gitmez ve bütçeyi
 * tüketen bir model koşusu olarak kaydedilmez.
 */
export function withAiGate(provider: AiProvider, context: { orgId: string }, deps: AiGateDeps): AiProvider {
  const gated = { ...provider } as AiProvider;
  const methods = [...Object.keys(TASK_TYPES), "classifySafety", "isMinorDefect", "thinkThrough", "proposeCalculations", "completeCalculations", "readDecision", "answerGroundedQuestion", "generateExecutiveBriefing"] as const;
  for (const method of methods) {
    const original = (provider as unknown as Record<string, unknown>)[method];
    if (typeof original !== "function") continue;
    (gated as unknown as Record<string, unknown>)[method] = (...args: unknown[]) =>
      runThroughAiGate({ orgId: context.orgId, providerId: provider.id }, deps, () =>
        (original as (...a: unknown[]) => Promise<unknown>).apply(provider, args)
      );
  }
  return gated;
}

/** Oturumlu rotalar için: aktif sağlayıcıyı AI kapısı + kayıt sarmalayıcısıyla döndürür. */
export async function getLoggedProvider(context: { orgId: string; actor?: string }): Promise<AiProvider> {
  const [{ getActiveProvider }, { logModelRun, aiUsageLast24h, aiUsageGlobalLast24h }] = await Promise.all([
    import("./provider"),
    import("@/lib/db/repos/model-runs"),
  ]);
  const logged = withModelRunLogging(await getActiveProvider(), context, logModelRun);
  return withAiGate(logged, context, { usageLast24h: aiUsageLast24h, globalUsageLast24h: aiUsageGlobalLast24h });
}

/**
 * Oturumsuz (herkese açık demo) rotalar için: aktif sağlayıcı AI kapısından geçer
 * (ücretli anahtar, eşzamanlılık, geri çekilme ve süreç içi genel bütçe). Kurum
 * kaydı olmadığından model_runs'a yazılmaz.
 */
export async function getGatedAnonymousProvider(): Promise<AiProvider> {
  const [{ getActiveProvider }, { aiUsageGlobalLast24h }] = await Promise.all([
    import("./provider"),
    import("@/lib/db/repos/model-runs"),
  ]);
  // M5: ayrı demo havuzu (PUBLIC_DEMO_ORG_ID) + kurulum geneli tavan anonim çağrıları da kapsar.
  return withAiGate(await getActiveProvider(), { orgId: PUBLIC_DEMO_ORG_ID }, {
    usageLast24h: publicUsageLast24h(),
    globalUsageLast24h: aiUsageGlobalLast24h,
  });
}

/**
 * Kendi model_runs kaydını yazan rotalar için (ör. decision-cases): kapı uygulanır,
 * kayıt sarmalayıcısı eklenmez (çift kayıt olmasın).
 */
export async function getGatedProvider(context: { orgId: string }): Promise<AiProvider> {
  const [{ getActiveProvider }, { aiUsageLast24h, aiUsageGlobalLast24h }] = await Promise.all([
    import("./provider"),
    import("@/lib/db/repos/model-runs"),
  ]);
  return withAiGate(await getActiveProvider(), context, {
    usageLast24h: aiUsageLast24h,
    globalUsageLast24h: aiUsageGlobalLast24h,
  });
}
