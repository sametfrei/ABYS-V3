/**
 * Connector sır politikası (P0.3).
 *
 * Connector yapılandırması bir sırrın DEĞERİNİ değil, ortam değişkeni ADINI taşır.
 * Bu ad kullanıcı (data_admin) tarafından girildiği için keyfi bir süreç ortam
 * değişkenine (DATABASE_URL, EVREN_API_KEY, oturum sırları…) işaret edip onu dış
 * bir hedefe sızdırmak için kullanılabilir. Bu modül çözümlemeyi daraltır:
 *
 * 1. Çekirdek sır adları HER ZAMAN reddedilir (izin listesine eklense bile).
 * 2. Yalnızca `ABYS_CONN_` önekli adlar ya da operatörün açıkça izin verdiği
 *    eski adlar (`ABYS_CONNECTOR_SECRET_ALLOWLIST`, virgülle ayrılmış) çözülür.
 * 3. Kurum bağlama: `ABYS_CONNECTOR_SECRET_SCOPES="AD=orgId|orgId2,AD2=orgId"`.
 *    Varsayılan katıdır: bir ad yalnızca bağlandığı kurum(lar)da çözülür; bağlanmamış
 *    ad hiçbir kurumda çözülmez. Tek kiracılı kurulum bunu bilinçli olarak
 *    `ABYS_CONNECTOR_SECRET_STRICT_SCOPE=0` ile gevşetebilir.
 *
 * Reddedilen istek sır değerini asla döndürmez; hata mesajı yalnızca adı içerir.
 */

type EnvLike = Record<string, string | undefined>;

export const CONNECTOR_SECRET_PREFIX = "ABYS_CONN_";

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Çekirdek / platform sırları: connector üzerinden asla erişilemez. */
const CORE_EXACT = new Set([
  "DATABASE_URL",
  "PGPASSWORD",
  "PGUSER",
  "PGHOST",
  "PGDATABASE",
  "PATH",
  "HOME",
  "USER",
  "SHELL",
]);

const CORE_PREFIXES = [
  "ABYS_", // ABYS_CONN_ hariç tüm platform ayarları (ABYS_DATABASE_URL, ABYS_SCHEDULER_TOKEN, ABYS_SMOKE_DB_TOKEN…)
  "AUTH_",
  "SESSION_",
  "NEXTAUTH",
  "OIDC_",
  "EVREN_",
  "OPENAI",
  "ANTHROPIC",
  "GEMINI",
  "GOOGLE_",
  "OLLAMA_",
  "OPENROUTER",
  "AI_",
  "AWS_",
  "AZURE_",
  "GCP_",
  "NODE_",
  "NPM_",
  "NEXT_",
  "VERCEL",
  "PG",
  "MKK_",
  "TAIS_",
  "BITRIX24_",
  "SMTP_",
  "SENTRY",
  "GITHUB",
];

export type SecretPolicyDecision =
  | { allowed: true }
  | { allowed: false; reason: "invalid_name" | "core_secret" | "not_allowlisted" | "scope_denied" | "scope_required" };

function list(value: string | undefined): string[] {
  return (value ?? "").split(",").map((v) => v.trim()).filter(Boolean);
}

function scopes(env: EnvLike): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const entry of list(env.ABYS_CONNECTOR_SECRET_SCOPES)) {
    const [name, orgs] = entry.split("=");
    if (!name || !orgs) continue;
    map.set(name.trim(), new Set(orgs.split("|").map((o) => o.trim()).filter(Boolean)));
  }
  return map;
}

export function isCoreSecretName(name: string): boolean {
  const upper = name.toUpperCase();
  if (CORE_EXACT.has(upper)) return true;
  if (upper.startsWith(CONNECTOR_SECRET_PREFIX)) return false;
  return CORE_PREFIXES.some((prefix) => upper.startsWith(prefix));
}

