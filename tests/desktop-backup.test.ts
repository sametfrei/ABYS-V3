import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const backups = req("../desktop/backup.cjs") as {
  DAILY_INTERVAL_MS: number;
  createBackup: (dataDir: string, root: string, o?: { kind?: string; now?: number }) => Promise<{ status: string; reason?: string; name?: string; dir?: string; files?: number }>;
  copyToExternal: (b: { name: string; dir: string; kind: string; createdAt: number }, chosen: string, host: string) => Promise<{ status: string; reason?: string; dir?: string }>;
  externalRoot: (chosen: string, host: string) => string;
  externalBackupStale: (state: Record<string, unknown>, now: number) => boolean;
  newestForExternal: <T extends { kind: string }>(list: T[]) => T | null;
  listBackups: (root: string) => { name: string; dir: string; kind: string; createdAt: number; files: number; bytes: number }[];
  needsDailyBackup: (list: { kind: string; createdAt: number }[], now: number) => boolean;
  pruneBackups: (root: string, keep?: Record<string, number>) => Promise<string[]>;
  recoverInterruptedRestore: (dataDir: string, root: string) => Promise<string | null>;
  verifyBackup: (dir: string) => Promise<string>;
  createVerifiedBackup: (dataDir: string, root: string, o?: { now?: number }) => Promise<{ dir: string; name: string }>;
  setAsideDatabase: (dataDir: string, now?: number) => Promise<string>;
  restoreBackup: (backupDir: string, dataDir: string, root: string, o?: { now?: number }) => Promise<{ restored: string; previous: string | null }>;
};

