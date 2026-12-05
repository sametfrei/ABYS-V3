import {
  CANONICAL_ENTITY_NAMES,
  type CanonicalEntity,
  type ConnectorAdapter,
  type ConnectorConfig,
  type ConnectorProbeResult,
  type SoapConnectorConfig,
  type SyncContext,
  type SyncOutcome,
} from "./types";
import { validateOutboundUrl } from "../net/ssrf";
import { canonicalFieldName } from "./contracts";
import { observeSourceSchema } from "./schema-discovery";
import { mapRows } from "./sql-adapter";
import {
  SOAP11_ENVELOPE_NS,
  SOAP12_ENVELOPE_NS,
  SOAP_XML_LIMITS,
  SoapFaultError,
  SoapXmlError,
  elementToPlain,
  parseSoapDocument,
  readSoapBody,
  selectSoapRecords,
} from "./soap-xml";

/**
 * Genel SOAP RPC okuma adaptörü (WSDL içe aktarma yok).
 *
 * - Tek okuma operasyonu, sabit parametreler; sayfalama YOK. En fazla
 *   `maxRecords` kayıt; fazlası gelirse kırpılır, uyarı verilir ve checkpoint
 *   ilerletilmez (görülmeyen kayıt atlanmaz).
 * - Uç nokta: yalnızca HTTPS, kimliksiz URL, operatör allowlist'i
 *   (`ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS`) + SSRF/özel ağ denetimi; istek
 *   sabitlenmiş DNS ile, yönlendirme izlenmeden gönderilir.
 * - Yanıt: `soap-xml` fail-closed okuyucusu; Fault kayıt sayılmaz, senkronu
 *   başarısız kılar ve yeniden denenmez.
 * - Sırlar yalnızca ortam değişkeninden okunur; hata metinlerine başlık veya
 *   kimlik değeri yazılmaz.
 */

const FETCH_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;
const DEFAULT_MAX_RECORDS = 5_000;
const HARD_MAX_RECORDS = 20_000;
const MAX_PARAMETERS = 20;
const ENV_VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NCNAME = /^[A-Za-z_][A-Za-z0-9._-]{0,127}$/;
const READ_OPERATION = /^(Get|List|Read|Query|Search|Find|Fetch|Retrieve|Select|Export)/i;
/**
 * Salt-okunur korumanın ikinci katmanı: operasyon adı CamelCase/ayraç
 * parçalarına bölünür, herhangi bir parça yıkıcı/yazma fiiliyse reddedilir
 * (ör. GetAndDeleteOrders, ListUpdateQueue). Ad sezgiseldir, garanti değildir:
 * WSDL desteklenmez ve operasyon kullanıcının açık seçimidir; servis hesabı
 * yine de salt-okunur olmalıdır.
 */
const DESTRUCTIVE_VERBS = new Set([
  "delete", "remove", "insert", "update", "create", "write", "save", "submit", "cancel",
  "upsert", "modify", "purge", "drop", "patch", "replace", "merge", "execute", "approve",
  "post", "send", "set", "add", "put", "edit", "reset", "void", "reverse", "truncate",
]);

export function operationIsReadOnly(operation: string): boolean {
  if (!READ_OPERATION.test(operation)) return false;
  // Küçük harf içermeyen ad (ör. GETDELETE) parçalanamaz; belirsiz olduğu için reddedilir.
  if (!/[a-z]/.test(operation)) return false;
  // Büyük harf koşuları (ör. GetCUSTOMERDELETE) içinde ≥4 harfli yıkıcı fiil aranır.
  for (const run of operation.match(/[A-Z]{2,}/g) ?? []) {
    const lower = run.toLowerCase();
    if ([...DESTRUCTIVE_VERBS].some((verb) => verb.length >= 4 && lower.includes(verb))) return false;
  }
  const parts = operation
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s._-]+/)
    .map((part) => part.toLowerCase())
    .filter(Boolean);
  return !parts.some((part) => DESTRUCTIVE_VERBS.has(part));
}
/** API anahtarı yalnızca `X-` önekli özel başlıkta taşınır; yasak/hop-by-hop adlar ayrıca reddedilir. */
const API_KEY_HEADER = /^X-[A-Za-z0-9][A-Za-z0-9-]{0,61}$/i;
const FORBIDDEN_API_KEY_HEADER_PREFIX = /^x-(forwarded|real-ip|http-method|original|rewrite)/i;
const FORBIDDEN_API_KEY_HEADERS = new Set([
  "host",
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "content-length",
  "content-type",
  "soapaction",
  "connection",
  "keep-alive",
  "proxy-connection",
  "proxy-authenticate",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "accept",
]);
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const ENTITIES: readonly CanonicalEntity[] = CANONICAL_ENTITY_NAMES;

