import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

const dbDir = path.join(os.tmpdir(), `abys-runtime-guard-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dbDir;

const client = await import("../src/lib/db/client");
const { resolveDbDir, isIsolatedRuntime, migrationMode, migrate, applyMigrations, inspectSchema, getDb, SchemaNotReadyError } = client;

describe("P0.2 — ana veritabanı koruması", () => {
  const cwd = path.join(os.tmpdir(), `abys-guard-cwd-${process.pid}-${randomUUID()}`);
  mkdirSync(path.join(cwd, ".data", "abys-db"), { recursive: true });
  afterAll(() => rmSync(cwd, { recursive: true, force: true }));

  it("test/ajan modunu tanır", () => {
    expect(isIsolatedRuntime({ VITEST: "true" })).toBe(true);
    expect(isIsolatedRuntime({ ABYS_AGENT_MODE: "1" })).toBe(true);
    expect(isIsolatedRuntime({ NODE_ENV: "test" })).toBe(true);
    expect(isIsolatedRuntime({ NODE_ENV: "production" })).toBe(false);
  });

  it("izole modda varsayılan, göreli, dolambaçlı ve symlink yolla ana DB'yi reddeder", () => {
    const env = { VITEST: "true" };
    expect(() => resolveDbDir(env, cwd)).toThrow(/Ana veritabanı/);
    expect(() => resolveDbDir({ ...env, ABYS_DB_DIR: ".data/abys-db" }, cwd)).toThrow(/Ana veritabanı/);
    expect(() => resolveDbDir({ ...env, ABYS_DB_DIR: "./.data/x/../abys-db/" }, cwd)).toThrow(/Ana veritabanı/);
    expect(() => resolveDbDir({ ...env, ABYS_DB_DIR: path.join(cwd, ".data/abys-db") }, cwd)).toThrow(/Ana veritabanı/);
    const link = path.join(cwd, "link-to-primary");
    symlinkSync(path.join(cwd, ".data", "abys-db"), link, "dir");
    expect(() => resolveDbDir({ ...env, ABYS_AGENT_MODE: "1", VITEST: undefined, ABYS_DB_DIR: link }, cwd)).toThrow(/Ana veritabanı/);
    if (process.platform === "darwin" || process.platform === "win32") {
      expect(() => resolveDbDir({ ...env, ABYS_DB_DIR: ".DATA/ABYS-DB" }, cwd)).toThrow(/Ana veritabanı/);
    }
  });

  it("izole modda ayrı dizine, normal modda varsayılana izin verir", () => {
    expect(resolveDbDir({ VITEST: "true", ABYS_DB_DIR: dbDir }, cwd)).toBe(dbDir);
    expect(resolveDbDir({}, cwd)).toBe(".data/abys-db");
  });
});

describe("P0.1 — migration yalnızca açık adımda", () => {
  afterAll(async () => {
    delete process.env.ABYS_MIGRATION_MODE;
    await getDb().close();
  });

  it("modu güvenli biçimde ayrıştırır", () => {
    expect(migrationMode({})).toBe("auto");
    expect(migrationMode({ ABYS_MIGRATION_MODE: "MANUAL" })).toBe("manual");
    expect(migrationMode({ ABYS_MIGRATION_MODE: "startup" })).toBe("startup");
    expect(migrationMode({ ABYS_MIGRATION_MODE: "drop-everything" })).toBe("auto");
  });

  it("manual modda istek yolu yazmaz; eksik şemada SchemaNotReadyError verir", async () => {
    process.env.ABYS_MIGRATION_MODE = "manual";
    await expect(migrate()).rejects.toBeInstanceOf(SchemaNotReadyError);
    const status = await inspectSchema();
    expect(status.version).toBe(0);
    const table = await getDb().query<{ present: string | null }>("SELECT to_regclass('public._migrations')::text AS present");
    expect(table.rows[0].present).toBeNull();
  });

  it("açık uygulamadan sonra manual modda doğrulama geçer, 18 onay bekler", async () => {
    await applyMigrations();
    await expect(migrate()).resolves.toBeUndefined();
    const status = await inspectSchema();
    expect(status.missingMigrationIds).toEqual([]);
    expect(status.version).toBe(status.expectedVersion);
    expect(status.pendingApprovals.map((m) => m.id)).toEqual([18]);
  });
});
