import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** GET /api/runtime-info — veri modu oturum kurumunun gerçek yapılandırmasından. İzole PGlite. */

const dbDir = path.join(os.tmpdir(), `abys-runtime-info-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dbDir;

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => (value === undefined ? store.delete(name) : store.set(name, value)),
  };
});

const nextHeaders = (await import("next/headers")) as unknown as { __setTestCookie: (n: string, v: string | undefined) => void };
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { TAIS_ORG_CODE } = await import("../src/lib/demo/tais/constants");
const { GET } = await import("../src/app/api/runtime-info/route");

const ORGS = { demo: "org-rt-demo", local: "org-rt-local", live: "org-rt-live" };
const signIn = async (org: string) => nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(`u-${org}`, org));
const savedPolicy = process.env.AI_POLICY;

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const id of Object.values(ORGS)) {
    await db.query("INSERT INTO organizations (id, name, sector_id, code) VALUES ($1,$2,'retail',$3)", [id, id, id === ORGS.demo ? TAIS_ORG_CODE : null]);
    await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1,$2,$3,$4,'analyst',$5)", [`u-${id}`, id, `${id}@rt.test`, id, hashPassword("sentetik-parola-123")]);
  }
  await db.query("INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by) VALUES ('cc-rt-1',$1,'rest-generic','ERP','{}','test')", [ORGS.live]);
  await db.query("INSERT INTO connector_configs (id, org_id, connector_id, name, config, enabled, created_by) VALUES ('cc-rt-2',$1,'rest-generic','Kapalı','{}',false,'test')", [ORGS.local]);
});

afterAll(async () => {
  if (savedPolicy === undefined) delete process.env.AI_POLICY;
  else process.env.AI_POLICY = savedPolicy;
  await getDb().close();
  rmSync(dbDir, { recursive: true, force: true });
});

describe("GET /api/runtime-info", () => {
  it("oturum yoksa 401", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await GET()).status).toBe(401);
  });

  it("demo, yerel ve canlı kurumları ayırır; kapalı bağlantı canlı sayılmaz", async () => {
    process.env.AI_POLICY = "EVREN_ONLY";
    const expected = { demo: ["demo", 0], local: ["local", 0], live: ["live", 1] } as const;
    for (const [key, [mode, count]] of Object.entries(expected)) {
      await signIn(ORGS[key as keyof typeof ORGS]);
      const res = await GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ dataMode: mode, enabledConnectors: count, aiMode: "evren", dbBackend: "pglite" });
    }
  });

  it("AI modu etkin politikadan okunur", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    await signIn(ORGS.local);
    expect((await (await GET()).json()).aiMode).toBe("demo");
  });
});