export const SOAP_ALLOWED_HOSTS_ENV = "ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS";

/**
 * Operatör allowlist'i: virgülle ayrılmış TAM `host:port` girdileri (joker yok).
 * URL'de port yazılmamışsa HTTPS varsayılanı 443 ile karşılaştırılır. Portsuz,
 * joker içeren veya biçimsiz girdi hiçbir hostu açmaz.
 */
export function soapHostAllowed(url: URL, env: Record<string, string | undefined> = process.env): boolean {
  const host = url.hostname.toLowerCase();
  const port = url.port || (url.protocol === "https:" ? "443" : "");
  if (!port) return false;
  const target = `${host}:${port}`;
  return (env[SOAP_ALLOWED_HOSTS_ENV] ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => /^[a-z0-9.-]+:[0-9]{1,5}$/.test(entry) && !entry.includes("*"))
    .includes(target);
}

function isAbsoluteUri(value: string): boolean {
  try {
    const url = new URL(value);
    return /^(https?|urn):$/.test(url.protocol);
  } catch {
    return false;
  }
}

export function validateSoapConfig(input: unknown, env: Record<string, string | undefined> = process.env): string[] {
  const errors: string[] = [];
  if (input === null || typeof input !== "object") return ["Konfigürasyon nesnesi gerekli."];
  const c = input as Partial<SoapConnectorConfig>;
  if (c.kind !== "soap") errors.push("kind 'soap' olmalı.");

  if (!c.endpointUrl || typeof c.endpointUrl !== "string") {
    errors.push("endpointUrl gerekli.");
  } else {
    try {
      const url = new URL(c.endpointUrl);
      if (url.protocol !== "https:") errors.push("SOAP uç noktası HTTPS olmalı.");
      if (url.username || url.password) errors.push("endpointUrl içinde kimlik bilgisi olamaz.");
      if (url.hash) errors.push("endpointUrl parça (#) içeremez.");
      if (!soapHostAllowed(url, env)) {
        errors.push(`SOAP uç nokta hostu ${SOAP_ALLOWED_HOSTS_ENV} içinde izinli değil.`);
      }
    } catch {
      errors.push("endpointUrl geçerli bir URL olmalı.");
    }
  }
  if (c.soapVersion !== "1.1" && c.soapVersion !== "1.2") errors.push("soapVersion '1.1' veya '1.2' olmalı.");
  if (c.soapAction !== undefined) {
    if (typeof c.soapAction !== "string" || c.soapAction.length > 500 || /["\r\n\u0000-\u001F\u007F]/.test(c.soapAction)) {
      errors.push("soapAction en fazla 500 karakter olmalı; tırnak veya kontrol karakteri içeremez.");
    }
  }
  if (typeof c.operation !== "string" || !NCNAME.test(c.operation)) {
    errors.push("operation geçerli bir XML yerel adı olmalı.");
  } else if (!operationIsReadOnly(c.operation)) {
    errors.push(
      "Yalnızca okuma operasyonları desteklenir: ad Get/List/Read/Query/Search/Find/Fetch/Retrieve/Select/Export ile başlamalı ve Delete/Update/Create/Save gibi yazma fiili içermemeli."
    );
  }
  if (typeof c.operationNamespace !== "string" || c.operationNamespace.length > 500 || !isAbsoluteUri(c.operationNamespace)) {
    errors.push("operationNamespace mutlak bir URI (http/https/urn) olmalı.");
  }
  if (c.responseElement !== undefined && (typeof c.responseElement !== "string" || !NCNAME.test(c.responseElement))) {
    errors.push("responseElement geçerli bir XML yerel adı olmalı.");
  }
  const parameters = c.parameters ?? {};
  if (typeof parameters !== "object" || Array.isArray(parameters)) {
    errors.push("parameters ad→değer nesnesi olmalı.");
  } else {
    const entries = Object.entries(parameters);
    if (entries.length > MAX_PARAMETERS) errors.push(`En fazla ${MAX_PARAMETERS} parametre tanımlanabilir.`);
    for (const [name, value] of entries) {
      if (!NCNAME.test(name)) errors.push(`Parametre adı '${name.slice(0, 40)}' geçerli bir XML yerel adı değil.`);
      if (typeof value !== "string" || value.length > 500) errors.push(`Parametre '${name.slice(0, 40)}' en fazla 500 karakterlik metin olmalı.`);
    }
    if (c.updatedSinceParam && c.updatedSinceParam in parameters) {
      errors.push("updatedSinceParam sabit parametrelerle aynı adı taşıyamaz.");
    }
  }
  if (c.updatedSinceParam !== undefined && (typeof c.updatedSinceParam !== "string" || !NCNAME.test(c.updatedSinceParam))) {
    errors.push("updatedSinceParam geçerli bir XML yerel adı olmalı.");
  }

  if (!["none", "basic", "bearer_token", "api_key"].includes(String(c.authType))) {
    errors.push("authType none, basic, bearer_token veya api_key olmalı.");
  } else if (c.authType !== "none") {
    if (!c.secretEnvVar || !ENV_VAR_NAME.test(c.secretEnvVar)) errors.push("secretEnvVar geçerli bir ortam değişkeni adı olmalı.");
  }
  if (c.authType === "api_key") {
    const header = c.apiKeyHeader ?? "";
    if (FORBIDDEN_API_KEY_HEADERS.has(header.toLowerCase())) {
      errors.push(`'${header}' başlığı API anahtarı için kullanılamaz.`);
    } else if (!API_KEY_HEADER.test(header)) {
      errors.push("apiKeyHeader yalnızca 'X-' önekli özel bir başlık adı olabilir.");
    } else if (FORBIDDEN_API_KEY_HEADER_PREFIX.test(header)) {
      errors.push(`'${header}' başlığı API anahtarı için kullanılamaz.`);
    }
  } else if (c.apiKeyHeader !== undefined) {
    errors.push("apiKeyHeader yalnızca api_key kimlik doğrulamasında kullanılır.");
  }

  if (!c.entity || !ENTITIES.includes(c.entity)) errors.push("Geçerli bir kanonik varlık seçin.");
  if (typeof c.recordsPath !== "string" || c.recordsPath.split(".").length > 10 || !c.recordsPath.split(".").every((part) => NCNAME.test(part))) {
    errors.push("recordsPath nokta ile ayrılmış XML yerel adları olmalı (en fazla 10 seviye).");
  }
  if (!c.idField || typeof c.idField !== "string") errors.push("idField gerekli.");
  if (!c.fieldMap || typeof c.fieldMap !== "object" || Object.keys(c.fieldMap).length === 0) {
    errors.push("En az bir alan eşlemesi gerekli.");
  } else {
    const canonicalKeys = new Map<string, string>();
    for (const [field, sourcePath] of Object.entries(c.fieldMap)) {
      if (typeof sourcePath !== "string" || sourcePath.length === 0 || sourcePath.length > 300) {
        errors.push(`'${field}' için kaynak yolu 1–300 karakter olmalı.`);
      }
      const canonical = canonicalFieldName(c.entity as CanonicalEntity, field);
      const previous = canonicalKeys.get(canonical);
      if (previous) errors.push(`'${previous}' ve '${field}' aynı kanonik alana ('${canonical}') eşleniyor.`);
      else canonicalKeys.set(canonical, field);
    }
  }
  for (const [field, label] of Object.entries(c.kpiFieldMap ?? {})) {
    if (!c.fieldMap || !(field in c.fieldMap)) errors.push(`KPI alanı '${field}' fieldMap içinde olmalı.`);
    if (typeof label !== "string" || !label.trim() || label.length > 100) errors.push(`KPI etiketi '${field}' için 1–100 karakter olmalı.`);
  }
  if (c.computedKpiMap && Object.keys(c.computedKpiMap).length > 0) {
    errors.push("Hesaplanan KPI eşlemesi SOAP konnektöründe henüz desteklenmez.");
  }
  if (c.eventTypeField || c.eventSubjectField || c.eventTimeField) {
    errors.push("Süreç olayı eşlemesi SOAP konnektöründe henüz desteklenmez.");
  }
  if (c.maxRecords !== undefined && (!Number.isInteger(c.maxRecords) || c.maxRecords < 1 || c.maxRecords > HARD_MAX_RECORDS)) {
    errors.push(`maxRecords 1–${HARD_MAX_RECORDS} arasında tam sayı olmalı.`);
  }
  return errors;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** İstek zarfı: yalnızca doğrulanmış yerel adlar ve kaçışlı metin değerleri. */
export function buildSoapEnvelope(config: SoapConnectorConfig, checkpoint: string | null): string {
  const envelopeNs = config.soapVersion === "1.1" ? SOAP11_ENVELOPE_NS : SOAP12_ENVELOPE_NS;
  const parameters: [string, string][] = Object.entries(config.parameters ?? {});
  if (config.updatedSinceParam && checkpoint) parameters.push([config.updatedSinceParam, checkpoint]);
  const body = parameters.map(([name, value]) => `<m:${name}>${escapeXml(value)}</m:${name}>`).join("");
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soap:Envelope xmlns:soap="${envelopeNs}"><soap:Body>` +
    `<m:${config.operation} xmlns:m="${escapeXml(config.operationNamespace)}">${body}</m:${config.operation}>` +
    `</soap:Body></soap:Envelope>`
  );
}

/** Başlıklar; kimlik bilgisi yalnızca Authorization (basic/bearer) veya izinli özel başlıkta (api_key). */
export function buildSoapHeaders(config: SoapConnectorConfig, ctx: Pick<SyncContext, "resolveSecret">): Record<string, string> {
  const headers: Record<string, string> =
    config.soapVersion === "1.1"
      ? { "Content-Type": "text/xml; charset=utf-8", Accept: "text/xml", SOAPAction: `"${config.soapAction ?? ""}"` }
      : {
          "Content-Type": `application/soap+xml; charset=utf-8${config.soapAction ? `; action="${config.soapAction}"` : ""}`,
          Accept: "application/soap+xml",
        };
  if (config.authType === "none") return headers;
  const secret = config.secretEnvVar ? ctx.resolveSecret(config.secretEnvVar) : undefined;
  if (!secret) {
    // Yalnızca ADI yazılır; değer hiçbir zaman hata metnine girmez.
    throw new Error(`Kimlik bilgisi bulunamadı: ${config.secretEnvVar ?? "(tanımsız)"} ortam değişkeni ayarlanmamış.`);
  }
  if (/[\r\n\u0000]/.test(secret)) throw new Error("Kimlik bilgisi geçersiz karakter içeriyor.");
  if (config.authType === "bearer_token") headers.Authorization = `Bearer ${secret}`;
  else if (config.authType === "basic") headers.Authorization = `Basic ${basicCredential(secret)}`;
  else headers[config.apiKeyHeader as string] = secret;
  return headers;
}

/**
 * Basic kimlik: sır `kullanıcı:parola` biçiminde olmalı; iki nokta yoksa veya
 * kullanıcı/parola boşsa reddedilir. Base64'e burada çevrilir (REST adaptörü
 * hazır kodlanmış değer bekler; SOAP bilinçli olarak ham çifti doğrular).
 */
function basicCredential(secret: string): string {
  const separator = secret.indexOf(":");
  if (separator <= 0 || separator === secret.length - 1) {
    throw new Error("Basic kimlik bilgisi 'kullanıcı:parola' biçiminde olmalı (boş kullanıcı veya parola kabul edilmez).");
  }
  return Buffer.from(secret, "utf-8").toString("base64");
}

/** Hata/Fault metninde sır veya Authorization değeri yankılanırsa maskeler. */
function redactSecrets(message: string, headers: Record<string, string>, config: SoapConnectorConfig): string {
  const sensitive = new Set<string>();
  const auth = headers.Authorization;
  if (auth) {
    sensitive.add(auth);
    sensitive.add(auth.replace(/^(Basic|Bearer) /, ""));
    if (auth.startsWith("Basic ")) {
      const pair = Buffer.from(auth.slice(6), "base64").toString("utf-8");
      const separator = pair.indexOf(":");
      sensitive.add(pair);
      sensitive.add(pair.slice(0, separator));
      sensitive.add(pair.slice(separator + 1));
    }
  }
  if (config.authType === "api_key" && config.apiKeyHeader && headers[config.apiKeyHeader]) {
    sensitive.add(headers[config.apiKeyHeader]);
  }
  let result = message;
  // Boş olmayan her değer maskelenir (kısa sırlar dahil); uzun olan önce değiştirilir.
  for (const value of [...sensitive].filter((item) => item.length > 0).sort((a, b) => b.length - a.length)) {
    result = result.split(value).join("[gizli]");
  }
  return result;
}

function contentTypeAllowed(value: string | null, version: SoapConnectorConfig["soapVersion"]): boolean {
  if (!value) return false;
  const [type, ...params] = value.split(";").map((part) => part.trim().toLowerCase());
  const accepted = version === "1.1" ? ["text/xml", "application/xml"] : ["application/soap+xml", "application/xml"];
  if (!accepted.includes(type)) return false;
  const charset = params.find((param) => param.startsWith("charset="));
  return !charset || charset.replace(/^charset=/, "").replace(/"/g, "") === "utf-8";
}

async function readBody(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > SOAP_XML_LIMITS.maxBytes) {
    throw new SoapXmlError("SOAP yanıtı 2MB sınırını aşıyor.");
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > SOAP_XML_LIMITS.maxBytes) throw new SoapXmlError("SOAP yanıtı 2MB sınırını aşıyor.");
  return bytes;
}

function faultFromErrorBody(bytes: Uint8Array, version: SoapConnectorConfig["soapVersion"]): SoapFaultError | null {
  try {
    const result = readSoapBody(parseSoapDocument(bytes), version);
    return result.kind === "fault" ? result.fault : null;
  } catch {
    return null;
  }
}

class NonRetryableError extends Error {}

/** Tek SOAP çağrısı: 429/502/503/504, zaman aşımı ve ağ hatasında en fazla 3 deneme. */
/**
 * Çağrı + yanıt okuma tek maskeleme sınırı içindedir: taşıma hatası, HTTP 500
 * Fault, HTTP 200 içindeki Fault, zarf/kayıt seçimi hataları ve yeniden deneme
 * uyarıları çağırana ulaşmadan sır yankılarından temizlenir.
 */
async function callSoap(
  config: SoapConnectorConfig,
  ctx: SyncContext,
  warnings: string[]
): Promise<{ status: number; rows: Record<string, unknown>[] }> {
  if (!soapHostAllowed(new URL(config.endpointUrl))) {
    throw new Error(`SOAP uç nokta hostu ${SOAP_ALLOWED_HOSTS_ENV} içinde izinli değil.`);
  }
  const { url } = await validateOutboundUrl(config.endpointUrl, ctx.resolveHost);
  if (url.protocol !== "https:") throw new Error("SOAP uç noktası HTTPS olmalı.");
  if (!ctx.fetchSoapImpl) throw new Error("SOAP istemcisi yapılandırılmadı.");
  const headers = buildSoapHeaders(config, ctx);
  const body = buildSoapEnvelope(config, ctx.checkpoint);
  const firstWarning = warnings.length;
  try {
    const { status, root } = await callSoapWithRetry(config, ctx, warnings, url, headers, body);
    return { status, rows: readRows(config, root) };
  } catch (err) {
    if (err instanceof SoapFaultError) {
      throw new SoapFaultError(redactSecrets(err.faultCode, headers, config), redactSecrets(err.faultString, headers, config));
    }
    if (err instanceof Error) {
      const redacted = redactSecrets(err.message, headers, config);
      if (redacted !== err.message) {
        const safe = err instanceof SoapXmlError ? new SoapXmlError(redacted) : new Error(redacted);
        safe.name = err.name;
        throw safe;
      }
    }
    throw err;
  } finally {
    // Yeniden deneme uyarıları da sonuç/çalıştırma kaydına girer; sır yankısı maskelenir.
    for (let i = firstWarning; i < warnings.length; i++) warnings[i] = redactSecrets(warnings[i], headers, config);
  }
}

async function callSoapWithRetry(
  config: SoapConnectorConfig,
  ctx: SyncContext,
  warnings: string[],
  url: URL,
  headers: Record<string, string>,
  body: string
): Promise<{ status: number; root: Element }> {
  if (!ctx.fetchSoapImpl) throw new Error("SOAP istemcisi yapılandırılmadı.");
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await ctx.fetchSoapImpl(url, {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.status >= 300 && res.status < 400) {
        throw new NonRetryableError("SOAP uç noktası yönlendirme döndürdü; güvenlik nedeniyle izlenmedi.");
      }
      if (res.status === 500) {
        // SOAP Fault genellikle HTTP 500 ile döner; Fault deterministik olduğundan yeniden denenmez.
        const fault = faultFromErrorBody(await readBody(res), config.soapVersion);
        if (fault) throw fault;
        throw new Error("Uzak sunucu hata döndü: 500");
      }
      if (RETRYABLE_STATUS.has(res.status)) throw new Error(`Uzak sunucu hata döndü: ${res.status}`);
      if (res.status === 401 || res.status === 403) {
        throw new NonRetryableError(`SOAP uç noktası kimlik doğrulamayı reddetti (HTTP ${res.status}).`);
      }
      if (!res.ok) throw new NonRetryableError(`Uzak sunucu hata döndü: ${res.status}`);
      if (!contentTypeAllowed(res.headers.get("content-type"), config.soapVersion)) {
        throw new NonRetryableError("SOAP yanıtının içerik türü beklenen XML türü değil.");
      }
      const root = parseSoapDocument(await readBody(res));
      return { status: res.status, root };
    } catch (err) {
      if (err instanceof SoapFaultError || err instanceof SoapXmlError || err instanceof NonRetryableError) throw err;
      lastError = err instanceof Error ? err : new Error("İstek başarısız oldu.");
      const retryable =
        lastError.name === "TimeoutError" ||
        lastError.name === "AbortError" ||
        lastError.name === "TypeError" ||
        /zaman aşımı/i.test(lastError.message) ||
        /hata döndü: (429|5\d\d)/.test(lastError.message);
      if (attempt < MAX_ATTEMPTS && retryable) {
        warnings.push(`Deneme ${attempt}: ${lastError.message.slice(0, 120)} (${url.hostname})`);
        await ctx.sleep(250 * 2 ** (attempt - 1));
        continue;
      }
      throw lastError;
    }
  }
  throw lastError ?? new Error("İstek başarısız oldu.");
}

function readRows(config: SoapConnectorConfig, root: Element): Record<string, unknown>[] {
  const result = readSoapBody(root, config.soapVersion);
  if (result.kind === "fault") throw result.fault;
  const elements = selectSoapRecords(result.response, config.responseElement ?? `${config.operation}Response`, config.recordsPath);
  return elements.map((element) => {
    const plain = elementToPlain(element);
    return plain !== null && typeof plain === "object" ? (plain as Record<string, unknown>) : { "#text": plain };
  });
}

function assertSoap(config: ConnectorConfig): SoapConnectorConfig {
  const errors = validateSoapConfig(config);
  if (errors.length > 0) throw new Error(errors.join("; "));
  return config as SoapConnectorConfig;
}

export const soapAdapter: ConnectorAdapter = {
  id: "soap-generic",
  status: "ready",

  validate(config: unknown): string[] {
    return validateSoapConfig(config);
  },

  async probe(rawConfig: ConnectorConfig, ctx: SyncContext): Promise<ConnectorProbeResult> {
    const started = Date.now();
    const warnings: string[] = [];
    try {
      const config = assertSoap(rawConfig);
      const { status, rows } = await callSoap(config, { ...ctx, checkpoint: null }, warnings);
      const observedFields = observeSourceSchema(rows.slice(0, 50));
      const paths = new Set(observedFields.map((field) => field.path.replace(/\[\]$/, "")));
      return {
        ok: true,
        latencyMs: Date.now() - started,
        httpStatus: status,
        recordsSeen: rows.length,
        observedFields,
        missingMappedFields: Object.entries(config.fieldMap)
          .filter(([, sourcePath]) => !paths.has(sourcePath))
          .map(([canonical]) => canonical),
        warnings,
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
        warnings,
        error: err instanceof Error ? err.message : "Bağlantı testi başarısız oldu.",
      };
    }
  },

  async sync(rawConfig: ConnectorConfig, ctx: SyncContext): Promise<SyncOutcome> {
    const config = assertSoap(rawConfig);
    const warnings: string[] = [];
    const { rows: allRows } = await callSoap(config, ctx, warnings);
    const maxRecords = Math.min(config.maxRecords ?? DEFAULT_MAX_RECORDS, HARD_MAX_RECORDS);
    const truncated = allRows.length > maxRecords;
    const rows = truncated ? allRows.slice(0, maxRecords) : allRows;
    if (truncated) {
      warnings.push(
        `Yanıt ${allRows.length} kayıt içeriyor; maxRecords (${maxRecords}) sınırında kırpıldı ve checkpoint ilerletilmedi.`
      );
    }
    const mapped = mapRows(config, rows);
    let checkpoint = ctx.checkpoint;
    if (!truncated && mapped.checkpoint && (!checkpoint || mapped.checkpoint > checkpoint)) checkpoint = mapped.checkpoint;
    return {
      records: mapped.records,
      pages: 1,
      readCount: allRows.length,
      skipped: mapped.skipped,
      warnings,
      checkpoint,
      sourceSchema: observeSourceSchema(rows.slice(0, 200)),
      rejected: mapped.rejected,
    };
  },
};
