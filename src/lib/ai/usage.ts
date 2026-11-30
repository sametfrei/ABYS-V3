import { AsyncLocalStorage } from "node:async_hooks";

/**
 * AI token ve kredi kullanımı toplayıcısı (sağlayıcıdan bağımsız).
 *
 * Sağlayıcı çekirdeği her model yanıtından sonra `reportAiUsage` çağırır;
 * `collectAiUsage` içinde çalışan bir iş (ör. teşhis + seçenekler gibi birden
 * çok model çağrısı) toplamı tek kayıtta görür. Bağlam yoksa rapor yok sayılır.
 * Değerler yalnızca sağlayıcının döndürdüğü `usage` alanından gelir; tahmin
 * edilmez. Sağlayıcı alanı vermiyorsa null kalır.
 */
export interface AiUsage {
  calls: number;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  /** Sağlayıcının bildirdiği kredi (EVREN: credits_charged_cr). */
  creditsCharged: number | null;
  /** Son yanıttaki kalan kredi (EVREN: credits_remaining_cr). */
  creditsRemaining: number | null;
  /** Yanıtı gerçekten üreten model (yönlendirme varsa). */
  respondedModel: string | null;
}

export interface AiUsageReport {
  promptTokens?: number | null;
  completionTokens?: number | null;
  reasoningTokens?: number | null;
  creditsCharged?: number | null;
  creditsRemaining?: number | null;
  respondedModel?: string | null;
}

export function emptyAiUsage(): AiUsage {
  return {
    calls: 0,
    promptTokens: null,
    completionTokens: null,
    reasoningTokens: null,
    creditsCharged: null,
    creditsRemaining: null,
    respondedModel: null,
  };
}

const storage = new AsyncLocalStorage<AiUsage>();

function add(current: number | null, value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return current;
  return (current ?? 0) + value;
}

/** Saf: bir raporu biriktirilmiş kullanıma ekler. */
export function mergeAiUsage(total: AiUsage, report: AiUsageReport): AiUsage {
  return {
    calls: total.calls + 1,
    promptTokens: add(total.promptTokens, report.promptTokens),
    completionTokens: add(total.completionTokens, report.completionTokens),
    reasoningTokens: add(total.reasoningTokens, report.reasoningTokens),
    creditsCharged: add(total.creditsCharged, report.creditsCharged),
    creditsRemaining:
      report.creditsRemaining !== null && report.creditsRemaining !== undefined && Number.isFinite(report.creditsRemaining)
        ? report.creditsRemaining
        : total.creditsRemaining,
    respondedModel: report.respondedModel ?? total.respondedModel,
  };
}

export function reportAiUsage(report: AiUsageReport): void {
  const store = storage.getStore();
  if (!store) return;
  Object.assign(store, mergeAiUsage(store, report));
}

/** `fn` içindeki tüm model çağrılarının kullanımını toplar (hata durumunda da). */
export async function collectAiUsage<T>(
  fn: () => Promise<T>
): Promise<{ ok: true; value: T; usage: AiUsage } | { ok: false; error: unknown; usage: AiUsage }> {
  const usage = emptyAiUsage();
  try {
    const value = await storage.run(usage, fn);
    return { ok: true, value, usage };
  } catch (error) {
    return { ok: false, error, usage };
  }
}

/** Sağlayıcı yanıtındaki sayısal/dize kredi alanını sayıya çevirir. */
export function parseCredit(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
