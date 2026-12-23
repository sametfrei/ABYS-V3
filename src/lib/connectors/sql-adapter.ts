import { Client, type QueryResultRow } from "pg";
import * as mssql from "mssql";
import * as mysql from "mysql2/promise";
import {
  type CanonicalEntity,
  type CanonicalRecord,
  type ConnectorAdapter,
  type ConnectorProbeResult,
  type SqlConnectorConfig,
  type SyncContext,
  type SyncOutcome,
  CANONICAL_ENTITY_NAMES,
} from "./types";
import { canonicalFieldName, validateCanonicalRecord } from "./contracts";
import { observeSourceSchema } from "./schema-discovery";
import {
  readOnlyQueryViolation,
  normalizeSqlQuery,
  checkSqlShape,
  resolveMssqlTarget,
  resolveMysqlTarget,
  resolveSqlTarget,
  scheduledSqlHostPolicy,
  sqlRequiresTls,
} from "./sql-target-policy";

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ENTITIES: readonly CanonicalEntity[] = CANONICAL_ENTITY_NAMES;
const QUERY_TIMEOUT_MS = 10_000;
/**
 * SQL Server sorgu süresi. ERP'ler genellikle eski donanımda çalışır ve tüm
 * geçmişi toplayan sorgular (stok bakiyesi) 10 sn'yi aşabilir. Okumalar kilit
 * almadığı için (aşağıda READ UNCOMMITTED) uzun süren bir okuma kasayı bekletmez.
 */
export const MSSQL_REQUEST_TIMEOUT_MS = 90_000;
/** Şema kilidi gibi nadir beklemelerde ABYS en fazla bu kadar bekler, sonra vazgeçer. */
export const MSSQL_LOCK_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_ROWS = 5_000;
/** Açıkça istenirse izin verilen en büyük satır sayısı (büyük ürün katalogları). */
const HARD_MAX_ROWS = 100_000;
/** Sonuç kümesi için yaklaşık bellek tavanı (JSON boyutu); aşılırsa senkron reddedilir. */
const MAX_RESULT_BYTES = 32 * 1024 * 1024;

type QueryOutput = { rows: SourceRow[]; rowCount: number; warnings: string[] };

function assertResultSize(rows: unknown[]): void {
  let size = 0;
  try {
    size = JSON.stringify(rows).length;
  } catch {
    size = Number.MAX_SAFE_INTEGER;
  }
  if (size > MAX_RESULT_BYTES) throw new Error("SQL sonucu boyut sınırını aştı (32MB); sorguyu daraltın.");
}

const TARGET_REASON: Record<string, string> = {
  internal_host_not_allowlisted: "SQL hedefi iç/özel ağda; ABYS_SQL_CONNECTOR_ALLOWED_HOSTS ile açıkça izinlenmelidir.",
  dns_failed: "SQL sunucusu adı çözümlenemedi.",
  tls_required: "ABYS_SQL_CONNECTOR_REQUIRE_TLS=1: şifreli (TLS) bağlantı gerekli.",
  tls_verification_required: "ABYS_SQL_CONNECTOR_REQUIRE_TLS=1: sertifika doğrulaması kapatılamaz.",
};

function targetError(reason: string): Error {
  if (reason.startsWith("parameter_not_allowed:")) {
    return new Error(`Bağlantı adresindeki '${reason.split(":")[1]}' parametresine izin verilmiyor.`);
  }
  return new Error(TARGET_REASON[reason] ?? `SQL hedefi reddedildi (${reason}).`);
}

type SourceRow = QueryResultRow & Record<string, unknown>;

function getPath(value: unknown, path: string): unknown {
  let current = value;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function primitive(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  return null;
}

function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value as string | number);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function checkpointPlaceholder(driver: SqlConnectorConfig["driver"]): RegExp {
  if (driver === "postgres") return /\$1(?!\d)/;
  if (driver === "mssql") return /@p1\b/i;
  return /\?/;
}

function hasCheckpointPlaceholder(driver: SqlConnectorConfig["driver"], query: string): boolean {
  return checkpointPlaceholder(driver).test(query);
}

