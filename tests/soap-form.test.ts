import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildSoapConfigPayload, type SoapFormInput } from "../src/lib/connectors/soap-form";
import { validateSoapConfig } from "../src/lib/connectors/soap-adapter";
import { t } from "../src/lib/i18n";

/** Konnektör ekranındaki SOAP formu: API gövdesi, ekran dallanması ve TR/EN metinleri. */

const ENV = { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "erp.example.com:443" };
const INPUT: SoapFormInput = {
  endpointUrl: "  https://erp.example.com/services/Customer.asmx ",
  soapVersion: "1.2",
  soapAction: "urn:erp/GetCustomers",
  operation: "GetCustomers",
  operationNamespace: "urn:erp:customers",
  responseElement: "",
  parametersText: '{ "Status": "active" }',
  authType: "basic",
  secretEnvVar: "ABYS_CONN_ERP_SOAP",
  apiKeyHeader: "X-Api-Key",
  entity: "customer",
  recordsPath: "Customers.Customer",
  idField: "@id",
  updatedAtField: "ChangedAt",
  updatedSinceParam: "",
  maxRecords: "500",
  fieldMap: { name: "Name" },
  kpiFieldMap: {},
  kpiObservedAtField: "",
};

describe("SOAP form gövdesi", () => {
  it("yalnızca kind:'soap' gövdesi üretir; sunucu doğrulamasından geçer; REST/hesaplanan/olay alanı yoktur", () => {
    const result = buildSoapConfigPayload(INPUT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config).toEqual({
      kind: "soap",
      endpointUrl: "https://erp.example.com/services/Customer.asmx",
      soapVersion: "1.2",
      soapAction: "urn:erp/GetCustomers",
      operation: "GetCustomers",
      operationNamespace: "urn:erp:customers",
      parameters: { Status: "active" },
      authType: "basic",
      secretEnvVar: "ABYS_CONN_ERP_SOAP",
      entity: "customer",
      recordsPath: "Customers.Customer",
      idField: "@id",
      updatedAtField: "ChangedAt",
      maxRecords: 500,
      fieldMap: { name: "Name" },
    });
    expect(validateSoapConfig(result.config, ENV)).toEqual([]);
    for (const key of ["baseUrl", "path", "pagination", "computedKpiMap", "eventTypeField", "apiKeyHeader"]) {
      expect(key in result.config, key).toBe(false);
    }
  });

  it("kimlik yoksa ortam değişkeni adı gönderilmez; api_key yalnızca X-* başlık adını taşır", () => {
    const none = buildSoapConfigPayload({ ...INPUT, authType: "none" });
    expect(none.ok && "secretEnvVar" in none.config).toBe(false);
    const key = buildSoapConfigPayload({ ...INPUT, authType: "api_key" });
    expect(key.ok && key.config.apiKeyHeader).toBe("X-Api-Key");
    expect(key.ok && validateSoapConfig(key.config, ENV)).toEqual([]);
  });

  it("geçersiz parametre JSON'u ve en fazla kayıt değeri yerelleştirilmiş hata anahtarı döndürür", () => {
    for (const parametersText of ["{bad", "[]", '{ "a": 1 }', "null"]) {
      expect(buildSoapConfigPayload({ ...INPUT, parametersText })).toEqual({ ok: false, errorKey: "connectors.soapParametersJsonInvalid" });
    }
    for (const maxRecords of ["0", "-2", "1.5", "abc"]) {
      expect(buildSoapConfigPayload({ ...INPUT, maxRecords })).toEqual({ ok: false, errorKey: "connectors.soapMaxRecordsInvalid" });
    }
    expect(buildSoapConfigPayload({ ...INPUT, parametersText: "{}" }).ok).toBe(true);
  });
});

describe("konnektör ekranı SOAP dallanması", () => {
  const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/connectors/page.tsx"), "utf8");
  it("REST formu açık sağlayıcı listesiyle açılır; SOAP ayrı daldır ve SOAP gövdesi form yardımcısından gelir", () => {
    expect(page).toContain('const isSoapSelected = selectedId === "soap-generic";');
    expect(page).toContain('const isRestSelected = REST_PROVIDER_IDS.has(selectedId ?? "");');
    expect(page).not.toMatch(/isRestSelected = !isSqlSelected && !isFileSelected/);
    expect(page).toMatch(/config: soapConfig\?\.ok\s*\?\s*soapConfig\.config/);
    expect(page).not.toContain('"soap-generic", "sap"');
  });
  it("SOAP seçiliyken hesaplanan KPI ve süreç olayı alanları gösterilmez; sır değeri alanı yoktur", () => {
    expect(page).toContain("{!isSoapSelected && <label");
    expect(page).toMatch(/\{!isSoapSelected && \(\s*<>\s*<input value=\{eventTypeField\}/);
    const soapBlock = page.slice(page.indexOf("{isSoapSelected && ("), page.indexOf('connectors.soapParametersLabel'));
    expect(soapBlock).not.toContain('type="password"');
    expect(soapBlock).toContain("connectors.soapNote");
  });
});

describe("SOAP form metinleri TR/EN", () => {
  const keys = [
    "connectors.soapNote",
    "connectors.soapEndpointLabel",
    "connectors.soapOperationPlaceholder",
    "connectors.soapAuthBasic",
    "connectors.soapAuthApiKey",
    "connectors.soapSecretEnvLabel",
    "connectors.soapParametersLabel",
    "connectors.soapParametersJsonInvalid",
    "connectors.soapMaxRecordsInvalid",
  ] as const;
  it("her anahtarın iki dilde ayrı metni var; not sınırları açıkça söyler", () => {
    for (const key of keys) {
      expect(t("tr", key), key).not.toBe(key);
      expect(t("en", key), key).not.toBe(key);
      expect(t("en", key), key).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
    }
    for (const locale of ["tr", "en"] as const) {
      const note = t(locale, "connectors.soapNote");
      expect(note).toContain("HTTPS");
      expect(note).toContain("ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS");
      expect(note).toMatch(/WSDL/);
      expect(note).toMatch(/WS-Security/);
    }
  });
});

describe("konnektör ekranı SQL formu TR/EN", () => {
  const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/connectors/page.tsx"), "utf8");
  const keys = ["connectors.sqlConnectionEnvLabel", "connectors.sqlQueryLabel", "connectors.sqlCheckpointHelp", "connectors.sqlSecurityHelp"] as const;
  it("SQL yardım metinleri ve alan etiketleri sözlükten gelir; sürücü adları ve yer tutucular korunur", () => {
    for (const key of keys) {
      expect(page, key).toContain(`t(locale, "${key}")`);
      expect(t("tr", key), key).not.toBe(key);
      expect(t("en", key), key).not.toBe(key);
      expect(t("en", key), key).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
    }
    for (const locale of ["tr", "en"] as const) {
      const help = t(locale, "connectors.sqlCheckpointHelp");
      for (const token of ["PostgreSQL $1", "SQL Server @p1", "MySQL ?"]) expect(help).toContain(token);
      expect(t(locale, "connectors.sqlSecurityHelp")).toContain("SELECT-only");
    }
    expect(page).not.toContain("Artımlı senkron: PostgreSQL");
    expect(page).not.toContain("Bağlantı bilgisi ABYS veritabanına kaydedilmez");
  });

  it("konnektör ekranında t() dışında Türkçe sabit metin kalmaz", () => {
    const literal = page
      .split("\n")
      .filter((line) => /[çğışöüÇĞİŞÖÜ]/.test(line))
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .filter((line) => !/t\(locale|formatMessage\(|t\(effectLocale/.test(line));
    expect(literal).toEqual([]);
  });
});
