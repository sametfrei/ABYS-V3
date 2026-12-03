import { describe, expect, it } from "vitest";
import mssql from "mssql";
import { buildMssqlConfig, validateSqlConfig } from "../src/lib/connectors/sql-adapter";
import {
  SQL_FORBIDDEN,
  checkSqlShape,
  readOnlyQueryViolation,
  resolveMssqlTarget,
} from "../src/lib/connectors/sql-target-policy";

const resolve = async () => ["93.184.216.34"];

describe("H2 — dialect farkında tokenizer: kaçış/tırnak atlatmaları", () => {
  it.each([
    ["postgres", "SELECT E'\\'' , pg_sleep(1) , E'\\''"],
    ["postgres", "SELECT e'\\'' , pg_sleep(1) , e'\\''"],
    ["postgres", "SELECT E'a''b\\'' , pg_sleep(1) , E'x'"],
    ["postgres", "SELECT $$x$$, pg_sleep(1)"],
    ["postgres", "SELECT $a1$x$a1$"],
    ["postgres", "SELECT 1 AS \"a'\", pg_sleep(1), 2 AS \"'b\""],
    ["postgres", "SELECT \"pg_sleep\"(1)"],
    ["postgres", "SELECT pg_catalog.\"pg_sleep\" (1)"],
    ["postgres", "SELECT U&\"pg\\005fsleep\"(1)"],
    ["postgres", "SELECT 1 AS \"a--b\" /* c */"],
    ["postgres", "SELECT 'unterminated"],
    ["postgres", "SELECT \"unterminated"],
    ["mysql", "SELECT 1 AS `x'`, SLEEP(5), 2 AS `'y`"],
    ["mysql", "SELECT 1 AS `a``'`, SLEEP(5), 2 AS `'`"],
    ["mysql", "SELECT 'a\\'', SLEEP(5), '\\''"],
    ["mysql", "SELECT 1 FROM t WHERE a = \\'"],
    ["mysql", "SELECT `unterminated"],
    ["mssql", "SELECT 1 AS [a'] INTO dbo.x FROM sys.objects AS [o']"],
    ["mssql", "SELECT 1 AS [a]]'] INTO dbo.x FROM sys.objects AS [o']"],
    ["mssql", "SELECT 1 AS [a] -- x"],
    ["mssql", "SELECT [unterminated"],
    ["mssql", "SELECT 1 AS \"a'\" INTO dbo.x FROM t AS \"o'\""],
  ] as const)("%s reddedilir: %s", (driver, q) => {
    expect(readOnlyQueryViolation(driver, q), q).not.toBeNull();
  });

  it("ardışık ifade (interior ;) reddedilir, tek sondaki ; soyulur", () => {
    expect(readOnlyQueryViolation("postgres", "SELECT 1; SELECT 2")).toBe("semicolon");
    expect(readOnlyQueryViolation("postgres", "SELECT 1;; ")).toBe("semicolon");
    expect(readOnlyQueryViolation("postgres", "SELECT 1 ;  ")).toBeNull();
    expect(readOnlyQueryViolation("mssql", "SELECT a FROM t;")).toBeNull();
  });

  it("validateSqlConfig ve çalışma anı sondaki ; konusunda aynı sonucu verir", () => {
    const cfg = {
      kind: "sql", driver: "postgres", connectionStringEnvVar: "X_URL", query: "SELECT id FROM t ;  ",
      entity: "account", idField: "id", fieldMap: { name: "n" },
    };
    expect(validateSqlConfig(cfg)).toEqual([]);
    expect(validateSqlConfig({ ...cfg, query: "SELECT 1; SELECT 2" }).join(" ")).toMatch(/noktalı virgül/);
    expect(validateSqlConfig({ ...cfg, query: "SELECT 'a;b' AS x" })).toEqual([]);
  });

  it("validateSqlConfig atlatma yüklerini reddeder", () => {
    const base = { kind: "sql", connectionStringEnvVar: "X_URL" };
    expect(validateSqlConfig({ ...base, driver: "postgres", query: "SELECT E'\\'' , pg_sleep(1) , E'\\''" }).length).toBeGreaterThan(0);
    expect(validateSqlConfig({ ...base, driver: "mysql", query: "SELECT 1 AS `x'`, SLEEP(5), 2 AS `'y`" }).length).toBeGreaterThan(0);
    expect(validateSqlConfig({ ...base, driver: "mssql", query: "SELECT 1 AS [a'] INTO dbo.x FROM sys.objects AS [o']" }).length).toBeGreaterThan(0);
  });

  it.each([
    ["postgres", "SELECT 'insert' AS note, \"delete\" FROM t"],
    ["postgres", "SELECT E'it\\'s a set' AS note FROM t WHERE a = 'x''y'"],
    ["postgres", "SELECT 'data' AS n, \"drop\" FROM \"my table\""],
    ["postgres", "SELECT \"a'b\" FROM t WHERE \"x\"\"y\" = 'SET'"],
    ["postgres", "SELECT upper(name) FROM t WHERE id = $1"],
    ["mysql", "SELECT `delete`, 'insert' AS note, \"set\" FROM `my``tab`"],
    ["mysql", "SELECT 'it''s' AS a, `a'b` FROM t"],
    ["mssql", "SELECT [delete], [a'b], 'into' AS n FROM [dbo].[my]]table]"],
    ["mssql", "SELECT 'insert' AS note, \"into\" FROM t"],
  ] as const)("%s olağan sorgu geçer: %s", (driver, q) => {
    expect(readOnlyQueryViolation(driver, q), q).toBeNull();
  });

  it("route yolu (postgres varsayılan dialect) E-string atlatmasını reddeder", () => {
    const shape = checkSqlShape("SELECT E'\\'' , pg_sleep(1) , E'\\''");
    expect(shape.ok && SQL_FORBIDDEN.test(shape.stripped)).toBe(true);
    const ok = checkSqlShape("SELECT 'insert' AS note, \"delete\" FROM t");
    expect(ok.ok && SQL_FORBIDDEN.test(ok.stripped)).toBe(false);
  });
});

