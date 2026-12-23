"use strict";

/**
 * Masaüstü ERP12 (SQL Server) bağlantı yardımcıları — Electron'dan bağımsız, saf.
 * main.cjs tarafından kullanılır; vitest içinden createRequire ile test edilir.
 *
 * Otomatik kurulum aynı bilgisayardaki SQL Server'ı Windows oturumuyla (sqlcmd -E) bulur,
 * ERP12 veritabanını tablo adlarından tanır ve yalnızca db_datareader yetkili ayrı bir
 * giriş (abys_okuma) açar. Bu girişin parolası rastgele üretilir, yalnızca işletim
 * sistemi şifrelemesiyle (safeStorage/DPAPI) saklanır ve ekrana/günlüğe yazılmaz.
 */

const ERP12_REQUIRED_TABLES = ["STOK", "FIS", "FIS_DETAY", "FIS_TURU"];
const ERP_LOGIN = "abys_okuma";
const STORED_ERP_VERSION = 1;
const ERP_CONNECTION_ENV = "ABYS_CONN_ERP12";
const SQL_IDENT = /^[A-Za-z0-9_$#@][A-Za-z0-9_$#@ .-]{0,127}$/;

/** "MSSQL$SQLR2" → { service, instance: "SQLR2" }, "MSSQLSERVER" → varsayılan örnek. */
function parseServiceNames(text) {
  const out = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const name = raw.trim();
    if (name === "MSSQLSERVER") out.push({ service: name, instance: null });
    else if (/^MSSQL\$[A-Za-z0-9_]+$/.test(name)) out.push({ service: name, instance: name.slice(6) });
  }
  return out;
}

/** sqlcmd için yerel sunucu belirtimi (paylaşılan bellek; Windows oturumu). */
function localServerSpec(instance) {
  return instance ? `.\\${instance}` : ".";
}

/** sqlcmd -h -1 -W çıktısı: boş olmayan, kırpılmış satırlar. */
function outputLines(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^\(\d+ rows? affected\)$/i.test(l) && !/^Changed database context/i.test(l));
}

/** xp_readerrorlog "Server is listening on [ 'any' <ipv4> 7506]" → 7506. */
function parseListeningPort(text) {
  const match = /<ipv4>\s+(\d{1,5})\]/i.exec(String(text ?? ""));
  if (!match) return null;
  const port = Number(match[1]);
  return port > 0 && port < 65536 ? port : null;
}

/** [ad] biçiminde T-SQL tanımlayıcısı; yalnızca güvenli karakterler kabul edilir. */
function quoteIdent(name) {
  if (!SQL_IDENT.test(String(name ?? ""))) throw new Error(`Geçersiz veritabanı adı: ${name}`);
  return `[${String(name).replace(/]/g, "]]")}]`;
}

function erp12TableCheckSql(database) {
  const list = ERP12_REQUIRED_TABLES.map((t) => `'${t}'`).join(",");
  return `SET NOCOUNT ON; SELECT COUNT(*) FROM ${quoteIdent(database)}.INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME IN (${list})`;
}

const LIST_DATABASES_SQL = "SET NOCOUNT ON; SELECT name FROM sys.databases WHERE database_id > 4 AND state = 0 ORDER BY name";
const LISTENING_PORT_SQL = "SET NOCOUNT ON; EXEC xp_readerrorlog 0, 1, N'Server is listening on'";
const INTEGRATED_ONLY_SQL = "SET NOCOUNT ON; SELECT CAST(SERVERPROPERTY('IsIntegratedSecurityOnly') AS int)";

/**
 * Birden fazla ERP12 veritabanı varsa (ör. yıllara göre) en güncel fiş tarihli olan seçilir.
 * Bugünden ileri tarihli (yanlış girilmiş) fişler sayılmaz: eski bir veritabanındaki 2062
 * tarihli tek fiş onu "en güncel" göstermesin. Çıktı: "2026-12-20|son 30 gündeki fiş sayısı".
 */
function erp12ActivitySql(database) {
  return (
    "SET NOCOUNT ON; SELECT ISNULL(CONVERT(varchar(10), MAX(FIS_TARIHI), 120), '0000-00-00') + '|' + " +
    "CAST(ISNULL(SUM(CASE WHEN FIS_TARIHI >= DATEADD(day, -30, GETDATE()) THEN 1 ELSE 0 END), 0) AS varchar(12)) " +
    `FROM ${quoteIdent(database)}.dbo.FIS WHERE FIS_TARIHI < DATEADD(day, 1, CAST(GETDATE() AS date))`
  );
}

/** "2026-12-20|154" → { latest, recent }. */
function parseErp12Activity(line) {
  const m = /^(\d{4}-\d{2}-\d{2})\|(\d+)$/.exec(String(line ?? "").trim());
  return m ? { latest: m[1], recent: Number(m[2]) } : { latest: "0000-00-00", recent: 0 };
}

