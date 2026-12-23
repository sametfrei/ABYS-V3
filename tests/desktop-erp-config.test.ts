import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import mssql from "mssql";
import { describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const erp = req("../desktop/erp-config.cjs") as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const desktopConfig = req("../desktop/desktop-config.cjs") as any;
const root = path.resolve(__dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

describe("masaüstü ERP12 bağlantı yardımcıları", () => {
  it("SQL Server hizmet adlarından örnekleri çıkarır", () => {
    expect(erp.parseServiceNames("MSSQL$SQLR2\r\nMSSQLFDLauncher\r\nMSSQLSERVER\nMSSQL$X;Y\n")).toEqual([
      { service: "MSSQL$SQLR2", instance: "SQLR2" },
      { service: "MSSQLSERVER", instance: null },
    ]);
    expect(erp.localServerSpec("SQLR2")).toBe(".\\SQLR2");
    expect(erp.localServerSpec(null)).toBe(".");
  });

  it("hata günlüğünden dinlenen TCP portunu okur", () => {
    expect(erp.parseListeningPort("2026-12-08 Server Server is listening on [ 'any' <ipv4> 7506].")).toBe(7506);
    expect(erp.parseListeningPort("Server is listening on [ 'any' <ipv6> 7506].")).toBeNull();
    expect(erp.parseListeningPort("")).toBeNull();
  });

  it("veritabanı adlarını güvenle tırnaklar; enjeksiyonu reddeder", () => {
    expect(erp.quoteIdent("EYMEK2026")).toBe("[EYMEK2026]");
    expect(() => erp.quoteIdent("x]; DROP LOGIN sa; --")).toThrow();
    expect(() => erp.erp12TableCheckSql("a'b")).toThrow();
  });

  it("salt okunur giriş yalnızca db_datareader alır; yazma/yönetici yetkisi vermez", () => {
    const pw = erp.generatePassword(randomBytes);
    expect(pw).toMatch(/^[A-Za-z0-9]{20,}$/);
    const sql = erp.provisionReadOnlyLoginSql("EYMEK2026", pw);
    expect(sql).toContain("ALTER ROLE db_datareader ADD MEMBER abys_okuma");
    expect(sql).not.toMatch(/db_owner|db_datawriter|sysadmin|GRANT|INSERT|UPDATE |DELETE/i);
    expect(() => erp.provisionReadOnlyLoginSql("EYMEK2026", "kisa'")).toThrow();
  });

  it("mevcut okuma kullanıcısının fazladan yetkileri sayılır; kurulum bunu sağlamadan sonra denetler", () => {
    const sql = erp.extraPrivilegeCountSql("EYMEK2026");
    for (const view of ["sys.server_role_members", "sys.server_permissions", "sys.database_role_members", "sys.database_permissions"]) {
      expect(sql).toContain(view);
    }
    expect(sql).toContain("r.name <> 'db_datareader'");
    expect(sql).not.toMatch(/\b(REVOKE|DROP|ALTER|GRANT)\b/);
    expect(() => erp.extraPrivilegeCountSql("x]; DROP")).toThrow();
    const main = read("desktop/main.cjs");
    expect(main.indexOf("extraPrivilegeCountSql")).toBeGreaterThan(main.indexOf("provisionReadOnlyLoginSql(chosen.database"));
  });

  it("bağlantı dizesi mssql tarafından doğru ayrıştırılır (özel karakterli parola dahil)", () => {
    const base = { host: "127.0.0.1", instance: "SQLR2", database: "EYMEK2026", user: "abys_okuma" };
    const byPort = mssql.ConnectionPool.parseConnectionString(
      erp.buildConnectionString({ ...base, port: 7506, useInstanceName: false }, "Pa;ss}w0rd=")
    );
    expect(byPort).toMatchObject({ server: "127.0.0.1", port: 7506, database: "EYMEK2026", user: "abys_okuma", password: "Pa;ss}w0rd=" });
    expect(byPort.options).toMatchObject({ encrypt: false });
    const byName = mssql.ConnectionPool.parseConnectionString(
      erp.buildConnectionString({ ...base, port: null, useInstanceName: true }, "abc")
    );
    expect(byName.options).toMatchObject({ instanceName: "SQLR2" });
    const remote = mssql.ConnectionPool.parseConnectionString(
      erp.buildConnectionString({ ...base, host: "10.0.0.5", port: 1433, useInstanceName: false }, "abc")
    );
    expect(remote.options).toMatchObject({ encrypt: true, trustServerCertificate: false });
    expect(byPort.options).toMatchObject({ trustServerCertificate: true });
  });

  it("hizmet ortamı: kayıtlı ERP bağlantısı eski elle ayarlanmış değerlerin önüne geçer", () => {
    const stored = { host: "127.0.0.1", instance: "SQLR2", port: 7506, database: "EYMEK2026", user: "abys_okuma" };
    const erpEnv = erp.erpConfigToEnv(stored, "yeniParola123");
    const env = desktopConfig.buildServiceEnv({
      baseEnv: { ABYS_CONN_ERP12: "eski", ABYS_SQL_CONNECTOR_ALLOWED_HOSTS: "eski" },
      port: 1, dataDirectory: "/d", nodePath: "/n", config: {}, bootstrapToken: "t",
      erpEnv, desktopToken: "d".repeat(64),
    });
    expect(env.ABYS_CONN_ERP12).toContain("Password={yeniParola123}");
    expect(env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS).toBe("127.0.0.1");
    expect(env.ABYS_CONNECTOR_SECRET_STRICT_SCOPE).toBe("0");
    expect(env.ABYS_DESKTOP_TOKEN).toBe("d".repeat(64));
    expect(erp.erpConfigToEnv(stored, "")).toEqual({});
  });

  it("elle giriş doğrulanır; kayıt parolayı düz metin tutmaz", () => {
    expect(erp.validateManualErp({ database: "", user: "", password: "" }).errors).toMatchObject({
      port: "portOrInstanceRequired", database: "databaseInvalid", user: "userRequired", password: "passwordRequired",
    });
    const ok = erp.validateManualErp({ instance: "SQLR2", database: "EYMEK2026", user: "u", password: "p" });
    expect(ok.ok).toBe(true);
    expect(ok.config.useInstanceName).toBe(true);
    const record = erp.buildStoredErpConfig(ok.config, "ŞİFRELİ");
    expect(JSON.stringify(record)).not.toContain('"p"');
    expect(erp.parseStoredErpConfig(JSON.stringify(record))).toMatchObject({ database: "EYMEK2026", encryptedPassword: "ŞİFRELİ" });
    expect(erp.parseStoredErpConfig("{bozuk")).toBeNull();
  });

  it("birden fazla ERP12 veritabanında en güncel olanı seçer", () => {
    expect(erp.pickErp12Candidate([
      { instance: "A", database: "EYMEK2025", latest: "2025-12-31" },
      { instance: "A", database: "EYMEK2026", latest: "2026-12-07" },
    ]).database).toBe("EYMEK2026");
    expect(erp.pickErp12Candidate([])).toBeNull();
    // İki veritabanı da kullanılıyorsa tahmin edilmez; eski yıl veritabanı soru doğurmaz.
    const live = { instance: null, database: "MERKEZ", latest: "2026-12-20", recent: 900 };
    const copy = { instance: null, database: "DENEME", latest: "2026-12-18", recent: 3 };
    const old = { instance: null, database: "ERP2024", latest: "2024-12-31", recent: 0 };
    expect(erp.ambiguousErp12Candidates([copy, old, live]).map((c: { database: string }) => c.database)).toEqual(["MERKEZ", "DENEME"]);
    expect(erp.ambiguousErp12Candidates([old, live])).toEqual([]);
    expect(erp.ambiguousErp12Candidates([{ ...old, latest: "0000-00-00" }, { ...copy, latest: "0000-00-00" }])).toEqual([]);
    expect(erp.parseErp12Activity(" 2026-12-20|154 ")).toEqual({ latest: "2026-12-20", recent: 154 });
    expect(erp.parseErp12Activity(undefined)).toEqual({ latest: "0000-00-00", recent: 0 });
    expect(erp.erp12ActivitySql("DUKKAN")).toContain("[DUKKAN].dbo.FIS WHERE FIS_TARIHI < DATEADD(day, 1");
  });

  it("ana süreç: parola şifreli saklanır, komut satırına/günlüğe yazılmaz; IPC yalnızca kurulum penceresinden", () => {
    const main = read("desktop/main.cjs");
    const block = main.slice(main.indexOf("function erpConfigPath"), main.indexOf("function waitForExit"));
    expect(block).toContain("safeStorage.encryptString(password)");
    expect(block).toContain("event.sender !== window.webContents");
    expect(block).toContain("input: `${sql}\\nGO\\n`");
    expect(block).not.toMatch(/log\([^)]*\$\{[^}]*password/i);
    expect(block).not.toMatch(/"-Q"|"-P"/);
    expect(main).toContain("erpEnv: resolveErpEnv()");
    const preload = read("desktop/erp-setup-preload.cjs");
    expect(preload).not.toMatch(/token|password/i);
    const pkg = JSON.parse(read("package.json"));
    for (const f of ["desktop/erp-config.cjs", "desktop/erp-setup-preload.cjs", "desktop/erp-setup.html", "desktop/erp-setup.js"]) {
      expect(pkg.build.files).toContain(f);
    }
    expect(read("desktop/erp-setup.html")).toContain("Content-Security-Policy");
  });
});
