"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

/**
 * Masaüstü veritabanı yedekleri (PGlite veri dizininin soğuk kopyası).
 *
 * - Kopya yalnızca yerel hizmet çalışmıyorken alınır (PGlite tek süreçlidir;
 *   çalışırken alınan dosya kopyası tutarsız olabilir).
 * - Kopya önce `.partial` adıyla yazılır, dosya sayısı ve bayt toplamı kaynakla
 *   karşılaştırılır, ardından atomik olarak yeniden adlandırılır. Yarım kalan
 *   kopya (elektrik kesintisi, kapatma) hiçbir zaman geçerli yedek sayılmaz.
 * - Her yedeğin yanında `<yedek>.manifest.json` durur (dosya başına boyut).
 * - Sembolik bağlantı veya özel dosya içeren ağaç reddedilir.
 * - Geri yükleme mevcut veritabanını silmez; önce "geri-yukleme-oncesi" yedeği
 *   olarak kenara alır, kopya doğrulanamazsa eski hali geri koyar.
 */

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

const MANIFEST_FORMAT = "abys-desktop-backup/1";
const DAILY_INTERVAL_MS = 20 * 60 * 60 * 1000;
const KEEP = { auto: 7, manual: 5, "pre-restore": 3 };
const NAME_PATTERN = /^abys-db-(auto|manual|pre-restore)-(\d{8}T\d{6}Z)$/;

function stamp(now) {
  return new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function parseStamp(text) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(text);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

/** Ağacı lstat ile dolaşır; bağlantı/özel dosya görürse durur. */
async function scanTree(root) {
  const st = await fsp.lstat(root);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error("Veritabanı yolu gerçek bir klasör değil.");
  const entries = [];
  async function walk(rel) {
    const names = (await fsp.readdir(path.join(root, rel))).sort();
    for (const name of names) {
      const r = rel ? `${rel}/${name}` : name;
      const s = await fsp.lstat(path.join(root, r));
      if (s.isSymbolicLink()) throw new Error(`Desteklenmeyen bağlantı: ${r}`);
      if (s.isDirectory()) await walk(r);
      else if (s.isFile()) entries.push({ path: r, size: s.size });
      else throw new Error(`Desteklenmeyen dosya türü: ${r}`);
    }
  }
  await walk("");
  return { files: entries.length, bytes: entries.reduce((n, e) => n + e.size, 0), entries };
}

function sameTree(a, b) {
  if (a.files !== b.files || a.bytes !== b.bytes) return false;
  const sizes = new Map(a.entries.map((e) => [e.path, e.size]));
  return b.entries.every((e) => sizes.get(e.path) === e.size);
}

function manifestPath(dir) {
  return `${dir}.manifest.json`;
}

async function writeManifest(dir, kind, createdAt, tree) {
  const manifest = { format: MANIFEST_FORMAT, kind, createdAt: new Date(createdAt).toISOString(), files: tree.files, bytes: tree.bytes, entries: tree.entries };
  await fsp.writeFile(manifestPath(dir), JSON.stringify(manifest), { mode: 0o600 });
  return manifest;
}

/** Yedek klasöründeki geçerli (manifesti olan) yedekleri yeniden eskiye listeler. */
function listBackups(root) {
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const name of fs.readdirSync(root)) {
    const m = NAME_PATTERN.exec(name);
    if (!m) continue;
    const dir = path.join(root, name);
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath(dir), "utf8"));
      if (manifest.format !== MANIFEST_FORMAT) continue;
      out.push({ name, dir, kind: m[1], createdAt: parseStamp(m[2]), files: manifest.files, bytes: manifest.bytes });
    } catch {
      // Manifesti olmayan (yarım kalmış) kopya listelenmez.
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

function needsDailyBackup(backups, now) {
  const last = backups.find((b) => b.kind === "auto");
  return !last || now - last.createdAt >= DAILY_INTERVAL_MS;
}

async function freeBytes(dir) {
  try {
    const s = await fsp.statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return Infinity;
  }
}

async function removeBackup(dir) {
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.rm(manifestPath(dir), { force: true });
}

/** Her türden yalnızca son N yedeği tutar; yarım kalmış `.partial` klasörlerini temizler. */
async function pruneBackups(root, keep = KEEP) {
  if (!fs.existsSync(root)) return [];
  for (const name of fs.readdirSync(root)) {
    if (name.startsWith("abys-db-") && name.endsWith(".partial")) await fsp.rm(path.join(root, name), { recursive: true, force: true });
  }
  const removed = [];
  const byKind = new Map();
  for (const b of listBackups(root)) {
    const list = byKind.get(b.kind) ?? [];
    list.push(b);
    byKind.set(b.kind, list);
  }
  for (const [kind, list] of byKind) {
    for (const b of list.slice(keep[kind] ?? 5)) {
      await removeBackup(b.dir);
      removed.push(b.name);
    }
  }
  return removed;
}

/**
 * Veri klasörünün doğrulanmış kopyasını alır. Hizmet durdurulmuş olmalıdır.
 * Yer yetmezse ya da kopya kaynakla uyuşmazsa yedek oluşturulmaz.
 */
async function createBackup(dataDir, root, { kind = "auto", now = Date.now() } = {}) {
  const source = await scanTree(dataDir);
  if (source.files === 0) return { status: "skipped", reason: "empty" };
  await fsp.mkdir(root, { recursive: true, mode: 0o700 });
  const needed = source.bytes * 1.1 + 200 * 1024 * 1024;
  if ((await freeBytes(root)) < needed) return { status: "skipped", reason: "disk-full", bytes: source.bytes };
  const name = `abys-db-${kind}-${stamp(now)}`;
  const final = path.join(root, name);
  const partial = `${final}.partial`;
  await fsp.rm(partial, { recursive: true, force: true });
  try {
    await fsp.cp(dataDir, partial, { recursive: true, errorOnExist: true, force: false });
    const copy = await scanTree(partial);
    if (!sameTree(source, copy)) throw new Error("Kopya kaynakla uyuşmuyor.");
    if (fs.existsSync(final)) await removeBackup(final);
    await fsp.rename(partial, final);
    await writeManifest(final, kind, now, copy);
  } catch (error) {
    await fsp.rm(partial, { recursive: true, force: true });
    throw error;
  }
  return { status: "created", name, dir: final, files: source.files, bytes: source.bytes };
}

/**
 * Kullanıcının seçtiği ikinci konum (USB/ağ klasörü) altındaki yedek kökü.
 * Aynı ağ klasörünü birden çok bilgisayar kullanabilsin diye bilgisayar adı eklenir.
 */
function externalRoot(chosenDir, hostname) {
  const host = String(hostname || "").replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 60) || "bilgisayar";
  return path.join(chosenDir, "ABYS-Yedekler", host);
}

