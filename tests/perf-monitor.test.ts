import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { formatPerfLine, startPerfMonitor } from "../src/lib/perf-monitor";

describe("yerel performans günlüğü", () => {
  it("satır yalnızca sayısal ölçümler içerir", () => {
    expect(formatPerfLine({ rssMb: 166, heapUsedMb: 80, externalMb: 12, eventLoopP99Ms: 25, eventLoopMaxMs: 140, uptimeMin: 61 })).toBe(
      "[perf] rss=166MB heap=80MB external=12MB loop_p99=25ms loop_max=140ms uptime=61min"
    );
  });

  it("süreçte bir kez başlar ve aralıkla yazar", () => {
    vi.useFakeTimers();
    const lines: string[] = [];
    expect(startPerfMonitor(1000, (l) => lines.push(l))).toBe(true);
    expect(startPerfMonitor(1000, (l) => lines.push(l))).toBe(false);
    vi.advanceTimersByTime(2100);
    vi.useRealTimers();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\[perf\] rss=\d+MB heap=\d+MB/);
  });

  it("masaüstü hizmeti günlüğü açık başlatır; kullanıcı kapatabilir", () => {
    const cfg = createRequire(import.meta.url)("../desktop/desktop-config.cjs") as { buildServiceEnv: (o: Record<string, unknown>) => Record<string, string> };
    const base = { port: 1, dataDirectory: "/x", nodePath: "/n", config: {}, bootstrapToken: "t".repeat(40), aiEnv: null, migration18Approved: false, erpEnv: null, desktopToken: "d".repeat(40) };
    expect(cfg.buildServiceEnv({ ...base, baseEnv: {} }).ABYS_PERF_LOG).toBe("1");
    expect(cfg.buildServiceEnv({ ...base, baseEnv: { ABYS_PERF_LOG: "0" } }).ABYS_PERF_LOG).toBe("0");
  });
});
