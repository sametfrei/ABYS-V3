/**
 * AI maliyet ve kapasite kapısı (P0.5).
 *
 * Tüm oturumlu AI çağrıları `getLoggedProvider` üzerinden geçer; kapı orada
 * uygulanır, böylece hiçbir rota (Ask dahil) kapıyı atlayamaz:
 *
 * - Ücretli çağrı anahtarı: `ABYS_AI_PAID_CALLS=disabled` → bulut/EVREN çağrıları
 *   hiç gönderilmez (deterministik ve yerel sağlayıcı etkilenmez).
 * - Eşzamanlılık: süreç genelinde en fazla `ABYS_AI_MAX_CONCURRENCY` (varsayılan 2,
 *   EVREN için kanıtlanmış gerçek sınır) eşzamanlı çağrı; kuyrukta en fazla
 *   `ABYS_AI_QUEUE_TIMEOUT_MS` (varsayılan 20 sn) beklenir.
 * - Kurum bütçesi: son 24 saatte `ABYS_AI_DAILY_CALL_BUDGET` (varsayılan 300) model
 *   çağrısı ve, ayarlıysa, `ABYS_AI_DAILY_CREDIT_BUDGET` kredi. Sayaç kalıcı
 *   `model_runs` kaydından okunur (yeniden başlatmada sıfırlanmaz, migration gerekmez).
 * - Geri çekilme: sağlayıcı 429/503 döndürürse o sağlayıcıya 30 sn'den başlayıp
 *   iki katına çıkan (en fazla 10 dk) süre boyunca yeni çağrı gönderilmez.
 *
 * - Kurulum tavanı: tüm kurumların toplamı için `ABYS_AI_GLOBAL_DAILY_CALL_BUDGET`
 *   (varsayılan 1500) — N kurum × kurum bütçesi kadar sınırsız harcamayı önler.
 * - Uçuştaki çağrılar bütçeye sayılır; kuyrukta bekleyen çağrı slot alınca bütçe
 *   yeniden denetlenir (eşzamanlı aşım önlenir).
 * - Ret sayaçları `aiGateSnapshot().rejections` ile Operasyon ekranına açılır.
 *
 * Kapı reddi `AiGateError` olarak atılır; rotalar bunu deterministik/kayıt tabanlı
 * cevaba düşmek için kullanır. Hata metinleri sır veya prompt içermez.
 */

export type AiGateReason =
  | "paid_disabled"
  | "budget_calls"
  | "budget_credits"
  | "budget_global"
  | "concurrency"
  | "provider_backoff";

export class AiGateError extends Error {
  constructor(public readonly reason: AiGateReason, message: string) {
    super(message);
    this.name = "AiGateError";
  }
}

/** Sağlayıcının geçici kapasite/kota sınırı (HTTP 429/503). */
export class ProviderCapacityError extends Error {
  constructor(public readonly providerId: string, public readonly status: number, message: string) {
    super(message);
    this.name = "ProviderCapacityError";
  }
}

type EnvLike = Record<string, string | undefined>;

/** Ağ/ücret doğurmayan sağlayıcılar. */
const FREE_PROVIDERS = new Set(["deterministic", "ollama"]);

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= min ? Math.min(n, max) : fallback;
}

export function aiGateConfig(env: EnvLike = process.env) {
  const credit = Number(env.ABYS_AI_DAILY_CREDIT_BUDGET);
  return {
    paidCallsEnabled: env.ABYS_AI_PAID_CALLS?.trim().toLowerCase() !== "disabled",
    maxConcurrency: boundedInt(env.ABYS_AI_MAX_CONCURRENCY, 2, 1, 8),
    queueTimeoutMs: boundedInt(env.ABYS_AI_QUEUE_TIMEOUT_MS, 20_000, 0, 120_000),
    dailyCallBudget: boundedInt(env.ABYS_AI_DAILY_CALL_BUDGET, 300, 1, 1_000_000),
    dailyCreditBudget: Number.isFinite(credit) && credit > 0 ? credit : null,
    globalDailyCallBudget: boundedInt(env.ABYS_AI_GLOBAL_DAILY_CALL_BUDGET, 1500, 1, 10_000_000),
    /** M5: oturumsuz demo çağrıları kurumlardan ayrı, küçük bir havuz kullanır. */
    publicMaxConcurrency: boundedInt(env.ABYS_AI_PUBLIC_MAX_CONCURRENCY, 1, 1, 4),
    publicQueueTimeoutMs: boundedInt(env.ABYS_AI_PUBLIC_QUEUE_TIMEOUT_MS, 2_000, 0, 20_000),
  };
}

export function isPaidProvider(providerId: string): boolean {
  return !FREE_PROVIDERS.has(providerId);
}

// --- Eşzamanlılık semaforu (süreç geneli; Next dev HMR için global'de) ---
/** Oturumsuz (herkese açık demo) çağrıların kapı bağlamındaki kurum kimliği. */
export const PUBLIC_DEMO_ORG_ID = "public-demo";

interface Pool {
  active: number;
  waiters: Array<() => void>;
}

