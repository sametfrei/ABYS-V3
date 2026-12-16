import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  client: { connect: vi.fn(), query: vi.fn(), end: vi.fn() },
  Client: vi.fn(),
  pool: { connect: vi.fn(), close: vi.fn() },
  Pool: vi.fn(),
  tx: { begin: vi.fn(), rollback: vi.fn(), commit: vi.fn() },
  Transaction: vi.fn(),
  req: { input: vi.fn(), query: vi.fn() },
  Request: vi.fn(),
  parse: vi.fn(),
  myConn: { query: vi.fn(), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), end: vi.fn() },
  myCreate: vi.fn(),
}));

vi.mock("pg", () => ({ Client: m.Client }));
vi.mock("mssql", () => ({
  ConnectionPool: Object.assign(m.Pool, { parseConnectionString: m.parse }),
  DateTime2: "DateTime2",
  ISOLATION_LEVEL: { READ_UNCOMMITTED: 1, READ_COMMITTED: 2 },
  Transaction: m.Transaction,
  Request: m.Request,
}));
vi.mock("mysql2/promise", () => ({ createConnection: m.myCreate }));

const { mysqlAdapter, sqlAdapter, sqlServerAdapter, validateSqlConfig } = await import("../src/lib/connectors/sql-adapter");
const { readOnlyQueryViolation, resolveMssqlTarget, resolveMysqlTarget } = await import("../src/lib/connectors/sql-target-policy");
const { fetchPinned } = await import("../src/lib/net/pinned-fetch");

const PG_URL = "postgresql://ro:pw@erp-db.internal:5432/erp?sslmode=require";
const secrets: Record<string, string> = {
  PG: PG_URL,
  MY: "mysql://ro:pw@erp-db.internal:3306/erp?sslmode=required",
  MS: "Server=erp-db.internal,1433;Database=ERP;User Id=ro;Password=pw;Encrypt=true",
};
let resolved: string[] = ["10.1.2.3"];

function ctx() {
  return {
    orgId: "org-a",
    configId: "c1",
    checkpoint: null,
    fetchImpl: fetch,
    resolveHost: async () => resolved,
    resolveSecret: (name: string) => secrets[name],
    now: () => new Date("2026-12-01T00:00:00Z"),
    sleep: async () => {},
  };
}

const base = {
  kind: "sql" as const,
  entity: "account" as const,
  idField: "id",
  fieldMap: { name: "name" },
  query: "SELECT id, name FROM accounts",
};
const PG = { ...base, driver: "postgres" as const, connectionStringEnvVar: "PG" };
const MY = { ...base, driver: "mysql" as const, connectionStringEnvVar: "MY" };
const MS = { ...base, driver: "mssql" as const, connectionStringEnvVar: "MS" };

const ENV_KEYS = ["ABYS_SQL_CONNECTOR_ALLOWED_HOSTS", "ABYS_SQL_CONNECTOR_HOST_POLICY", "ABYS_SQL_CONNECTOR_REQUIRE_TLS"];

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of ENV_KEYS) delete process.env[k];
  resolved = ["10.1.2.3"];
  m.Client.mockImplementation(function C() { return m.client; });
  m.client.connect.mockResolvedValue(undefined);
  m.client.end.mockResolvedValue(undefined);
  m.client.query.mockImplementation(async (sql: string) =>
    sql.startsWith("SELECT * FROM (") ? { rows: [{ id: 1, name: "A" }], rowCount: 1, fields: [] } : { rows: [], rowCount: 0 });
  m.parse.mockReturnValue({ server: "erp-db.internal", port: 1433, options: { encrypt: true }, pool: {} });
  m.Pool.mockImplementation(function P() { return m.pool; });
  m.pool.connect.mockResolvedValue(undefined);
  m.pool.close.mockResolvedValue(undefined);
  m.tx.begin.mockResolvedValue(undefined);
  m.tx.rollback.mockResolvedValue(undefined);
  m.Transaction.mockImplementation(function T() { return m.tx; });
  m.Request.mockImplementation(function R() { return m.req; });
  m.req.query.mockResolvedValue({ recordset: [{ id: 1, name: "A" }] });
  m.myConn.query.mockImplementation(async (q: string | { sql: string }) =>
    typeof q !== "string" ? [[{ id: 1, name: "A" }], []] : [[], []]);
  m.myConn.beginTransaction.mockResolvedValue(undefined);
  m.myConn.rollback.mockResolvedValue(undefined);
  m.myConn.end.mockResolvedValue(undefined);
  m.myCreate.mockResolvedValue(m.myConn);
});
afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
});

