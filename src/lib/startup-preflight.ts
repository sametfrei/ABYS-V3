import { isPublicDeployment } from "./auth/mfa-policy";

type StartupEnv = Record<string, string | undefined>;

const AI_POLICIES = new Set([
  "LOCAL_ONLY",
  "CLOUD_ALLOWED",
  "CLOUD_ONLY",
  "EVREN_ONLY",
  "OPENAI_COMPATIBLE",
  "DEMO_DETERMINISTIC",
]);

const OIDC_KEYS = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "OIDC_REDIRECT_URI"] as const;

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function validProductionTransport(url: URL, env: StartupEnv): boolean {
  return env.NODE_ENV !== "production" || url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

/**
 * Üretim sunucusu açılmadan önce açıkça seçilmiş yapılandırmaların tam olduğunu
 * doğrular. Sır değerlerini veya URL içeriğini hata metnine/loga eklemez.
 */
export function startupConfigurationErrors(env: StartupEnv): string[] {
  const errors: string[] = [];
  const configuredPolicy = env.AI_POLICY?.trim().toUpperCase();
  let effectivePolicy = configuredPolicy;

  if (configuredPolicy && !AI_POLICIES.has(configuredPolicy)) {
    errors.push("AI_POLICY desteklenmeyen bir değer; .env yapılandırmasını düzeltin.");
    effectivePolicy = undefined;
  } else if (!configuredPolicy) {
    const legacy = env.AI_PROVIDER?.trim();
    effectivePolicy = legacy === "gemini" ? "CLOUD_ONLY" : legacy === "auto" ? "CLOUD_ALLOWED" : "LOCAL_ONLY";
  }

  if ((effectivePolicy === "CLOUD_ONLY" || effectivePolicy === "CLOUD_ALLOWED") && !env.GEMINI_API_KEY?.trim()) {
    errors.push(`AI_POLICY=${effectivePolicy} seçildi ancak GEMINI_API_KEY tanımlı değil.`);
  }
  if (effectivePolicy === "DEMO_DETERMINISTIC" && env.ABYS_ALLOW_DEMO_AI !== "1") {
    errors.push("Üretimde DEMO_DETERMINISTIC kapalıdır; yalnızca bilinçli demo dağıtımı için ABYS_ALLOW_DEMO_AI=1 ayarlayın.");
  }
  if (effectivePolicy === "EVREN_ONLY" && !env.EVREN_API_KEY?.trim()) {
    errors.push("AI_POLICY=EVREN_ONLY seçildi ancak EVREN_API_KEY tanımlı değil.");
  }
  if (effectivePolicy === "EVREN_ONLY" && env.EVREN_BASE_URL?.trim()) {
    try {
      const url = new URL(env.EVREN_BASE_URL.trim());
      if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) {
        errors.push("EVREN_BASE_URL kullanıcı bilgisi içermeyen mutlak bir HTTP(S) adresi olmalı.");
      } else if (!validProductionTransport(url, env)) {
        errors.push("Üretimde uzak EVREN_BASE_URL HTTPS olmalı; HTTP yalnızca localhost/loopback için kullanılabilir.");
      }
    } catch {
      errors.push("EVREN_BASE_URL geçerli bir mutlak HTTP(S) adresi değil.");
    }
  }

  if (effectivePolicy === "OPENAI_COMPATIBLE") {
    if (!env.AI_OPENAI_BASE_URL?.trim()) {
      errors.push("AI_POLICY=OPENAI_COMPATIBLE seçildi ancak AI_OPENAI_BASE_URL tanımlı değil.");
    } else {
      try {
        const url = new URL(env.AI_OPENAI_BASE_URL.trim());
        if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) {
          errors.push("AI_OPENAI_BASE_URL mutlak bir HTTP(S) adresi olmalı; URL içine kullanıcı adı/parola yazılamaz.");
        } else if (!validProductionTransport(url, env)) {
          errors.push("Üretimde uzak AI_OPENAI_BASE_URL HTTPS olmalı; HTTP yalnızca localhost/loopback için kullanılabilir.");
        }
      } catch {
        errors.push("AI_OPENAI_BASE_URL geçerli bir mutlak HTTP(S) adresi değil.");
      }
    }
    if (!env.AI_OPENAI_MODEL?.trim()) {
      errors.push("AI_POLICY=OPENAI_COMPATIBLE seçildi ancak AI_OPENAI_MODEL tanımlı değil.");
    }
  }

  const dbBackend = env.ABYS_DB_BACKEND?.trim().toLowerCase();
  if (dbBackend && dbBackend !== "pglite" && dbBackend !== "postgres") {
    errors.push("ABYS_DB_BACKEND yalnızca pglite veya postgres olabilir.");
  }
  const databaseUrl = env.ABYS_DATABASE_URL?.trim() || env.DATABASE_URL?.trim();
  const postgresSelected = dbBackend === "postgres" || (!dbBackend && Boolean(databaseUrl));
  if (postgresSelected && !databaseUrl) {
    errors.push("PostgreSQL seçildi ancak ABYS_DATABASE_URL veya DATABASE_URL tanımlı değil.");
  } else if (postgresSelected && databaseUrl) {
    try {
      const url = new URL(databaseUrl);
      if (!(["postgres:", "postgresql:"].includes(url.protocol)) || !url.hostname || !url.username || !url.password) {
        errors.push("PostgreSQL bağlantı adresi geçerli postgresql:// kullanıcı:parola@host/db biçiminde olmalı.");
      }
    } catch {
      errors.push("PostgreSQL bağlantı adresi geçerli bir URL değil.");
    }
    if (env.NODE_ENV === "production" && env.PGSSLMODE?.trim().toLowerCase() !== "require") {
      errors.push("Üretimde yönetilen PostgreSQL için PGSSLMODE=require zorunludur.");
    }
    if (env.NODE_ENV === "production" && env.PGSSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() === "false") {
      errors.push("Üretimde PostgreSQL TLS sertifika doğrulaması kapatılamaz.");
    }
  }

  const migrationMode = env.ABYS_MIGRATION_MODE?.trim().toLowerCase();
  if (migrationMode && !["auto", "startup", "manual"].includes(migrationMode)) {
    errors.push("ABYS_MIGRATION_MODE yalnızca auto, startup veya manual olabilir.");
  }

  const configuredOidcKeys = OIDC_KEYS.filter((key) => Boolean(env[key]?.trim()));
  if (configuredOidcKeys.length > 0 && configuredOidcKeys.length !== OIDC_KEYS.length) {
    const missing = OIDC_KEYS.filter((key) => !env[key]?.trim());
    errors.push(`OIDC yapılandırması eksik; şu değişkenler tanımlanmalı: ${missing.join(", ")}.`);
  } else if (configuredOidcKeys.length === OIDC_KEYS.length) {
    for (const key of ["OIDC_ISSUER", "OIDC_REDIRECT_URI"] as const) {
      try {
        const url = new URL(env[key]!.trim());
        if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) {
          errors.push(`${key} kullanıcı bilgisi içermeyen mutlak bir HTTP(S) adresi olmalı.`);
        } else if (!validProductionTransport(url, env)) {
          errors.push(`Üretimde uzak ${key} HTTPS olmalı; HTTP yalnızca localhost/loopback için kullanılabilir.`);
        }
      } catch {
        errors.push(`${key} geçerli bir mutlak HTTP(S) adresi değil.`);
      }
    }
  }

  const webhookKey = env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY?.trim();
  if (webhookKey && !/^[a-f0-9]{64}$/i.test(webhookKey)) {
    errors.push("ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY tam 32 baytlık hex anahtar (64 hex karakter) olmalı.");
  }

  const mfaKey = env.ABYS_MFA_ENCRYPTION_KEY?.trim();
  if (mfaKey && !/^[a-f0-9]{64}$/i.test(mfaKey)) {
    errors.push("ABYS_MFA_ENCRYPTION_KEY tam 32 baytlık hex anahtar (64 hex karakter) olmalı.");
  }

  // Genel adresi olan kurulum internete açıktır: eksik güvenlik ayarıyla açılmaz.
  if (env.NODE_ENV === "production" && isPublicDeployment(env)) {
    if ((env.ABYS_TRUSTED_ORIGINS ?? "").split(",").some((o) => /^http:\/\/(?!localhost\b|127\.0\.0\.1\b|\[::1\])/i.test(o.trim()))) {
      errors.push("ABYS_TRUSTED_ORIGINS genel adresleri https olmalı.");
    }
    if (env.AUTH_COOKIE_SECURE?.trim().toLowerCase() === "false") {
      errors.push("İnternete açık kurulumda AUTH_COOKIE_SECURE=false kullanılamaz.");
    }
    if (!["1", "true"].includes(env.ABYS_TRUST_PROXY?.trim().toLowerCase() ?? "")) {
      errors.push("İnternete açık kurulumda ABYS_TRUST_PROXY=1 zorunludur; yoksa giriş deneme sınırı tüm kullanıcılar için ortak olur.");
    }
    if (!mfaKey && !webhookKey) {
      errors.push("İnternete açık kurulumda iki adımlı doğrulama için ABYS_MFA_ENCRYPTION_KEY zorunludur (openssl rand -hex 32).");
    }
  }

  const bootstrapToken = env.ABYS_BOOTSTRAP_TOKEN?.trim();
  if (bootstrapToken && bootstrapToken.length < 32) {
    errors.push("ABYS_BOOTSTRAP_TOKEN en az 32 karakter olmalı.");
  }

  return errors;
}

export function assertStartupConfiguration(env: StartupEnv = process.env): void {
  const errors = startupConfigurationErrors(env);
  if (errors.length > 0) {
    throw new Error(
      `ABYS üretim yapılandırması geçersiz; sunucu güvenli biçimde başlatılmadı:\n- ${errors.join("\n- ")}`
    );
  }
}
