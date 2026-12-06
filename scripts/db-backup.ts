/**
 * PGlite soğuk yedek / doğrulama / geri yükleme aracı — operatör adımı.
 *
 *   npm run db:backup -- --backup  --server-stopped --out <yedek-dizini>
 *   npm run db:backup -- --verify  --from <yedek-dizini>
 *   npm run db:backup -- --restore --server-stopped --from <yedek-dizini>
 *
 * Kurallar:
 * - Hedef yalnız ABYS_DB_DIR (PGlite) ile açıkça verilir. ABYS_DATABASE_URL/DATABASE_URL
 *   tanımlıysa reddedilir: yönetilen PostgreSQL yedeği sağlayıcının anlık görüntüsü
 *   veya pg_dump ile alınır; bu araç onu taklit etmez.
 * - PGlite tek süreçlidir; sıcak kopya tutarsız olabilir. --backup ve --restore,
 *   dizini kullanan sunucu durdurulduktan sonra çalıştırılır (--server-stopped beyanı).
 * - Yedek, dosya başına sha256 + boyut içeren `<yedek>.manifest.json` ile doğrulanır
 *   (`du` ayrılmış blokları saydığı için boyut karşılaştırmasında kullanılmaz).
 * - Yedek kökü ve alt dizinleri 0700, dosyaları ve manifest 0600 olur (yalnız sahibi okur).
 * - Geri yükleme önce yedeği doğrular (DB'ye dokunmadan). Mevcut DB'yi silmez,
 *   `<db>.pre-restore-<zaman>` olarak kenara alır; kopya/doğrulama başarısız olursa yarım
 *   hedefi siler ve kenara alınanı atomik rename ile geri koyar (sonuç stderr'e yazılır).
 * - Çıktı yalnız dosya sayısı, bayt ve özet hash içerir; veri veya sır yazdırılmaz.
 *
 * Çıkış kodları: 0 başarılı, 1 doğrulama/işlem hatası, 2 kullanım hatası.
 */
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

type Entry = { path: string; size: number; sha256: string };
type Manifest = { format: "abys-pglite-backup/1"; createdAt: string; files: number; bytes: number; digest: string; entries: Entry[] };

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith("--") && !a.includes("=")));
function opt(name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : undefined;
}

function usage(message: string): never {
  console.error(`db:backup: ${message}`);
  process.exit(2);
}
function failed(message: string): never {
  console.error(`db:backup: ${message}`);
  process.exit(1);
}

/**
 * Ağaçta yalnız gerçek dizin ve normal dosya kabul edilir. Sembolik bağlantı veya
 * özel dosya (FIFO, soket, aygıt) ağacın dışına geçişe ya da dış dosyaların
 * değiştirilmesine yol açabileceği için işlem durdurulur. Bağlantılar izlenmez (lstat).
 */
class UnsafeTreeError extends Error {}

function assertRealDir(dir: string, what: string): void {
  const st = lstatSync(dir);
  if (st.isSymbolicLink()) throw new UnsafeTreeError(`${what} sembolik bağlantı olamaz.`);
  if (!st.isDirectory()) throw new UnsafeTreeError(`${what} bir dizin değil.`);
}

function walk(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, rel)).sort()) {
    const r = rel ? `${rel}/${name}` : name;
    const st = lstatSync(path.join(root, r));
    if (st.isSymbolicLink()) throw new UnsafeTreeError(`desteklenmeyen sembolik bağlantı: ${r}`);
    if (st.isDirectory()) out.push(...walk(root, r));
    else if (st.isFile()) out.push(r);
    else throw new UnsafeTreeError(`desteklenmeyen dosya sistemi nesnesi: ${r}`);
  }
  return out;
}