export function validateSqlConfig(input: unknown): string[] {
  const errors: string[] = [];
  if (!input || typeof input !== "object") return ["SQL konfigürasyonu gerekli."];
  const config = input as Partial<SqlConnectorConfig>;
  if (config.kind !== "sql" || !["postgres", "mssql", "mysql"].includes(config.driver ?? "")) {
    errors.push("Desteklenen sürücüler PostgreSQL, Microsoft SQL Server ve MySQL'dir.");
  }
  if (!config.connectionStringEnvVar || !ENV_NAME.test(config.connectionStringEnvVar)) {
    errors.push("connectionStringEnvVar geçerli bir ortam değişkeni adı olmalı.");
  }
  const query = typeof config.query === "string" ? normalizeSqlQuery(config.query) : "";
  if (!query || query.length > 20_000) errors.push("SQL sorgusu 1–20000 karakter olmalı.");
  if (query && !/^SELECT\b/i.test(query)) {
    errors.push("Yalnızca SELECT sorguları kabul edilir.");
  }
  const driverKnown = ["postgres", "mssql", "mysql"].includes(config.driver ?? "");
  const shape = query && driverKnown ? checkSqlShape(query, config.driver as SqlConnectorConfig["driver"]) : null;
  // Kelime denetimi literal/tırnaklı tanımlayıcılardan arındırılmış metinde yapılır.
  const codeOnly = shape?.ok ? shape.stripped : query;
  if (query && (shape?.ok ? shape.stripped : query).includes(";")) errors.push("Tek bir SQL ifadesi kullanılmalı; noktalı virgül kabul edilmez.");
  if (/\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY|CALL|DO|VACUUM|ANALYZE|SET|RESET|PREPARE|EXECUTE|INTO\s+OUTFILE|INTO\s+DUMPFILE|LOAD_FILE|OPENROWSET|OPENQUERY|WAITFOR|XP_CMDSHELL|SLEEP|BENCHMARK)\b/i.test(codeOnly)) {
    errors.push("Yazma, dosya erişimi veya yönetim komutları içeren SQL sorguları kabul edilmez.");
  }
  if (query && ["postgres", "mssql", "mysql"].includes(config.driver ?? "")) {
    const violation = readOnlyQueryViolation(config.driver as SqlConnectorConfig["driver"], query);
    if (violation && violation !== "semicolon") {
      errors.push(`SQL sorgusu salt-okunur güvenlik denetiminden geçemedi (${violation}).`);
    }
  }
  if (config.driver === "mssql" && /^WITH\b/i.test(query)) {
    errors.push("SQL Server adaptörü şu anda doğrudan SELECT sorgusu bekliyor; CTE sorguları önce bir VIEW olarak tanımlanmalı.");
  }
  if (config.checkpointParam && query && !hasCheckpointPlaceholder(config.driver as SqlConnectorConfig["driver"], query)) {
    const marker = config.driver === "postgres" ? "$1" : config.driver === "mssql" ? "@p1" : "?";
    errors.push(`checkpointParam açıkken sorgu önceki senkron zamanını ${marker} parametresiyle kullanmalı.`);
  }
  if (!config.checkpointParam && query) {
    const hasMarker = config.driver === "postgres"
      ? /\$\d+/.test(query)
      : config.driver === "mssql"
        ? /@p1\b/i.test(query)
        : /\?/.test(query);
    if (hasMarker) errors.push("Parametreli sorgular için checkpointParam açılmalı.");
  }
  if (!config.entity || !ENTITIES.includes(config.entity)) errors.push("Geçerli bir kanonik varlık seçilmeli.");
  if (!config.idField || typeof config.idField !== "string") errors.push("idField gerekli.");
  if (config.checkpointField !== undefined) {
    if (typeof config.checkpointField !== "string" || !config.checkpointField.trim()) {
      errors.push("checkpointField boş olamaz.");
    } else if (!config.updatedAtField) {
      errors.push("checkpointField yalnızca updatedAtField (kayıt sürümü) ile birlikte kullanılabilir.");
    }
  }
  if (!config.fieldMap || typeof config.fieldMap !== "object" || Object.keys(config.fieldMap).length === 0) {
    errors.push("En az bir kanonik alan eşlemesi gerekli.");
  }
  for (const [field, label] of Object.entries(config.kpiFieldMap ?? {})) {
    if (!(field in (config.fieldMap ?? {}))) errors.push(`KPI alanı '${field}' fieldMap içinde olmalı.`);
    if (!label.trim() || label.length > 100) errors.push(`KPI etiketi '${field}' 1–100 karakter olmalı.`);
  }
  const canonical = new Set<string>();
  for (const field of Object.keys(config.fieldMap ?? {})) {
    const key = canonicalFieldName(config.entity as CanonicalEntity, field);
    if (canonical.has(key)) errors.push(`Birden fazla alan aynı kanonik alana ('${key}') eşleniyor.`);
    canonical.add(key);
  }
  if (config.maxRows !== undefined && (!Number.isInteger(config.maxRows) || config.maxRows < 1 || config.maxRows > HARD_MAX_ROWS)) {
    errors.push(`maxRows 1–${HARD_MAX_ROWS} arasında bir tam sayı olmalı.`);
  }
  return errors;
}

