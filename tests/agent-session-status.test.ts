import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { classifySessionStatus, isPositivePid, isProcessAlive } = require("../scripts/agent-session-status.cjs") as {
  classifySessionStatus: (input: {
    terminalStatus?: string;
    lastActivity?: number;
    now?: number;
    activeWindowMs?: number;
    processAlive?: boolean;
  }) => string;
  isPositivePid: (pid: number) => boolean;
  isProcessAlive: (input: { processList: string; pid?: number; family: string; identity?: string }) => boolean;
};

describe("agent session status classification", () => {
  const now = 1_000_000;

  it("marks recent activity working only when the matching process is alive", () => {
    expect(classifySessionStatus({ terminalStatus: "working", lastActivity: now - 10_000, now, processAlive: true }))
      .toBe("working");
    expect(classifySessionStatus({ terminalStatus: "working", lastActivity: now - 10_000, now }))
      .toBe("stale");
  });

  it("does not leave an old working event marked as working", () => {
    expect(classifySessionStatus({ terminalStatus: "working", lastActivity: now - 180_000, now }))
      .toBe("stale");
  });

  it("preserves explicit completed and aborted terminal states", () => {
    expect(classifySessionStatus({ terminalStatus: "completed", lastActivity: now - 500_000, now }))
      .toBe("completed");
    expect(classifySessionStatus({ terminalStatus: "stopped", lastActivity: now - 500_000, now }))
      .toBe("stopped");
  });

  it("does not infer a live process from an old session with unknown state", () => {
    expect(classifySessionStatus({ terminalStatus: "unknown", lastActivity: now - 500_000, now }))
      .toBe("unknown");
  });

  it("treats missing or future timestamps as unverified", () => {
    expect(classifySessionStatus({ terminalStatus: "working", now })).toBe("unknown");
    expect(classifySessionStatus({ terminalStatus: "working", lastActivity: now + 5_000, now }))
      .toBe("unknown");
  });

  it("validates positive integer PIDs and checks exact PID presence", () => {
    const processes = "101 /Applications/Claude.app/Contents/MacOS/claude --resume session-123\n202 /opt/codex --thread-id thread-abc";
    expect(isPositivePid(101)).toBe(true);
    expect(isPositivePid(0)).toBe(false);
    expect(isPositivePid(-1)).toBe(false);
    expect(isPositivePid(1.5)).toBe(false);
    expect(isProcessAlive({ processList: processes, pid: 101, family: "claude" })).toBe(true);
    expect(isProcessAlive({ processList: processes, pid: 999, family: "claude" })).toBe(false);
    expect(isProcessAlive({ processList: processes, pid: 0, family: "claude" })).toBe(false);
  });

  it("requires an exact Claude session identity on a Claude command", () => {
    const processes = "101 /Applications/Claude.app/Contents/MacOS/claude --resume session-123";
    expect(isProcessAlive({ processList: processes, family: "claude", identity: "session-123" })).toBe(true);
    expect(isProcessAlive({ processList: processes, family: "claude", identity: "session-12" })).toBe(false);
    expect(isProcessAlive({ processList: processes, family: "claude", identity: "other-session" })).toBe(false);
  });

  it("requires an exact Codex thread identity and rejects generic or unrelated processes", () => {
    const processes = [
      "201 /opt/homebrew/bin/codex --thread-id=thread-abc",
      "202 /usr/bin/claude --resume session-other",
      "203 /usr/bin/python3 worker.py --thread-id thread-abc",
      "204 /usr/bin/codex --thread-id thread-abcd",
      "205 /usr/bin/codex",
    ].join("\n");
    expect(isProcessAlive({ processList: processes, family: "codex", identity: "thread-abc" })).toBe(true);
    expect(isProcessAlive({ processList: processes, family: "codex", identity: "thread-ab" })).toBe(false);
    expect(isProcessAlive({ processList: processes, family: "codex", identity: "thread-missing" })).toBe(false);
    expect(isProcessAlive({ processList: processes, family: "claude", identity: "thread-abc" })).toBe(false);
  });

  it("keeps completed and stopped states ahead of process status", () => {
    expect(classifySessionStatus({ terminalStatus: "completed", lastActivity: now, now, processAlive: false })).toBe("completed");
    expect(classifySessionStatus({ terminalStatus: "stopped", lastActivity: now, now, processAlive: true })).toBe("stopped");
  });
});