/** İkinci konuma kopyalanacak yedek: en yeni otomatik/elle alınmış yedek. */
function newestForExternal(list) {
  return list.find((b) => b.kind === "auto" || b.kind === "manual") ?? null;
}

/**
 * Tamamlanmış yerel yedeği ikinci konuma kopyalar. Kaynak canlı veritabanı değil,
 * değişmeyen yedektir; bu yüzden hizmet çalışırken de güvenlidir. Seçilen klasör
 * yoksa (USB takılı değil) oluşturulmaz, "unavailable" döner.
 */
async function copyToExternal(backup, chosenDir, hostname) {
  try {
    if (!(await fsp.stat(chosenDir)).isDirectory()) return { status: "skipped", reason: "unavailable" };
  } catch {
    return { status: "skipped", reason: "unavailable" };
  }
  const root = externalRoot(chosenDir, hostname);
  if (listBackups(root).some((b) => b.name === backup.name)) return { status: "exists", name: backup.name };
  const manifest = JSON.parse(await fsp.readFile(manifestPath(backup.dir), "utf8"));
  const source = await scanTree(backup.dir);
  if (!sameTree(manifest, source)) throw new Error("Yerel yedek eksik veya bozuk; ikinci konuma kopyalanmadı.");
  await fsp.mkdir(root, { recursive: true });
  if ((await freeBytes(root)) < source.bytes * 1.1 + 20 * 1024 * 1024) return { status: "skipped", reason: "disk-full", bytes: source.bytes };
  const final = path.join(root, backup.name);
  const partial = `${final}.partial`;
  await fsp.rm(partial, { recursive: true, force: true });
  try {
    await fsp.cp(backup.dir, partial, { recursive: true, errorOnExist: true, force: false });
    if (!sameTree(source, await scanTree(partial))) throw new Error("İkinci konumdaki kopya kaynakla uyuşmuyor.");
    await fsp.rm(final, { recursive: true, force: true });
    await fsp.rename(partial, final);
    await writeManifest(final, backup.kind, backup.createdAt, source);
  } catch (error) {
    await fsp.rm(partial, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  await pruneBackups(root);
  return { status: "created", name: backup.name, dir: final, bytes: source.bytes };
}

/** İkinci konuma `days` gündür kopya alınamadıysa uyarılır; günde en fazla bir kez. */
function externalBackupStale(state, now, days = 3) {
  if (!state?.externalBackupDir) return false;
  const since = Math.max(Date.parse(state.lastExternalBackupAt ?? "") || 0, Date.parse(state.externalBackupSetAt ?? "") || 0);
  const warned = Date.parse(state.externalBackupWarnedAt ?? "") || 0;
  return now - since >= days * 86_400_000 && now - warned >= DAILY_INTERVAL_MS;
}

/**
 * Seçilen yedeği veri klasörüne geri yükler. Hizmet durdurulmuş olmalıdır.
 * Mevcut veri önce "pre-restore" yedeği olarak kenara alınır (silinmez).
 */
async function restoreBackup(backupDir, dataDir, root, { now = Date.now() } = {}) {
  const manifest = JSON.parse(await fsp.readFile(manifestPath(backupDir), "utf8"));
  if (manifest.format !== MANIFEST_FORMAT) throw new Error("Bu klasör bir ABYS yedeği değil.");
  const backup = await scanTree(backupDir);
  if (!sameTree({ files: manifest.files, bytes: manifest.bytes, entries: manifest.entries }, backup)) {
    throw new Error("Yedek eksik veya bozuk; geri yükleme yapılmadı.");
  }
  await fsp.mkdir(root, { recursive: true, mode: 0o700 });
  // Önce kopya hazırlanıp doğrulanır; mevcut veri ancak ondan sonra kenara alınır.
  // Böylece uzun süren kopya sırasında elektrik kesilirse veritabanı yerinde durur.
  const partial = `${dataDir}.restoring`;
  let aside = null;
  try {
    await fsp.rm(partial, { recursive: true, force: true });
    await fsp.cp(backupDir, partial, { recursive: true, errorOnExist: true, force: false });
    if (!sameTree(backup, await scanTree(partial))) throw new Error("Geri yüklenen kopya doğrulanamadı.");
    if (fs.existsSync(dataDir)) {
      const current = await scanTree(dataDir);
      const target = path.join(root, `abys-db-pre-restore-${stamp(now)}`);
      await fsp.rename(dataDir, target);
      aside = target;
      await writeManifest(aside, "pre-restore", now, current);
    }
    await fsp.rename(partial, dataDir);
  } catch (error) {
    if (aside) {
      await fsp.rm(manifestPath(aside), { force: true });
      await fsp.rename(aside, dataDir);
    }
    await fsp.rm(partial, { recursive: true, force: true });
    throw error;
  }
  return { restored: path.basename(backupDir), previous: aside ? path.basename(aside) : null };
}

/**
 * Yarıda kesilen geri yükleme (elektrik kesintisi): veri klasörü yok ama
 * `.restoring` duruyorsa kenara alınan son veritabanı yerine konur. Yapılmazsa
 * açılış "yeni kurulum" sanılıp boş veritabanı oluşturulurdu.
 */
async function recoverInterruptedRestore(dataDir, root) {
  const partial = `${dataDir}.restoring`;
  if (fs.existsSync(dataDir) || !fs.existsSync(partial) || !fs.existsSync(root)) return null;
  const aside = fs.readdirSync(root).filter((n) => NAME_PATTERN.exec(n)?.[1] === "pre-restore").sort().pop();
  if (!aside) return null;
  await fsp.rename(path.join(root, aside), dataDir);
  await fsp.rm(manifestPath(path.join(root, aside)), { force: true });
  await fsp.rm(partial, { recursive: true, force: true });
  return aside;
}

module.exports = {
  DAILY_INTERVAL_MS,
  KEEP,
  copyToExternal,
  createBackup,
  externalBackupStale,
  externalRoot,
  listBackups,
  needsDailyBackup,
  newestForExternal,
  pruneBackups,
  recoverInterruptedRestore,
  restoreBackup,
  scanTree,
};