function sqlStatement(config: SqlConnectorConfig, maxRows: number): string {
  const query = normalizeSqlQuery(config.query);
  if (config.driver === "mssql") return `SELECT TOP (${maxRows}) * FROM (${query}) AS abys_source`;
  return `SELECT * FROM (${query}) AS abys_source LIMIT ${maxRows}`;
}

async function queryPostgres(
  config: SqlConnectorConfig,
  ctx: SyncContext,
  connectionString: string,
  statement: string
): Promise<QueryOutput> {
  const resolved = await resolveSqlTarget(connectionString, ctx.resolveHost, process.env, scheduledSqlHostPolicy());
  if (!resolved.ok) throw targetError(resolved.reason);
  const target = resolved.target;
  const warnings = [...(target.warnings ?? [])];
  if (target.ssl === false) {
    if (sqlRequiresTls()) throw targetError("tls_required");
    warnings.push("PostgreSQL bağlantısı TLS kullanmıyor; sslmode=require ekleyin.");
  } else if (!target.ssl.rejectUnauthorized) {
    if (sqlRequiresTls()) throw targetError("tls_verification_required");
    warnings.push("PostgreSQL TLS sertifika doğrulaması kapalı (sslmode=no-verify).");
  }
  // Bağlantı çözülen IP'ye sabitlenir (DNS rebinding); TLS doğrulaması özgün host adıyla yapılır.
  const client = new Client({
    host: target.address,
    port: target.port,
    database: target.database,
    user: target.user,
    password: target.password,
    ssl: target.ssl,
    connectionTimeoutMillis: QUERY_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    statement_timeout: QUERY_TIMEOUT_MS,
    application_name: "ABYS-readonly-connector",
  });
  let transactionStarted = false;
  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    transactionStarted = true;
    await client.query(`SET LOCAL statement_timeout = '${QUERY_TIMEOUT_MS}'`);
    const result = await client.query(statement, config.checkpointParam ? [ctx.checkpoint] : []);
    // Salt-okunur oturum: sonuç alındıktan sonra her zaman ROLLBACK.
    await client.query("ROLLBACK");
    transactionStarted = false;
    assertResultSize(result.rows);
    return { rows: result.rows as SourceRow[], rowCount: result.rowCount ?? result.rows.length, warnings };
  } catch (err) {
    if (transactionStarted) await client.query("ROLLBACK").catch(() => {});
    if (err instanceof Error && err.message.includes("boyut sınırını")) throw err;
    throw new Error("PostgreSQL bağlantısı veya salt-okunur sorgu başarısız oldu. Sunucu günlüğünü kontrol edin.");
  } finally {
    await client.end().catch(() => {});
  }
}

