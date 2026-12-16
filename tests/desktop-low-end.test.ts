import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pgliteSharedBuffers } from "../src/lib/db/client";

const require = createRequire(import.meta.url);
const cfg = require("../desktop/desktop-config.cjs") as {
  SERVICE_START_TIMEOUT_MS: number;
  initialWindowBounds: (a: { width: number; height: number } | undefined) => {
    width: number; height: number; minWidth: number; minHeight: number; maximize: boolean;
  };
  gpuCrashStatePatch: (d: { type: string; reason: string } | null, now?: Date) => Record<string, unknown> | null;
  shouldDisableHardwareAcceleration: (s: unknown, lowMemory?: boolean) => boolean;
  isLowMemoryMachine: (total: number, env?: Record<string, string>) => boolean;
  SERVICE_NODE_FLAGS: string[];
  buildServiceEnv: (input: Record<string, unknown>) => Record<string, string | undefined>;
};
const main = readFileSync(path.resolve(import.meta.dirname, "../desktop/main.cjs"), "utf8");

describe("eski/düşük donanımlı bilgisayar uyumu", () => {
  it("pencere 1366×768 ekrana sığar ve büyütülür", () => {
    const b = cfg.initialWindowBounds({ width: 1366, height: 728 });
    expect(b.width).toBeLessThanOrEqual(1366);
    expect(b.height).toBeLessThanOrEqual(728);
    expect(b.minHeight).toBeLessThanOrEqual(728);
    expect(b.maximize).toBe(true);
  });

  it("büyük ekranda varsayılan boyut korunur", () => {
    expect(cfg.initialWindowBounds({ width: 1920, height: 1040 })).toMatchObject({ width: 1440, height: 960, maximize: false });
    expect(cfg.initialWindowBounds(undefined).width).toBe(1440);
  });

  it("GPU çökmesi bir sonraki açılış için donanım hızlandırmasını kapatır", () => {
    const patch = cfg.gpuCrashStatePatch({ type: "GPU", reason: "crashed" }, new Date("2026-12-16T00:00:00Z"));
    expect(patch).toMatchObject({ disableHardwareAcceleration: true, gpuCrashReason: "crashed" });
    expect(cfg.shouldDisableHardwareAcceleration(patch)).toBe(true);
    expect(cfg.gpuCrashStatePatch({ type: "GPU", reason: "clean-exit" })).toBeNull();
    expect(cfg.gpuCrashStatePatch({ type: "Utility", reason: "crashed" })).toBeNull();
    expect(cfg.shouldDisableHardwareAcceleration({})).toBe(false);
  });

  it("hizmet açılışı için yeterli süre beklenir ve öncelik düşürülür", () => {
    expect(cfg.SERVICE_START_TIMEOUT_MS).toBeGreaterThanOrEqual(120_000);
    expect(main).toContain("PRIORITY_BELOW_NORMAL");
    expect(main).toMatch(/spellcheck:\s*false/);
  });

  it("4 GB'lık makine düşük bellek modunda açılır: GPU kapalı, küçük veritabanı önbelleği", () => {
    const GB = 1024 ** 3;
    expect(cfg.isLowMemoryMachine(4 * GB)).toBe(true);
    expect(cfg.isLowMemoryMachine(16 * GB)).toBe(false);
    expect(cfg.isLowMemoryMachine(16 * GB, { ABYS_DESKTOP_FORCE_LOW_MEMORY: "1" })).toBe(true);
    expect(cfg.shouldDisableHardwareAcceleration({}, true)).toBe(true);
    const env = cfg.buildServiceEnv({
      baseEnv: {}, port: 1, dataDirectory: "/d", nodePath: "/n", config: {}, bootstrapToken: "t",
    });
    expect(env.ABYS_DB_SHARED_BUFFERS).toBe("32MB");
    expect(cfg.SERVICE_NODE_FLAGS).toContain("--max-semi-space-size=1");
    expect(main).toMatch(/spawn\(paths\.nodeExecutable, \[\.\.\.SERVICE_NODE_FLAGS/);
  });

  it("veritabanı önbellek ayarı yalnızca geçerli değerleri kabul eder", () => {
    expect(pgliteSharedBuffers({ ABYS_DB_SHARED_BUFFERS: "32MB" })).toBe("32MB");
    for (const bad of ["", "32", "4MB", "99999MB", "32MB; DROP", "1GB"]) {
      expect(pgliteSharedBuffers({ ABYS_DB_SHARED_BUFFERS: bad }), bad).toBeNull();
    }
    expect(pgliteSharedBuffers({})).toBeNull();
  });
});