interface GateState {
  active: number;
  waiters: Array<() => void>;
  /** Oturumsuz demo havuzu: kurum çağrılarının slotlarını tüketemez. */
  publicPool: Pool;
  backoff: Map<string, { until: number; delayMs: number }>;
  /** Kurum başına uçuştaki (henüz model_runs'a yazılmamış) çağrı sayısı. */
  inflight: Map<string, number>;
  rejections: Partial<Record<AiGateReason, number>>;
}
declare global {
  var __abysAiGate: GateState | undefined;
}
function state(): GateState {
  const s = (globalThis.__abysAiGate ??= {
    active: 0,
    waiters: [],
    publicPool: { active: 0, waiters: [] },
    backoff: new Map(),
    inflight: new Map(),
    rejections: {},
  });
  // HMR ile eski biçimde kalmış global durum için alanları tamamla.
  s.inflight ??= new Map();
  s.rejections ??= {};
  s.publicPool ??= { active: 0, waiters: [] };
  return s;
}

export function resetAiGateForTests() {
  globalThis.__abysAiGate = undefined;
  globalThis.__abysAiPublicCalls = undefined;
}

export function aiGateSnapshot() {
  const s = state();
  return {
    active: s.active,
    queued: s.waiters.length,
    publicActive: s.publicPool.active,
    publicQueued: s.publicPool.waiters.length,
    backoff: [...s.backoff.entries()].map(([id, b]) => ({ id, until: b.until })),
    rejections: { ...s.rejections },
  };
}

/** Kurum havuzu geriye uyumluluk için GateState'in kök alanlarıdır. */
function poolFor(isPublic: boolean): Pool {
  const s = state();
  return isPublic ? s.publicPool : s;
}

async function acquire(isPublic: boolean, max: number, timeoutMs: number): Promise<() => void> {
  const pool = poolFor(isPublic);
  const release = () => {
    pool.active = Math.max(0, pool.active - 1);
    const next = pool.waiters.shift();
    if (next) next();
  };
  if (pool.active < max) {
    pool.active += 1;
    return release;
  }
  return new Promise((resolve, reject) => {
    const waiter = () => {
      clearTimeout(timer);
      pool.active += 1;
      resolve(release);
    };
    const timer = setTimeout(() => {
      const index = pool.waiters.indexOf(waiter);
      if (index >= 0) pool.waiters.splice(index, 1);
      reject(new AiGateError("concurrency", `AI kapasitesi dolu (eşzamanlı en fazla ${max}). Lütfen birazdan tekrar deneyin.`));
    }, timeoutMs);
    pool.waiters.push(waiter);
  });
}

const BACKOFF_START_MS = 30_000;
const BACKOFF_MAX_MS = 10 * 60_000;

export function noteProviderCapacity(providerId: string, now: number = Date.now()) {
  const s = state();
  const previous = s.backoff.get(providerId);
  const delayMs = previous && previous.until > now - BACKOFF_MAX_MS ? Math.min(previous.delayMs * 2, BACKOFF_MAX_MS) : BACKOFF_START_MS;
  s.backoff.set(providerId, { until: now + delayMs, delayMs });
}

function noteProviderSuccess(providerId: string) {
  state().backoff.delete(providerId);
}

export interface UsageWindow {
  calls: number;
  credits: number;
}

export interface AiGateDeps {
  /**
   * Kurumun son 24 saatteki çağrı ve kredi kullanımı. `recheck: true`, aynı çağrının
   * kuyruk sonrası yeniden denetimidir: sayaç tutan uygulamalar bunu yeni deneme saymaz.
   */
  usageLast24h: (orgId: string, opts?: { recheck?: boolean }) => Promise<UsageWindow>;
  /** Kurulumun (tüm kurumlar) son 24 saatteki ücretli çağrı sayısı; verilmezse tavan uygulanmaz. */
  globalUsageLast24h?: () => Promise<number>;
  now?: () => number;
  env?: EnvLike;
}

function reject(reason: AiGateReason, message: string): never {
  const s = state();
  s.rejections[reason] = (s.rejections[reason] ?? 0) + 1;
  console.warn(`[ai-gate] reddedildi: ${reason}`);
  throw new AiGateError(reason, message);
}

async function checkBudgets(
  context: { orgId: string },
  deps: AiGateDeps,
  config: ReturnType<typeof aiGateConfig>,
  recheck = false
): Promise<void> {
  const inflight = state().inflight.get(context.orgId) ?? 0;
  const usage = await deps.usageLast24h(context.orgId, { recheck });
  if (usage.calls + inflight >= config.dailyCallBudget) {
    reject("budget_calls", `Kurumun 24 saatlik AI çağrı bütçesi doldu (${config.dailyCallBudget}).`);
  }
  if (config.dailyCreditBudget !== null && usage.credits >= config.dailyCreditBudget) {
    reject("budget_credits", `Kurumun 24 saatlik AI kredi bütçesi doldu (${config.dailyCreditBudget}).`);
  }
  if (deps.globalUsageLast24h) {
    let totalInflight = 0;
    for (const n of state().inflight.values()) totalInflight += n;
    // Oturumsuz demo çağrıları model_runs'a yazılmaz; süreç içi sayaçtan eklenir.
    const total = (await deps.globalUsageLast24h()) + publicCallsLast24h();
    if (total + totalInflight >= config.globalDailyCallBudget) {
      reject("budget_global", `Kurulumun 24 saatlik toplam AI çağrı tavanı doldu (${config.globalDailyCallBudget}).`);
    }
  }
}