async function queryMysql(
  config: SqlConnectorConfig,
  ctx: SyncContext,
  connectionString: string,
  statement: string
): Promise<QueryOutput> {
  const resolved = await resolveMysqlTarget(connectionString, ctx.resolveHost, process.env, scheduledSqlHostPolicy());
  if (!resolved.ok) throw targetError(resolved.reason);
  const target = resolved.target;
  let connection: mysql.Connection | null = null;
  let transactionStarted = false;
  try {
    connection = await mysql.createConnection({
      host: target.address,
      port: target.port,
      user: target.user,
      password: target.password,
      database: target.database || undefined,
      ssl: target.ssl,
      connectTimeout: QUERY_TIMEOUT_MS,
      multipleStatements: false,
    });
    await connection.query("SET SESSION TRANSACTION READ ONLY");
    await connection.beginTransaction();
    transactionStarted = true;
    const [rows] = await connection.query(
      { sql: statement, timeout: QUERY_TIMEOUT_MS },
      config.checkpointParam ? [ctx.checkpoint] : []
    );
    if (!Array.isArray(rows)) throw new Error("Beklenmeyen MySQL sorgu sonucu.");
    await connection.rollback();
    transactionStarted = false;
    assertResultSize(rows);
    return { rows: rows as SourceRow[], rowCount: rows.length, warnings: target.warnings };
  } catch (err) {
    if (transactionStarted && connection) await connection.rollback().catch(() => {});
    if (err instanceof Error && err.message.includes("boyut sınırını")) throw err;
    throw new Error("MySQL bağlantısı veya salt-okunur sorgu başarısız oldu. Sunucu günlüğünü kontrol edin.");
  } finally {
    if (connection) await connection.end().catch(() => {});
  }
}

/** mssql havuz yapılandırması; named instance varsa port verilmez (port ve instanceName birlikte kullanılamaz). */
export function buildMssqlConfig(
  parsedConfig: ReturnType<typeof mssql.ConnectionPool.parseConnectionString>,
  target: { address: string; port: number | undefined },
  options: Record<string, unknown>
): mssql.config {
  const { port: _parsedPort, ...rest } = parsedConfig;
  void _parsedPort;
  return {
    ...rest,
    server: target.address,
    ...(target.port !== undefined ? { port: target.port } : {}),
    options,
    connectionTimeout: QUERY_TIMEOUT_MS,
    requestTimeout: MSSQL_REQUEST_TIMEOUT_MS,
    pool: { ...parsedConfig.pool, max: 1, min: 0 },
  } as mssql.config;
}

async function queryMssql(
  config: SqlConnectorConfig,
  ctx: SyncContext,
  connectionString: string,
  statement: string
): Promise<QueryOutput> {
  let parsedConfig: ReturnType<typeof mssql.ConnectionPool.parseConnectionString>;
  try {
    parsedConfig = mssql.ConnectionPool.parseConnectionString(connectionString);
  } catch {
    throw new Error("SQL Server bağlantı dizesi ayrıştırılamadı.");
  }
  const resolved = await resolveMssqlTarget(parsedConfig, ctx.resolveHost, process.env, scheduledSqlHostPolicy());
  if (!resolved.ok) throw targetError(resolved.reason);
  const target = resolved.target;
  let pool: mssql.ConnectionPool | null = null;
  let transaction: mssql.Transaction | null = null;
  let begun = false;
  try {
    const options = { ...(parsedConfig.options ?? {}) } as Record<string, unknown>;
    // TLS sertifika doğrulaması özgün host adıyla yapılır; bağlantı çözülen IP'ye sabitlenir.
    if (!/^[\d.:]+$/.test(target.host)) options.serverName = target.host;
    if (target.instanceName) options.instanceName = target.instanceName;
    pool = new mssql.ConnectionPool(buildMssqlConfig(parsedConfig, target, options));
    await pool.connect();
    // SQL Server işlem düzeyinde READ ONLY sunmaz: savunma = doğrulanmış tek SELECT
    // (checkSqlShape + T-SQL yasak listesi), her zaman ROLLBACK ve SELECT-only kullanıcı.
    //
    // Canlı ERP'yi asla bekletmemek için: okuma paylaşımlı kilit almaz (READ
    // UNCOMMITTED; büyük taramalar tablo kilidine yükselip kasadaki fiş kaydını
    // durduramaz), olası kilitlenmede kurban her zaman ABYS olur (DEADLOCK_PRIORITY
    // LOW) ve şema kilidi beklemesi sınırlıdır. Bedeli: o an yazılmakta olan bir
    // fiş bir tur eksik/fazla okunabilir; kontrol noktası örtüşmesi (-3 gün) ve
    // saatlik yeniden okuma bunu sonraki turda düzeltir.
    transaction = new mssql.Transaction(pool);
    await transaction.begin(mssql.ISOLATION_LEVEL.READ_UNCOMMITTED);
    begun = true;
    await new mssql.Request(transaction).query(
      `SET DEADLOCK_PRIORITY LOW; SET LOCK_TIMEOUT ${MSSQL_LOCK_TIMEOUT_MS};`
    );
    const request = new mssql.Request(transaction);
    if (config.checkpointParam) {
      request.input("p1", mssql.DateTime2, ctx.checkpoint ? new Date(ctx.checkpoint) : null);
    }
    const result = await request.query(statement);
    const rows = (result.recordset ?? []) as SourceRow[];
    await transaction.rollback();
    begun = false;
    assertResultSize(rows);
    return { rows, rowCount: rows.length, warnings: target.warnings };
  } catch (err) {
    if (begun && transaction) await transaction.rollback().catch(() => {});
    if (err instanceof Error && err.message.includes("boyut sınırını")) throw err;
    throw new Error("SQL Server bağlantısı veya salt-okunur sorgu başarısız oldu. Sunucu günlüğünü kontrol edin.");
  } finally {
    if (pool) await pool.close().catch(() => {});
  }
}

