import { BlockList, isIP } from "net";
import { isBlockedIp } from "@/lib/net/ssrf";

/**
 * Ad-hoc SQL connector hedef politikası (P0.4).
 *
 * `/api/connectors/sql` geriye uyumluluk için açık kalır, ancak:
 * - `ABYS_SQL_ADHOC_CONNECTOR=disabled` ile operatör tarafından tamamen kapatılabilir
 *   (önerilen üretim ayarı; zamanlanmış SQL connector'ları etkilenmez).
 * - `ABYS_SQL_ADHOC_REQUIRE_SECRET_REF=1` ise istek gövdesinde açık bağlantı dizesi
 *   reddedilir; yalnızca connector sır politikasından geçen `connectionStringEnvVar`.
 * - Bağlantı dizesi yalnızca postgres:// olabilir; `host`, `hostaddr`, `options`,
 *   `service`, `passfile` gibi hedefi/oturumu değiştiren parametreler reddedilir
 *   (ör. `?host=/var/run/postgresql` ile unix soketine sapma).
 * - Host DNS ile çözülür; iç/özel/özel amaçlı adreslere yalnızca operatörün
 *   `ABYS_SQL_CONNECTOR_ALLOWED_HOSTS` listesi (host, host:port, IP veya CIDR) ile
 *   izin verilir. Bağlantı çözülen IP'ye sabitlenir (DNS rebinding koruması).
 */

type EnvLike = Record<string, string | undefined>;

export const SQL_ALLOWED_PARAMS = new Set(["sslmode", "application_name", "connect_timeout"]);

export interface SqlTarget {
  warnings?: string[];
  host: string;
  address: string;
  port: number;
  database: string;
  user?: string;
  password?: string;
  ssl: false | { rejectUnauthorized: boolean; servername?: string };
  label: string;
}

export type SqlTargetResult = { ok: true; target: SqlTarget } | { ok: false; reason: string };

/**
 * Zamanlanmış (scheduled) SQL connector host politikası.
 * - `enforce` (varsayılan): iç/özel adresler yalnızca ABYS_SQL_CONNECTOR_ALLOWED_HOSTS ile açılır.
 * - `warn`: geriye uyum geçişi; iç adres engellenmez, sonuçta uyarı döner.
 *   Mevcut iç ağ ERP bağlantıları allowlist'e eklenene kadar kullanılabilir (ABYS_SQL_CONNECTOR_HOST_POLICY=warn).
 */
export type SqlHostPolicy = "enforce" | "warn";

export function scheduledSqlHostPolicy(env: EnvLike = process.env): SqlHostPolicy {
  return env.ABYS_SQL_CONNECTOR_HOST_POLICY?.trim().toLowerCase() === "warn" ? "warn" : "enforce";
}

/** ABYS_SQL_CONNECTOR_REQUIRE_TLS=1: düz bağlantı ve sertifika doğrulamasız TLS reddedilir (varsayılan: yalnızca uyarı). */
export function sqlRequiresTls(env: EnvLike = process.env): boolean {
  return env.ABYS_SQL_CONNECTOR_REQUIRE_TLS === "1";
}

export function adhocSqlDisabled(env: EnvLike = process.env): boolean {
  return env.ABYS_SQL_ADHOC_CONNECTOR?.trim().toLowerCase() === "disabled";
}

export function adhocSqlRequiresSecretRef(env: EnvLike = process.env): boolean {
  return env.ABYS_SQL_ADHOC_REQUIRE_SECRET_REF === "1";
}

