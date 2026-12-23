/**
 * "Başka işletme" kararından sonra (yalnızca CI, ABYS kapalıyken): önceki işletmenin veritabanı
 * eksiksiz duruyor mu, yeni veritabanı boş mu, onay öncesi yedek SHA-256 ile sağlam ve geri yüklenebilir mi?
 * Kullanım: node scripts/qa/desktop-source-switch-check.mjs <userData>
 */
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const backups = createRequire(import.meta.url)("../../desktop/backup.cjs");
const userData = process.argv[2];
if (!userData) throw new Error("Kullanım: <userData>");
const data = path.join(userData, "data");
const root = path.join(userData, "backups");

async function read(dir) {
  const db = new PGlite(dir);
  try {
    const n = async (sql) => Number((await db.query(sql)).rows[0].n);
    return {
      records: await n("SELECT count(*)::int n FROM connector_records"),
      orgs: await n("SELECT count(*)::int n FROM organizations"),
      separated: await n("SELECT count(*)::int n FROM audit_events WHERE type = 'erp12_source_separated'"),
      total: await n("SELECT coalesce(sum((data->'fields'->>'line_amount')::numeric), 0)::float8 n FROM connector_records WHERE entity = 'order_line'"),
    };
  } finally {
    await db.close();
  }
}

const kept = readdirSync(data).filter((n) => n.startsWith("abys-db-onceki-isletme-"));
if (kept.length !== 1) throw new Error(`Önceki işletmenin klasörü: ${kept.join(", ") || "yok"}`);
const old = await read(path.join(data, kept[0]));
if (old.records === 0 || old.orgs !== 1 || old.separated !== 1) throw new Error(`Önceki veritabanı eksik: ${JSON.stringify(old)}`);
const fresh = await read(path.join(data, "abys-db"));
if (fresh.records !== 0 || fresh.orgs !== 0) throw new Error(`Yeni veritabanı boş değil: ${JSON.stringify(fresh)}`);

const saved = backups.listBackups(root).filter((b) => b.kind === "source-change");
if (saved.length !== 1 || (await backups.verifyBackup(saved[0].dir)) !== "ok") throw new Error("Onay öncesi yedek yok veya sağlam değil.");
const work = mkdtempSync(path.join(os.tmpdir(), "abys-restore-"));
try {
  const target = path.join(work, "abys-db");
  await backups.restoreBackup(saved[0].dir, target, path.join(work, "backups"));
  const restored = await read(target);
  if (restored.records !== old.records || restored.total !== old.total) throw new Error(`Geri yüklenen veri farklı: ${JSON.stringify({ old, restored })}`);
  console.log(`onceki isletme korundu (${old.records} kayit), yeni veritabani bos, onay oncesi yedek saglam ve geri yuklendi`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