async function queryRows(
  config: SqlConnectorConfig,
  ctx: SyncContext,
  sample = false
): Promise<QueryOutput> {
  const connectionString = ctx.resolveSecret(config.connectionStringEnvVar);
  if (!connectionString) {
    throw new Error(`Veritabanı bağlantısı için ${config.connectionStringEnvVar} ayarlanmamış.`);
  }
  // Çalışma anı doğrulaması: kayıt sonrası değişen/elle düzenlenen konfigürasyona karşı.
  const violation = readOnlyQueryViolation(config.driver, config.query);
  if (violation) throw new Error(`SQL sorgusu salt-okunur güvenlik denetiminden geçemedi (${violation}).`);

  if (config.driver === "mysql") {
    // Hedef/TLS denetimi queryMysql içinde yapılır.
  } else if (config.driver === "mssql") {
    if (connectionString.length > 4_000 || !/^(Server|Data Source|Address|Addr|Network Address)\s*=/i.test(connectionString.trim())) {
      throw new Error("SQL Server bağlantısı geçerli bir Server= veya Data Source= bağlantı dizesi olmalı.");
    }
  } else {
    try {
      const parsed = new URL(connectionString);
      if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
        throw new Error("Bağlantı adresi postgres:// veya postgresql:// ile başlamalı.");
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Bağlantı adresi")) throw err;
      throw new Error("PostgreSQL bağlantı adresi geçerli bir URL değil.");
    }
  }

  const maxRows = sample
    ? Math.min(config.maxRows ?? DEFAULT_MAX_ROWS, 50)
    : (config.maxRows ?? DEFAULT_MAX_ROWS);
  const statement = sqlStatement(config, maxRows);
  if (config.driver === "postgres") return queryPostgres(config, ctx, connectionString, statement);
  if (config.driver === "mysql") return queryMysql(config, ctx, connectionString, statement);
  return queryMssql(config, ctx, connectionString, statement);
}

const FUTURE_TOLERANCE_MS = 36 * 60 * 60_000;

/**
 * Kontrol noktası gelecekte olamaz (saat dilimi payı hariç). Tarihi yanlış girilmiş bir
 * kayıt noktayı ileri taşırsa kaynak bir daha hiç okunmaz; böyle bir nokta yok sayılır.
 */
export function usableCheckpoint(value: string | null, now: number = Date.now()): string | null {
  return value !== null && Date.parse(value) > now + FUTURE_TOLERANCE_MS ? null : value;
}

/**
 * Kayıt yazmayan, tek seferlik okuma (mutabakat, tablo haritası). Eşitlemeyle aynı
 * hedef, salt okunurluk, kilit ve satır/boyut sınırı denetimlerinden geçer.
 */
export async function readSqlRows(
  source: Pick<SqlConnectorConfig, "driver" | "connectionStringEnvVar">,
  query: string,
  ctx: SyncContext,
  maxRows = HARD_MAX_ROWS
): Promise<Record<string, unknown>[]> {
  // Yalnızca bağlantı alınır: çağıran bütün bağlantı ayarını verir, checkpointParam gibi alanlar bu sorguya ait değildir.
  const { driver, connectionStringEnvVar } = source;
  const config: SqlConnectorConfig = { kind: "sql", driver, connectionStringEnvVar, query, maxRows, entity: "measurement", idField: "id", fieldMap: { id: "id" } };
  const errors = validateSqlConfig(config);
  if (errors.length) throw new Error(errors.join(" "));
  return (await queryRows(config, { ...ctx, checkpoint: null })).rows;
}

