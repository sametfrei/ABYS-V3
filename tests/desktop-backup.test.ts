import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const backups = req("../desktop/backup.cjs") as {
  DAILY_INTERVAL_MS: number;
  createBackup: (dataDir: string, root: string, o?: { kind?: string; now?: number }) => Promise<{ status: string; reason?: string; name?: string; dir?: string; files?: number }>;
  listBackups: (root: string) => { name: string; dir: string; kind: string; createdAt: number; files: number; bytes: number }[];
  needsDailyBackup: (list: { kind: string; createdAt: number }[], now: number) => boolean;
  pruneBackups: (root: string, keep?: Record<string, number>) => Promise<string[]>;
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
  });
});