const AMBIGUOUS_DAYS = 7;

/** En güncel veritabanı: [{ instance, database, latest, recent }]. */
function pickErp12Candidate(candidates) {
  return [...candidates].sort((a, b) => String(b.latest).localeCompare(String(a.latest)) || (b.recent ?? 0) - (a.recent ?? 0))[0] || null;
}

/**
 * Birden fazla veritabanı da son günlerde kullanılıyorsa (iki şirket, deneme kopyası)
 * hangisinin doğru olduğu tahmin edilmez; kullanıcıya sorulacak liste döner, yoksa [].
 */
function ambiguousErp12Candidates(candidates) {
  const best = pickErp12Candidate(candidates);
  if (!best || best.latest === "0000-00-00") return [];
  const near = candidates.filter((c) => Date.parse(best.latest) - Date.parse(c.latest) <= AMBIGUOUS_DAYS * 86400000);
  return near.length > 1 ? near.sort((a, b) => (b.recent ?? 0) - (a.recent ?? 0)) : [];
}

const CAN_CREATE_LOGIN_SQL =
  "SET NOCOUNT ON; SELECT ISNULL(IS_SRVROLEMEMBER('sysadmin'),0) + ISNULL(IS_SRVROLEMEMBER('securityadmin'),0)";

/**
 * Salt okunur giriş: varsa parolası yenilenir, yoksa oluşturulur; yalnızca db_datareader.
 * Parola yalnızca harf/rakamdır (T-SQL ve bağlantı dizesinde kaçış gerekmez).
 */
function provisionReadOnlyLoginSql(database, password) {
  if (!/^[A-Za-z0-9]{16,128}$/.test(password)) throw new Error("Üretilen parola biçimi geçersiz.");
  const db = quoteIdent(database);
  return [
    "SET NOCOUNT ON;",
    `IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${ERP_LOGIN}')`,
    `  CREATE LOGIN ${ERP_LOGIN} WITH PASSWORD = N'${password}', CHECK_POLICY = ON, DEFAULT_DATABASE = ${db}`,
    `ELSE ALTER LOGIN ${ERP_LOGIN} WITH PASSWORD = N'${password}';`,
    `ALTER LOGIN ${ERP_LOGIN} ENABLE;`,
    `USE ${db};`,
    `IF USER_ID(N'${ERP_LOGIN}') IS NULL CREATE USER ${ERP_LOGIN} FOR LOGIN ${ERP_LOGIN};`,
    `ALTER ROLE db_datareader ADD MEMBER ${ERP_LOGIN};`,
  ].join(" ");
}

/**
 * abys_okuma girişinin okuma dışındaki yetkilerinin sayısı (sunucu rolü, sunucu izni,
 * db_datareader dışındaki veritabanı rolü, veritabanı izni). Hesap daha önce elle
 * oluşturulup fazladan yetki verilmişse kurulum durdurulur; yetkiler kendiliğinden
 * geri alınmaz (kurumun SQL yapılandırması değiştirilmez).
 */
function extraPrivilegeCountSql(database) {
  const db = quoteIdent(database);
  const me = `N'${ERP_LOGIN}'`;
  return [
    "SET NOCOUNT ON;",
    `USE ${db};`,
    "SELECT",
    `  (SELECT COUNT(*) FROM sys.server_role_members m JOIN sys.server_principals p ON p.principal_id = m.member_principal_id WHERE p.name = ${me})`,
    `  + (SELECT COUNT(*) FROM sys.server_permissions sp JOIN sys.server_principals p ON p.principal_id = sp.grantee_principal_id WHERE p.name = ${me} AND sp.state IN ('G', 'W') AND sp.permission_name <> 'CONNECT SQL')`,
    `  + (SELECT COUNT(*) FROM sys.database_role_members m JOIN sys.database_principals p ON p.principal_id = m.member_principal_id JOIN sys.database_principals r ON r.principal_id = m.role_principal_id WHERE p.name = ${me} AND r.name <> 'db_datareader')`,
    `  + (SELECT COUNT(*) FROM sys.database_permissions dp JOIN sys.database_principals p ON p.principal_id = dp.grantee_principal_id WHERE p.name = ${me} AND dp.state IN ('G', 'W') AND dp.permission_name <> 'CONNECT')`,
  ].join(" ");
}

/** Rastgele, harf/rakam parola (24 bayt). */
function generatePassword(randomBytes) {
  return randomBytes(24).toString("base64").replace(/[^A-Za-z0-9]/g, "") + "Ab7";
}

function braceValue(value) {
  return `{${String(value).replace(/}/g, "}}")}}`;
}

