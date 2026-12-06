import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";

/**
 * PGlite soğuk yedek / doğrulama / geri yükleme aracı — gerçek `npm run db:backup` üzerinden.
 * İzole geçici dizinler; canlı DB'ye ve bağlantı dizesine dokunulmaz.
 */
const run = promisify(execFile);
const dir = mkdtempSync(path.join(os.tmpdir(), "abys-db-backup-"));
const db = path.join(dir, "db");
const bk = path.join(dir, "bk");
const tsx = path.join(process.cwd(), "node_modules", ".bin", "tsx");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const base = { ...process.env };
  delete base.DATABASE_URL;
  delete base.ABYS_DATABASE_URL;
  delete base.ABYS_MIGRATION_18_APPROVED;
  return { ...base, ABYS_DB_DIR: db, ...extra };
}
const json = (out: string) => JSON.parse(out.trim().split("\n").filter((l) => l.startsWith("{")).pop()!) as Record<string, unknown>;
const backup = (args: string[], e = env()) => run(npm, ["run", "-s", "db:backup", "--", ...args], { env: e });
const mode = (p: string) => statSync(p).mode & 0o777;

/** Dizindeki tüm dosyaların içerik özeti (göreli yol + sha256). */
function treeDigest(root: string): string {
  const files = (readdirSync(root, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[])
    .filter((d) => d.isFile())
    .map((d) => path.relative(root, path.join(d.parentPath, d.name)))
    .sort();
  const h = createHash("sha256");
  for (const f of files) h.update(f).update(readFileSync(path.join(root, f)));
  return h.digest("hex");
}

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("npm run db:backup", () => {
  it("kullanım hatalarını exit 2 ile reddeder", async () => {
    expect((await backup(["--backup", "--out", bk]).catch((e) => e)).code).toBe(2); // --server-stopped yok
    expect((await backup(["--backup", "--server-stopped", "--out", bk], { ...env(), ABYS_DB_DIR: "" }).catch((e) => e)).code).toBe(2);
    expect((await backup(["--backup", "--server-stopped", "--out", bk], env({ DATABASE_URL: "postgres://x" })).catch((e) => e)).code).toBe(2);
    expect((await backup(["--backup", "--verify", "--from", bk]).catch((e) => e)).code).toBe(2);
    expect(existsSync(bk)).toBe(false);
  }, 120_000);

  it("yedek kökü/dizinleri 0700, dosyaları ve manifest 0600; doğrular ve önceki DB'yi kenara alarak geri yükler", async () => {
    await run(tsx, ["scripts/db-migrate.ts", "--apply", "--server-stopped"], { env: env() });

    const b = await backup(["--backup", "--server-stopped", "--out", bk]);
    const made = json(b.stdout);
    expect(made).toMatchObject({ action: "backup", ok: true });
    expect(made.files as number).toBeGreaterThan(0);
    expect(b.stdout + b.stderr).not.toMatch(/postgres(ql)?:\/\//i);

    if (process.platform !== "win32") {
      expect(mode(bk)).toBe(0o700);
      expect(mode(`${bk}.manifest.json`)).toBe(0o600);
      for (const d of readdirSync(bk, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[]) {
        const full = path.join(d.parentPath, d.name);
        if (d.isDirectory()) expect(mode(full), full).toBe(0o700);
        if (d.isFile()) expect(mode(full), full).toBe(0o600);
      }
    }

    // Üzerine yazmaz; DB dizininin içine yedek almaz.
    expect((await backup(["--backup", "--server-stopped", "--out", bk]).catch((e) => e)).code).toBe(2);
    expect((await backup(["--backup", "--server-stopped", "--out", path.join(db, "inner")]).catch((e) => e)).code).toBe(2);
    expect(existsSync(path.join(db, "inner"))).toBe(false);

    expect(json((await backup(["--verify", "--from", bk])).stdout)).toMatchObject({ ok: true, digest: made.digest });

    const restored = json((await backup(["--restore", "--server-stopped", "--from", bk])).stdout);
    expect(restored).toMatchObject({ action: "restore", ok: true, digest: made.digest });
    expect(String(restored.previousSetAside)).toMatch(/^db\.pre-restore-/);
    expect(readdirSync(dir).some((n) => n.startsWith("db.pre-restore-"))).toBe(true);

    const status = await run(tsx, ["scripts/db-migrate.ts", "--status", "--server-stopped"], { env: env() });
    expect(status.stdout).toMatch(/"missingMigrationIds":\[\]/);
  }, 240_000);

  it("bozuk yedek: doğrulama ve geri yükleme ön kontrolde reddedilir, mevcut DB'ye dokunulmaz", async () => {
    const before = treeDigest(db);
    const setAsideBefore = readdirSync(dir).filter((n) => n.startsWith("db.pre-restore-")).length;

    const victim = (readdirSync(bk, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[]).find((d) => d.isFile())!;
    appendFileSync(path.join(victim.parentPath, victim.name), "x");

    expect((await backup(["--verify", "--from", bk]).catch((e) => e)).code).toBe(1);
    const failedRestore = await backup(["--restore", "--server-stopped", "--from", bk]).catch((e) => e);
    expect(failedRestore.code).toBe(1);
    expect(String(failedRestore.stderr)).toMatch(/geri yükleme yapılmadı/);

    expect(treeDigest(db)).toBe(before);
    expect(readdirSync(dir).filter((n) => n.startsWith("db.pre-restore-")).length).toBe(setAsideBefore);
  }, 120_000);

  it.skipIf(process.platform === "win32")("sembolik bağlantılı dosya/dizin içeren DB'de yedek durur; bağlantı hedefine dokunulmaz", async () => {
    const outside = path.join(dir, "outside");
    mkdirSync(path.join(outside, "secret-dir"), { recursive: true });
    writeFileSync(path.join(outside, "secret.txt"), "dış dosya");
    writeFileSync(path.join(outside, "secret-dir", "inner.txt"), "dış dizin");
    chmodSync(path.join(outside, "secret.txt"), 0o644);
    chmodSync(path.join(outside, "secret-dir"), 0o755);
    const before = { file: readFileSync(path.join(outside, "secret.txt"), "utf8"), fileMode: mode(path.join(outside, "secret.txt")), dirMode: mode(path.join(outside, "secret-dir")) };

    for (const [name, target] of [["linked-file", path.join(outside, "secret.txt")], ["linked-dir", path.join(outside, "secret-dir")]] as const) {
      const linkedDb = path.join(dir, `db-${name}`);
      cpSync(db, linkedDb, { recursive: true });
      symlinkSync(target, path.join(linkedDb, name));
      const out = path.join(dir, `bk-${name}`);
      const res = await backup(["--backup", "--server-stopped", "--out", out], env({ ABYS_DB_DIR: linkedDb })).catch((e) => e);
      expect(res.code, name).toBe(1);
      expect(String(res.stderr), name).toMatch(/sembolik bağlantı/);
      expect(existsSync(out), name).toBe(false);
      expect(existsSync(`${out}.manifest.json`), name).toBe(false);
    }
    expect(readFileSync(path.join(outside, "secret.txt"), "utf8")).toBe(before.file);
    expect(mode(path.join(outside, "secret.txt"))).toBe(before.fileMode);
    expect(mode(path.join(outside, "secret-dir"))).toBe(before.dirMode);
  }, 120_000);

  it.skipIf(process.platform === "win32")("sembolik bağlantı olan yedek kökü veya içinde bağlantı bulunan yedek geri yüklenmez", async () => {
    const good = path.join(dir, "bk-good");
    await backup(["--backup", "--server-stopped", "--out", good]);
    const dbBefore = treeDigest(db);

    // Yedek kökü bağlantı: doğrulama ve geri yükleme reddeder.
    const linkRoot = path.join(dir, "bk-linkroot");
    symlinkSync(good, linkRoot);
    cpSync(`${good}.manifest.json`, `${linkRoot}.manifest.json`);
    expect((await backup(["--verify", "--from", linkRoot]).catch((e) => e)).code).toBe(1);
    expect((await backup(["--restore", "--server-stopped", "--from", linkRoot]).catch((e) => e)).code).toBe(1);

    // Yedeğin içinde bağlantı: ön kontrolde durur, DB'ye dokunulmaz.
    const tampered = path.join(dir, "bk-tampered");
    cpSync(good, tampered, { recursive: true });
    cpSync(`${good}.manifest.json`, `${tampered}.manifest.json`);
    symlinkSync("/etc/hosts", path.join(tampered, "evil"));
    const res = await backup(["--restore", "--server-stopped", "--from", tampered]).catch((e) => e);
    expect(res.code).toBe(1);
    expect(String(res.stderr)).toMatch(/sembolik bağlantı/);
    expect(treeDigest(db)).toBe(dbBefore);
  }, 180_000);

  it.skipIf(process.platform === "win32")("ABYS_DB_DIR kökü sembolik bağlantıysa yedek ve geri yükleme durur; bağlantı izlenmez, yeniden adlandırılmaz", async () => {
    const good = path.join(dir, "bk-root-good");
    await backup(["--backup", "--server-stopped", "--out", good]);
    const dbBefore = treeDigest(db);
    const setAsideBefore = readdirSync(dir).filter((n) => n.startsWith("db.pre-restore-") || n.startsWith("db-root-link.pre-restore-")).length;

    // Hedef DB'nin izin bitleri (kök + tüm girdiler): bağlantı üzerinden chmod yapılmamalı.
    const modes = () =>
      [db, ...(readdirSync(db, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[]).map((d) => path.join(d.parentPath, d.name))]
        .map((p) => `${path.relative(dir, p)}:${mode(p).toString(8)}`)
        .join("\n");
    const modesBefore = modes();
    const rootLink = path.join(dir, "db-root-link");
    symlinkSync(db, rootLink);
    const out = path.join(dir, "bk-from-root-link");
    const b = await backup(["--backup", "--server-stopped", "--out", out], env({ ABYS_DB_DIR: rootLink })).catch((e) => e);
    expect(b.code).toBe(1);
    expect(String(b.stderr)).toMatch(/sembolik bağlantı/);
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.manifest.json`)).toBe(false);
    expect(treeDigest(db)).toBe(dbBefore);
    expect(modes()).toBe(modesBefore);

    const r = await backup(["--restore", "--server-stopped", "--from", good], env({ ABYS_DB_DIR: rootLink })).catch((e) => e);
    expect(r.code).toBe(1);
    expect(lstatSync(rootLink).isSymbolicLink()).toBe(true);
    expect(treeDigest(db)).toBe(dbBefore);
    expect(modes()).toBe(modesBefore);

    // Sarkan (hedefi olmayan) bağlantı da DB kökü olarak reddedilir ve yerinde kalır.
    const dangling = path.join(dir, "db-dangling");
    symlinkSync(path.join(dir, "does-not-exist"), dangling);
    const d = await backup(["--restore", "--server-stopped", "--from", good], env({ ABYS_DB_DIR: dangling })).catch((e) => e);
    expect(d.code).toBe(1);
    expect(lstatSync(dangling).isSymbolicLink()).toBe(true);
    expect(existsSync(path.join(dir, "does-not-exist"))).toBe(false);

    expect(readdirSync(dir).filter((n) => n.startsWith("db.pre-restore-") || n.startsWith("db-root-link.pre-restore-")).length).toBe(setAsideBefore);
  }, 180_000);
});
