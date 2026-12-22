import { describe, expect, it } from "vitest";
import { startupConfigurationErrors } from "@/lib/startup-preflight";

describe("production startup configuration preflight", () => {
  it("allows a default local-only configuration with no optional integrations", () => {
    expect(startupConfigurationErrors({ NODE_ENV: "production" })).toEqual([]);
  });

  it("rejects an unknown explicit AI policy instead of silently falling back", () => {
    expect(startupConfigurationErrors({ AI_POLICY: "EVREN_ONT" })).toContain(
      "AI_POLICY desteklenmeyen bir değer; .env yapılandırmasını düzeltin."
    );
  });

  it("requires the credential for an explicitly selected cloud-only provider", () => {
    expect(startupConfigurationErrors({ AI_POLICY: "CLOUD_ONLY" })).toContain(
      "AI_POLICY=CLOUD_ONLY seçildi ancak GEMINI_API_KEY tanımlı değil."
    );
    expect(startupConfigurationErrors({ AI_POLICY: "CLOUD_ONLY", GEMINI_API_KEY: "configured" })).toEqual([]);
  });

  it("requires Gemini for the CLOUD_ALLOWED fallback path", () => {
    expect(startupConfigurationErrors({ AI_POLICY: "CLOUD_ALLOWED" })).toContain(
      "AI_POLICY=CLOUD_ALLOWED seçildi ancak GEMINI_API_KEY tanımlı değil."
    );
  });

  it("blocks deterministic demo AI in production unless explicitly opted in", () => {
    expect(startupConfigurationErrors({ AI_POLICY: "DEMO_DETERMINISTIC", NODE_ENV: "production" })).toContain(
      "Üretimde DEMO_DETERMINISTIC kapalıdır; yalnızca bilinçli demo dağıtımı için ABYS_ALLOW_DEMO_AI=1 ayarlayın."
    );
    expect(startupConfigurationErrors({ AI_POLICY: "DEMO_DETERMINISTIC", NODE_ENV: "production", ABYS_ALLOW_DEMO_AI: "1" })).toEqual([]);
  });

  it("rejects unknown database backends instead of silently falling back to PGlite", () => {
    expect(startupConfigurationErrors({ ABYS_DB_BACKEND: "postgress" })).toContain(
      "ABYS_DB_BACKEND yalnızca pglite veya postgres olabilir."
    );
  });

  it("requires a valid PostgreSQL URL and TLS in production", () => {
    expect(startupConfigurationErrors({ NODE_ENV: "production", ABYS_DB_BACKEND: "postgres" })).toContain(
      "PostgreSQL seçildi ancak ABYS_DATABASE_URL veya DATABASE_URL tanımlı değil."
    );
    const secure = {
      NODE_ENV: "production",
      ABYS_DB_BACKEND: "postgres",
      DATABASE_URL: "postgresql://abys:secret@db.example.com:5432/abys",
      PGSSLMODE: "require",
    };
    expect(startupConfigurationErrors(secure)).toEqual([]);
    expect(startupConfigurationErrors({ ...secure, PGSSLMODE: "disable" })).toContain(
      "Üretimde yönetilen PostgreSQL için PGSSLMODE=require zorunludur."
    );
    expect(startupConfigurationErrors({ ...secure, PGSSL_REJECT_UNAUTHORIZED: "false" })).toContain(
      "Üretimde PostgreSQL TLS sertifika doğrulaması kapatılamaz."
    );
  });

  it("requires EVREN credentials only when EVREN_ONLY is explicitly selected", () => {
    expect(startupConfigurationErrors({ AI_POLICY: "EVREN_ONLY" })).toContain(
      "AI_POLICY=EVREN_ONLY seçildi ancak EVREN_API_KEY tanımlı değil."
    );
    expect(startupConfigurationErrors({ AI_POLICY: "EVREN_ONLY", EVREN_API_KEY: "configured" })).toEqual([]);
  });

  it("requires both an absolute HTTP(S) endpoint and model for OpenAI-compatible mode", () => {
    expect(startupConfigurationErrors({ AI_POLICY: "OPENAI_COMPATIBLE" })).toEqual([
      "AI_POLICY=OPENAI_COMPATIBLE seçildi ancak AI_OPENAI_BASE_URL tanımlı değil.",
      "AI_POLICY=OPENAI_COMPATIBLE seçildi ancak AI_OPENAI_MODEL tanımlı değil.",
    ]);
    expect(startupConfigurationErrors({
      AI_POLICY: "OPENAI_COMPATIBLE",
      AI_OPENAI_BASE_URL: "https://llm.example/v1",
      AI_OPENAI_MODEL: "model-x",
    })).toEqual([]);
  });

  it("requires HTTPS for remote production AI and OIDC endpoints but permits local loopback", () => {
    expect(startupConfigurationErrors({
      NODE_ENV: "production",
      AI_POLICY: "OPENAI_COMPATIBLE",
      AI_OPENAI_BASE_URL: "http://llm.example/v1",
      AI_OPENAI_MODEL: "model-x",
    })).toContain("Üretimde uzak AI_OPENAI_BASE_URL HTTPS olmalı; HTTP yalnızca localhost/loopback için kullanılabilir.");
    expect(startupConfigurationErrors({
      NODE_ENV: "production",
      AI_POLICY: "OPENAI_COMPATIBLE",
      AI_OPENAI_BASE_URL: "http://127.0.0.1:11434/v1",
      AI_OPENAI_MODEL: "model-x",
    })).toEqual([]);
    expect(startupConfigurationErrors({
      NODE_ENV: "production",
      EVREN_API_KEY: "configured",
      AI_POLICY: "EVREN_ONLY",
      EVREN_BASE_URL: "http://evren.example/v1",
    })).toContain("Üretimde uzak EVREN_BASE_URL HTTPS olmalı; HTTP yalnızca localhost/loopback için kullanılabilir.");
    expect(startupConfigurationErrors({
      NODE_ENV: "production",
      OIDC_ISSUER: "http://idp.example",
      OIDC_CLIENT_ID: "abys",
      OIDC_CLIENT_SECRET: "secret",
      OIDC_REDIRECT_URI: "https://abys.example/api/auth/oidc/callback",
    })).toContain("Üretimde uzak OIDC_ISSUER HTTPS olmalı; HTTP yalnızca localhost/loopback için kullanılabilir.");
  });

  it("rejects credentials embedded in provider URLs", () => {
    expect(startupConfigurationErrors({
      AI_POLICY: "OPENAI_COMPATIBLE",
      AI_OPENAI_BASE_URL: "https://user:secret@llm.example/v1",
      AI_OPENAI_MODEL: "model-x",
    })).toContain("AI_OPENAI_BASE_URL mutlak bir HTTP(S) adresi olmalı; URL içine kullanıcı adı/parola yazılamaz.");
  });

  it("honors the legacy Gemini selector and its required credential", () => {
    expect(startupConfigurationErrors({ AI_PROVIDER: "gemini" })).toContain(
      "AI_POLICY=CLOUD_ONLY seçildi ancak GEMINI_API_KEY tanımlı değil."
    );
  });

  it("rejects misspelled migration modes instead of silently using auto", () => {
    expect(startupConfigurationErrors({ ABYS_MIGRATION_MODE: "stratup" })).toContain(
      "ABYS_MIGRATION_MODE yalnızca auto, startup veya manual olabilir."
    );
  });

  it("requires OIDC settings to be all present or all absent", () => {
    const errors = startupConfigurationErrors({ OIDC_ISSUER: "https://idp.example" });
    expect(errors).toEqual([
      "OIDC yapılandırması eksik; şu değişkenler tanımlanmalı: OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_REDIRECT_URI.",
    ]);
    expect(startupConfigurationErrors({
      OIDC_ISSUER: "https://idp.example",
      OIDC_CLIENT_ID: "abys",
      OIDC_CLIENT_SECRET: "secret",
      OIDC_REDIRECT_URI: "https://abys.example/api/auth/oidc/callback",
    })).toEqual([]);
  });

  it("validates webhook encryption and bootstrap secrets without echoing their values", () => {
    expect(startupConfigurationErrors({
      ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY: "not-a-hex-key",
      ABYS_BOOTSTRAP_TOKEN: "too-short",
    })).toEqual([
      "ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY tam 32 baytlık hex anahtar (64 hex karakter) olmalı.",
      "ABYS_BOOTSTRAP_TOKEN en az 32 karakter olmalı.",
    ]);
  });

  it("refuses a public deployment with missing security settings", () => {
    const base = { NODE_ENV: "production", ABYS_TRUSTED_ORIGINS: "https://abys.example.com" };
    const errors = startupConfigurationErrors({ ...base, AUTH_COOKIE_SECURE: "false" }).join("\n");
    expect(errors).toMatch(/AUTH_COOKIE_SECURE/);
    expect(errors).toMatch(/ABYS_TRUST_PROXY/);
    expect(errors).toMatch(/ABYS_MFA_ENCRYPTION_KEY/);
    expect(startupConfigurationErrors({ ...base, ABYS_TRUSTED_ORIGINS: "http://abys.example.com" }).join()).toMatch(/https/);
    expect(
      startupConfigurationErrors({ ...base, ABYS_TRUST_PROXY: "1", ABYS_MFA_ENCRYPTION_KEY: "ab".repeat(32) })
    ).toEqual([]);
    expect(startupConfigurationErrors({ NODE_ENV: "production", ABYS_TRUSTED_ORIGINS: "http://127.0.0.1:3100" })).toEqual([]);
  });
});