/**
 * Bağlantı dizesi. Adlı örnekte SQL Browser çalışıyorsa örnek adıyla (dinamik port
 * değişse de çalışır), değilse bulunan TCP portuyla bağlanılır. Şifreleme: aynı
 * bilgisayar içinde (127.0.0.1) eski SQL Server sürümleri TLS 1.2 desteklemediği için kapalı.
 */
function buildConnectionString(cfg, password) {
  const host = cfg.host || "127.0.0.1";
  const remote = !isLoopback(host);
  const server = cfg.instance && cfg.useInstanceName ? `${host}\\${cfg.instance}` : cfg.port ? `${host},${cfg.port}` : host;
  return [
    `Server=${server}`,
    `Database=${braceValue(cfg.database)}`,
    `User Id=${braceValue(cfg.user)}`,
    `Password=${braceValue(password)}`,
    // Aynı bilgisayar içinde (127.0.0.1) şifreleme kapalıdır. Uzak sunucuda bağlantı
    // şifrelenir ve sertifika doğrulanır (araya girme saldırısına karşı).
    `Encrypt=${remote ? "true" : "false"}`,
    `TrustServerCertificate=${remote ? "false" : "true"}`,
  ].join(";");
}

function isLoopback(host) {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

/** Hizmete aktarılacak ERP ortamı (parola yalnızca bellekte). */
function erpConfigToEnv(stored, password) {
  if (!stored || !password) return {};
  return {
    [ERP_CONNECTION_ENV]: buildConnectionString(stored, password),
    ABYS_SQL_CONNECTOR_ALLOWED_HOSTS: stored.host || "127.0.0.1",
    // Masaüstü tek kurumludur; bağlantı sırrı kurum kapsamına bağlanmaz.
    ABYS_CONNECTOR_SECRET_STRICT_SCOPE: "0",
  };
}

function validateManualErp(input) {
  const errors = {};
  const host = String(input?.host ?? "").trim() || "127.0.0.1";
  const instance = String(input?.instance ?? "").trim();
  const portText = String(input?.port ?? "").trim();
  const database = String(input?.database ?? "").trim();
  const user = String(input?.user ?? "").trim();
  const password = String(input?.password ?? "");
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) errors.host = "hostInvalid";
  if (instance && !/^[A-Za-z0-9_]{1,16}$/.test(instance)) errors.instance = "instanceInvalid";
  const port = portText ? Number(portText) : null;
  if (portText && !(Number.isInteger(port) && port > 0 && port < 65536)) errors.port = "portInvalid";
  if (!instance && !port) errors.port = "portOrInstanceRequired";
  if (!database || !SQL_IDENT.test(database)) errors.database = "databaseInvalid";
  if (!user || user.length > 128) errors.user = "userRequired";
  if (!password || password.length > 128) errors.password = "passwordRequired";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    config: { method: "manual", host, instance: instance || null, port, useInstanceName: Boolean(instance && !port), database, user },
    password,
  };
}

function buildStoredErpConfig(config, encryptedPasswordBase64, now = new Date()) {
  return {
    version: STORED_ERP_VERSION,
    erp: "erp12",
    method: config.method,
    host: config.host || "127.0.0.1",
    instance: config.instance || null,
    port: config.port || null,
    useInstanceName: Boolean(config.useInstanceName),
    database: config.database,
    user: config.user,
    encryptedPassword: encryptedPasswordBase64,
    updatedAt: now.toISOString(),
  };
}

function parseStoredErpConfig(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || raw.version !== STORED_ERP_VERSION || raw.erp !== "erp12") return null;
  if (typeof raw.database !== "string" || !SQL_IDENT.test(raw.database)) return null;
  if (typeof raw.user !== "string" || !raw.user) return null;
  if (typeof raw.encryptedPassword !== "string" || !raw.encryptedPassword) return null;
  if (!raw.instance && !raw.port) return null;
  return raw;
}

module.exports = {
  CAN_CREATE_LOGIN_SQL,
  ERP12_REQUIRED_TABLES,
  ERP_CONNECTION_ENV,
  ERP_LOGIN,
  INTEGRATED_ONLY_SQL,
  LISTENING_PORT_SQL,
  LIST_DATABASES_SQL,
  buildConnectionString,
  buildStoredErpConfig,
  ambiguousErp12Candidates,
  erp12ActivitySql,
  erp12TableCheckSql,
  erpConfigToEnv,
  extraPrivilegeCountSql,
  generatePassword,
  localServerSpec,
  outputLines,
  parseErp12Activity,
  parseListeningPort,
  parseServiceNames,
  parseStoredErpConfig,
  pickErp12Candidate,
  provisionReadOnlyLoginSql,
  quoteIdent,
  validateManualErp,
};
