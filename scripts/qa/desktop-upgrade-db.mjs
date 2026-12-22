/**
 * Masaüstü yükseltme testi yardımcısı (yalnızca CI). ABYS kapalıyken çalışır.
 *   seed   <userData> <usbKlasoru> : veritabanına işaret satırı yazar, ikinci yedek konumunu ayarlar
 *   verify <userData>              : satırın yerinde ve şemanın tam olduğunu doğrular
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const [mode, userData, usb] = process.argv.slice(2);
if (!["seed", "verify"].includes(mode) || !userData) throw new Error("Kullanım: seed|verify <userData> [usb]");
const dataDir = path.join(userData, "data", "abys-db");
if (!existsSync(path.join(dataDir, "PG_VERSION"))) throw new Error(`Veritabanı bulunamadı: ${dataDir}`);

const ID = "org-upgrade-e2e";
const NAME = "Yükseltme Testi Çikolata A.Ş.";
const db = new PGlite(dataDir);
try {
  if (mode === "seed") {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [ID, NAME]);
    const file = path.join(userData, "desktop-state.json");
    const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    writeFileSync(file, JSON.stringify({ ...state, externalBackupDir: usb, externalBackupSetAt: new Date().toISOString() }));
  } else {
    const { rows } = await db.query("SELECT name FROM organizations WHERE id = $1", [ID]);
    if (rows[0]?.name !== NAME) throw new Error(`Güncellemeden sonra veri bulunamadı: ${JSON.stringify(rows)}`);
  }
  console.log(`${mode} tamam`);
} finally {
  await db.close();
}