/** Bir AI çağrısını kapıdan geçirir. */
export async function runThroughAiGate<T>(
  context: { orgId: string; providerId: string },
  deps: AiGateDeps,
  call: () => Promise<T>
): Promise<T> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  if (!isPaidProvider(context.providerId)) return call();

  const config = aiGateConfig(env);
  if (!config.paidCallsEnabled) {
    reject("paid_disabled", "Ücretli AI çağrıları bu kurulumda kapalı (ABYS_AI_PAID_CALLS=disabled).");
  }
  const backoff = state().backoff.get(context.providerId);
  if (backoff && backoff.until > now()) {
    const seconds = Math.ceil((backoff.until - now()) / 1000);
    reject("provider_backoff", `AI sağlayıcısı kota/kapasite sınırında; ${seconds} sn sonra tekrar denenecek.`);
  }
  await checkBudgets(context, deps, config);

  const queuedAt = now();
  let releaseSlot: () => void;
  try {
    const isPublic = context.orgId === PUBLIC_DEMO_ORG_ID;
    releaseSlot = isPublic
      ? await acquire(true, config.publicMaxConcurrency, config.publicQueueTimeoutMs)
      : await acquire(false, config.maxConcurrency, config.queueTimeoutMs);
  } catch (err) {
    if (err instanceof AiGateError) state().rejections.concurrency = (state().rejections.concurrency ?? 0) + 1;
    throw err;
  }
  const s = state();
  try {
    // Kuyrukta beklediyse bütçe, bekleme sırasında dolmuş olabilir: yeniden denetle.
    if (now() > queuedAt) await checkBudgets(context, deps, config, true);
    s.inflight.set(context.orgId, (s.inflight.get(context.orgId) ?? 0) + 1);
    try {
      const result = await call();
      noteProviderSuccess(context.providerId);
      return result;
    } catch (err) {
      if (err instanceof ProviderCapacityError || /HTTP (429|503)/.test(err instanceof Error ? err.message : "")) {
        noteProviderCapacity(context.providerId, now());
      }
      throw err;
    } finally {
      const left = (s.inflight.get(context.orgId) ?? 1) - 1;
      if (left > 0) s.inflight.set(context.orgId, left);
      else s.inflight.delete(context.orgId);
    }
  } finally {
    releaseSlot();
  }
}

/**
 * Oturumsuz (herkese açık demo) çağrılar için süreç içi 24 saatlik sayaç. Kurum
 * kaydı olmadığından model_runs'a yazılmazlar; bu sayaç `ABYS_AI_PUBLIC_DAILY_CALL_BUDGET`
 * (varsayılan 50) ile sınırlanır. Her kapı geçişi denemesi muhafazakâr biçimde sayılır.
 */
declare global {
  var __abysAiPublicCalls: number[] | undefined;
}
function publicCallsLast24h(now: number = Date.now()): number {
  const cutoff = now - 24 * 60 * 60 * 1000;
  return (globalThis.__abysAiPublicCalls ?? []).filter((t) => t > cutoff).length;
}
export function publicUsageLast24h(env: EnvLike = process.env, now: () => number = Date.now) {
  return async (_orgId?: string, opts?: { recheck?: boolean }): Promise<UsageWindow> => {
    const cutoff = now() - 24 * 60 * 60 * 1000;
    const calls = (globalThis.__abysAiPublicCalls ?? []).filter((t) => t > cutoff);
    const budget = boundedInt(env.ABYS_AI_PUBLIC_DAILY_CALL_BUDGET, 50, 1, 100_000);
    const dailyCallBudget = aiGateConfig(env).dailyCallBudget;
    // Kuyruk sonrası yeniden denetim aynı denemedir: yalnız okunur, sayaç büyümez.
    // (Aksi hâlde yük altında tek çağrı bütçeden iki birim düşüyordu.)
    // İlk denetim bu denemeye bütçeden yer ayırdı; yeniden denetim onu reddetmez.
    if (opts?.recheck) return { calls: 0, credits: 0 };
    // Sayaç bütçe tavanını "çağrı" olarak raporlar; kapı aynı tavanı uygular.
    const used = calls.length;
    // Yalnızca bütçe içindeki denemeler sayılır; bütçe doluyken gelen istekler
    // pencereyi uzatmaz (anonim demo kalıcı kilitlenmez).
    if (used < budget) calls.push(now());
    globalThis.__abysAiPublicCalls = calls;
    return { calls: used >= budget ? dailyCallBudget : used, credits: 0 };
  };
}
