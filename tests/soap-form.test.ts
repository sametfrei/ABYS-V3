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

describe("SOAP form sayfalama alanları", () => {
  it("sayfa numarası: pagination + maxPages gövdeye girer, boş sayfa boyutu parametresi atılır, sunucu doğrular", () => {
    const result = buildSoapConfigPayload({
      ...INPUT,
      paginationType: "page",
      pageParam: " PageNumber ",
      pageSizeParam: " ",
      pageSize: "250",
      maxPages: "20",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.pagination).toEqual({ type: "page", pageParam: "PageNumber", pageSize: 250 });
    expect(result.config.maxPages).toBe(20);
    expect(validateSoapConfig(result.config, ENV)).toEqual([]);
    const withSizeParam = buildSoapConfigPayload({ ...INPUT, paginationType: "page", pageParam: "P", pageSizeParam: "Size", pageSize: "10" });
    expect(withSizeParam.ok && withSizeParam.config.pagination).toEqual({ type: "page", pageParam: "P", pageSizeParam: "Size", pageSize: 10 });
    expect(withSizeParam.ok && "maxPages" in withSizeParam.config).toBe(false);
  });

  it("imleç: cursorParam/cursorPath kırpılarak gönderilir; çakışan ad sunucuda reddedilir", () => {
    const result = buildSoapConfigPayload({ ...INPUT, paginationType: "cursor", cursorParam: " Cursor ", cursorPath: " Paging.NextCursor " });
    expect(result.ok && result.config.pagination).toEqual({ type: "cursor", cursorParam: "Cursor", cursorPath: "Paging.NextCursor" });
    expect(result.ok && validateSoapConfig(result.config, ENV)).toEqual([]);
    const clash = buildSoapConfigPayload({ ...INPUT, paginationType: "cursor", cursorParam: "Status", cursorPath: "Paging.Next" });
    expect(clash.ok && validateSoapConfig(clash.config, ENV).join(" ")).toMatch(/'Status'.*aynı olamaz/);
  });

  it("sayfalama yok: sayfa alanları dolu olsa bile gövdeye girmez", () => {
    const result = buildSoapConfigPayload({ ...INPUT, paginationType: "none", pageParam: "P", pageSize: "x", maxPages: "abc" });
    expect(result.ok).toBe(true);
    expect(result.ok && "pagination" in result.config).toBe(false);
    expect(result.ok && "maxPages" in result.config).toBe(false);
  });

  it("geçersiz sayfa boyutu ve en fazla sayfa yerelleştirilmiş hata anahtarı döndürür", () => {
    for (const pageSize of ["", "0", "1001", "2.5", "abc"]) {
      expect(buildSoapConfigPayload({ ...INPUT, paginationType: "page", pageParam: "P", pageSize })).toEqual({ ok: false, errorKey: "connectors.soapPageSizeInvalid" });
    }
    for (const maxPages of ["0", "101", "1.5", "x"]) {
      expect(buildSoapConfigPayload({ ...INPUT, paginationType: "cursor", cursorParam: "C", cursorPath: "N", maxPages })).toEqual({
        ok: false,
        errorKey: "connectors.soapMaxPagesInvalid",
      });
    }
  });
});

describe("SOAP form WS-Security alanları", () => {
  it("UsernameToken PasswordDigest: yalnızca ortam değişkeni adları kırpılarak gönderilir; sunucu doğrular", () => {
    const result = buildSoapConfigPayload({
      ...INPUT,
      authType: "none",
      wsseType: "username_token_digest",
      wsseUsernameEnvVar: " ABYS_CONN_ERP_WSSE_USER ",
      wssePasswordEnvVar: " ABYS_CONN_ERP_WSSE_PASSWORD ",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.wsSecurity).toEqual({
      type: "username_token_digest",
      usernameEnvVar: "ABYS_CONN_ERP_WSSE_USER",
      passwordEnvVar: "ABYS_CONN_ERP_WSSE_PASSWORD",
    });
    expect(Object.keys(result.config.wsSecurity ?? {}).sort()).toEqual(["passwordEnvVar", "type", "usernameEnvVar"]);
    expect(validateSoapConfig(result.config, ENV)).toEqual([]);
    const gateway = buildSoapConfigPayload({ ...INPUT, authType: "api_key", wsseType: "username_token_digest", wsseUsernameEnvVar: "ABYS_CONN_U", wssePasswordEnvVar: "ABYS_CONN_P" });
    expect(gateway.ok && validateSoapConfig(gateway.config, ENV)).toEqual([]);
  });

  it("basic/bearer ile birlikte yerelleştirilmiş çakışma hatası; WS-Security yokken alan gövdeye girmez", () => {
    for (const authType of ["basic", "bearer_token"]) {
      expect(buildSoapConfigPayload({ ...INPUT, authType, wsseType: "username_token_digest", wsseUsernameEnvVar: "ABYS_CONN_U", wssePasswordEnvVar: "ABYS_CONN_P" })).toEqual({
        ok: false,
        errorKey: "connectors.soapWsseAuthConflict",
      });
    }
    const none = buildSoapConfigPayload({ ...INPUT, wsseType: "none", wsseUsernameEnvVar: "ABYS_CONN_U", wssePasswordEnvVar: "ABYS_CONN_P" });
    expect(none.ok && "wsSecurity" in none.config).toBe(false);
    expect("wsSecurity" in ((buildSoapConfigPayload(INPUT) as { config: object }).config)).toBe(false);
  });

  it("WS-Security notu kapsamı iki dilde açıkça daraltır; SOAP notu tam WS-Security iddia etmez", () => {
    expect(t("tr", "connectors.soapWsseNote")).toMatch(/Yalnızca OASIS UsernameToken PasswordDigest/);
    expect(t("tr", "connectors.soapWsseNote")).toMatch(/PasswordText, XML Signature, şifreleme ve SAML desteklenmez/);
    expect(t("en", "connectors.soapWsseNote")).toMatch(/OASIS UsernameToken PasswordDigest only/);
    expect(t("en", "connectors.soapWsseNote")).toMatch(/PasswordText, XML Signature, encryption and SAML are not supported/);
    expect(t("tr", "connectors.soapNote")).toMatch(/yalnızca UsernameToken PasswordDigest desteklenir \(XML Signature, şifreleme, SAML yok\)/);
    expect(t("en", "connectors.soapNote")).toMatch(/only UsernameToken PasswordDigest is supported \(no XML Signature, encryption or SAML\)/);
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
  it("SOAP bloğunda WS-Security seçimi, yalnızca ad alanları ve not var; parola değeri alanı yok", () => {
    const soapBlock = page.slice(page.indexOf("{isSoapSelected && ("), page.indexOf("connectors.soapParametersLabel"));
    expect(soapBlock).toContain('aria-label={t(locale, "connectors.soapWsseLabel")}');
    expect(soapBlock).toContain('{soapWsseType === "username_token_digest" && (');
    expect(soapBlock).toContain('data-testid="soap-wsse-note"');
    expect(soapBlock).not.toContain('type="password"');
    expect(soapBlock).not.toMatch(/PasswordText/);
    expect(page).toContain('const [soapWsseType, setSoapWsseType] = useState("none");');
    for (const field of ["wsseType: soapWsseType", "wsseUsernameEnvVar: soapWsseUsernameEnvVar", "wssePasswordEnvVar: soapWssePasswordEnvVar"]) {
      expect(page, field).toContain(field);
    }
  });
  it("SOAP bloğunda WSDL içe aktarma: URL, keşif düğmesi, seçimler; URL/XML konnektör gövdesine girmez, parola alanı yok", () => {
    const soapBlock = page.slice(page.indexOf("{isSoapSelected && ("), page.indexOf("connectors.soapParametersLabel"));
    const wsdlBlock = soapBlock.slice(soapBlock.indexOf('data-testid="soap-wsdl-import"'), soapBlock.indexOf('aria-label={t(locale, "connectors.soapEndpointLabel")}'));
    for (const needle of [
      'aria-label={t(locale, "connectors.wsdlUrlLabel")}',
      'onClick={() => discoverWsdl()}',
      'aria-label={t(locale, "connectors.wsdlEndpointChoiceLabel")}',
      'aria-label={t(locale, "connectors.wsdlOperationLabel")}',
      'data-testid="soap-wsdl-error"',
      'data-testid="soap-wsdl-notice"',
    ]) {
      expect(wsdlBlock, needle).toContain(needle);
    }
    expect(wsdlBlock).not.toContain('type="password"');
    expect(page).toContain('fetch("/api/connectors/wsdl"');
    // Yalnızca keşfedilen meta veri state'e yazılır; kimlik/varlık/eşleme elle kalır.
    const apply = page.slice(page.indexOf("function applyWsdlOperation"), page.indexOf("function applyWsdlOperation") + 1400);
    for (const setter of ["setSoapEndpointUrl", "setSoapVersion", "setSoapAction", "setSoapOperation", "setSoapOperationNamespace", "setSoapResponseElement", "setSoapRecordsPath"]) {
      expect(apply, setter).toContain(setter);
    }
    for (const forbidden of ["setEntity", "setIdField", "setSoapSecretEnvVar", "setSoapWsse", "setSoapAuthType"]) expect(apply, forbidden).not.toContain(forbidden);
    // Kayıt yolu çıkarılamayan operasyon önceki seçimden kalan yolu taşımaz: koşulsuz temizlenir + elle giriş notu.
    expect(apply).toContain('setSoapRecordsPath(fields.recordsPath ?? "")');
    expect(apply).not.toMatch(/if \(fields\.recordsPath !== null\) setSoapRecordsPath/);
    expect(apply).toMatch(/if \(fields\.recordsPath === null\) notices\.push\(t\(locale, "connectors\.wsdlRecordsPathManual"\)\)/);
    const payloadCall = page.slice(page.indexOf("buildSoapConfigPayload({"), page.indexOf("buildSoapConfigPayload({") + 1200);
    expect(payloadCall).not.toMatch(/wsdl/i);
  });
  it("WSDL notu desteklenen alt kümeyi ve reddedilenleri iki dilde söyler", () => {
    expect(t("tr", "connectors.wsdlNote")).toMatch(/Yalnızca WSDL 1\.1, SOAP 1\.1\/1\.2, document\/literal wrapped/);
    expect(t("tr", "connectors.wsdlNote")).toMatch(/WSDL 2\.0 reddedilir/);
    expect(t("en", "connectors.wsdlNote")).toMatch(/WSDL 1\.1, SOAP 1\.1\/1\.2, document\/literal wrapped and read-only operations only/);
    expect(t("en", "connectors.wsdlNote")).toMatch(/not stored/);
    expect(t("en", "api.connectors.wsdl.unsupported_construct", { construct: "ws_policy" })).toContain("ws_policy");
  });
  it("SOAP bloğunda sayfalama seçimi ve koşullu alanlar var; değerler form yardımcısına geçer", () => {
    const soapBlock = page.slice(page.indexOf("{isSoapSelected && ("), page.indexOf("connectors.soapParametersLabel"));
    expect(soapBlock).toContain('aria-label={t(locale, "connectors.soapPaginationLabel")}');
    expect(soapBlock).toContain('{soapPaginationType === "page" && (');
    expect(soapBlock).toContain('{soapPaginationType === "cursor" && (');
    expect(soapBlock).toContain('{soapPaginationType !== "none" && (');
    expect(page).toContain('const [soapPaginationType, setSoapPaginationType] = useState("none");');
    for (const field of ["paginationType: soapPaginationType", "pageParam: soapPageParam", "pageSize: soapPageSize", "cursorPath: soapCursorPath", "maxPages: soapMaxPages"]) {
      expect(page, field).toContain(field);
    }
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
    "connectors.soapPaginationLabel",
    "connectors.soapPaginationNone",
    "connectors.soapPaginationPage",
    "connectors.soapPaginationCursor",
    "connectors.soapPageParamLabel",
    "connectors.soapPageSizeParamLabel",
    "connectors.soapPageSizeLabel",
    "connectors.soapCursorParamLabel",
    "connectors.soapCursorPathLabel",
    "connectors.soapMaxPagesLabel",
    "connectors.soapPageSizeInvalid",
    "connectors.soapMaxPagesInvalid",
    "connectors.soapWsseLabel",
    "connectors.soapWsseNone",
    "connectors.soapWsseDigest",
    "connectors.soapWsseUsernameEnvLabel",
    "connectors.soapWssePasswordEnvLabel",
    "connectors.soapWsseNote",
    "connectors.soapWsseAuthConflict",
    "connectors.wsdlUrlLabel",
    "connectors.wsdlDiscover",
    "connectors.wsdlEndpointChoiceLabel",
    "connectors.wsdlOperationLabel",
    "connectors.wsdlNote",
    "connectors.wsdlFilled",
    "connectors.wsdlRecordsPathManual",
    "connectors.wsdlSkipped",
    "connectors.wsdlUrlRequired",
    "api.connectors.wsdl.unsupported_construct",
    "api.connectors.wsdl.ambiguous_endpoint",
    "api.connectors.wsdl.endpoint_rejected",
    "api.connectors.wsdl.host_not_allowed",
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
    expect(t("tr", "connectors.soapNote")).toContain("Sayfalama isteğe bağlıdır");
    expect(t("tr", "connectors.soapNote")).not.toContain("sayfalama ve WS-Security desteklenmez");
    expect(t("en", "connectors.soapNote")).toContain("Pagination is optional");
    expect(t("en", "connectors.soapNote")).not.toContain("pagination and WS-Security are not supported");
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
