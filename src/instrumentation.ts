/**
 * Next.js sunucu örneği başlarken bir kez çağrılır.
 *
 * ABYS_MIGRATION_MODE=startup ise migration'ları açılışta bir kez uygular.
 * Yalnızca Node.js çalışma zamanında ve `ABYS_INPROCESS_SCHEDULER=1` ise
 * zamanlanmış konnektör senkronunu süreç içinde başlatır. `next build`
 * sırasında hiçbir şey başlatılmaz.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  if (process.env.NODE_ENV === "production") {
    const { assertStartupConfiguration } = await import("./lib/startup-preflight");
    assertStartupConfiguration();
  }

  const { migrationMode, applyMigrations } = await import("./lib/db/client");
  // ABYS_MIGRATION_MODE=startup: şema yalnızca açılışta, istek trafiği başlamadan
  // güncellenir; istek yolu (migrate()) bundan sonra salt okunur doğrular.
  if (migrationMode() === "startup") await applyMigrations();
  if (process.env.ABYS_PERF_LOG === "1") {
    const { startPerfMonitor } = await import("./lib/perf-monitor");
    startPerfMonitor();
  }
  if (process.env.ABYS_INPROCESS_SCHEDULER !== "1") return;
  const { startInProcessSchedulerFromEnv } = await import("./lib/connectors/inprocess-scheduler");
  startInProcessSchedulerFromEnv();
}
