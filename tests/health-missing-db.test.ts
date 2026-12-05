import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";

const dir = path.join(os.tmpdir(), `abys-health-missing-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
delete process.env.ABYS_DB_BACKEND;
delete process.env.ABYS_DATABASE_URL;
delete process.env.DATABASE_URL;

const { GET: health } = await import("../src/app/api/health/route");

describe("GET /api/health eksik veritabanı dizini", () => {
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("dizin yoksa db:missing ve 503 döner, dizin oluşturmaz", async () => {
    const res = await health(new NextRequest("http://127.0.0.1/api/health"));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, db: "missing" });
    expect(existsSync(dir)).toBe(false);
  });

  it("boş dizinde initdb çalıştırmaz", async () => {
    mkdirSync(dir);
    const res = await health(new NextRequest("http://127.0.0.1/api/health"));
    expect(res.status).toBe(503);
    expect((await res.json()).db).toBe("missing");
    expect(existsSync(path.join(dir, "PG_VERSION"))).toBe(false);
  });
});
