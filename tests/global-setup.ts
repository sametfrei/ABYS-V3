import { readdirSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Test çalıştırması sonunda geçici PGlite veritabanlarını temizler.
 *
 * Testler `os.tmpdir()/abys-<ad>-<pid>-<uuid>` dizinleri açar. Temizlenmezse
 * birikir (2026-11-30'da ~15.000 dizin / ~130 GB, disk doldu). Yalnızca adı
 * `abys-…-<pid>-<uuid>` desenine uyan VE sahibi süreç artık yaşamayan VE
 *  - bu çalıştırma başladıktan sonra oluşturulmuş, ya da
 *  - 6 saatten eski (önceki çalıştırmalardan kalmış)
 * dizinler silinir; eşzamanlı başka bir test çalıştırmasının veya önizleme
 * veritabanının (ör. abys-evren-preview) dizinine dokunulmaz.
 */
const TEST_DB_DIR = /^abys-[a-z0-9-]+-(\d+)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export function removeStaleTestDatabases(
  tmpDir: string,
  startedAtMs: number,
  nowMs: number = Date.now()
): number {
  let removed = 0;
  for (const name of readdirSync(tmpDir)) {
    const match = TEST_DB_DIR.exec(name);
    if (!match) continue;
    const pid = Number(match[1]);
    if (pid === process.pid || isAlive(pid)) continue;
    const full = path.join(tmpDir, name);
    try {
      const born = statSync(full).birthtimeMs;
      const fromThisRun = born >= startedAtMs;
      const stale = nowMs - born > STALE_AFTER_MS;
      if (!fromThisRun && !stale) continue;
      rmSync(full, { recursive: true, force: true });
      removed += 1;
    } catch {
      // Eşzamanlı silinmiş veya erişilemeyen dizin: yoksay.
    }
  }
  return removed;
}

export default function setup() {
  const startedAt = Date.now() - 1_000;
  return () => {
    removeStaleTestDatabases(os.tmpdir(), startedAt);
  };
}
