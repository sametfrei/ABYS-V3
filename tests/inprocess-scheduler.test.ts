import { afterEach, describe, expect, it, vi } from "vitest";

const runDue = vi.fn(async () => ({ claimed: 0 }));
const runSignalSla = vi.fn(async () => ({ scanned: 0, sent: 0 }));
vi.mock("../src/lib/connectors/scheduler", () => ({ runDueConnectorSyncs: runDue }));
vi.mock("../src/lib/db/repos/data", () => ({ runDueSignalSlaReminders: runSignalSla }));

const {
  schedulerMode,
  schedulerIntervalSeconds,
  startPeriodicRunner,
  startInProcessSchedulerFromEnv,
} = await import("../src/lib/connectors/inprocess-scheduler");

describe("zamanlanmış senkron tetikleyici modu", () => {
  it("modu ortamdan dürüstçe türetir", () => {
    expect(schedulerMode({})).toBe("none");
    expect(schedulerMode({ ABYS_SCHEDULER_TOKEN: "  " })).toBe("none");
    expect(schedulerMode({ ABYS_SCHEDULER_TOKEN: "t" })).toBe("external_token");
    expect(schedulerMode({ ABYS_INPROCESS_SCHEDULER: "1", ABYS_SCHEDULER_TOKEN: "t" })).toBe("in_process");
    expect(schedulerMode({ ABYS_INPROCESS_SCHEDULER: "true" })).toBe("none");
  });

  it("aralık 15 sn – 1 saat arasına sıkıştırılır", () => {
    expect(schedulerIntervalSeconds({})).toBe(60);
    expect(schedulerIntervalSeconds({ ABYS_SCHEDULER_INTERVAL_SECONDS: "5" })).toBe(15);
    expect(schedulerIntervalSeconds({ ABYS_SCHEDULER_INTERVAL_SECONDS: "999999" })).toBe(3600);
    expect(schedulerIntervalSeconds({ ABYS_SCHEDULER_INTERVAL_SECONDS: "abc" })).toBe(60);
  });
});

describe("periyodik çalıştırıcı", () => {
  it("önceki tik bitmeden yenisini başlatmaz; hata süreci düşürmez", async () => {
    let release!: () => void;
    let calls = 0;
    const errors: unknown[] = [];
    let fire: () => void = () => {};
    const handle = startPeriodicRunner({
      intervalMs: 1000,
      run: async () => {
        calls += 1;
        if (calls === 1) await new Promise<void>((resolve) => (release = resolve));
        if (calls === 2) throw new Error("uzak sistem kapalı");
      },
      onError: (error) => errors.push(error),
      setIntervalImpl: (fn) => {
        fire = fn;
        return 1;
      },
      clearIntervalImpl: () => {},
    });

    fire();
    fire(); // ilk tik sürerken ikinci başlamaz
    expect(calls).toBe(1);
    release();
    await new Promise((resolve) => setTimeout(resolve, 0)); // ilk tik tamamlansın
    await handle.tick(); // ikinci tik hata fırlatır
    expect(calls).toBe(2);
    expect(errors).toHaveLength(1);
    await handle.tick(); // çalıştırıcı hatadan sonra devam eder
    expect(calls).toBe(3);
    handle.stop();
  });
});

describe("uygulama içi zamanlayıcı", () => {
  afterEach(() => {
    const registry = globalThis as unknown as Record<symbol, { stop: () => void } | undefined>;
    registry[Symbol.for("abys.inprocessScheduler")]?.stop();
    delete registry[Symbol.for("abys.inprocessScheduler")];
  });

  it("yalnızca açıkça etkinleştirilirse başlar ve süreç başına bir kez başlar", async () => {
    expect(startInProcessSchedulerFromEnv({})).toBeNull();
    expect(startInProcessSchedulerFromEnv({ ABYS_SCHEDULER_TOKEN: "t" })).toBeNull();

    const first = startInProcessSchedulerFromEnv({ ABYS_INPROCESS_SCHEDULER: "1" });
    const second = startInProcessSchedulerFromEnv({ ABYS_INPROCESS_SCHEDULER: "1" });
    expect(first).not.toBeNull();
    expect(second).toBe(first);

    await first!.tick();
    expect(runDue).toHaveBeenCalledWith({ limit: 5, actor: "system:scheduler" });
    expect(runSignalSla).toHaveBeenCalledWith({ limit: 100 });
  });
});