export function evaluateConnectorSecret(
  name: string,
  orgId: string,
  env: EnvLike = process.env
): SecretPolicyDecision {
  if (typeof name !== "string" || !ENV_NAME.test(name)) return { allowed: false, reason: "invalid_name" };
  if (isCoreSecretName(name)) return { allowed: false, reason: "core_secret" };
  const prefixed = name.startsWith(CONNECTOR_SECRET_PREFIX);
  if (!prefixed && !list(env.ABYS_CONNECTOR_SECRET_ALLOWLIST).includes(name)) {
    return { allowed: false, reason: "not_allowlisted" };
  }
  const bound = scopes(env).get(name);
  if (bound) return bound.has(orgId) ? { allowed: true } : { allowed: false, reason: "scope_denied" };
  // Varsayılan katı: kuruma bağlanmamış sır hiçbir kurumda çözülmez (çapraz kiracı
  // erişimi kapalı). Tek kiracılı kurulum bilinçli olarak =0 ile gevşetebilir.
  if (env.ABYS_CONNECTOR_SECRET_STRICT_SCOPE?.trim() !== "0") return { allowed: false, reason: "scope_required" };
  return { allowed: true };
}

const REASON_TEXT: Record<Exclude<SecretPolicyDecision, { allowed: true }>["reason"], string> = {
  invalid_name: "geçersiz ortam değişkeni adı",
  core_secret: "platform sırrı connector'lara kapalıdır",
  not_allowlisted: `yalnızca ${CONNECTOR_SECRET_PREFIX}* adları veya ABYS_CONNECTOR_SECRET_ALLOWLIST içindeki adlar kullanılabilir`,
  scope_denied: "bu sır başka bir kuruma bağlı",
  scope_required: "sır bu kuruma bağlanmamış (ABYS_CONNECTOR_SECRET_SCOPES ile bağlayın)",
};

export class ConnectorSecretPolicyError extends Error {
  constructor(public readonly secretName: string, public readonly reason: keyof typeof REASON_TEXT) {
    super(`Connector sırrı reddedildi (${secretName}): ${REASON_TEXT[reason]}.`);
    this.name = "ConnectorSecretPolicyError";
  }
}

/** Politikayı uygulayan çözücü; reddedilen adlar için değer okumaz, hata atar. */
export function createPolicySecretResolver(orgId: string, env: EnvLike = process.env) {
  return (name: string): string | undefined => {
    const decision = evaluateConnectorSecret(name, orgId, env);
    if (!decision.allowed) throw new ConnectorSecretPolicyError(String(name), decision.reason);
    return env[name];
  };
}

/** Yapılandırma kaydı sırasında erken uyarı için: politika hatası metni ya da null. */
export function connectorSecretPolicyError(name: string | undefined, orgId: string, env: EnvLike = process.env): string | null {
  if (!name) return null;
  const decision = evaluateConnectorSecret(name, orgId, env);
  return decision.allowed ? null : new ConnectorSecretPolicyError(name, decision.reason).message;
}

const SECRET_NAME_FIELDS = ["secretEnvVar", "oauth2ClientIdEnvVar", "connectionStringEnvVar"] as const;

/** Bir connector yapılandırmasındaki tüm sır adlarını politikaya göre denetler. */
export function connectorConfigSecretErrors(config: unknown, orgId: string, env: EnvLike = process.env): string[] {
  if (!config || typeof config !== "object") return [];
  const record = config as Record<string, unknown>;
  const names: unknown[] = SECRET_NAME_FIELDS.map((field) => record[field]);
  // SOAP WS-Security UsernameToken: iç içe ortam değişkeni adları da aynı politikadan geçer.
  const wsSecurity = record.wsSecurity;
  if (wsSecurity && typeof wsSecurity === "object") {
    const nested = wsSecurity as Record<string, unknown>;
    names.push(nested.usernameEnvVar, nested.passwordEnvVar);
  }
  return names.flatMap((value) => {
    if (typeof value !== "string" || !value) return [];
    const error = connectorSecretPolicyError(value, orgId, env);
    return error ? [error] : [];
  });
}
