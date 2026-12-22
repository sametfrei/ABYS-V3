import { runAsSystem } from "../org-scope";
import { randomBytes } from "crypto";
import { getDb, migrate } from "../client";
import type { AiUsage } from "@/lib/ai/usage";

/**
 * Model çalışma kaydı (master plan md.19): her AI koşusunun izi.
 * Hangi sağlayıcı/model, hangi politika altında, ne kadar sürede, çıktı
 * geçerli mi. İzlenebilirlik ("hangi motor üretti") ve benchmark için.
 */
export async function logModelRun(params: {
  orgId: string;
  taskType: string;
  provider: string;
  model?: string;
  policy?: string;
  latencyMs: number;
  outputValid: boolean;
  resultCount?: number;
  actor?: string;
  usage?: AiUsage;
}): Promise<void> {
  await migrate();
  const usage = params.usage;
  await getDb().query(
    `INSERT INTO model_runs (id, org_id, task_type, provider, model, policy, latency_ms, output_valid, result_count, actor,
                             prompt_tokens, completion_tokens, reasoning_tokens, credits_charged, credits_remaining,
                             responded_model, call_count)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [
      randomBytes(8).toString("hex"),
      params.orgId,
      params.taskType,
      params.provider,
      params.model ?? null,
      params.policy ?? null,
      params.latencyMs,
      params.outputValid,
      params.resultCount ?? null,
      params.actor ?? null,
      usage?.promptTokens ?? null,
      usage?.completionTokens ?? null,
      usage?.reasoningTokens ?? null,
      usage?.creditsCharged ?? null,
      usage?.creditsRemaining ?? null,
      usage?.respondedModel ?? null,
      usage ? usage.calls : null,
    ]
  );
}

export async function listModelRuns(orgId: string, limit = 50) {
  await migrate();
  const r = await getDb().query(
    `SELECT task_type, provider, model, policy, latency_ms, output_valid, result_count, created_at,
            prompt_tokens, completion_tokens, reasoning_tokens, credits_charged, credits_remaining, responded_model
     FROM model_runs WHERE org_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [orgId, limit]
  );
  return r.rows;
}

/**
 * AI kapısı (P0.5) için: kurumun son 24 saatteki ÜCRETLİ sağlayıcı kullanımı.
 * Deterministik ve yerel (ollama) koşular sayılmaz. Bir kayıt birden fazla model
 * çağrısı taşıyabilir (call_count); bildirilmemişse 1 sayılır.
 */
export async function aiUsageLast24h(orgId: string): Promise<{ calls: number; credits: number }> {
  await migrate();
  const result = await getDb().query<{ calls: string | number | null; credits: string | number | null }>(
    `SELECT COALESCE(SUM(COALESCE(call_count, 1)), 0) AS calls,
            COALESCE(SUM(COALESCE(credits_charged, 0)), 0) AS credits
       FROM model_runs
      WHERE org_id = $1
        AND created_at > now() - interval '24 hours'
        AND provider NOT IN ('deterministic', 'ollama')`,
    [orgId]
  );
  return { calls: Number(result.rows[0]?.calls ?? 0), credits: Number(result.rows[0]?.credits ?? 0) };
}

/** Kurulum geneli (tüm kurumlar) son 24 saatteki ücretli AI çağrı sayısı (P0.5 kurulum tavanı). */
export async function aiUsageGlobalLast24h(): Promise<number> {
  await migrate();
  // Kurulum tavanı tüm kurumları sayar; kurum kapsamında çalışırsa tavan delinir.
  const result = await runAsSystem(() => getDb().query<{ calls: string | number | null }>(
    `SELECT COALESCE(SUM(COALESCE(call_count, 1)), 0) AS calls
       FROM model_runs
      WHERE created_at > now() - interval '24 hours'
        AND provider NOT IN ('deterministic', 'ollama')`
  ));
  return Number(result.rows[0]?.calls ?? 0);
}
