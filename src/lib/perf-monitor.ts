import { monitorEventLoopDelay } from "node:perf_hooks";

/**
 * Yerel performans günlüğü (yalnızca ABYS_PERF_LOG=1, masaüstü). Hiçbir veri
 * dışarı gönderilmez: satır standart çıktıya yazılır, masaüstü uygulaması onu
 * kendi günlük dosyasına ekler. Eski dükkân bilgisayarında bellek baskısını ve
 * takılmaları (olay döngüsü gecikmesi) sonradan görebilmek içindir.
 */
export interface PerfSample {
  rssMb: number;
  heapUsedMb: number;
  externalMb: number;
  eventLoopP99Ms: number;
  eventLoopMaxMs: number;
  uptimeMin: number;
}

export function formatPerfLine(s: PerfSample): string {
  return `[perf] rss=${s.rssMb}MB heap=${s.heapUsedMb}MB external=${s.externalMb}MB loop_p99=${s.eventLoopP99Ms}ms loop_max=${s.eventLoopMaxMs}ms uptime=${s.uptimeMin}min`;
}

const MB = 1024 * 1024;
const STARTED = Symbol.for("abys.perfMonitorStarted");

export function startPerfMonitor(intervalMs = 10 * 60_000, write: (line: string) => void = (l) => console.info(l)): boolean {
  const g = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (g[STARTED]) return false;
  g[STARTED] = true;
  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  const timer = setInterval(() => {
    const m = process.memoryUsage();
    write(
      formatPerfLine({
        rssMb: Math.round(m.rss / MB),
        heapUsedMb: Math.round(m.heapUsed / MB),
        externalMb: Math.round(m.external / MB),
        eventLoopP99Ms: Math.round(histogram.percentile(99) / 1e6),
        eventLoopMaxMs: Math.round(histogram.max / 1e6),
        uptimeMin: Math.round(process.uptime() / 60),
      })
    );
    histogram.reset();
  }, intervalMs);
  timer.unref();
  return true;
}