describe("M1 — MSSQL named instance / port", () => {
  const build = async (conn: string) => {
    const parsed = mssql.ConnectionPool.parseConnectionString(conn);
    const r = await resolveMssqlTarget(parsed, resolve, {});
    if (!r.ok) throw new Error(r.reason);
    const options = { ...(parsed.options ?? {}) } as Record<string, unknown>;
    if (r.target.instanceName) options.instanceName = r.target.instanceName;
    options.serverName = r.target.host;
    return buildMssqlConfig(parsed, r.target, options);
  };

  it("Server=h\\inst: instanceName var, port yok, IP sabit", async () => {
    const cfg = await build("Server=db.example.com\\inst;User Id=u;Password=p;Database=d");
    expect(cfg.server).toBe("93.184.216.34");
    expect(cfg.options?.instanceName).toBe("inst");
    expect(cfg.options?.serverName).toBe("db.example.com");
    expect("port" in cfg).toBe(false);
  });

  it("Server=h,1500: açık port korunur", async () => {
    const cfg = await build("Server=db.example.com,1500;User Id=u;Password=p;Database=d");
    expect(cfg.port).toBe(1500);
    expect(cfg.options?.instanceName).toBeUndefined();
  });

  it("Server=h: varsayılan 1433", async () => {
    const cfg = await build("Server=db.example.com;User Id=u;Password=p;Database=d");
    expect(cfg.port).toBe(1433);
  });
});

describe("tur 2 bulguları: UESCAPE, düz literal ters bölü, satır kilidi", () => {
  it("M-A: PG unicode kaçışlı tanımlayıcı/literal reddedilir", async () => {
    const { readOnlyQueryViolation, checkSqlShape } = await import("../src/lib/connectors/sql-target-policy");
    for (const q of [
      `SELECT U&"pg!005fsleep" UESCAPE '!'(1)`,
      `SELECT U&"pg\\005fsleep"(1)`,
      `SELECT public.U&"x" FROM t`,
      `SELECT U&'d\\0061t\\+000061' AS v`,
    ]) {
      expect(readOnlyQueryViolation("postgres", q), q).not.toBeNull();
      expect(checkSqlShape(q).ok, q).toBe(false);
    }
  });
  it("M-B: düz PG literalinde ters bölü reddedilir; E'' literali çalışmaya devam eder", async () => {
    const { readOnlyQueryViolation } = await import("../src/lib/connectors/sql-target-policy");
    expect(readOnlyQueryViolation("postgres", `SELECT '\\' OR pg_sleep(1) --' AS x`)).not.toBeNull();
    expect(readOnlyQueryViolation("postgres", `SELECT 'a\\b' AS x`)).toBe("backslash_in_literal");
    expect(readOnlyQueryViolation("postgres", `SELECT E'a\\nb' AS x`)).toBeNull();
  });
  it("L-A: satır kilidi alan okumalar reddedilir; sütun adı olarak 'update' geçer", async () => {
    const { readOnlyQueryViolation } = await import("../src/lib/connectors/sql-target-policy");
    expect(readOnlyQueryViolation("postgres", "SELECT id FROM t FOR UPDATE")).not.toBeNull();
    expect(readOnlyQueryViolation("postgres", "SELECT id FROM t FOR NO KEY UPDATE")).not.toBeNull();
    expect(readOnlyQueryViolation("postgres", "SELECT id FROM t FOR SHARE")).not.toBeNull();
    expect(readOnlyQueryViolation("mysql", "SELECT id FROM t LOCK IN SHARE MODE")).not.toBeNull();
    expect(readOnlyQueryViolation("postgres", `SELECT "for update" AS note FROM t`)).toBeNull();
  });
});
