"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

/**
 * Masaüstü veritabanı yedekleri (PGlite veri dizininin soğuk kopyası).
 *
 * - Kopya yalnızca yerel hizmet çalışmıyorken alınır (PGlite tek süreçlidir;
 *   çalışırken alınan dosya kopyası tutarsız olabilir).
 * - Kopya önce `.partial` adıyla yazılır, her dosyanın boyutu ve SHA-256 özeti kaynakla
 *   karşılaştırılır, diske işlenir (fsync), ardından atomik olarak yeniden adlandırılır.
 *   Yarım kalan kopya (elektrik kesintisi, kapatma) hiçbir zaman geçerli yedek sayılmaz.
 * - Her yedeğin yanında `<yedek>.manifest.json` durur (dosya başına boyut ve SHA-256).
 *   1.0.6 ve öncesinin özet içermeyen yedekleri boyutla denetlenir ve geri yüklenebilir.
 * - Sembolik bağlantı veya özel dosya içeren ağaç reddedilir.
 * - Geri yükleme mevcut veritabanını silmez; önce "geri-yukleme-oncesi" yedeği
 *   olarak kenara alır, kopya doğrulanamazsa eski hali geri koyar.
 */

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");

const MANIFEST_FORMAT = "abys-desktop-backup/1";
const DAILY_INTERVAL_MS = 20 * 60 * 60 * 1000;
// ERP12 kaynağı değiştirilmeden önceki yedekler ("source-change") hiçbir zaman kendiliğinden silinmez.
const KEEP = { auto: 7, manual: 5, "pre-restore": 3, "source-change": Infinity };
const NAME_PATTERN = /^abys-db-(auto|manual|pre-restore|source-change)-(\d{8}T\d{6}Z)$/;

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

const CHUNK = 1024 * 1024;

/** Dosyanın SHA-256 özeti; `flush` ise önce diske işlenir. Bellek kullanımı dosya boyutundan bağımsızdır. */
async function hashFile(file, buffer, flush) {
  const handle = await fsp.open(file, flush ? "r+" : "r");
  try {
    if (flush) await handle.sync();
    const hash = createHash("sha256");
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) return hash.digest("hex");
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    await handle.close();
  }
}

/** scanTree + dosya başına içerik özeti. */
async function hashTree(root, { flush = false } = {}) {
  const tree = await scanTree(root);
  const buffer = Buffer.allocUnsafe(CHUNK);
  for (const entry of tree.entries) entry.sha256 = await hashFile(path.join(root, entry.path), buffer, flush);
  return tree;
}

const hasHashes = (tree) => tree.entries.length > 0 && tree.entries.every((e) => typeof e.sha256 === "string");

/** Yollar ve boyutlar aynı mı; iki tarafta da özet varsa içerik de aynı mı? */
function sameTree(a, b) {
  if (a.files !== b.files || a.bytes !== b.bytes || a.entries.length !== b.entries.length) return false;
  const known = new Map(a.entries.map((e) => [e.path, e]));
  return b.entries.every((e) => {
    const other = known.get(e.path);
    return other !== undefined && other.size === e.size && (!other.sha256 || !e.sha256 || other.sha256 === e.sha256);
  });
}

async function readManifest(dir) {
  const manifest = JSON.parse(await fsp.readFile(manifestPath(dir), "utf8"));
  if (manifest.format !== MANIFEST_FORMAT || !Array.isArray(manifest.entries)) throw new Error("Bu klasör bir ABYS yedeği değil.");
  return manifest;
}

/**
 * Yedeği içeriğiyle denetler: "ok" | "size-only" (özet içermeyen eski yedek, boyutlar tutuyor) | "damaged".
 */
async function verifyBackup(dir) {
  try {
    const manifest = await readManifest(dir);
    const hashed = hasHashes(manifest);
    return sameTree(manifest, hashed ? await hashTree(dir) : await scanTree(dir)) ? (hashed ? "ok" : "size-only") : "damaged";
  } catch {
    return "damaged";
  }
}

function manifestPath(dir) {
  return `${dir}.manifest.json`;
}

async function writeManifest(dir, kind, createdAt, tree) {
  const manifest = { format: MANIFEST_FORMAT, kind, createdAt: new Date(createdAt).toISOString(), files: tree.files, bytes: tree.bytes, entries: tree.entries };
  await fsp.writeFile(manifestPath(dir), JSON.stringify(manifest), { mode: 0o600 });
  return manifest;
}

/** Yedek klasöründeki geçerli (klasörü ve manifesti olan) yedekleri yeniden eskiye listeler. */
function listBackups(root) {
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const name of fs.readdirSync(root)) {
    const m = NAME_PATTERN.exec(name);
    if (!m) continue;
    const dir = path.join(root, name);
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath(dir), "utf8"));
      if (manifest.format !== MANIFEST_FORMAT || !fs.statSync(dir).isDirectory()) continue;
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

/**
 * Her türden yalnızca son N yedeği tutar; yarım kalmış `.partial` klasörlerini, klasörsüz
 * manifestleri ve (daha yeni sağlam yedek varsa) manifesti hiç yazılamamış kopyaları temizler.
 * "Geri yükleme öncesi" klasörü manifestsiz de olsa kullanıcının verisidir; silinmez.
 */