export function buildManifest(dir: string): Manifest {
  // Kökün kendisi de bağlantı olamaz: walk() readdir ile kökü izlerdi.
  assertRealDir(dir, "veritabanı/yedek dizini");
  const entries = walk(dir).map((p) => {
    const buf = readFileSync(path.join(dir, p));
    return { path: p, size: buf.length, sha256: createHash("sha256").update(buf).digest("hex") };
  });
  const digest = createHash("sha256")
    .update(entries.map((e) => `${e.sha256}  ${e.path}\n`).join(""))
    .digest("hex");
  return {
    format: "abys-pglite-backup/1",
    createdAt: new Date().toISOString(),
    files: entries.length,
    bytes: entries.reduce((s, e) => s + e.size, 0),
    digest,
    entries,
  };
}

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/** Dizinleri 0700, dosyaları 0600 yapar (kök dahil). Bağlantıları izlemez; görürse durur. */
function restrictTree(root: string): void {
  assertRealDir(root, "yedek dizini");
  chmodSync(root, DIR_MODE);
  for (const name of readdirSync(root)) {
    const full = path.join(root, name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) throw new UnsafeTreeError(`desteklenmeyen sembolik bağlantı: ${path.basename(full)}`);
    if (st.isDirectory()) restrictTree(full);
    else if (st.isFile()) chmodSync(full, FILE_MODE);
    else throw new UnsafeTreeError(`desteklenmeyen dosya sistemi nesnesi: ${path.basename(full)}`);
  }
}

/** Var olmayabilecek bir yolun gerçek yolu: en yakın var olan atanın realpath'i + kalan. */
function realTarget(p: string): string {
  const abs = path.resolve(p);
  let head = abs;
  const tail: string[] = [];
  while (!existsSync(head)) {
    tail.unshift(path.basename(head));
    const parent = path.dirname(head);
    if (parent === head) break;
    head = parent;
  }
  return path.join(realpathSync(head), ...tail);
}

const manifestPath = (backupDir: string) => `${backupDir.replace(/[\\/]+$/, "")}.manifest.json`;

function readManifest(backupDir: string): Manifest {
  const p = manifestPath(backupDir);
  if (!existsSync(p)) failed(`manifest bulunamadı: ${path.basename(p)}`);
  if (!lstatSync(p).isFile()) failed("manifest normal bir dosya değil (sembolik bağlantı kabul edilmez).");
  const m = JSON.parse(readFileSync(p, "utf8")) as Manifest;
  if (m.format !== "abys-pglite-backup/1" || !Array.isArray(m.entries)) failed("manifest biçimi tanınmadı");
  return m;
}

function verifyAgainst(dir: string, expected: Manifest): { ok: boolean; actual: Manifest } {
  const actual = buildManifest(dir);
  return { ok: actual.digest === expected.digest && actual.files === expected.files && actual.bytes === expected.bytes, actual };
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function report(action: string, m: Pick<Manifest, "files" | "bytes" | "digest">, extra: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ action, files: m.files, bytes: m.bytes, digest: m.digest, ...extra }));
}

