import { describe, expect, it } from "vitest";
import {
  ConnectorSecretPolicyError,
  connectorConfigSecretErrors,
  createPolicySecretResolver,
  evaluateConnectorSecret,
} from "../src/lib/connectors/secret-policy";
import { createConnectorSyncContext } from "../src/lib/connectors/context";

const ORG_A = "org-a";
const ORG_B = "org-b";

describe("P0.3 — connector sır politikası", () => {
  it.each([
    "DATABASE_URL", "ABYS_DATABASE_URL", "ABYS_SCHEDULER_TOKEN", "ABYS_SMOKE_DB_TOKEN", "EVREN_API_KEY",
    "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AUTH_SECRET", "SESSION_SECRET", "PGPASSWORD", "AI_POLICY",
    "MKK_API_PASSWORD", "TAIS_DEMO_ADMIN_PASSWORD", "AWS_SECRET_ACCESS_KEY", "PATH", "evren_api_key",
  ])("çekirdek sır %s izin listesine eklense bile reddedilir", (name) => {
    const env = { ABYS_CONNECTOR_SECRET_ALLOWLIST: name, [name]: "secret" };
    expect(evaluateConnectorSecret(name, ORG_A, env)).toEqual({ allowed: false, reason: "core_secret" });
    expect(() => createPolicySecretResolver(ORG_A, env)(name)).toThrow(ConnectorSecretPolicyError);
  });

  it("ABYS_CONN_ önekli bağlı adlar çözülür, değer hata mesajına asla girmez", () => {
    const env = { ABYS_CONN_ERP_TOKEN: "tok-123", EVREN_API_KEY: "very-secret", ABYS_CONNECTOR_SECRET_SCOPES: "ABYS_CONN_ERP_TOKEN=org-a" };
    const resolve = createPolicySecretResolver(ORG_A, env);
    expect(resolve("ABYS_CONN_ERP_TOKEN")).toBe("tok-123");
    try {
      resolve("EVREN_API_KEY");
      throw new Error("reddedilmeliydi");
    } catch (err) {
      expect(String(err)).not.toContain("very-secret");
    }
  });

  it("eski adlar yalnızca operatör izin listesiyle çözülür", () => {
    expect(evaluateConnectorSecret("ERP_TOKEN", ORG_A, {})).toEqual({ allowed: false, reason: "not_allowlisted" });
    expect(evaluateConnectorSecret("ERP_TOKEN", ORG_A, { ABYS_CONNECTOR_SECRET_ALLOWLIST: "X, ERP_TOKEN", ABYS_CONNECTOR_SECRET_SCOPES: "ERP_TOKEN=org-a" })).toEqual({ allowed: true });
  });

  it("kuruma bağlı sır başka kurum tarafından kullanılamaz", () => {
    const env = { ABYS_CONNECTOR_SECRET_SCOPES: "ABYS_CONN_ERP=org-a|org-c" };
    expect(evaluateConnectorSecret("ABYS_CONN_ERP", ORG_A, env)).toEqual({ allowed: true });
    expect(evaluateConnectorSecret("ABYS_CONN_ERP", ORG_B, env)).toEqual({ allowed: false, reason: "scope_denied" });
  });

  it("varsayılan katıdır: bağlanmamış ad hiçbir kurumda çözülmez (çapraz kiracı kapalı)", () => {
    expect(evaluateConnectorSecret("ABYS_CONN_ERP", ORG_A, {})).toEqual({ allowed: false, reason: "scope_required" });
    expect(evaluateConnectorSecret("ABYS_CONN_ERP", ORG_B, {})).toEqual({ allowed: false, reason: "scope_required" });
  });

  it("tek kiracılı kurulum bilinçli olarak gevşetebilir", () => {
    expect(evaluateConnectorSecret("ABYS_CONN_ERP", ORG_A, { ABYS_CONNECTOR_SECRET_STRICT_SCOPE: "0" })).toEqual({ allowed: true });
  });

  it("yapılandırmadaki tüm sır alanlarını denetler", () => {
    const errors = connectorConfigSecretErrors(
      { secretEnvVar: "ABYS_CONN_OK", oauth2ClientIdEnvVar: "DATABASE_URL", connectionStringEnvVar: "ERP_DB" },
      ORG_A,
      { ABYS_CONNECTOR_SECRET_SCOPES: "ABYS_CONN_OK=org-a" }
    );
    expect(errors).toHaveLength(2);
    expect(errors.join(" ")).toMatch(/DATABASE_URL/);
    expect(errors.join(" ")).toMatch(/ERP_DB/);
  });

  it("üretim senkron bağlamı politikayı uygular", () => {
    const ctx = createConnectorSyncContext({ orgId: ORG_A, id: "cfg-1" } as never, null);
    expect(() => ctx.resolveSecret("DATABASE_URL")).toThrow(ConnectorSecretPolicyError);
  });
});
