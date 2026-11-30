/**
 * Next.js sunucu örneği başlarken bir kez çağrılır.
 *
 * Yalnızca Node.js çalışma zamanında ve `ABYS_INPROCESS_SCHEDULER=1` ise
 * zamanlanmış konnektör senkronunu süreç içinde başlatır. `next build`
 * sırasında hiçbir şey başlatılmaz.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.ABYS_INPROCESS_SCHEDULER !== "1") return;
  const { startInProcessSchedulerFromEnv } = await import("./lib/connectors/inprocess-scheduler");
  startInProcessSchedulerFromEnv();
}
