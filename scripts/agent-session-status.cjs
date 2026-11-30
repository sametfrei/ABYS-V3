"use strict";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- This helper is loaded by the existing CommonJS command center.
const { spawnSync } = require("node:child_process");

/** Take one read-only process snapshot. Never invoke a shell. */
function readProcessList() {
  const result = spawnSync("ps", ["-axo", "pid=,command="], {
    encoding: "utf8",
    timeout: 2_000,
  });
  if (result.error || result.status !== 0 || typeof result.stdout !== "string") return "";
  return result.stdout;
}

function parseProcessList(output) {
  if (typeof output !== "string") return [];
  return output.split(/\r?\n/).flatMap((line) => {
    const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
    if (!match) return [];
    const pid = Number(match[1]);
    if (!Number.isSafeInteger(pid) || pid <= 0) return [];
    return [{ pid, command: match[2] }];
  });
}

function isPositivePid(pid) {
  return Number.isSafeInteger(pid) && pid > 0;
}

function executableFamily(command) {
  const executable = command.trimStart().split(/\s+/, 1)[0].split("/").pop().toLowerCase();
  if (["claude", "claude.exe"].includes(executable)) return "claude";
  if (["codex", "codex.exe"].includes(executable)) return "codex";
  return null;
}

function hasExactArgument(command, identity) {
  // IDs are accepted only as a complete argument, optionally as the value of
  // an explicit session/thread option. Never match a substring or arbitrary text.
  if (typeof identity !== "string" || identity.length === 0) return false;
  return command.split(/\s+/).some((arg) =>
    arg === identity ||
    ["--session-id=", "--thread-id=", "--resume="].some((prefix) => arg === `${prefix}${identity}`)
  );
}

function isProcessAlive({ processList, pid, family, identity }) {
  if (typeof processList !== "string" || !["claude", "codex"].includes(family)) return false;
  if (pid !== undefined && !isPositivePid(pid)) return false;
  return parseProcessList(processList).some((proc) =>
    (pid === undefined || proc.pid === pid) &&
    executableFamily(proc.command) === family &&
    (identity ? hasExactArgument(proc.command, identity) : family === "claude" && isPositivePid(pid))
  );
}

function classifySessionStatus({
  terminalStatus = "unknown",
  lastActivity,
  now = Date.now(),
  activeWindowMs = 90_000,
  processAlive = false,
} = {}) {
  if (terminalStatus === "completed" || terminalStatus === "stopped") return terminalStatus;
  if (!Number.isFinite(lastActivity)) return "unknown";

  const age = now - lastActivity;
  if (age < 0) return "unknown";
  if (age <= activeWindowMs && processAlive === true) return "working";
  return terminalStatus === "working" ? "stale" : "unknown";
}

module.exports = { classifySessionStatus, isPositivePid, isProcessAlive, parseProcessList, readProcessList };