function main() {
  const modes = ["--backup", "--verify", "--restore"].filter((m) => flags.has(m));
  if (modes.length !== 1) usage("tam olarak bir işlem seçin: --backup, --verify veya --restore.");
  const mode = modes[0];

  if (process.env.ABYS_DATABASE_URL || process.env.DATABASE_URL) {
    usage("yönetilen PostgreSQL hedefi tanımlı; bu araç yalnız PGlite içindir (sağlayıcı anlık görüntüsü veya pg_dump kullanın).");
  }

  if (mode === "--verify") {
    const from = opt("--from");
    if (!from) usage("--from <yedek-dizini> gerekli.");
    if (!existsSync(from)) failed("yedek dizini bulunamadı.");
    assertRealDir(from, "yedek dizini");
    const expected = readManifest(from);
    const { ok, actual } = verifyAgainst(from, expected);
    report("verify", actual, { ok, expectedDigest: expected.digest });
    if (!ok) failed("yedek manifestle eşleşmiyor.");
    return;
  }

  const dbDir = process.env.ABYS_DB_DIR ? path.resolve(process.env.ABYS_DB_DIR) : "";
  if (!dbDir) usage("ABYS_DB_DIR açıkça verilmeli (varsayılan yola düşülmez).");
  if (!flags.has("--server-stopped")) {
    usage("PGlite tek süreçlidir. Dizini kullanan sunucuyu durdurduğunuzu --server-stopped ile beyan edin.");
  }

  if (mode === "--backup") {
    const outArg = opt("--out");
    if (!outArg) usage("--out <yedek-dizini> gerekli.");
    const out = path.resolve(outArg);
    if (!lstatExists(dbDir)) failed("ABYS_DB_DIR bir dizin değil.");
    assertRealDir(dbDir, "ABYS_DB_DIR");
    if (existsSync(out) || lstatExists(out) || existsSync(manifestPath(out)) || lstatExists(manifestPath(out))) {
      usage("hedef yedek dizini veya manifesti zaten var; üzerine yazılmaz.");
    }
    // Kapsama denetimi gerçek yollarla (bağlantılı üst dizinler dahil).
    if (isInside(realTarget(out), realpathSync(dbDir))) usage("yedek, veritabanı dizininin içine alınamaz.");
    // Kaynak ağaç kopyalanmadan önce denetlenir: bağlantı/özel dosya varsa hiçbir şey yazılmaz.
    const source = buildManifest(dbDir);
    let copied: { ok: boolean; actual: Manifest } | null = null;
    let stable = false;
    try {
      cpSync(dbDir, out, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false, dereference: false });
      restrictTree(out);
      copied = verifyAgainst(out, source);
      stable = copied.ok && buildManifest(dbDir).digest === source.digest;
    } catch (err) {
      rmSync(out, { recursive: true, force: true });
      throw err;
    }
    if (!stable) {
      // Doğrulanamayan yarım yedek bırakılmaz (kaynak DB'ye dokunulmaz).
      rmSync(out, { recursive: true, force: true });
      failed(copied.ok ? "kopyalama sırasında kaynak değişti; sunucu gerçekten durdu mu?" : `kopya kaynakla eşleşmiyor (kaynak ${source.digest}, kopya ${copied.actual.digest}).`);
    }
    writeFileSync(manifestPath(out), JSON.stringify(source, null, 2) + "\n", { flag: "wx", mode: FILE_MODE });
    chmodSync(manifestPath(out), FILE_MODE);
    report("backup", source, { ok: true, manifest: path.basename(manifestPath(out)) });
    return;
  }

  // --restore
  const fromArg = opt("--from");
  if (!fromArg) usage("--from <yedek-dizini> gerekli.");
  const from = path.resolve(fromArg);
  if (!existsSync(from)) failed("yedek dizini bulunamadı.");
  assertRealDir(from, "yedek dizini");
  // Var olan DB kökü gerçek dizin olmalı; bağlantı ise ne izlenir ne yeniden adlandırılır.
  const dbExists = lstatExists(dbDir);
  if (dbExists) assertRealDir(dbDir, "ABYS_DB_DIR");
  const realFrom = realpathSync(from);
  const realDb = realTarget(dbDir);
  if (isInside(realFrom, realDb) || isInside(realDb, realFrom)) usage("yedek ve veritabanı dizini iç içe olamaz.");
  const expected = readManifest(from);
  const pre = verifyAgainst(from, expected);
  if (!pre.ok) failed("yedek manifestle eşleşmiyor; geri yükleme yapılmadı.");
  const setAside = dbExists ? `${dbDir}.pre-restore-${new Date().toISOString().replace(/[:.]/g, "-")}` : null;
  if (setAside) renameSync(dbDir, setAside);
  let post: { ok: boolean; actual: Manifest } | null = null;
  let reason = "";
  try {
    cpSync(from, dbDir, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false });
    post = verifyAgainst(dbDir, expected);
    if (!post.ok) reason = "geri yüklenen DB manifestle eşleşmiyor";
  } catch (err) {
    reason = err instanceof Error ? err.message : String(err);
  }
  if (post?.ok) {
    report("restore", post.actual, { ok: true, previousSetAside: setAside ? path.basename(setAside) : null });
    return;
  }
  // Geri dönüş: yarım hedefi kaldır, kenara alınan DB'yi atomik rename ile geri koy.
  let rollback: "restored_previous" | "removed_partial" | "failed";
  try {
    rmSync(dbDir, { recursive: true, force: true });
    if (setAside) renameSync(setAside, dbDir);
    rollback = setAside ? "restored_previous" : "removed_partial";
  } catch {
    rollback = "failed";
  }
  console.error(JSON.stringify({ action: "restore", ok: false, rollback, previousSetAside: rollback === "failed" && setAside ? path.basename(setAside) : null }));
  failed(`geri yükleme başarısız (${reason}); geri dönüş: ${rollback}`);
}

function lstatExists(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

try {
  main();
} catch (err: unknown) {
  if (err instanceof UnsafeTreeError) failed(`güvensiz ağaç — ${err.message} İşlem durduruldu.`);
  failed(`başarısız — ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`);
}
