import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SQL_FORBIDDEN, checkSqlShape, resolveSqlTarget } from "../src/lib/connectors/sql-target-policy";

const state = vi.hoisted(() => ({
  clientConfig: null as Record<string, unknown> | null,
  queries: [] as string[],
  dns: ["93.184.216.34"] as string[],
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ name: "abys_session", value: "s" }) }),
}));
vi.mock("@/lib/auth/core", () => ({
  SESSION_COOKIE: "abys_session",
  getSession: async () => ({ orgId: "org-sql", role: "data_admin", displayName: "Test" }),
}));
vi.mock("@/lib/auth/permissions", () => ({ hasPermission: () => true, permissionError: () => "x" }));
vi.mock("@/lib/db/repos/data", () => ({ insertDataset: async () => "ds-1" }));
vi.mock("@/lib/db/repos/audit", () => ({ recordAuditEvent: async () => {} }));
vi.mock("dns/promises", () => ({
  lookup: async () => state.dns.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
}));
vi.mock("pg", () => ({
  Client: class {
    constructor(config: Record<string, unknown>) {
      state.clientConfig = config;
    }
    async connect() {}
    async query(sql: string) {
      state.queries.push(sql);
      if (sql.startsWith("SELECT")) return { fields: [{ name: "ay" }, { name: "ciro" }], rows: [{ ay: "Ocak", ciro: 10 }] };
      return { fields: [], rows: [] };
    }
    async end() {}
  },
}));

const { POST } = await import("../src/app/api/connectors/sql/route");

