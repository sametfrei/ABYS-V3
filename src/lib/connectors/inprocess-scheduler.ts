/**
 * Zamanlanmış konnektör senkronu için tetikleyici modu ve uygulama içi
 * zamanlayıcı.
 *
 * Zamanlanmış senkron kendi kendine çalışmaz: ya dış bir cron
 * `POST /api/connectors/scheduler/run` ucunu `ABYS_SCHEDULER_TOKEN` ile çağırır
 * ya da `ABYS_INPROCESS_SCHEDULER=1` ile sunucu süreci içinde periyodik
 * çalıştırılır. İkisi de yoksa zamanlanmış konnektörler hiç çalışmaz; Operasyon
 * ekranı bunu açıkça gösterir.
 *
 * Birden çok sunucu örneği aynı anda çalıştırsa bile güvenlidir:
 * `runDueConnectorSyncs` her konnektörü veritabanında atomik olarak talep eder
 * (due claim), aynı iş iki kez yürütülmez.
 */
import { logSafeServerError } from "@/lib/server-diagnostics";

export type SchedulerMode = "in_process" | "external_token" | "none";

type Env = Record<string, string | undefined>;

export const DEFAULT_SCHEDULER_INTERVAL_SECONDS = 60;
const MIN_INTERVAL_SECONDS = 15;
const MAX_INTERVAL_SECONDS = 3600;

export function schedulerIntervalSeconds(env: Env = process.env): number {
  const raw = Number(env.ABYS_SCHEDULER_INTERVAL_SECONDS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_SCHEDULER_INTERVAL_SECONDS;
  return Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, Math.round(raw)));
}

export function schedulerMode(env: Env = process.env): SchedulerMode {
  if (env.ABYS_INPROCESS_SCHEDULER === "1") return "in_process";
  if (typeof env.ABYS_SCHEDULER_TOKEN === "string" && env.ABYS_SCHEDULER_TOKEN.trim().length > 0) {
    return "external_token";
  }
  return "none";
}

export interface SchedulerHandle {
  stop: () => void;
  /** Test ve teşhis için: bir tik'i hemen çalıştırır (çakışma korumalı). */
  tick: () => Promise<void>;
}

interface StartOptions {
  intervalMs: number;
  run: () => Promise<unknown>;
  onError?: (error: unknown) => void;
  setIntervalImpl?: (fn: () => void, ms: number) => { unref?: () => void } | number;
  clearIntervalImpl?: (handle: unknown) => void;
}

/**
 * Periyodik çalıştırıcı. Bir önceki tik bitmeden yenisi başlamaz (uzun süren
 * senkronlar üst üste binmez). Hata süreci düşürmez; `onError`'a iletilir.
 */
export function startPeriodicRunner(options: StartOptions): SchedulerHandle {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await options.run();
    } catch (error) {
      options.onError?.(error);
    } finally {
      running = false;
    }
  };
  const setIntervalImpl = options.setIntervalImpl ?? ((fn, ms) => setInterval(fn, ms));
  const clearIntervalImpl =
    options.clearIntervalImpl ?? ((handle) => clearInterval(handle as ReturnType<typeof setInterval>));
  const handle = setIntervalImpl(() => {
    void tick();
  }, options.intervalMs);
  // Zamanlayıcı süreç kapanışını engellemez.
  if (typeof handle === "object" && handle && typeof handle.unref === "function") handle.unref();
  return { stop: () => clearIntervalImpl(handle), tick };
}

const GLOBAL_KEY = Symbol.for("abys.inprocessScheduler");

/**
 * Sunucu açılışında (instrumentation `register`) bir kez çağrılır. Aynı süreçte
 * ikinci çağrı yeni zamanlayıcı başlatmaz.
 */
export function startInProcessSchedulerFromEnv(env: Env = process.env): SchedulerHandle | null {
  if (schedulerMode(env) !== "in_process") return null;
  const registry = globalThis as unknown as Record<symbol, SchedulerHandle | undefined>;
  const existing = registry[GLOBAL_KEY];
  if (existing) return existing;
  const intervalSeconds = schedulerIntervalSeconds(env);
  let templatesChecked = false;
  const handle = startPeriodicRunner({
    intervalMs: intervalSeconds * 1000,
    run: async () => {
      // Masaüstü: uygulama güncellendiyse ERP12 bağlantıları da güncel sorgulara geçer (açılışta bir kez).
      if (!templatesChecked && env.ABYS_DESKTOP_TOKEN) {
        const { upgradeErp12Connectors } = await import("./erp12-install");
        await upgradeErp12Connectors();
        templatesChecked = true;
      }
      const { runDueConnectorSyncs } = await import("./scheduler");
      await runDueConnectorSyncs({ limit: 5, actor: "system:scheduler" });
      const { runDueSignalSlaReminders } = await import("@/lib/db/repos/data");
      await runDueSignalSlaReminders({ limit: 100 }).catch(() => undefined);
      // Dış veri (hava/haber/makro): kendi aralığı ve küresel hız sınırıyla; hata konnektör tikini bozmaz.
      const { runDueExternalSyncs } = await import("@/lib/external/sync");
      await runDueExternalSyncs({ limit: 3, actor: "system:scheduler" }).catch(() => undefined);
    },
    onError: (error) => {
      // Sır içermeyen kısa hata; ayrıntı senkron çalıştırma kaydındadır.
      logSafeServerError("inprocess-scheduler", error);
    },
  });
  registry[GLOBAL_KEY] = handle;
  console.info(`[abys] uygulama içi konnektör zamanlayıcısı etkin (${intervalSeconds} sn).`);
  return handle;
}
