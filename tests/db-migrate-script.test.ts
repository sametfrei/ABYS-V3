import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Operatör migration aracı (`npm run db:migrate`) gerçekten çalışmalı.
 * Gerileme: betik üst düzey await kullandığı için tsx'in CJS çıktısında hiç başlamıyordu.
 * İzole, geçici PGlite dizini; bağlantı dizesi/sır kullanılmaz.
 */
const run = promisify(execFile);
const dir = mkdtempSync(path.join(os.tmpdir(), "abys-db-migrate-"));
const db = path.join(dir, "db");
const tsx = path.join(process.cwd(), "node_modules", ".bin", "tsx");

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const base = { ...process.env };
  delete base.DATABASE_URL;
  delete base.ABYS_DATABASE_URL;
  delete base.ABYS_MIGRATION_18_APPROVED;
  return { ...base, ABYS_DB_DIR: db, ...extra };
}
const lines = (out: string) =>
  out
    .split("\n")
    .filter((l) => l.startsWith("{"))
    .map((l) => JSON.parse(l) as { label: string; version: number; pendingApprovals: { id: number }[]; missingMigrationIds: number[] });

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("db:migrate betiği", () => {
  it("hedef ve --server-stopped beyanı olmadan reddeder (exit 2)", async () => {
    const noTarget = await run(tsx, ["scripts/db-migrate.ts", "--status"], { env: { ...env(), ABYS_DB_DIR: "" } }).catch((e) => e);
    expect(noTarget.code).toBe(2);
    const noFlag = await run(tsx, ["scripts/db-migrate.ts", "--status"], { env: env() }).catch((e) => e);
    expect(noFlag.code).toBe(2);
  }, 60_000);

  it("onaysız uygular ama 18'i bekletir; onayla 18'i uygular", async () => {
    const first = await run(tsx, ["scripts/db-migrate.ts", "--apply", "--server-stopped"], { env: env() });
    const [, after] = lines(first.stdout);
    expect(after.label).toBe("after");
    expect(after.missingMigrationIds).toEqual([]);
    expect(after.pendingApprovals.map((m) => m.id)).toEqual([18]);
    expect(first.stdout + first.stderr).not.toMatch(/postgres(ql)?:\/\//i);

    const second = await run(tsx, ["scripts/db-migrate.ts", "--apply", "--server-stopped"], { env: env({ ABYS_MIGRATION_18_APPROVED: "true" }) });
    const [, approved] = lines(second.stdout);
    expect(approved.pendingApprovals).toEqual([]);
    expect(approved.version).toBe(after.version);

    const status = await run(tsx, ["scripts/db-migrate.ts", "--status", "--server-stopped"], { env: env() });
    expect(lines(status.stdout)[0].pendingApprovals).toEqual([]);
  }, 120_000);
});