function hostAllowed(host: string, port: number, address: string, env: EnvLike): boolean {
  const entries = (env.ABYS_SQL_CONNECTOR_ALLOWED_HOSTS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  for (const entry of entries) {
    if (entry === host || entry === `${host}:${port}`) return true;
    const [net, prefixText] = entry.split("/");
    const family = isIP(net);
    if (!family) continue;
    const list = new BlockList();
    const type = family === 4 ? "ipv4" : "ipv6";
    if (prefixText !== undefined) {
      const prefix = Number(prefixText);
      if (!Number.isInteger(prefix)) continue;
      list.addSubnet(net, prefix, type);
    } else {
      list.addAddress(net, type);
    }
    if (isIP(address) && list.check(address, isIP(address) === 4 ? "ipv4" : "ipv6")) return true;
  }
  return false;
}

export type HostResolution =
  | { ok: true; address: string; warnings: string[] }
  | { ok: false; reason: string };

/** DNS çözümü + iç adres engeli + allowlist; çözülen ilk adresi döner (bağlantı bu adrese sabitlenir). */
export async function resolveHostForSql(
  host: string,
  port: number,
  resolveHost: (hostname: string) => Promise<string[]>,
  env: EnvLike = process.env,
  policy: SqlHostPolicy = "enforce"
): Promise<HostResolution> {
  let addresses: string[];
  try {
    addresses = isIP(host) ? [host] : await resolveHost(host);
  } catch {
    return { ok: false, reason: "dns_failed" };
  }
  if (addresses.length === 0) return { ok: false, reason: "dns_failed" };
  const warnings: string[] = [];
  for (const address of addresses) {
    if (isBlockedIp(address) && !hostAllowed(host, port, address, env)) {
      if (policy === "warn") {
        warnings.push(`SQL hedefi iç/özel adrese çözülüyor (${host}:${port}); ABYS_SQL_CONNECTOR_ALLOWED_HOSTS ile açıkça izinleyin.`);
      } else {
        return { ok: false, reason: "internal_host_not_allowlisted" };
      }
    }
  }
  return { ok: true, address: addresses[0], warnings };
}

export async function resolveSqlTarget(
  connectionString: string,
  resolveHost: (hostname: string) => Promise<string[]>,
  env: EnvLike = process.env,
  policy: SqlHostPolicy = "enforce"
): Promise<SqlTargetResult> {
  let url: URL;
  try {
    url = new URL(connectionString.trim());
  } catch {
    return { ok: false, reason: "invalid_connection_string" };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return { ok: false, reason: "postgres_only" };
  for (const key of url.searchParams.keys()) {
    if (!SQL_ALLOWED_PARAMS.has(key.toLowerCase())) return { ok: false, reason: `parameter_not_allowed:${key}` };
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return { ok: false, reason: "host_required" };
  const port = url.port ? Number(url.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, reason: "invalid_port" };

  const hostResult = await resolveHostForSql(host, port, resolveHost, env, policy);
  if (!hostResult.ok) return hostResult;
  const sslmode = url.searchParams.get("sslmode")?.toLowerCase();
  // node-postgres geleneği korunur: allow/prefer/require/verify-* sertifika doğrulamalı TLS;
  // yalnızca açık "disable" düz bağlantı, "no-verify" doğrulamasız TLS.
  const ssl: SqlTarget["ssl"] =
    !sslmode || sslmode === "disable"
      ? false
      : { rejectUnauthorized: sslmode !== "no-verify", ...(isIP(host) ? {} : { servername: host }) };
  const database = decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres";
  return {
    ok: true,
    target: {
      host,
      address: hostResult.address,
      port,
      database,
      ...(url.username ? { user: decodeURIComponent(url.username) } : {}),
      ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
      ssl,
      label: `${host}:${port}/${database}`,
      ...(hostResult.warnings.length ? { warnings: hostResult.warnings } : {}),
    },
  };
}

const MYSQL_ALLOWED_PARAMS = new Set(["charset", "timezone", "connecttimeout", "sslmode"]);

export interface MysqlTarget {
  host: string;
  address: string;
  port: number;
  database: string;
  user?: string;
  password?: string;
  ssl: undefined | { rejectUnauthorized: boolean; servername?: string };
  warnings: string[];
}

/** mysql:// bağlantı adresi için hedef çözümü (DNS sabitleme, host politikası, TLS semantiği). */
export async function resolveMysqlTarget(
  connectionString: string,
  resolveHost: (hostname: string) => Promise<string[]>,
  env: EnvLike = process.env,
  policy: SqlHostPolicy = "enforce"
): Promise<{ ok: true; target: MysqlTarget } | { ok: false; reason: string }> {
  let url: URL;
  try {
    url = new URL(connectionString.trim());
  } catch {
    return { ok: false, reason: "invalid_connection_string" };
  }
  if (url.protocol !== "mysql:") return { ok: false, reason: "mysql_only" };
  for (const key of url.searchParams.keys()) {
    if (!MYSQL_ALLOWED_PARAMS.has(key.toLowerCase())) return { ok: false, reason: `parameter_not_allowed:${key}` };
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return { ok: false, reason: "host_required" };
  const port = url.port ? Number(url.port) : 3306;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, reason: "invalid_port" };
  const hostResult = await resolveHostForSql(host, port, resolveHost, env, policy);
  if (!hostResult.ok) return hostResult;
  const sslmode = url.searchParams.get("sslmode")?.toLowerCase();
  const warnings = [...hostResult.warnings];
  let ssl: MysqlTarget["ssl"];
  if (!sslmode || sslmode === "disable" || sslmode === "disabled") {
    ssl = undefined;
    if (sqlRequiresTls(env)) return { ok: false, reason: "tls_required" };
    warnings.push("MySQL bağlantısı TLS kullanmıyor; sslmode=required ekleyin.");
  } else {
    ssl = { rejectUnauthorized: sslmode !== "no-verify", ...(isIP(host) ? {} : { servername: host }) };
    if (sslmode === "no-verify") {
      if (sqlRequiresTls(env)) return { ok: false, reason: "tls_verification_required" };
      warnings.push("MySQL TLS sertifika doğrulaması kapalı (sslmode=no-verify).");
    }
  }
  return {
    ok: true,
    target: {
      host,
      address: hostResult.address,
      port,
      database: decodeURIComponent(url.pathname.replace(/^\//, "")),
      ...(url.username ? { user: decodeURIComponent(url.username) } : {}),
      ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
      ssl,
      warnings,
    },
  };
}

export interface MssqlTarget {
  address: string;
  /** Açık port yoksa ve named instance varsa undefined (port ve instanceName birlikte verilemez). */
  port: number | undefined;
  instanceName?: string;
  host: string;
  warnings: string[];
}

/** mssql.ConnectionPool.parseConnectionString çıktısından host/port'u çözer ve politikayı uygular. */
export async function resolveMssqlTarget(
  parsed: { server?: string; port?: number; options?: { encrypt?: boolean | string; trustServerCertificate?: boolean | string; instanceName?: string } },
  resolveHost: (hostname: string) => Promise<string[]>,
  env: EnvLike = process.env,
  policy: SqlHostPolicy = "enforce"
): Promise<{ ok: true; target: MssqlTarget } | { ok: false; reason: string }> {
  const rawServer = (parsed.server ?? "").trim().replace(/^tcp:/i, "");
  // Named instance (host\\instance) için host kısmı çözülür; instance adı sürücüde kalır.
  const host = rawServer.split("\\")[0].replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return { ok: false, reason: "host_required" };
  // mssql ayrıştırıcısı instance adını options.instanceName'e taşır ve port'u 1433 varsayar;
  // instance varken açık (1433 dışı) port yoksa port verilmez (port ve instanceName birlikte kullanılmaz).
  const instanceName =
    parsed.options?.instanceName?.trim() || (rawServer.includes("\\") ? rawServer.split("\\").slice(1).join("\\") : undefined) || undefined;
  const port = instanceName && (parsed.port === undefined || parsed.port === 1433) ? undefined : (parsed.port ?? 1433);
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) return { ok: false, reason: "invalid_port" };
  const hostResult = await resolveHostForSql(host, port ?? 1433, resolveHost, env, policy);
  if (!hostResult.ok) return hostResult;
  const warnings = [...hostResult.warnings];
  const encrypt = parsed.options?.encrypt;
  const trust = parsed.options?.trustServerCertificate === true || parsed.options?.trustServerCertificate === "true";
  if (encrypt === false || encrypt === "false") {
    if (sqlRequiresTls(env)) return { ok: false, reason: "tls_required" };
    warnings.push("SQL Server bağlantısı şifreli değil; Encrypt=true kullanın.");
  } else if (trust) {
    if (sqlRequiresTls(env)) return { ok: false, reason: "tls_verification_required" };
    warnings.push("SQL Server sertifika doğrulaması kapalı (TrustServerCertificate=true).");
  }
  return { ok: true, target: { address: hostResult.address, port, host, warnings, ...(instanceName ? { instanceName } : {}) } };
}

export type SqlDriverKind = "postgres" | "mssql" | "mysql";

// Sütun adı olabilecek belirsiz sözcükler (COMMENT, LOCK, ANALYZE...) zamanlanmış konnektörde
// reddedilmez: READ ONLY transaction + SELECT-only kullanıcı bunları zaten etkisiz kılar.
const AMBIGUOUS_PG = /^(COMMENT|LOCK|CLUSTER|REFRESH|SECURITY|LOAD|IMPORT|DISCARD|LISTEN|NOTIFY|UNLISTEN|DEALLOCATE|REINDEX|UPSERT)$/i;
let pgScheduledForbidden: RegExp | null = null;
function pgForbiddenScheduled(): RegExp {
  if (pgScheduledForbidden) return pgScheduledForbidden;
  const inner = SQL_FORBIDDEN.source.replace(/^\\b\(/, "").replace(/\)\\b$/, "");
  const kept = inner.split("|").filter((part) => !AMBIGUOUS_PG.test(part));
  pgScheduledForbidden = new RegExp(`\\b(${kept.join("|")})\\b`, "i");
  return pgScheduledForbidden;
}
const MSSQL_FORBIDDEN =
  /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|DENY|EXEC|EXECUTE|XP_\w*|SP_\w*|OPENROWSET|OPENQUERY|OPENDATASOURCE|OPENXML|BULK|INTO|WAITFOR|SHUTDOWN|DBCC|RECONFIGURE|SET|USE|BACKUP|RESTORE|KILL|DECLARE|BEGIN|COMMIT|ROLLBACK|CHECKPOINT)\b/i;
const MYSQL_FORBIDDEN =
  /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|CALL|DO|EXECUTE|PREPARE|DEALLOCATE|HANDLER|SET|INTO|LOAD_FILE|LOAD|SLEEP|BENCHMARK|GET_LOCK|RELEASE_LOCK|IS_FREE_LOCK|IS_USED_LOCK|MASTER_POS_WAIT|SOURCE_POS_WAIT|SHUTDOWN|KILL|BEGIN|COMMIT|ROLLBACK)\b/i;

/**
 * Zamanlanmış connector sorgusu için dialect farkında salt-okunur denetim.
 * Döner: null (geçti) veya reddedilme nedeni.
 */
/** L-A / M-A: soyulmuş sorguda satır kilidi veya UESCAPE var mı (ad-hoc ve zamanlanmış yol ortak). */
export function hasRowLockOrEscape(stripped: string): boolean {
  return /\bFOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE|KEY\s+SHARE)\b|\bLOCK\s+IN\s+SHARE\s+MODE\b|\bUESCAPE\b/i.test(stripped);
}

export function readOnlyQueryViolation(driver: SqlDriverKind, query: string): string | null {
  const q = normalizeSqlQuery(query);
  if (driver === "mysql" && (q.includes("#") || q.includes("\\"))) return "mysql_comment_or_escape";
  const shape = checkSqlShape(q, driver);
  if (!shape.ok) return shape.reason;
  // `;` literal/tanımlayıcı dışında ikinci ifadedir (tek sondaki `;` yukarıda soyuldu).
  if (shape.stripped.includes(";")) return "semicolon";
  // L-A: satır kilidi alan okuma (FOR UPDATE / FOR SHARE / LOCK IN SHARE MODE) kaynak sistemi
  // bloklayabilir; UESCAPE yalnızca unicode kaçışıyla anlamlıdır (M-A).
  if (hasRowLockOrEscape(shape.stripped)) return "row_lock_or_escape";
  const re = driver === "postgres" ? pgForbiddenScheduled() : driver === "mssql" ? MSSQL_FORBIDDEN : MYSQL_FORBIDDEN;
  const hit = shape.stripped.match(re);
  return hit ? `forbidden:${hit[0].toUpperCase()}` : null;
}

/**
 * Anahtar kelime ve fonksiyon reddi. READ ONLY transaction yazmayı zaten engeller;
 * bu liste ek olarak dosya okuma, dış bağlantı, oturum/sunucu yönetimi ve uzun
 * bekleme gibi salt-okunur işlemde bile tehlikeli çağrıları reddeder.
 */
export const SQL_FORBIDDEN =
  /\b(INSERT|UPDATE|DELETE|MERGE|UPSERT|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY|DO|CALL|EXECUTE|PREPARE|DEALLOCATE|LOCK|VACUUM|ANALYZE|CLUSTER|REINDEX|REFRESH|COMMENT|SECURITY|LISTEN|NOTIFY|UNLISTEN|SET|RESET|DISCARD|LOAD|IMPORT|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|INTO|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_ls_\w+|lo_import|lo_export|lo_\w+|dblink\w*|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_rotate_logfile|pg_sleep\w*|pg_notify|pg_advisory\w*|pg_try_advisory\w*|set_config|current_setting|query_to_xml\w*|xpath|pg_switch_wal|pg_create_\w+|pg_drop_\w+|pg_promote|txid_\w+|nextval|setval)\b/i;

export type SqlShapeCheck =
  | { ok: true; stripped: string }
  | { ok: false; reason: "comment" | "dollar_quote" | "unbalanced" | "unterminated" | "backslash" | "quoted_function" | "unicode_escape" | "backslash_in_literal" };

/**
 * Tek bir sondaki `;` (ve ardındaki boşluk) kaydetme ve çalışma anında aynı şekilde
 * soyulur; geri kalan her `;` reddedilir (bkz. readOnlyQueryViolation).
 */
export function normalizeSqlQuery(query: string): string {
  const q = query.trim();
  return q.endsWith(";") ? q.slice(0, -1).trimEnd() : q;
}

const IDENT_CHAR = /[A-Za-z0-9_$]/;

/**
 * Sorgu şekli denetimi (dialect farkında tokenizer). String literal ve tırnaklı
 * tanımlayıcıları DİALECT KURALLARIYLA ayıklar:
 * - postgres: '...' ('' kaçışı), E'...' (ters bölü + ''), U&'...', "ident" ("" kaçışı);
 *   $$/$tag$ dollar-quote reddedilir.
 * - mysql: '...' ve "..." (ters bölü + çift tırnak), `ident` (`` kaçışı);
 *   literal dışındaki ters bölü ve `#` reddedilir.
 * - mssql: '...' (''), [ident] (]] kaçışı), "ident" ("" kaçışı).
 * Kapanmamış her tırnak reddedilir. Yorumlar (`--`, `/*`) ve parantez dengesizliği
 * reddedilir; böylece sorgu `SELECT * FROM (<sorgu>) LIMIT n` sarmalayıcısından çıkamaz.
 * Ayıklanmış metin anahtar kelime denetimi için döner. Tırnaklı tanımlayıcı doğrudan
 * `(` ile çağrılıyorsa (`"pg_sleep"(1)`) içeriği denetim metninde korunur.
 */
export function checkSqlShape(query: string, dialect: SqlDriverKind = "postgres"): SqlShapeCheck {
  let out = "";
  let depth = 0;
  const n = query.length;

  // Başlangıç tırnağı start'ta; kapanış indeksini döner (-1: kapanmamış).
  const scan = (start: number, close: string, backslash: boolean): number => {
    let j = start + 1;
    for (;;) {
      if (j >= n) return -1;
      const ch = query[j];
      if (backslash && ch === "\\") { j += 2; continue; }
      if (ch === close) {
        if (query[j + 1] === close) { j += 2; continue; }
        return j;
      }
      j += 1;
    }
  };

  for (let i = 0; i < n; i++) {
    const c = query[i];
    const next = query[i + 1];
    if ((c === "-" && next === "-") || (c === "/" && next === "*") || (c === "*" && next === "/")) {
      return { ok: false, reason: "comment" };
    }
    if (dialect === "mysql" && c === "#") return { ok: false, reason: "comment" };
    if (dialect === "mysql" && c === "\\") return { ok: false, reason: "backslash" };
    if (dialect === "postgres" && c === "$" && /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.test(query.slice(i))) {
      return { ok: false, reason: "dollar_quote" };
    }

    let close: string | null = null;
    let backslash = false;
    let isIdent = false;
    if (c === "'") {
      close = "'";
      if (dialect === "mysql") backslash = true;
      else if (dialect === "postgres" && i >= 1 && /[eE]/.test(query[i - 1]) && (i < 2 || !IDENT_CHAR.test(query[i - 2]))) {
        backslash = true;
      }
    } else if (c === '"') {
      close = '"';
      if (dialect === "mysql") backslash = true;
      else isIdent = true;
    } else if (c === "`" && dialect === "mysql") {
      close = "`";
      isIdent = true;
    } else if (c === "[" && dialect === "mssql") {
      close = "]";
      isIdent = true;
    }

    if (close) {
      // M-A: PostgreSQL unicode kaçışlı literal/tanımlayıcı (U&'..', U&"..", UESCAPE ile
      // değiştirilebilir kaçış karakteri) içerik denetimini atlatabilir: tamamen reddedilir.
      if (dialect === "postgres" && i >= 2 && query[i - 1] === "&" && /[uU]/.test(query[i - 2])) {
        return { ok: false, reason: "unicode_escape" };
      }
      const end = scan(i, close, backslash);
      if (end < 0) return { ok: false, reason: "unterminated" };
      const content = query.slice(i + 1, end);
      // M-B: standard_conforming_strings=off sunucuda düz '..\..' literali farklı kapanır;
      // ayrıştırma farkı bırakmamak için düz PG literalinde ters bölü reddedilir.
      if (dialect === "postgres" && c === "'" && !backslash && content.includes("\\")) {
        return { ok: false, reason: "backslash_in_literal" };
      }
      if (isIdent || c === '"') {
        // Tırnaklı tanımlayıcı doğrudan fonksiyon çağrısıysa içerik denetlenir.
        if (/^\s*\(/.test(query.slice(end + 1))) {
          if (content.includes("\\")) return { ok: false, reason: "quoted_function" };
          out += ` ${content.split(close + close).join(close)} `;
        } else {
          out += ' "x" ';
        }
      } else {
        out += " '' ";
      }
      i = end;
      continue;
    }

    if (c === "(") depth += 1;
    if (c === ")") {
      depth -= 1;
      if (depth < 0) return { ok: false, reason: "unbalanced" };
    }
    out += c;
  }
  return depth === 0 ? { ok: true, stripped: out } : { ok: false, reason: "unbalanced" };
}
