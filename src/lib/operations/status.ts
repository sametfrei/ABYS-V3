/**
 * Operasyon durumu — sistemin GERÇEK durumunu tek yerde toplar.
 *
 * Kurallar:
 * - Hiçbir sabit "başarılı" durum yoktur; her alan bir sorgudan veya
 *   ortam yapılandırmasından türetilir.
 * - API anahtarları asla döndürülmez; yalnızca "tanımlı mı" bilgisi verilir.
 * - "Yapılandırılmış" ile "canlı doğrulanmış" ayrıdır: canlı doğrulama
 *   yalnızca model_runs içindeki gerçek, geçerli çıktılı koşudan gelir.
 * - Her sorgu oturumdaki org_id ile kapsanır.
 */
import { activePolicy, type AiPolicy } from "@/lib/ai/provider";
import { getConnectorHealthSnapshot, type ConnectorHealthSnapshot } from "@/lib/connectors/health";
import { getDb, migrate } from "@/lib/db/client";
import { readOpenAiCompatibleConfig } from "@/lib/ai/providers/openai-compatible";
import { EVREN_DEFAULT_BASE_URL, EVREN_DEFAULT_MODEL } from "@/lib/ai/providers/evren";
import {
  schedulerIntervalSeconds,
  schedulerMode,
  type SchedulerMode,
} from "@/lib/connectors/inprocess-scheduler";

export type AiProviderId = "evren" | "openai_compatible" | "gemini" | "ollama" | "deterministic";

export interface AiProviderConfigStatus {
  policy: AiPolicy;
  /** Politikaya göre denenecek sağlayıcılar (sırasıyla). */
  providers: {
    id: AiProviderId;
    model: string;
    /** Kimlik bilgisi gerektiren sağlayıcıda anahtarın tanımlı olup olmadığı. */
    credentialConfigured: boolean | null;
    endpoint: string | null;
  }[];
  /** Deterministik mod: model çağrılmaz, gerçek AI yoktur. */
  deterministicOnly: boolean;
  /** Politika en az bir sağlayıcıyı kullanılabilir yapılandırmaya sahipse true. */
  configured: boolean;
  /** Yapılandırma eksikse operatöre net açıklama (TR). */
  issue: string | null;
  /**
   * `issue` için makine okunur kod; arayüz bunu `ops.issue.<kod>` anahtarıyla
   * kullanıcının dilinde gösterir. `issueParams` mesaj yer tutucularıdır.
   */
  issueCode?: AiIssueCode | null;
  issueParams?: Record<string, string>;
  /**
   * Yerel sağlayıcı (Ollama) için canlı erişilebilirlik: true/false yoklandı,
   * null = yoklanmadı (bulut sağlayıcılarda anahtar varlığı yeterli kabul edilir;
   * gerçek doğrulama model_runs kaydından gelir).
   */
  reachable?: boolean | null;
}

export type AiIssueCode =
  | "ollama_down_cloud_fallback"
  | "ollama_down"
  | "openai_missing"
  | "deterministic"
  | "evren_key_missing"
  | "gemini_key_missing"
  | "cloud_fallback_missing";

/**
 * Yapılandırmaya canlı erişilebilirlik ekler: politika yalnızca yerel Ollama'ya
 * dayanıyorsa ve Ollama yanıt vermiyorsa AI "yapılandırılmış" GÖSTERİLMEZ.
 * Yoklama sonucu 30 sn önbelleğe alınır (her ekran yüklemesinde 1,5 sn beklenmesin).
 */
let ollamaProbe: { at: number; up: boolean } | null = null;
const OLLAMA_PROBE_TTL_MS = 30_000;

export function resetAiReachabilityCache(): void {
  ollamaProbe = null;
}