function req(body: unknown) {
  return new NextRequest("http://localhost/api/connectors/sql", {
    method: "POST",
    body: JSON.stringify({ sectorId: "other", ...(body as object) }),
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  state.clientConfig = null;
  state.queries = [];
  state.dns = ["93.184.216.34"];
  for (const key of [
    "ABYS_SQL_ADHOC_CONNECTOR",
    "ABYS_SQL_ADHOC_REQUIRE_SECRET_REF",
    "ABYS_SQL_CONNECTOR_ALLOWED_HOSTS",
    "ABYS_CONN_ERP_DB",
    "ABYS_CONNECTOR_SECRET_SCOPES",
  ]) delete process.env[key];
});

describe("P0.4 — SQL hedef politikası", () => {
  const resolver = async () => ["93.184.216.34"];

  it("unix soketi / hedef değiştiren parametreleri reddeder", async () => {
    for (const p of ["host=/var/run/postgresql", "hostaddr=127.0.0.1", "options=-c%20x", "service=x", "passfile=/etc/x"]) {
      const r = await resolveSqlTarget(`postgres://u:p@db.example/erp?${p}`, resolver, {});
      expect(r.ok, p).toBe(false);
    }
    expect((await resolveSqlTarget("postgres://u:p@db.example/erp?sslmode=require", resolver, {})).ok).toBe(true);
  });

  it("iç ağ hedeflerini izin listesi olmadan reddeder, listeyle kabul eder", async () => {
    const internal = async () => ["10.0.0.5"];
    expect(await resolveSqlTarget("postgres://u:p@erp.local/erp", internal, {})).toEqual({
      ok: false,
      reason: "internal_host_not_allowlisted",
    });
    expect((await resolveSqlTarget("postgres://u:p@127.0.0.1:5432/x", internal, {})).ok).toBe(false);
    expect((await resolveSqlTarget("postgres://u:p@erp.local/erp", internal, { ABYS_SQL_CONNECTOR_ALLOWED_HOSTS: "erp.local" })).ok).toBe(true);
    expect((await resolveSqlTarget("postgres://u:p@erp.local/erp", internal, { ABYS_SQL_CONNECTOR_ALLOWED_HOSTS: "10.0.0.0/24" })).ok).toBe(true);
    expect((await resolveSqlTarget("postgres://u:p@erp.local:6543/erp", internal, { ABYS_SQL_CONNECTOR_ALLOWED_HOSTS: "erp.local:5432" })).ok).toBe(false);
    // 169.254 metadata yalnızca açık izinle; geniş liste yanlışlıkla açmaz
    expect((await resolveSqlTarget("postgres://u:p@meta/x", async () => ["169.254.169.254"], { ABYS_SQL_CONNECTOR_ALLOWED_HOSTS: "10.0.0.0/8" })).ok).toBe(false);
  });

  it("host yoksa (soket) ve postgres dışı şemada reddeder", async () => {
    expect((await resolveSqlTarget("postgres:///erp", resolver, {})).ok).toBe(false);
    expect((await resolveSqlTarget("mysql://u:p@db.example/erp", resolver, {})).ok).toBe(false);
  });

  it.each([
    "SELECT pg_read_file('/etc/passwd')",
    "SELECT * FROM dblink('host=x','select 1') AS t(a int)",
    "SELECT pg_sleep(100)",
    "SELECT set_config('x','y',false)",
    "SELECT lo_import('/etc/passwd')",
    "SELECT pg_terminate_backend(1)",
    "SELECT nextval('s')",
    "SELECT * INTO t2 FROM t",
    "SELECT pg_notify('c','x')",
  ])("tehlikeli sorgu reddedilir: %s", (q) => expect(SQL_FORBIDDEN.test(q)).toBe(true));

  it.each([
    "SELECT * FROM big) AS x LIMIT 99999999 --",
    "SELECT * FROM big /* x */",
    "SELECT * FROM big) AS x LIMIT 999999 UNION SELECT * FROM (SELECT 1",
    "SELECT $$ hidden $$",
    "SELECT $tag$ x $tag$",
    "SELECT 'unterminated",
  ])("satır tavanını atlatan şekil reddedilir: %s", (q) => expect(checkSqlShape(q).ok).toBe(false));

  it("literal içindeki anahtar kelimeler yanlış pozitif üretmez", () => {
    const shape = checkSqlShape("SELECT * FROM t WHERE status = 'SET' AND note = 'a -- b (c' AND \"comment\" IS NOT NULL");
    expect(shape.ok).toBe(true);
    if (shape.ok) expect(SQL_FORBIDDEN.test(shape.stripped)).toBe(false);
  });

  it("olağan analitik sorgular izinlidir", () => {
    expect(SQL_FORBIDDEN.test("WITH s AS (SELECT region, sum(amount) total FROM sales GROUP BY region) SELECT * FROM s")).toBe(false);
  });
});

describe("P0.4 — /api/connectors/sql rotası", () => {
  it("operatör anahtarıyla tamamen kapatılabilir", async () => {
    process.env.ABYS_SQL_ADHOC_CONNECTOR = "disabled";
    const res = await POST(req({ connectionString: "postgres://u:p@db.example/erp", query: "SELECT 1" }));
    expect(res.status).toBe(403);
    expect(state.clientConfig).toBeNull();
  });

  it("unix soketine sapmayı ve iç ağı bağlantı kurmadan reddeder", async () => {
    let res = await POST(req({ connectionString: "postgres://u:p@db.example/erp?host=/var/run/postgresql", query: "SELECT 1" }));
    expect(res.status).toBe(400);
    state.dns = ["10.1.1.1"];
    res = await POST(req({ connectionString: "postgres://u:p@db.example/erp", query: "SELECT 1" }));
    expect(res.status).toBe(400);
    expect(state.clientConfig).toBeNull();
  });

  it("çözülen IP'ye sabitler ve READ ONLY transaction içinde çalışır", async () => {
    const res = await POST(req({ connectionString: "postgres://u:p@db.example:5433/erp?sslmode=require", query: "SELECT ay, ciro FROM satis" }));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect(state.clientConfig).toMatchObject({ host: "93.184.216.34", port: 5433, database: "erp", ssl: { servername: "db.example" } });
    expect(state.queries[0]).toBe("BEGIN READ ONLY");
    expect(state.queries.at(-1)).toBe("ROLLBACK");
  });

  it("sır referansı politikadan geçer; çekirdek sır reddedilir", async () => {
    let res = await POST(req({ connectionStringEnvVar: "DATABASE_URL", query: "SELECT 1" }));
    expect(res.status).toBe(400);
    process.env.ABYS_CONN_ERP_DB = "postgres://u:p@db.example/erp";
    res = await POST(req({ connectionStringEnvVar: "ABYS_CONN_ERP_DB", query: "SELECT 1" }));
    expect(res.status, "kuruma bağlanmamış sır").toBe(400);
    process.env.ABYS_CONNECTOR_SECRET_SCOPES = "ABYS_CONN_ERP_DB=org-sql";
    res = await POST(req({ connectionStringEnvVar: "ABYS_CONN_ERP_DB", query: "SELECT ay, ciro FROM satis" }));
    expect(res.status).toBe(200);
  });

  it("katı modda açık bağlantı dizesi reddedilir", async () => {
    process.env.ABYS_SQL_ADHOC_REQUIRE_SECRET_REF = "1";
    const res = await POST(req({ connectionString: "postgres://u:p@db.example/erp", query: "SELECT 1" }));
    expect(res.status).toBe(400);
  });
});