/** Satır tabanlı kaynaklar (SQL, dosya) için ortak eşleme ve sözleşme doğrulaması. */
export type RowMappingConfig = Pick<SqlConnectorConfig, "entity" | "idField" | "updatedAtField" | "fieldMap"> &
  Partial<Pick<SqlConnectorConfig, "checkpointField">>;

export function mapRows(
  config: RowMappingConfig,
  rows: Record<string, unknown>[]
): Pick<SyncOutcome, "records" | "skipped" | "rejected" | "checkpoint"> {
  const records: CanonicalRecord[] = [];
  const rejected: SyncOutcome["rejected"] = [];
  let skipped = 0;
  let checkpoint: string | null = null;

  for (const row of rows) {
    const externalIdRaw = getPath(row, config.idField);
    const externalId =
      typeof externalIdRaw === "string" || typeof externalIdRaw === "number"
        ? String(externalIdRaw)
        : null;
    if (!externalId) {
      rejected.push({
        entity: config.entity,
        sourceRef: null,
        code: "MISSING_EXTERNAL_ID",
        reason: `Kaynak satırın '${config.idField}' dış kimliği boş.`,
      });
      skipped++;
      continue;
    }

    const fields: CanonicalRecord["fields"] = {};
    let invalidField: string | null = null;
    for (const [canonical, sourcePath] of Object.entries(config.fieldMap)) {
      const value = getPath(row, sourcePath);
      if (value !== null && value !== undefined && typeof value === "object" && !(value instanceof Date)) {
        invalidField = canonical;
        break;
      }
      fields[canonical] = primitive(value);
    }
    if (invalidField) {
      rejected.push({
        entity: config.entity,
        sourceRef: externalId,
        code: "INVALID_FIELD_TYPE",
        reason: `'${invalidField}' alanı ilkel bir değer gerektiriyor.`,
      });
      skipped++;
      continue;
    }

    const updatedAtRaw = config.updatedAtField ? getPath(row, config.updatedAtField) : null;
    const sourceUpdatedAt = toIso(updatedAtRaw);
    if (updatedAtRaw !== null && updatedAtRaw !== undefined && sourceUpdatedAt === null) {
      rejected.push({
        entity: config.entity,
        sourceRef: externalId,
        code: "INVALID_SOURCE_UPDATED_AT",
        reason: `'${config.updatedAtField}' geçerli bir tarih değil.`,
      });
      skipped++;
      continue;
    }
    const checkpointValue = config.checkpointField ? toIso(getPath(row, config.checkpointField)) : sourceUpdatedAt;
    if (config.checkpointField && checkpointValue === null) {
      rejected.push({
        entity: config.entity,
        sourceRef: externalId,
        code: "INVALID_SOURCE_UPDATED_AT",
        reason: `'${config.checkpointField}' geçerli bir tarih değil.`,
      });
      skipped++;
      continue;
    }
    const usable = usableCheckpoint(checkpointValue);
    if (usable && (!checkpoint || usable > checkpoint)) checkpoint = usable;

    const validation = validateCanonicalRecord({
      entity: config.entity,
      externalId,
      sourceUpdatedAt,
      fields,
    });
    if (!validation.record) {
      rejected.push({
        entity: config.entity,
        sourceRef: externalId,
        code: validation.violations[0]?.code ?? "CONTRACT_VALIDATION_FAILED",
        reason: validation.violations.map((issue) => issue.message).join("; "),
      });
      skipped++;
      continue;
    }
    records.push(validation.record);
  }

  return { records, skipped, rejected, checkpoint };
}

