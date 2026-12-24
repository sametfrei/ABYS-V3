/**
 * "Başka işletme" kararından sonra (yalnızca CI, ABYS kapalıyken): önceki işletmenin veritabanı
 * eksiksiz duruyor mu, yeni veritabanı boş mu, onay öncesi yedek SHA-256 ile sağlam ve geri yüklenebilir mi?
 * `approved` ile: "Aynı işletme" onayından sonra yeni satış geldi mi, onay kayıtlı mı, yedek onaydan ÖNCEKİ veri mi?
 * Kullanım: node scripts/qa/desktop-source-switch-check.mjs <userData> [approved]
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
      approved: await n("SELECT count(*)::int n FROM audit_events WHERE type = 'erp12_source_approved' AND detail LIKE '%abys-db-source-change-%'"),
      newSale: await n("SELECT count(*)::int n FROM connector_records WHERE entity = 'order_line' AND (data->'fields'->>'line_amount')::numeric = 777"),
      total: await n("SELECT coalesce(sum((data->'fields'->>'line_amount')::numeric), 0)::float8 n FROM connector_records WHERE entity = 'order_line'"),
    };
  } finally {
    await db.close();
  }
}

const saved = backups.listBackups(root).filter((b) => b.kind === "source-change");
if (saved.length === 0 || (await backups.verifyBackup(saved[0].dir)) !== "ok") throw new Error("Onay öncesi yedek yok veya sağlam değil.");
async function restored(check) {
  const work = mkdtempSync(path.join(os.tmpdir(), "abys-restore-"));
  try {
    await backups.restoreBackup(saved[0].dir, path.join(work, "abys-db"), path.join(work, "backups"));
    check(await read(path.join(work, "abys-db")));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[3] === "approved") {
  const now = await read(path.join(data, "abys-db"));
  if (now.approved !== 1 || now.newSale !== 1 || now.orgs !== 1) throw new Error(`Onay sonrası veri: ${JSON.stringify(now)}`);
  await restored((before) => {
    if (before.newSale !== 0 || before.approved !== 0 || Math.abs(now.total - before.total - 777) > 0.01) throw new Error(`Yedek onaydan önceki veri değil: ${JSON.stringify({ before, now })}`);
  });
  console.log("ayni isletme onaylandi: yeni satis geldi, gecmis korundu, yedek onaydan onceki veriyi tasiyor");
  process.exit(0);
}

const kept = readdirSync(data).filter((n) => n.startsWith("abys-db-onceki-isletme-"));
if (kept.length !== 1) throw new Error(`Önceki işletmenin klasörü: ${kept.join(", ") || "yok"}`);
const old = await read(path.join(data, kept[0]));
if (old.records === 0 || old.orgs !== 1 || old.separated !== 1) throw new Error(`Önceki veritabanı eksik: ${JSON.stringify(old)}`);
const fresh = await read(path.join(data, "abys-db"));
if (fresh.records !== 0 || fresh.orgs !== 0) throw new Error(`Yeni veritabanı boş değil: ${JSON.stringify(fresh)}`);

await restored((back) => {
  if (back.records !== old.records || back.total !== old.total) throw new Error(`Geri yüklenen veri farklı: ${JSON.stringify({ old, back })}`);
});
console.log(`onceki isletme korundu (${old.records} kayit), yeni veritabani bos, onay oncesi yedek saglam ve geri yuklendi`);