export async function withAiReachability(
  config: AiProviderConfigStatus,
  probe: () => Promise<boolean> = async () => {
    const { isOllamaAvailable } = await import("@/lib/ai/providers/ollama");
    return isOllamaAvailable();
  },
  now: () => number = Date.now
): Promise<AiProviderConfigStatus> {
  const usesOllama = config.providers.some((provider) => provider.id === "ollama");
  if (!usesOllama || config.deterministicOnly) return { ...config, reachable: null };
  if (!ollamaProbe || now() - ollamaProbe.at > OLLAMA_PROBE_TTL_MS) {
    ollamaProbe = { at: now(), up: await probe().catch(() => false) };
  }
  const up = ollamaProbe.up;
  if (up) return { ...config, reachable: true };
  const cloudFallback = config.providers.find(
    (provider) => provider.id === "gemini" && provider.credentialConfigured === true
  );
  if (cloudFallback) {
    return {
      ...config,
      reachable: false,
      issue: "Yerel Ollama erişilemiyor; istekler bulut yedeğine (Gemini) yönlenir.",
      issueCode: "ollama_down_cloud_fallback",
      issueParams: {},
    };
  }
  const endpoint = config.providers.find((p) => p.id === "ollama")?.endpoint ?? "";
  return {
    ...config,
    reachable: false,
    configured: false,
    issue: `Yerel AI motoru (Ollama, ${endpoint}) erişilemiyor; AI analizi şu anda kullanılamaz.`,
    issueCode: "ollama_down",
    issueParams: { endpoint },
  };
}

type Env = Record<string, string | undefined>;