function createSqlAdapter(id: string, driver: SqlConnectorConfig["driver"]): ConnectorAdapter {
  const validate = (rawConfig: unknown): string[] => {
    const errors = validateSqlConfig(rawConfig);
    if (rawConfig && typeof rawConfig === "object" && (rawConfig as Partial<SqlConnectorConfig>).driver !== driver) {
      errors.push(`Bu adaptör ${driver} sürücüsü için yapılandırılmalı.`);
    }
    return errors;
  };

  return {
    id,
    status: "ready",
    validate,

    async probe(rawConfig, ctx): Promise<ConnectorProbeResult> {
      const started = Date.now();
      try {
        const errors = validate(rawConfig);
        if (errors.length) throw new Error(errors.join("; "));
        if (!rawConfig || typeof rawConfig !== "object" || (rawConfig as Partial<SqlConnectorConfig>).kind !== "sql") {
          throw new Error("SQL konfigürasyonu bekleniyordu.");
        }
        const config = rawConfig as SqlConnectorConfig;
        const result = await queryRows(config, ctx, true);
        const observedFields = observeSourceSchema(result.rows);
        const observedPaths = new Set(observedFields.map((field) => field.path.replace(/\[\]$/, "")));
        const missingMappedFields = Object.entries(config.fieldMap)
          .filter(([, sourcePath]) => !observedPaths.has(sourcePath))
          .map(([canonical]) => canonical);
        const warnings = driver === "mssql"
          ? [
              "SQL Server bağlantısı salt-okunur veritabanı kullanıcısı gerektirir; sorgu kullanıcı yetkileriyle sınırlandırılır.",
              "SQL Server bağlantısında Encrypt=true ve TrustServerCertificate=false kullanılması önerilir.",
            ]
          : [
              "Bağlantı testi salt-okunur transaction içinde çalıştı; kaynak sisteme kayıt yazılmadı.",
              "Veritabanı kullanıcısına ayrıca SELECT yetkisi dışında yetki verilmemelidir.",
            ];
        return {
          ok: true,
          latencyMs: Date.now() - started,
          httpStatus: null,
          recordsSeen: result.rows.length,
          observedFields,
          missingMappedFields,
          warnings: [...warnings, ...result.warnings],
          error: null,
        };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - started,
          httpStatus: null,
          recordsSeen: 0,
          observedFields: [],
          missingMappedFields: [],
          warnings: [],
          error: err instanceof Error ? err.message : "SQL bağlantı testi başarısız oldu.",
        };
      }
    },

    async sync(rawConfig, rawCtx): Promise<SyncOutcome> {
      const ctx: SyncContext = { ...rawCtx, checkpoint: usableCheckpoint(rawCtx.checkpoint) };
      const errors = validate(rawConfig);
      if (errors.length) throw new Error(errors.join("; "));
      if (!rawConfig || typeof rawConfig !== "object" || (rawConfig as Partial<SqlConnectorConfig>).kind !== "sql") {
        throw new Error("SQL konfigürasyonu bekleniyordu.");
      }
      const config = rawConfig as SqlConnectorConfig;
      const result = await queryRows(config, ctx);
      const mapped = mapRows(config, result.rows);
      const maxRows = config.maxRows ?? DEFAULT_MAX_ROWS;
      const reachedLimit = result.rows.length >= maxRows;
      const candidateCheckpoint =
        mapped.checkpoint && (!ctx.checkpoint || mapped.checkpoint > ctx.checkpoint)
          ? mapped.checkpoint
          : ctx.checkpoint;
      // Sonuç kırpılmış olabilir: eksik satırları atlamamak için checkpoint ilerletilmez.
      const checkpoint = reachedLimit ? ctx.checkpoint : candidateCheckpoint;
      const readonlyWarning = driver === "mssql"
        ? "SQL Server için ayrıcalığı yalnızca SELECT olan veritabanı kullanıcısı zorunludur; uygulama işlem düzeyinde READ ONLY kipi sunmaz."
        : `${driver === "postgres" ? "PostgreSQL" : "MySQL"} kaynağı salt-okunur transaction içinde sorgulandı; ayrıca SELECT-only kullanıcı önerilir.`;
      return {
        ...mapped,
        pages: 1,
        readCount: result.rows.length,
        warnings: [
          readonlyWarning,
          ...result.warnings,
          ...(reachedLimit
            ? [`Sorgu ${maxRows} satır sınırına ulaştı; eksik kayıtları atlamamak için checkpoint ilerletilmedi. Veriyi daha küçük tarih aralıklarıyla içe aktarın.`]
            : []),
        ],
        checkpoint,
        sourceSchema: observeSourceSchema(result.rows.slice(0, 200)),
      };
    },
  };
}

export const sqlAdapter = createSqlAdapter("postgresql", "postgres");
export const sqlServerAdapter = createSqlAdapter("sqlserver", "mssql");
export const mysqlAdapter = createSqlAdapter("mysql", "mysql");