describe("zamanlanmış SQL: host politikası", () => {
  it("iç adres allowlist yoksa varsayılan olarak reddedilir ve hiç bağlanılmaz", async () => {
    await expect(sqlAdapter.sync(PG, ctx())).rejects.toThrow(/ABYS_SQL_CONNECTOR_ALLOWED_HOSTS/);
    await expect(mysqlAdapter.sync(MY, ctx())).rejects.toThrow(/ABYS_SQL_CONNECTOR_ALLOWED_HOSTS/);
    await expect(sqlServerAdapter.sync(MS, ctx())).rejects.toThrow(/ABYS_SQL_CONNECTOR_ALLOWED_HOSTS/);
    expect(m.client.connect).not.toHaveBeenCalled();
    expect(m.myCreate).not.toHaveBeenCalled();
    expect(m.pool.connect).not.toHaveBeenCalled();
  });

  it("allowlist ile izin verilir ve bağlantı çözülen IP'ye sabitlenir (PostgreSQL)", async () => {
    process.env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS = "erp-db.internal";
    const out = await sqlAdapter.sync(PG, ctx());
    expect(out.readCount).toBe(1);
    expect(m.Client).toHaveBeenCalledWith(expect.objectContaining({
      host: "10.1.2.3",
      port: 5432,
      database: "erp",
      ssl: { rejectUnauthorized: true, servername: "erp-db.internal" },
      statement_timeout: 10_000,
    }));
    expect(m.Client.mock.calls[0][0]).not.toHaveProperty("connectionString");
    expect(m.client.query).toHaveBeenCalledWith("BEGIN READ ONLY");
    expect(m.client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(m.client.query).not.toHaveBeenCalledWith("COMMIT");
  });

  it("CIDR allowlist çalışır; MySQL ve MSSQL sabitlenir ve her zaman ROLLBACK eder", async () => {
    process.env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS = "10.1.0.0/16";
    await mysqlAdapter.sync(MY, ctx());
    expect(m.myCreate).toHaveBeenCalledWith(expect.objectContaining({
      host: "10.1.2.3",
      ssl: { rejectUnauthorized: true, servername: "erp-db.internal" },
      multipleStatements: false,
    }));
    expect(m.myConn.query).toHaveBeenCalledWith("SET SESSION TRANSACTION READ ONLY");
    expect(m.myConn.rollback).toHaveBeenCalled();
    expect(m.myConn.commit).not.toHaveBeenCalled();

    await sqlServerAdapter.sync(MS, ctx());
    expect(m.Pool).toHaveBeenCalledWith(expect.objectContaining({
      server: "10.1.2.3",
      port: 1433,
      options: expect.objectContaining({ serverName: "erp-db.internal" }),
    }));
    expect(m.tx.begin).toHaveBeenCalledWith(1);
    expect(m.tx.rollback).toHaveBeenCalled();
    expect(m.tx.commit).not.toHaveBeenCalled();
  });

  it("DNS birden fazla adres döndürür ve biri izinsizse reddeder", async () => {
    process.env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS = "10.1.2.3";
    resolved = ["10.1.2.3", "169.254.169.254"];
    await expect(sqlAdapter.sync(PG, ctx())).rejects.toThrow(/ALLOWED_HOSTS/);
  });

  it("ABYS_SQL_CONNECTOR_HOST_POLICY=warn geçiş modunda bağlanır ve uyarı döner", async () => {
    process.env.ABYS_SQL_CONNECTOR_HOST_POLICY = "warn";
    const out = await sqlAdapter.sync(PG, ctx());
    expect(out.warnings.join(" ")).toMatch(/iç\/özel adrese çözülüyor/);
    expect(m.client.connect).toHaveBeenCalled();
  });

  it("host/hostaddr/options gibi hedef değiştiren parametreler reddedilir", async () => {
    secrets.PG = "postgresql://ro:pw@erp-db.internal/erp?host=/var/run/postgresql";
    process.env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS = "erp-db.internal";
    await expect(sqlAdapter.sync(PG, ctx())).rejects.toThrow(/'host' parametresine izin verilmiyor/);
    secrets.PG = PG_URL;
  });

  it("probe da aynı politikayı uygular ve sırrı hata mesajına sızdırmaz", async () => {
    const result = await sqlAdapter.probe!(PG, ctx());
    expect(result.ok).toBe(false);
    expect(result.error).not.toMatch(/pw@|ro:pw/);
  });
});

describe("zamanlanmış SQL: TLS", () => {
  it("TLS yoksa varsayılan uyarı, REQUIRE_TLS=1 ile red", async () => {
    process.env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS = "erp-db.internal";
    secrets.PG = "postgresql://ro:pw@erp-db.internal:5432/erp";
    const out = await sqlAdapter.sync(PG, ctx());
    expect(out.warnings.join(" ")).toMatch(/TLS kullanmıyor/);
    process.env.ABYS_SQL_CONNECTOR_REQUIRE_TLS = "1";
    await expect(sqlAdapter.sync(PG, ctx())).rejects.toThrow(/REQUIRE_TLS/);
    secrets.PG = "postgresql://ro:pw@erp-db.internal:5432/erp?sslmode=no-verify";
    await expect(sqlAdapter.sync(PG, ctx())).rejects.toThrow(/sertifika doğrulaması/);
    secrets.PG = PG_URL;
  });

  it("MSSQL TrustServerCertificate=true ve Encrypt=false uyarı/red üretir", async () => {
    const env = {};
    const run = (options: Record<string, boolean>, e: Record<string, string> = env) =>
      resolveMssqlTarget({ server: "tcp:db.example.com", options }, async () => ["93.184.216.34"], e);
    const trusted = await run({ trustServerCertificate: true });
    expect(trusted.ok && trusted.target.warnings.join(" ")).toMatch(/TrustServerCertificate/);
    expect(await run({ encrypt: false }, { ABYS_SQL_CONNECTOR_REQUIRE_TLS: "1" })).toEqual({ ok: false, reason: "tls_required" });
    const mysql = await resolveMysqlTarget("mysql://u:p@db.example.com/x", async () => ["93.184.216.34"], { ABYS_SQL_CONNECTOR_REQUIRE_TLS: "1" });
    expect(mysql).toEqual({ ok: false, reason: "tls_required" });
  });
});

describe("zamanlanmış SQL: sorgu denetimi", () => {
  it("T-SQL tehlikeli yapıları kaydetme anında reddedilir", () => {
    for (const q of [
      "SELECT * FROM t; EXEC xp_cmdshell 'dir'",
      "SELECT * INTO newtab FROM t",
      "SELECT * FROM OPENROWSET('SQLNCLI','x','SELECT 1')",
      "SELECT * FROM OPENQUERY(srv,'select 1')",
      "SELECT * FROM OPENDATASOURCE('a','b').db.dbo.t",
      "SELECT 1 WHERE 1 IN (SELECT 1) -- x",
      "SELECT sp_who FROM t",
      "SELECT 1 FROM t WAITFOR DELAY '0:0:5'",
    ]) {
      expect(validateSqlConfig({ ...MS, query: q }).length, q).toBeGreaterThan(0);
    }
    for (const q of ["BULK", "DBCC", "RECONFIGURE", "SHUTDOWN", "DENY", "GRANT", "REVOKE", "MERGE"]) {
      expect(readOnlyQueryViolation("mssql", `SELECT a FROM t WHERE x = ${q}`), q).toMatch(/forbidden/);
    }
    expect(validateSqlConfig(MS)).toEqual([]);
  });

  it("PostgreSQL tehlikeli fonksiyonlar ve yorumlar reddedilir; COMMENT sütunu geçer", () => {
    expect(readOnlyQueryViolation("postgres", "SELECT pg_read_file('/etc/passwd')")).toMatch(/forbidden/);
    expect(readOnlyQueryViolation("postgres", "SELECT dblink('x','y')")).toMatch(/forbidden/);
    expect(readOnlyQueryViolation("postgres", "SELECT 1 /* x */")).toBe("comment");
    expect(readOnlyQueryViolation("postgres", "SELECT id, comment FROM t WHERE note = 'SET x'")).toBeNull();
    expect(validateSqlConfig({ ...PG, query: "SELECT pg_sleep(100)" }).join(" ")).toMatch(/salt-okunur güvenlik/);
  });

  it("MySQL dosya/gecikme fonksiyonları, # yorum ve ters bölü reddedilir", () => {
    expect(readOnlyQueryViolation("mysql", "SELECT * FROM t INTO OUTFILE '/tmp/x'")).toMatch(/forbidden/);
    expect(readOnlyQueryViolation("mysql", "SELECT SLEEP(10)")).toMatch(/forbidden/);
    expect(readOnlyQueryViolation("mysql", "SELECT GET_LOCK('a',1)")).toMatch(/forbidden/);
    expect(readOnlyQueryViolation("mysql", "SELECT 1 # x")).toBe("mysql_comment_or_escape");
    expect(readOnlyQueryViolation("mysql", "SELECT 'a\\'b'")).toBe("mysql_comment_or_escape");
    expect(readOnlyQueryViolation("mysql", "SELECT REPLACE(name,'a','b') FROM t")).toBeNull();
  });

  it("çalışma anında da doğrulanır: kaydedildikten sonra bozulan sorgu çalışmaz", async () => {
    process.env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS = "erp-db.internal";
    await expect(sqlAdapter.sync({ ...PG, query: "SELECT pg_read_file('x')" }, ctx())).rejects.toThrow(/salt-okunur güvenlik/);
    expect(m.client.connect).not.toHaveBeenCalled();
  });

  it("sonuç boyut tavanı aşılırsa senkron reddedilir ve ROLLBACK edilir", async () => {
    process.env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS = "erp-db.internal";
    const big = "x".repeat(1_000_000);
    m.client.query.mockImplementation(async (sql: string) =>
      sql.startsWith("SELECT * FROM (")
        ? { rows: Array.from({ length: 40 }, (_, i) => ({ id: i, name: big })), rowCount: 40 }
        : { rows: [], rowCount: 0 });
    await expect(sqlAdapter.sync(PG, ctx())).rejects.toThrow(/boyut sınırını/);
    expect(m.client.end).toHaveBeenCalled();
  });
});

describe("REST konnektörü: dış istekler", () => {
  it("sabitlenmiş istemci iç/metadata adreslerini ve GET dışı yöntemleri bağlantı kurmadan reddeder", async () => {
    await expect(fetchPinned("http://169.254.169.254/latest/meta-data")).rejects.toThrow(/SSRF|reddedildi/);
    await expect(fetchPinned("http://[::ffff:7f00:1]/")).rejects.toThrow();
    await expect(fetchPinned("https://example.com/", { method: "POST" })).rejects.toThrow(/GET/);
  });
});