const dirs: string[] = [];
function sandbox() {
  const base = mkdtempSync(path.join(os.tmpdir(), "abys-desktop-backup-"));
  dirs.push(base);
  const data = path.join(base, "data", "abys-db");
  mkdirSync(path.join(data, "base", "1"), { recursive: true });
  writeFileSync(path.join(data, "PG_VERSION"), "17");
  writeFileSync(path.join(data, "base", "1", "1259"), "satirlar-v1");
  return { base, data, root: path.join(base, "backups") };
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const T0 = Date.UTC(2026, 11, 20, 8, 0, 0);

describe("masaüstü veritabanı yedekleri", () => {
  it("doğrulanmış kopya ve manifest oluşturur; listeler", async () => {
    const { data, root } = sandbox();
    const result = await backups.createBackup(data, root, { now: T0 });
    expect(result.status).toBe("created");
    expect(readFileSync(path.join(result.dir!, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
    const list = backups.listBackups(root);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "auto", createdAt: T0, files: 2 });
  });

  it("günlük yedek yalnızca son otomatik yedek 20 saatten eskiyse gerekir", () => {
    expect(backups.needsDailyBackup([], T0)).toBe(true);
    expect(backups.needsDailyBackup([{ kind: "auto", createdAt: T0 }], T0 + 19 * 3600_000)).toBe(false);
    expect(backups.needsDailyBackup([{ kind: "manual", createdAt: T0 }], T0 + 3600_000)).toBe(true);
    expect(backups.needsDailyBackup([{ kind: "auto", createdAt: T0 }], T0 + backups.DAILY_INTERVAL_MS)).toBe(true);
  });

  it("manifesti olmayan yarım kopya geçerli sayılmaz ve temizlenir", async () => {
    const { data, root } = sandbox();
    mkdirSync(path.join(root, "abys-db-auto-20261219T080000Z.partial"), { recursive: true });
    mkdirSync(path.join(root, "abys-db-auto-20261219T090000Z"), { recursive: true });
    expect(backups.listBackups(root)).toHaveLength(0);
    await backups.createBackup(data, root, { now: T0 });
    await backups.pruneBackups(root);
    expect(readdirSync(root).some((n) => n.endsWith(".partial"))).toBe(false);
  });

  it("her türden yalnızca son N yedeği tutar", async () => {
    const { data, root } = sandbox();
    for (let i = 0; i < 9; i++) await backups.createBackup(data, root, { now: T0 + i * 86_400_000 });
    await backups.createBackup(data, root, { kind: "manual", now: T0 });
    const removed = await backups.pruneBackups(root);
    expect(removed).toHaveLength(2);
    const list = backups.listBackups(root);
    expect(list.filter((b) => b.kind === "auto")).toHaveLength(7);
    expect(list.filter((b) => b.kind === "manual")).toHaveLength(1);
    expect(list[0].createdAt).toBe(T0 + 8 * 86_400_000);
  });

  it("sembolik bağlantı içeren veritabanını yedeklemez", async () => {
    if (process.platform === "win32") return;
    const { data, root, base } = sandbox();
    writeFileSync(path.join(base, "dis"), "gizli");
    symlinkSync(path.join(base, "dis"), path.join(data, "baglanti"));
    await expect(backups.createBackup(data, root, { now: T0 })).rejects.toThrow(/bağlantı/);
    expect(backups.listBackups(root)).toHaveLength(0);
  });

  it("geri yükleme mevcut veriyi silmez, 'pre-restore' olarak saklar", async () => {
    const { data, root } = sandbox();
    const first = await backups.createBackup(data, root, { now: T0 });
    writeFileSync(path.join(data, "base", "1", "1259"), "satirlar-v2-yeni");
    const result = await backups.restoreBackup(first.dir!, data, root, { now: T0 + 1000 });
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
    const aside = backups.listBackups(root).find((b) => b.kind === "pre-restore")!;
    expect(aside.name).toBe(result.previous);
    expect(readFileSync(path.join(aside.dir, "base", "1", "1259"), "utf8")).toBe("satirlar-v2-yeni");
    // Geri alma da aynı yolla yapılabilir.
    await backups.restoreBackup(aside.dir, data, root, { now: T0 + 2000 });
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v2-yeni");
  });

  it("bozuk yedekte geri yükleme yapılmaz ve mevcut veri olduğu gibi kalır", async () => {
    const { data, root } = sandbox();
    const first = await backups.createBackup(data, root, { now: T0 });
    writeFileSync(path.join(first.dir!, "base", "1", "1259"), "kısaldı");
    writeFileSync(path.join(data, "base", "1", "1259"), "guncel-veri");
    await expect(backups.restoreBackup(first.dir!, data, root, { now: T0 + 1000 })).rejects.toThrow(/bozuk/);
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("guncel-veri");
    expect(backups.listBackups(root).some((b) => b.kind === "pre-restore")).toBe(false);
  });

  it("kopya yarıda kalırsa mevcut veritabanı hiç yerinden oynamamıştır", async () => {
    if (process.platform === "win32" || process.getuid?.() === 0) return;
    const { data, root } = sandbox();
    const first = await backups.createBackup(data, root, { now: T0 });
    writeFileSync(path.join(data, "base", "1", "1259"), "guncel-veri");
    chmodSync(path.join(first.dir!, "base", "1", "1259"), 0o000);
    await expect(backups.restoreBackup(first.dir!, data, root, { now: T0 + 1000 })).rejects.toThrow();
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("guncel-veri");
    expect(existsSync(`${data}.restoring`)).toBe(false);
    expect(readdirSync(root).some((n) => n.includes("pre-restore"))).toBe(false);
  });

  it("geri yükleme ortasında elektrik kesilirse açılışta eski veritabanı yerine konur", async () => {
    const { data, root } = sandbox();
    expect(await backups.recoverInterruptedRestore(data, root)).toBeNull();
    // Kesinti anı: veri kenara alınmış (manifest henüz yok), yeni kopya yerine konmamış.
    const aside = path.join(root, "abys-db-pre-restore-20261220T080000Z");
    mkdirSync(root, { recursive: true });
    renameSync(data, aside);
    mkdirSync(`${data}.restoring`);
    expect(await backups.recoverInterruptedRestore(data, root)).toBe(path.basename(aside));
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
    expect(existsSync(`${data}.restoring`)).toBe(false);
    // Yeni kurulumda (kesinti izi yok) hiçbir şey yapılmaz.
    rmSync(data, { recursive: true });
    expect(await backups.recoverInterruptedRestore(data, root)).toBeNull();
  });

  it("boyutu aynı kalan bozulmayı içerik özetiyle yakalar", async () => {
    const { base, data, root } = sandbox();
    const usb = path.join(base, "usb");
    mkdirSync(usb);
    const first = await backups.createBackup(data, root, { now: T0 });
    expect(await backups.verifyBackup(first.dir!)).toBe("ok");
    writeFileSync(path.join(first.dir!, "base", "1", "1259"), "satirlar-vX");
    expect(await backups.verifyBackup(first.dir!)).toBe("damaged");
    await expect(backups.restoreBackup(first.dir!, data, root, { now: T0 + 1000 })).rejects.toThrow(/bozuk/);
    await expect(backups.copyToExternal(backups.listBackups(root)[0], usb, "pc")).rejects.toThrow(/bozuk/);
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
    expect(backups.listBackups(backups.externalRoot(usb, "pc"))).toHaveLength(0);
  });

  it("eksik ve fazladan dosyayı bozuk sayar", async () => {
    const { data, root } = sandbox();
    const a = await backups.createBackup(data, root, { now: T0 });
    rmSync(path.join(a.dir!, "PG_VERSION"));
    expect(await backups.verifyBackup(a.dir!)).toBe("damaged");
    const b = await backups.createBackup(data, root, { now: T0 + 1000 });
    writeFileSync(path.join(b.dir!, "bos"), "");
    expect(await backups.verifyBackup(b.dir!)).toBe("damaged");
  });

  it("1.0.6'nın özet içermeyen yedeği hâlâ geri yüklenir", async () => {
    const { data, root } = sandbox();
    const first = await backups.createBackup(data, root, { now: T0 });
    const file = `${first.dir}.manifest.json`;
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    expect(manifest.entries.every((e: { sha256: string }) => /^[0-9a-f]{64}$/.test(e.sha256))).toBe(true);
    writeFileSync(file, JSON.stringify({ ...manifest, entries: manifest.entries.map((e: { path: string; size: number }) => ({ path: e.path, size: e.size })) }));
    expect(await backups.verifyBackup(first.dir!)).toBe("size-only");
    writeFileSync(path.join(data, "base", "1", "1259"), "yeni");
    await backups.restoreBackup(first.dir!, data, root, { now: T0 + 1000 });
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
  });

  it("kesintiden kalan sahipsiz kopya ve manifest temizlenir; geri yükleme öncesi veri asla silinmez", async () => {
    const { data, root } = sandbox();
    for (const n of ["abys-db-auto-20261219T090000Z", "abys-db-pre-restore-20261219T090000Z"]) mkdirSync(path.join(root, n), { recursive: true });
    writeFileSync(path.join(root, "abys-db-manual-20261219T080000Z.manifest.json"), "{}");
    await backups.pruneBackups(root);
    expect(existsSync(path.join(root, "abys-db-auto-20261219T090000Z"))).toBe(true);
    await backups.createBackup(data, root, { now: T0 });
    await backups.pruneBackups(root);
    expect(readdirSync(root).sort()).toEqual(["abys-db-auto-20261220T080000Z", "abys-db-auto-20261220T080000Z.manifest.json", "abys-db-pre-restore-20261219T090000Z"]);
  });

  it("kopya hazırlanırken kesilen geri yüklemenin artığı açılışta silinir, veri yerinde kalır", async () => {
    const { data, root } = sandbox();
    mkdirSync(`${data}.restoring`);
    expect(await backups.recoverInterruptedRestore(data, root)).toBeNull();
    expect(existsSync(`${data}.restoring`)).toBe(false);
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
  });

  it("ABYS yedeği olmayan klasörü geri yüklemez", async () => {
    const { data, root, base } = sandbox();
    const other = path.join(base, "baska");
    mkdirSync(other);
    await expect(backups.restoreBackup(other, data, root)).rejects.toThrow();
    expect(existsSync(path.join(data, "PG_VERSION"))).toBe(true);
  });

  it("paketleme listesinde ve menüde yer alır", () => {
    const pkg = JSON.parse(readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
    expect(pkg.build.files).toContain("desktop/backup.cjs");
    const main = readFileSync(path.join(__dirname, "..", "desktop", "main.cjs"), "utf8");
    expect(main).toContain('runDailyBackupIfDue("startup")');
    expect(main).toContain("Yedekten geri yükle…");
    // Kesinti onarımı, yeni kurulum kararından (boş klasör) önce çalışmalı.
    expect(main.indexOf("backups.recoverInterruptedRestore(")).toBeLessThan(main.indexOf("await resolveMigration18Approval(dataDirectory)"));
  });
});

describe("ikinci yedek konumu", () => {
  it("yedeği kopyalar, ikinci kez kopyalamaz ve oradan geri yüklenebilir", async () => {
    const { base, data, root } = sandbox();
    const usb = path.join(base, "usb");
    mkdirSync(usb);
    await backups.createBackup(data, root, { now: T0 });
    const newest = backups.newestForExternal(backups.listBackups(root))!;
    expect((await backups.copyToExternal(newest, usb, "KASA 1")).status).toBe("created");
    expect((await backups.copyToExternal(newest, usb, "KASA 1")).status).toBe("exists");
    const [copy] = backups.listBackups(path.join(usb, "ABYS-Yedekler", "KASA-1"));
    expect(copy).toMatchObject({ name: newest.name, createdAt: T0, files: 2 });
    writeFileSync(path.join(data, "base", "1", "1259"), "bozuldu");
    await backups.restoreBackup(copy.dir, data, root, { now: T0 + 1000 });
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
  });

  it("USB takılı değilse klasör oluşturmaz", async () => {
    const { base, data, root } = sandbox();
    await backups.createBackup(data, root, { now: T0 });
    const usb = path.join(base, "yok");
    expect(await backups.copyToExternal(backups.listBackups(root)[0], usb, "pc")).toMatchObject({ status: "skipped", reason: "unavailable" });
    expect(existsSync(usb)).toBe(false);
  });

  it("bozuk yerel yedeği kopyalamaz; yarım kopya ve eski yedekleri temizler", async () => {
    const { base, data, root } = sandbox();
    const usb = path.join(base, "usb");
    const ext = backups.externalRoot(usb, "pc");
    mkdirSync(path.join(ext, "abys-db-auto-20261219T080000Z.partial"), { recursive: true });
    for (let i = 0; i < 9; i++) {
      await backups.createBackup(data, root, { now: T0 + i * 86_400_000 });
      await backups.copyToExternal(backups.listBackups(root)[0], usb, "pc");
    }
    expect(backups.listBackups(ext)).toHaveLength(7);
    expect(readdirSync(ext).some((n) => n.endsWith(".partial"))).toBe(false);
    await backups.createBackup(data, root, { now: T0 + 20 * 86_400_000 });
    const broken = backups.listBackups(root)[0];
    rmSync(path.join(broken.dir, "PG_VERSION"));
    await expect(backups.copyToExternal(broken, usb, "pc")).rejects.toThrow("bozuk");
    expect(backups.listBackups(ext)[0].name).not.toBe(broken.name);
  });

  it("uyarı yalnızca konum seçiliyse, üç gün kopya yoksa ve günde bir kez verilir", () => {
    const day = 86_400_000;
    const at = (n: number) => new Date(T0 + n * day).toISOString();
    expect(backups.externalBackupStale({}, T0)).toBe(false);
    expect(backups.externalBackupStale({ externalBackupDir: "E:\\", externalBackupSetAt: at(0) }, T0 + 2 * day)).toBe(false);
    expect(backups.externalBackupStale({ externalBackupDir: "E:\\", externalBackupSetAt: at(0) }, T0 + 3 * day)).toBe(true);
    expect(backups.externalBackupStale({ externalBackupDir: "E:\\", externalBackupSetAt: at(0), lastExternalBackupAt: at(2) }, T0 + 3 * day)).toBe(false);
    expect(backups.externalBackupStale({ externalBackupDir: "E:\\", externalBackupSetAt: at(0), externalBackupWarnedAt: at(3) }, T0 + 3 * day + 3600_000)).toBe(false);
  });

  it("kaynak değişikliği yedeği doğrulanır, hiç silinmez ve geri yüklenir", async () => {
    const { data, root } = sandbox();
    const first = await backups.createVerifiedBackup(data, root, { now: T0 });
    expect(await backups.verifyBackup(first.dir)).toBe("ok");
    for (let i = 1; i <= 9; i++) await backups.createVerifiedBackup(data, root, { now: T0 + i * 1000 });
    expect(await backups.pruneBackups(root)).toEqual([]);
    expect(backups.newestForExternal(backups.listBackups(root))?.kind).toBe("source-change");
    writeFileSync(path.join(data, "base", "1", "1259"), "baska-isletme");
    await backups.restoreBackup(first.dir, data, root, { now: T0 + 60_000 });
    expect(readFileSync(path.join(data, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
  });

  it("yedek alınamıyorsa kaynak değişikliği ilerlemez", async () => {
    const { base, root } = sandbox();
    mkdirSync(path.join(base, "bos"));
    await expect(backups.createVerifiedBackup(path.join(base, "bos"), root)).rejects.toThrow("Yedek alınamadı");
  });

  it("başka işletmeye geçişte önceki veritabanı silinmez, aynen kenara alınır", async () => {
    const { data } = sandbox();
    const kept = await backups.setAsideDatabase(data, T0);
    expect(existsSync(data)).toBe(false);
    expect(readFileSync(path.join(kept, "base", "1", "1259"), "utf8")).toBe("satirlar-v1");
    mkdirSync(data);
    await expect(backups.setAsideDatabase(data, T0)).rejects.toThrow("zaten var");
    expect(existsSync(data)).toBe(true);
  });
});