function present(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** Saf: ortamdan AI sağlayıcı yapılandırmasını çıkarır (anahtar değeri dönmez). */
export function describeAiProviderConfig(
  env: Env = process.env,
  policy: AiPolicy = activePolicy()
): AiProviderConfigStatus {
  const evren = {
    id: "evren" as const,
    model: (env.EVREN_MODEL || EVREN_DEFAULT_MODEL).trim(),
    credentialConfigured: present(env.EVREN_API_KEY),
    endpoint: (env.EVREN_BASE_URL || EVREN_DEFAULT_BASE_URL).trim(),
  };
  const gemini = {
    id: "gemini" as const,
    model: "gemini-flash-latest",
    credentialConfigured: present(env.GEMINI_API_KEY),
    endpoint: null,
  };
  const ollama = {
    id: "ollama" as const,
    model: env.OLLAMA_MODEL || "qwen3:4b-instruct",
    credentialConfigured: null,
    endpoint: env.OLLAMA_URL || "http://localhost:11434",
  };

  switch (policy) {
    case "OPENAI_COMPATIBLE": {
      const cfg = readOpenAiCompatibleConfig(env);
      const missing = [!cfg.baseUrl && "AI_OPENAI_BASE_URL", !cfg.model && "AI_OPENAI_MODEL"].filter(Boolean);
      return {
        policy,
        providers: [
          {
            id: "openai_compatible",
            model: cfg.model ?? "(tanımlı değil)",
            credentialConfigured: cfg.apiKeyConfigured,
            endpoint: cfg.baseUrl,
          },
        ],
        deterministicOnly: false,
        configured: missing.length === 0,
        issue: missing.length > 0 ? `${missing.join(" ve ")} tanımlı değil.` : null,
        issueCode: missing.length > 0 ? "openai_missing" : null,
        issueParams: missing.length > 0 ? { vars: missing.join(", ") } : {},
      };
    }
    case "DEMO_DETERMINISTIC":
      return {
        policy,
        providers: [{ id: "deterministic", model: "none", credentialConfigured: null, endpoint: null }],
        deterministicOnly: true,
        configured: false,
        issue: "AI_POLICY=DEMO_DETERMINISTIC: model çağrılmıyor, gerçek AI analizi yok.",
        issueCode: "deterministic",
        issueParams: {},
      };
    case "EVREN_ONLY":
      return {
        policy,
        providers: [evren],
        deterministicOnly: false,
        configured: evren.credentialConfigured,
        issue: evren.credentialConfigured ? null : "EVREN_API_KEY tanımlı değil.",
        issueCode: evren.credentialConfigured ? null : "evren_key_missing",
        issueParams: {},
      };
    case "CLOUD_ONLY":
      return {
        policy,
        providers: [gemini],
        deterministicOnly: false,
        configured: gemini.credentialConfigured,
        issue: gemini.credentialConfigured ? null : "GEMINI_API_KEY tanımlı değil.",
        issueCode: gemini.credentialConfigured ? null : "gemini_key_missing",
        issueParams: {},
      };
    case "CLOUD_ALLOWED":
      return {
        policy,
        providers: [ollama, gemini],
        deterministicOnly: false,
        // Ollama erişilebilirliği ancak canlı kontrolle bilinir; bulut yedeği anahtara bağlı.
        configured: true,
        issue: gemini.credentialConfigured
          ? null
          : "Bulut yedeği (GEMINI_API_KEY) tanımlı değil; yalnızca yerel Ollama kullanılabilir.",
        issueCode: gemini.credentialConfigured ? null : "cloud_fallback_missing",
        issueParams: {},
      };
    case "LOCAL_ONLY":
    default:
      return {
        policy,
        providers: [ollama],
        deterministicOnly: false,
        configured: true,
        issue: null,
        issueCode: null,
        issueParams: {},
      };
  }
}

export interface ModelRunSummary {
  windowHours: number;
  total: number;
  valid: number;
  invalid: number;
  lastRunAt: string | null;
  lastValidRunAt: string | null;
  lastProvider: string | null;
  lastModel: string | null;
  /** Son geçerli koşu deterministik değilse gerçek sağlayıcı çağrısıdır. */
  lastValidRealProviderAt: string | null;
  /**
   * Pencere içindeki sağlayıcı bildirimli kullanım. Sağlayıcı bildirmediyse
   * ilgili alan null kalır (tahmin yok).
   */
  usage?: {
    promptTokens: number | null;
    completionTokens: number | null;
    reasoningTokens: number | null;
    creditsCharged: number | null;
    /** Son koşuda sağlayıcının bildirdiği kalan kredi. */
    lastCreditsRemaining: number | null;
    /** Yanıtı gerçekten üreten son model (yönlendirme varsa farklı olabilir). */
    lastRespondedModel: string | null;
  };
}

export interface DataQualitySummary {
  pending: number;
  resolved: number;
  discarded: number;
  oldestPendingAt: string | null;
}

export type ComponentState = "ok" | "degraded" | "down" | "not_configured" | "no_data";

export interface PipelineSummary {
  windowDays: number;
  success: number;
  skipped: number;
  failed: number;
  lastFailedAt: string | null;
  lastFailedStage: string | null;
}

/** Saf: senkron sonrası zekâ hattı durumunu çalıştırma kayıtlarından türetir. */
export function derivePipelineState(p: Omit<PipelineSummary, "windowDays" | "lastFailedAt" | "lastFailedStage">): ComponentState {
  const total = p.success + p.skipped + p.failed;
  if (total === 0) return "no_data";
  if (p.failed > 0 && p.success === 0) return "down";
  if (p.failed > 0) return "degraded";
  return "ok";
}

export interface OperationsStatus {
  checkedAt: string;
  database: { state: ComponentState; latencyMs: number | null; error: string | null };
  ai: AiProviderConfigStatus & { state: ComponentState; runs: ModelRunSummary };
  connectors: ConnectorHealthSnapshot & {
    state: ComponentState;
    /** Zamanlanmış senkronu kim tetikliyor? "none" ise zamanlanmış işler çalışmaz. */
    scheduler: { mode: SchedulerMode; intervalSeconds: number | null };
  };
  dataQuality: DataQualitySummary & { state: ComponentState };
  pipeline: PipelineSummary & { state: ComponentState };
  lastActivityAt: string | null;
}

function currentScheduler(): { mode: SchedulerMode; intervalSeconds: number | null } {
  const mode = schedulerMode();
  return { mode, intervalSeconds: mode === "in_process" ? schedulerIntervalSeconds() : null };
}

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function iso(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Saf: AI bileşen durumunu yapılandırma ve son koşulardan türetir. */
export function deriveAiState(config: AiProviderConfigStatus, runs: ModelRunSummary): ComponentState {
  // Yapılandırılmış ama yoklamada yanıt vermeyen yerel motor: "erişilemiyor".
  if (config.reachable === false && !config.configured) return "down";
  if (config.deterministicOnly || !config.configured) return "not_configured";
  if (runs.total === 0) return "no_data";
  if (runs.invalid > 0 && runs.valid === 0) return "down";
  if (runs.invalid > 0) return "degraded";
  return "ok";
}

/** Saf: konnektör sağlık özetinden bileşen durumu. */
export function deriveConnectorState(
  snapshot: ConnectorHealthSnapshot,
  mode: SchedulerMode | null = null
): ComponentState {
  if (snapshot.summary.connectorCount === 0) return "not_configured";
  if (snapshot.summary.failingCount >= snapshot.summary.connectorCount) return "down";
  if (
    snapshot.summary.failingCount > 0 ||
    snapshot.summary.overdueCount > 0 ||
    snapshot.summary.staleRunningCount > 0 ||
    // Zamanlanmış konnektör var ama hiçbir tetikleyici yok: hiç çalışmayacak.
    (mode === "none" && snapshot.summary.scheduledCount > 0)
  ) {
    return "degraded";
  }
  if (!snapshot.summary.lastSuccessAt) return "no_data";
  return "ok";
}

const MODEL_RUN_WINDOW_HOURS = 24;
const PIPELINE_WINDOW_DAYS = 7;

export async function getOperationsStatus(orgId: string): Promise<OperationsStatus> {
  const checkedAt = new Date().toISOString();

  let database: OperationsStatus["database"];
  try {
    const started = Date.now();
    await migrate();
    await getDb().query("SELECT 1");
    database = { state: "ok", latencyMs: Date.now() - started, error: null };
  } catch {
    // Ayrıntılı hata (bağlantı dizesi vb.) istemciye sızdırılmaz.
    database = { state: "down", latencyMs: null, error: "database_unavailable" };
  }

  const config = await withAiReachability(describeAiProviderConfig());

  if (database.state === "down") {
    const emptyRuns: ModelRunSummary = {
      windowHours: MODEL_RUN_WINDOW_HOURS,
      total: 0,
      valid: 0,
      invalid: 0,
      lastRunAt: null,
      lastValidRunAt: null,
      lastProvider: null,
      lastModel: null,
      lastValidRealProviderAt: null,
    };
    return {
      checkedAt,
      database,
      ai: { ...config, state: config.configured ? "no_data" : "not_configured", runs: emptyRuns },
      connectors: {
        checkedAt,
        staleAfterMinutes: 0,
        summary: {
          connectorCount: 0,
          scheduledCount: 0,
          dueCount: 0,
          overdueCount: 0,
          staleRunningCount: 0,
          failingCount: 0,
          nextRunAt: null,
          lastSuccessAt: null,
        },
        connectors: [],
        state: "down",
        scheduler: currentScheduler(),
      },
      dataQuality: { pending: 0, resolved: 0, discarded: 0, oldestPendingAt: null, state: "down" },
      pipeline: {
        windowDays: PIPELINE_WINDOW_DAYS,
        success: 0,
        skipped: 0,
        failed: 0,
        lastFailedAt: null,
        lastFailedStage: null,
        state: "down",
      },
      lastActivityAt: null,
    };
  }

  const db = getDb();
  const [runAgg, lastRun, lastValid, lastReal, dq, lastAudit, connectorSnapshot, pipelineAgg, pipelineFail] = await Promise.all([
    db.query<{
      total: number;
      valid: number;
      prompt_tokens: number | string | null;
      completion_tokens: number | string | null;
      reasoning_tokens: number | string | null;
      credits_charged: number | string | null;
    }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE output_valid)::int AS valid,
              sum(prompt_tokens) AS prompt_tokens, sum(completion_tokens) AS completion_tokens,
              sum(reasoning_tokens) AS reasoning_tokens, sum(credits_charged) AS credits_charged
         FROM model_runs WHERE org_id = $1 AND created_at > now() - ($2 || ' hours')::interval`,
      [orgId, String(MODEL_RUN_WINDOW_HOURS)]
    ),
    db.query<{
      provider: string;
      model: string | null;
      created_at: string | Date;
      credits_remaining: number | string | null;
      responded_model: string | null;
    }>(
      `SELECT provider, model, created_at, credits_remaining, responded_model FROM model_runs WHERE org_id = $1
        ORDER BY created_at DESC LIMIT 1`,
      [orgId]
    ),
    db.query<{ created_at: string | Date }>(
      `SELECT created_at FROM model_runs WHERE org_id = $1 AND output_valid
        ORDER BY created_at DESC LIMIT 1`,
      [orgId]
    ),
    db.query<{ created_at: string | Date }>(
      `SELECT created_at FROM model_runs WHERE org_id = $1 AND output_valid
          AND lower(provider) NOT LIKE '%deterministic%'
        ORDER BY created_at DESC LIMIT 1`,
      [orgId]
    ),
    db.query<{ status: string; n: number; oldest: string | Date | null }>(
      `SELECT status, count(*)::int AS n, min(created_at) AS oldest
         FROM data_quality_issues WHERE org_id = $1 GROUP BY status`,
      [orgId]
    ),
    db.query<{ created_at: string | Date }>(
      `SELECT created_at FROM audit_events WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [orgId]
    ),
    getConnectorHealthSnapshot(orgId),
    db.query<{ status: string; n: number }>(
      `SELECT intelligence_status AS status, count(*)::int AS n FROM connector_sync_runs
        WHERE org_id = $1 AND intelligence_status IS NOT NULL
          AND started_at > now() - ($2 || ' days')::interval
        GROUP BY intelligence_status`,
      [orgId, String(PIPELINE_WINDOW_DAYS)]
    ),
    db.query<{ finished: string | Date | null; stage: string | null }>(
      `SELECT intelligence_finished_at AS finished, intelligence_detail->>'stage' AS stage
         FROM connector_sync_runs WHERE org_id = $1 AND intelligence_status = 'failed'
        ORDER BY started_at DESC LIMIT 1`,
      [orgId]
    ),
  ]);
  const pipelineCounts: Record<string, number> = {};
  for (const row of pipelineAgg.rows) pipelineCounts[row.status] = Number(row.n);
  const pipelineBase = {
    success: pipelineCounts.success ?? 0,
    skipped: pipelineCounts.skipped ?? 0,
    failed: pipelineCounts.failed ?? 0,
  };
  const pipeline: OperationsStatus["pipeline"] = {
    windowDays: PIPELINE_WINDOW_DAYS,
    ...pipelineBase,
    lastFailedAt: iso(pipelineFail.rows[0]?.finished),
    lastFailedStage: pipelineFail.rows[0]?.stage ?? null,
    state: derivePipelineState(pipelineBase),
  };

  const total = Number(runAgg.rows[0]?.total ?? 0);
  const valid = Number(runAgg.rows[0]?.valid ?? 0);
  const runs: ModelRunSummary = {
    windowHours: MODEL_RUN_WINDOW_HOURS,
    total,
    valid,
    invalid: total - valid,
    lastRunAt: iso(lastRun.rows[0]?.created_at),
    lastValidRunAt: iso(lastValid.rows[0]?.created_at),
    lastProvider: lastRun.rows[0]?.provider ?? null,
    lastModel: lastRun.rows[0]?.model ?? null,
    lastValidRealProviderAt: iso(lastReal.rows[0]?.created_at),
    usage: {
      promptTokens: numOrNull(runAgg.rows[0]?.prompt_tokens),
      completionTokens: numOrNull(runAgg.rows[0]?.completion_tokens),
      reasoningTokens: numOrNull(runAgg.rows[0]?.reasoning_tokens),
      creditsCharged: numOrNull(runAgg.rows[0]?.credits_charged),
      lastCreditsRemaining: numOrNull(lastRun.rows[0]?.credits_remaining),
      lastRespondedModel: lastRun.rows[0]?.responded_model ?? null,
    },
  };

  const dqCounts: Record<string, { n: number; oldest: string | null }> = {};
  for (const row of dq.rows) dqCounts[row.status] = { n: Number(row.n), oldest: iso(row.oldest) };
  const pending = dqCounts.pending?.n ?? 0;
  const dataQuality: OperationsStatus["dataQuality"] = {
    pending,
    resolved: dqCounts.resolved?.n ?? 0,
    discarded: dqCounts.discarded?.n ?? 0,
    oldestPendingAt: dqCounts.pending?.oldest ?? null,
    state: pending > 0 ? "degraded" : "ok",
  };

  return {
    checkedAt,
    database,
    ai: { ...config, state: deriveAiState(config, runs), runs },
    connectors: {
      ...connectorSnapshot,
      state: deriveConnectorState(connectorSnapshot, schedulerMode()),
      scheduler: currentScheduler(),
    },
    dataQuality,
    pipeline,
    lastActivityAt: iso(lastAudit.rows[0]?.created_at),
  };
}