async function pruneBackups(root, keep = KEEP) {
  if (!fs.existsSync(root)) return [];
  for (const name of fs.readdirSync(root)) {
    if (name.startsWith("abys-db-") && name.endsWith(".partial")) await fsp.rm(path.join(root, name), { recursive: true, force: true });
  }
  const removed = [];
  const byKind = new Map();
  const listed = listBackups(root);
  const newest = listed[0]?.createdAt ?? -Infinity;
  for (const name of fs.readdirSync(root)) {
    const m = NAME_PATTERN.exec(name.replace(/\.manifest\.json$/, ""));
    if (!m) continue;
    const dir = path.join(root, m[0]);
    if (name !== m[0]) {
      if (!fs.existsSync(dir)) await fsp.rm(manifestPath(dir), { force: true });
    } else if (m[1] !== "pre-restore" && !fs.existsSync(manifestPath(dir)) && parseStamp(m[2]) < newest) {
      await removeBackup(dir);
      removed.push(name);
    }
  }
  for (const b of listed) {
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
    const copy = await hashTree(partial, { flush: true });
    if (!sameTree(await hashTree(dataDir), copy)) throw new Error("Kopya kaynakla uyuşmuyor.");
    if (fs.existsSync(final)) await removeBackup(final);
    // Manifest önce: araya kesinti girerse manifestsiz tam kopya kalıp yer kaplamaz.
    await writeManifest(final, kind, now, copy);
    await fsp.rename(partial, final);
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

/** İkinci konuma kopyalanacak yedek: en yeni otomatik/elle/kaynak değişikliği yedeği. */
function newestForExternal(list) {
  return list.find((b) => b.kind !== "pre-restore") ?? null;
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
  const manifest = await readManifest(backup.dir);
  const source = await hashTree(backup.dir);
  if (!sameTree(manifest, source)) throw new Error("Yerel yedek eksik veya bozuk; ikinci konuma kopyalanmadı.");
  await fsp.mkdir(root, { recursive: true });
  if ((await freeBytes(root)) < source.bytes * 1.1 + 20 * 1024 * 1024) return { status: "skipped", reason: "disk-full", bytes: source.bytes };
  const final = path.join(root, backup.name);
  const partial = `${final}.partial`;
  await fsp.rm(partial, { recursive: true, force: true });
  try {
    await fsp.cp(backup.dir, partial, { recursive: true, errorOnExist: true, force: false });
    if (!sameTree(source, await hashTree(partial, { flush: true }))) throw new Error("İkinci konumdaki kopya kaynakla uyuşmuyor.");
    await fsp.rm(final, { recursive: true, force: true });
    await writeManifest(final, backup.kind, backup.createdAt, source);
    await fsp.rename(partial, final);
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
  const manifest = await readManifest(backupDir);
  const backup = await hashTree(backupDir);
  if (!sameTree(manifest, backup)) {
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
    if (!sameTree(backup, await hashTree(partial, { flush: true }))) throw new Error("Geri yüklenen kopya doğrulanamadı.");
    if (fs.existsSync(dataDir)) {
      const current = await hashTree(dataDir);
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

/** Onay öncesi yedek: alınır ve içeriği SHA-256 ile yeniden okunup doğrulanır; doğrulanamazsa onay ilerlemez. */
async function createVerifiedBackup(dataDir, root, { kind = "source-change", now = Date.now() } = {}) {
  const saved = await createBackup(dataDir, root, { kind, now });
  if (saved.status !== "created") throw new Error(saved.reason === "disk-full" ? "Yedek için diskte yeterli boş alan yok; kaynak değiştirilmedi." : "Yedek alınamadı; kaynak değiştirilmedi.");
  if ((await verifyBackup(saved.dir)) !== "ok") throw new Error("Alınan yedek doğrulanamadı; kaynak değiştirilmedi.");
  return saved;
}

/**
 * Başka işletmeye geçiş: önceki işletmenin veritabanı silinmez, tek adımda (atomik) yanına
 * taşınır; hizmet yeniden başlayınca boş veritabanı oluşturur. Hizmet durdurulmuş olmalıdır.
 */
async function setAsideDatabase(dataDir, now = Date.now()) {
  const target = `${dataDir}-onceki-isletme-${stamp(now)}`;
  if (fs.existsSync(target)) throw new Error("Önceki işletmenin klasörü zaten var.");
  for (let attempt = 1; ; attempt++) {
    try {
      await fsp.rename(dataDir, target);
      return target;
    } catch (error) {
      // Windows'ta kapanan hizmetin veya virüs tarayıcının tuttuğu dosya kısa süre sonra bırakılır.
      if (attempt >= 6 || !["EPERM", "EBUSY", "EACCES"].includes(error?.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

/**
 * Yarıda kesilen geri yükleme (elektrik kesintisi): veri klasörü yok ama
 * `.restoring` duruyorsa kenara alınan son veritabanı yerine konur. Yapılmazsa
 * açılış "yeni kurulum" sanılıp boş veritabanı oluşturulurdu.
 */
async function recoverInterruptedRestore(dataDir, root) {
  const partial = `${dataDir}.restoring`;
  if (fs.existsSync(dataDir)) {
    // Kopya hazırlanırken kesilmiş: veri yerinde, yarım kopya yalnızca yer kaplar.
    await fsp.rm(partial, { recursive: true, force: true });
    return null;
  }
  if (!fs.existsSync(partial) || !fs.existsSync(root)) return null;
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
  createVerifiedBackup,
  externalBackupStale,
  externalRoot,
  listBackups,
  needsDailyBackup,
  newestForExternal,
  pruneBackups,
  recoverInterruptedRestore,
  restoreBackup,
  scanTree,
  setAsideDatabase,
  verifyBackup,
};
