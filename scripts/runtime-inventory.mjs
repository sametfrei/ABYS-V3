#!/usr/bin/env node
/**
 * Salt okunur çalışma ortamı envanteri (macOS/Linux).
 *
 * Çalışan Next sunucularını (PID, port, çalışma dizini), diskteki `.next`
 * derleme kimliğini ve git HEAD'i yan yana gösterir; ana PGlite dizinini hangi
 * süreçlerin açık tuttuğunu raporlar. Hiçbir sürece sinyal göndermez, HTTP isteği
 * atmaz (sağlık ucu bile çağrılmaz), veritabanını açmaz, ortam değişkeni değeri
 * yazdırmaz.
 *
 *   node scripts/runtime-inventory.mjs [--json]
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
// lsof bazı dosyalara erişemediğinde sıfırdan farklı çıkar ama stdout geçerlidir.
const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).stdout ?? "";

const head = run("git", ["rev-parse", "HEAD"]).trim() || null;
let diskBuild = null;
const rsf = path.join(root, ".next", "required-server-files.json");
if (existsSync(rsf)) {
  try {
    const env = JSON.parse(readFileSync(rsf, "utf8"))?.config?.env ?? {};
    diskBuild = { commit: env.BUILD_SHA ?? null, builtAt: env.BUILD_TIME ?? null };
  } catch {
    diskBuild = { commit: null, builtAt: null };
  }
}

const servers = [];
for (const line of run("ps", ["-axo", "pid=,command="]).split("\n")) {
  const m = /^\s*(\d+)\s+(.*)$/.exec(line);
  if (!m || !/next-server|next (start|dev)/.test(m[2])) continue;
  const pid = Number(m[1]);
  const ports = [...run("lsof", ["-nP", "-a", "-p", String(pid), "-iTCP", "-sTCP:LISTEN"]).matchAll(/:(\d+) \(LISTEN\)/g)].map((x) => Number(x[1]));
  const cwd = (run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]).split("\n").find((l) => l.startsWith("n")) ?? "").slice(1) || null;
  if (!ports.length) continue;
  servers.push({ pid, ports, cwd, inThisRepo: cwd ? path.resolve(cwd) === root : false });
}

const primaryDb = path.join(root, ".data", "abys-db");
const holders = [...new Set(
  run("lsof", ["+D", primaryDb]).split("\n").slice(1).map((l) => l.trim().split(/\s+/)[1]).filter(Boolean)
)].map(Number);

const report = {
  head,
  diskBuild,
  diskBuildMatchesHead: Boolean(head && diskBuild?.commit && head.startsWith(diskBuild.commit.slice(0, 7))),
  servers,
  primaryDbHolders: holders,
  warnings: [
    ...(holders.length > 1 ? ["Ana PGlite dizini birden fazla süreç tarafından açık: veri bozulması riski."] : []),
    ...(servers.length > 1 ? [`${servers.length} Next sunucusu dinliyor; hangisinin hangi DB'yi kullandığı doğrulanmalı.`] : []),
    ...(diskBuild && head && !head.startsWith(String(diskBuild.commit).slice(0, 7)) ? ["Diskteki .next derlemesi HEAD ile aynı değil."] : []),
    "Çalışan sürecin derlemesi /api/health build.commit ile ayrıca doğrulanmalıdır (bu araç istek atmaz).",
  ],
};

if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`HEAD: ${head ?? "?"}`);
  console.log(`disk .next: ${diskBuild?.commit ?? "yok"} (${diskBuild?.builtAt ?? "?"})`);
  for (const s of servers) console.log(`server pid=${s.pid} ports=${s.ports.join(",")} cwd=${s.cwd}${s.inThisRepo ? " [bu repo]" : ""}`);
  console.log(`ana DB'yi açık tutan PID'ler: ${holders.join(", ") || "yok"}`);
  for (const w of report.warnings) console.log(`! ${w}`);
}
