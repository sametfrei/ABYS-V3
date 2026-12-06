#!/usr/bin/env node
/**
 * Gerçek tarayıcı kabul testi: konnektör ekranındaki SOAP formu.
 *
 * Ön koşul: yalnızca ayrı/atılabilir test DB üzerinde çalışan, izole bir
 * production build (`next start`) ve o DB'de sentetik bir data_admin hesabı.
 * Sunucu `ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS=erp.example.com:443` ile ve
 * sentetik bir `ABYS_CONN_*` ortam değişkeni (+ kurum kapsamı) ile başlatılır.
 *
 *   BASE_URL=http://127.0.0.1:3243 SMOKE_EMAIL=... SMOKE_PASSWORD=... \
 *   SMOKE_SOAP_SECRET_ENV=ABYS_CONN_SOAP_UI node scripts/soap-form-browser-smoke.mjs
 *
 * Ağ: yalnızca BASE_URL. Kayıt oluşturma SOAP uç noktasına bağlanmaz; bu betik
 * bağlantı testi veya senkron çalıştırmaz. Hiçbir sır değeri girilmez; formda
 * yalnızca ortam değişkeni adı yazılır.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} ortam değişkeni gerekli.`);
    process.exit(2);
  }
  return value;
}

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3243").replace(/\/$/, "");
const EMAIL = requiredEnv("SMOKE_EMAIL");
const PASSWORD = requiredEnv("SMOKE_PASSWORD");
const SECRET_ENV = requiredEnv("SMOKE_SOAP_SECRET_ENV");
const CHANNEL = process.env.PW_CHANNEL ?? "chrome";
const SHOTS = process.env.SCREENSHOT_DIR ?? "";
const SOAP_LABEL = { tr: "Genel SOAP (okuma operasyonu)", en: "Generic SOAP (read operation)" };
const RUN_ID = Date.now().toString(36);
/** Smoke gövde denetimi: SOAP yapılandırmasında izinli anahtarlar (sır DEĞERİ alanı yoktur). */
const ALLOWED_SOAP_CONFIG_KEYS = new Set(["kind", "endpointUrl", "soapVersion", "soapAction", "operation", "operationNamespace", "responseElement", "parameters", "authType", "secretEnvVar", "apiKeyHeader", "entity", "recordsPath", "idField", "updatedAtField", "updatedSinceParam", "maxRecords", "pagination", "maxPages", "wsSecurity", "fieldMap", "kpiFieldMap", "kpiObservedAtField"]);
/** Yalnızca sentetik ortam değişkeni ADLARI; hiçbir kimlik değeri forma girilmez. */
const WSSE_USER_ENV = "ABYS_CONN_ERP_WSSE_USER";
const WSSE_PASSWORD_ENV = "ABYS_CONN_ERP_WSSE_PASSWORD";

let passed = 0;
function check(name, condition) {
  assert.ok(condition, name);
  passed += 1;
  console.log(`✓ ${name}`);
}

const browser = await chromium.launch({ channel: CHANNEL, headless: true });
const context = await browser.newContext({ locale: "tr-TR", viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(60_000);
const pageErrors = [];
const offHostRequests = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  const url = request.url();
  if (!url.startsWith(BASE) && !url.startsWith("data:") && !url.startsWith("blob:")) offHostRequests.push(url);
});

async function shot(name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
}

async function openSoapForm(lang) {
  await context.addCookies([{ name: "abys_lang", value: lang, url: BASE }]);
  const response = await page.goto(`${BASE}/dashboard/connectors`, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "connectors page should load");
  const card = page.getByRole("button", { name: new RegExp(SOAP_LABEL[lang].replace(/[()]/g, "\\$&")) });
  await card.waitFor();
  await card.click();
  await page.getByTestId("soap-form-note").waitFor();
}

async function lastCreateRequest(action) {
  const [request] = await Promise.all([
    page.waitForRequest((r) => r.url() === `${BASE}/api/connectors` && r.method() === "POST"),
    action(),
  ]);
  const response = await request.response();
  return { body: JSON.parse(request.postData() ?? "{}"), status: response?.status() ?? 0 };
}

try {
  const login = await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  assert.equal(login?.status(), 200, "login page should load");
  await page.waitForFunction(() => {
    const form = document.querySelector("form");
    return !!form && Object.keys(form).some((key) => key.startsWith("__reactProps"));
  });
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL("**/dashboard"), page.locator('button[type="submit"]').click()]);
  check("data_admin oturumu açıldı", true);

  // --- TR: SOAP formu ayrı dal, REST/hesaplanan/olay alanları yok ---
  await openSoapForm("tr");
  const note = await page.getByTestId("soap-form-note").innerText();
  check("TR not: HTTPS + allowlist değişkeni + WSDL/WS-Security yok + sayfalama isteğe bağlı", note.includes("HTTPS") && note.includes("ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS") && note.includes("WSDL") && note.includes("WS-Security") && note.includes("Sayfalama isteğe bağlıdır"));
  for (const label of ["SOAP uç noktası (HTTPS)", "SOAP sürümü", "Okuma operasyonu", "Operasyon namespace'i", "Kayıt yolu", "Kimlik doğrulama", "Kimlik ortam değişkeni adı", "En fazla kayıt"]) {
    check(`TR alan görünür: ${label}`, await page.getByLabel(label, { exact: true }).isVisible());
  }
  check("REST taban URL ve yol alanları gösterilmez", (await page.getByPlaceholder("https://api.sirket.com", { exact: true }).count()) === 0 && (await page.getByPlaceholder("/v1/customers", { exact: true }).count()) === 0);
  check("hesaplanan KPI alanı gösterilmez", (await page.getByText("Hesaplanan KPI", { exact: false }).count()) === 0);
  check("süreç olayı alanları gösterilmez", (await page.getByPlaceholder("Olay türü alanı", { exact: true }).count()) === 0);
  check("parola/sır değeri alanı yok", (await page.locator('input[type="password"]').count()) === 0);
  await page.getByLabel("Kimlik doğrulama", { exact: true }).selectOption("api_key");
  check("api_key seçilince X-* başlık alanı görünür", await page.getByLabel("API anahtarı başlığı (X-*)", { exact: true }).isVisible());
  await page.getByLabel("Kimlik doğrulama", { exact: true }).selectOption("none");
  check("kimlik yok seçilince ortam değişkeni alanı gizlenir", (await page.getByLabel("Kimlik ortam değişkeni adı", { exact: true }).count()) === 0);
  // --- WS-Security: yalnızca UsernameToken PasswordDigest, yalnızca ortam değişkeni adları ---
  const wsseSelect = page.getByLabel("WS-Security", { exact: true });
  check("WS-Security seçimi görünür, varsayılan 'none'", (await wsseSelect.isVisible()) && (await wsseSelect.inputValue()) === "none");
  await wsseSelect.selectOption("username_token_digest");
  check("PasswordDigest seçilince yalnızca iki ad alanı ve kapsam notu görünür", (await page.getByLabel("WS-Security kullanıcı adı ortam değişkeni adı", { exact: true }).isVisible()) && (await page.getByLabel("WS-Security parola ortam değişkeni adı", { exact: true }).isVisible()) && (await page.getByTestId("soap-wsse-note").innerText()).includes("Yalnızca OASIS UsernameToken PasswordDigest") && (await page.locator('input[type="password"]').count()) === 0);
  await wsseSelect.selectOption("none");
  await page.getByLabel("Kimlik doğrulama", { exact: true }).selectOption("basic");
  await shot("soap-form-tr-desktop.png");

  // --- İstemci tarafı hata: geçersiz parametre JSON'u, istek gönderilmez ---
  await page.getByLabel("SOAP uç noktası (HTTPS)", { exact: true }).fill("https://erp.example.com/services/Customer.asmx");
  await page.getByLabel("Okuma operasyonu", { exact: true }).fill("GetCustomers");
  await page.getByLabel("Operasyon namespace'i", { exact: true }).fill("urn:erp:customers");
  await page.getByLabel("Kayıt yolu", { exact: true }).fill("Customers.Customer");
  await page.getByLabel("Kimlik ortam değişkeni adı", { exact: true }).fill(SECRET_ENV);
  const paramsBox = page.getByText("Sabit operasyon parametreleri", { exact: false }).locator("textarea");
  await paramsBox.fill("{bozuk");
  let posted = false;
  const onPost = (r) => { if (r.url() === `${BASE}/api/connectors` && r.method() === "POST") posted = true; };
  page.on("request", onPost);
  await page.getByRole("button", { name: "Bağlantıyı kaydet" }).click();
  await page.locator('p[role="alert"]').waitFor();
  check("geçersiz parametre JSON'u TR hata metni", (await page.locator('p[role="alert"]').innerText()).includes("SOAP parametreleri geçerli bir JSON nesnesi olmalı"));
  check("geçersiz JSON'da API isteği yok", posted === false);
  page.off("request", onPost);

  // --- Sunucu reddi: belirsiz büyük harfli operasyon adı ---
  await paramsBox.fill('{ "Status": "active" }');
  await page.getByLabel("Okuma operasyonu", { exact: true }).fill("GETDELETE");
  const rejected = await lastCreateRequest(() => page.getByRole("button", { name: "Bağlantıyı kaydet" }).click());
  check("GETDELETE sunucuda 400", rejected.status === 400);
  await page.locator('p[role="alert"]').waitFor();

  // --- Sayfalama: varsayılan kapalı; seçime göre koşullu alanlar; geçersiz sayfa boyutu istemcide durur ---
  const pagingSelect = page.getByLabel("Sayfalama", { exact: true });
  check("sayfalama seçimi görünür, varsayılan 'none'", (await pagingSelect.isVisible()) && (await pagingSelect.inputValue()) === "none");
  check("sayfalama kapalıyken sayfa/imleç alanları yok", (await page.getByLabel("Sayfa parametresi", { exact: true }).count()) === 0 && (await page.getByLabel("İmleç parametresi", { exact: true }).count()) === 0 && (await page.getByLabel("En fazla sayfa", { exact: true }).count()) === 0);
  await pagingSelect.selectOption("cursor");
  check("imleç seçilince imleç parametresi/yolu ve en fazla sayfa görünür", (await page.getByLabel("İmleç parametresi", { exact: true }).isVisible()) && (await page.getByLabel("Yanıttaki imleç yolu", { exact: true }).isVisible()) && (await page.getByLabel("En fazla sayfa", { exact: true }).isVisible()));
  await pagingSelect.selectOption("page");
  check("sayfa seçilince sayfa alanları görünür, imleç alanları gizlenir", (await page.getByLabel("Sayfa parametresi", { exact: true }).isVisible()) && (await page.getByLabel("Sayfa boyutu", { exact: true }).isVisible()) && (await page.getByLabel("İmleç parametresi", { exact: true }).count()) === 0);
  await page.getByLabel("Sayfa parametresi", { exact: true }).fill("PageNumber");
  await page.getByLabel("Sayfa boyutu", { exact: true }).fill("0");
  let pagingPosted = false;
  const onPagingPost = (r) => { if (r.url() === `${BASE}/api/connectors` && r.method() === "POST") pagingPosted = true; };
  page.on("request", onPagingPost);
  await page.getByRole("button", { name: "Bağlantıyı kaydet" }).click();
  await page.locator('p[role="alert"]').filter({ hasText: "Sayfa boyutu 1–1000" }).waitFor();
  check("geçersiz sayfa boyutu TR hata metni, API isteği yok", pagingPosted === false);
  page.off("request", onPagingPost);
  await page.getByLabel("Sayfa boyutu", { exact: true }).fill("200");
  await page.getByLabel("En fazla sayfa", { exact: true }).fill("5");

  // --- Geçerli kayıt: yalnızca kind:'soap' gövdesi ---
  await page.getByLabel("Okuma operasyonu", { exact: true }).fill("GetCustomers");
  await page.getByLabel("SOAP sürümü", { exact: true }).selectOption("1.2");
  await page.getByLabel("En fazla kayıt", { exact: true }).fill("500");
  await page.getByPlaceholder("Bağlantı adı", { exact: false }).fill(`ABYS_BROWSER_SMOKE_SOAP_PAGED_${RUN_ID}`);
  const created = await lastCreateRequest(() => page.getByRole("button", { name: "Bağlantıyı kaydet" }).click());
  const config = created.body.config ?? {};
  check("oluşturma 200", created.status === 200);
  check("gövde connectorId soap-generic, kind soap", created.body.connectorId === "soap-generic" && config.kind === "soap");
  // `pagination` artık SOAP alanıdır (page/cursor); REST'e özgü `next_link`/`limitParam` biçimi gönderilmez.
  check("gövdede REST/hesaplanan/olay alanı yok", ["baseUrl", "path", "computedKpiMap", "eventTypeField", "eventSubjectField", "eventTimeField"].every((k) => !(k in config)) && !("limitParam" in (config.pagination ?? {})));
  check("gövde değerleri formdan", config.soapVersion === "1.2" && config.maxRecords === 500 && config.parameters?.Status === "active" && config.secretEnvVar === SECRET_ENV);
  check("gövde sayfalama değerleri formdan", JSON.stringify(config.pagination) === JSON.stringify({ type: "page", pageParam: "PageNumber", pageSize: 200 }) && config.maxPages === 5);
  check("gövdede yalnızca SOAP alanları; sır değeri alanı yok", Object.keys(config).every((k) => ALLOWED_SOAP_CONFIG_KEYS.has(k)));
  check("sayfalı kayıtta WS-Security yok", !("wsSecurity" in config));
  await page.getByRole("status").filter({ hasText: "Konnektör tanımlandı." }).waitFor();
  check("TR başarı mesajı", true);
  await page.getByText("SOAP · GetCustomers · https://erp.example.com/services/Customer.asmx").first().waitFor();
  check("liste etiketi SOAP · operasyon · uç nokta", true);

  // --- İkinci kayıt: authType none + UsernameToken PasswordDigest, yalnızca ortam değişkeni adları ---
  await openSoapForm("tr");
  const WSSE_ENDPOINT = "https://erp.example.com/services/CustomerWsse.asmx";
  await page.getByLabel("SOAP uç noktası (HTTPS)", { exact: true }).fill(WSSE_ENDPOINT);
  await page.getByLabel("Okuma operasyonu", { exact: true }).fill("GetCustomers");
  await page.getByLabel("Operasyon namespace'i", { exact: true }).fill("urn:erp:customers");
  await page.getByLabel("Kayıt yolu", { exact: true }).fill("Customers.Customer");
  await page.getByLabel("Kimlik doğrulama", { exact: true }).selectOption("none");
  check("authType none: HTTP kimlik ortam değişkeni alanı gizli", (await page.getByLabel("Kimlik ortam değişkeni adı", { exact: true }).count()) === 0);
  await page.getByLabel("WS-Security", { exact: true }).selectOption("username_token_digest");
  await page.getByLabel("WS-Security kullanıcı adı ortam değişkeni adı", { exact: true }).fill(WSSE_USER_ENV);
  await page.getByLabel("WS-Security parola ortam değişkeni adı", { exact: true }).fill(WSSE_PASSWORD_ENV);
  check("WS-Security formunda parola/değer girişi yok", (await page.locator('input[type="password"]').count()) === 0);
  await page.getByPlaceholder("Bağlantı adı", { exact: false }).fill(`ABYS_BROWSER_SMOKE_SOAP_WSSE_${RUN_ID}`);
  const wsseCreated = await lastCreateRequest(() => page.getByRole("button", { name: "Bağlantıyı kaydet" }).click());
  const wsseConfig = wsseCreated.body.config ?? {};
  check("WS-Security oluşturma 200 (sunucu adları doğruladı)", wsseCreated.status === 200);
  check("WS-Security gövdesi connectorId soap-generic, kind soap, authType none, secretEnvVar yok", wsseCreated.body.connectorId === "soap-generic" && wsseConfig.kind === "soap" && wsseConfig.authType === "none" && !("secretEnvVar" in wsseConfig) && !("apiKeyHeader" in wsseConfig));
  check(
    "wsSecurity tam olarak {type, usernameEnvVar, passwordEnvVar}",
    JSON.stringify(wsseConfig.wsSecurity) === JSON.stringify({ type: "username_token_digest", usernameEnvVar: WSSE_USER_ENV, passwordEnvVar: WSSE_PASSWORD_ENV })
  );
  check("WS-Security gövdesinde sayfalama yok (varsayılan none)", !("pagination" in wsseConfig) && !("maxPages" in wsseConfig));
  check("WS-Security gövdesinde yalnızca izinli SOAP alanları", Object.keys(wsseConfig).every((k) => ALLOWED_SOAP_CONFIG_KEYS.has(k)));
  const wsseText = JSON.stringify(wsseCreated.body);
  check("WS-Security gövdesinde kimlik değeri alanı yok", !/"(username|password|passwordText|passwordType|secret|token|nonce|digest)"\s*:/i.test(wsseText));
  await page.getByRole("status").filter({ hasText: "Konnektör tanımlandı." }).waitFor();
  await page.getByText(`SOAP · GetCustomers · ${WSSE_ENDPOINT}`).first().waitFor();
  check("WS-Security kaydı listede görünür", true);

  // --- WSDL içe aktarma (UI): sunucuda ağsız red + tarayıcı düzeyinde saplanmış keşif yanıtı ---
  await openSoapForm("tr");
  const wsdlBox = page.getByTestId("soap-wsdl-import");
  check("WSDL içe aktarma bölümü ve kapsam notu görünür", (await wsdlBox.isVisible()) && (await wsdlBox.innerText()).includes("Yalnızca WSDL 1.1"));
  check("WSDL bölümünde parola alanı yok", (await wsdlBox.locator('input[type="password"]').count()) === 0);
  // Gerçek sunucu yolu: HTTP adresi ağa çıkmadan 400 (invalid_url).
  await page.getByLabel("WSDL adresi (HTTPS)", { exact: true }).fill("http://erp.example.com/services/Customer.asmx?wsdl");
  const [rejectedWsdl] = await Promise.all([
    page.waitForResponse((r) => r.url() === `${BASE}/api/connectors/wsdl` && r.request().method() === "POST"),
    page.getByRole("button", { name: "WSDL'den keşfet" }).click(),
  ]);
  check("HTTP WSDL adresi sunucuda ağsız 400", rejectedWsdl.status() === 400);
  await page.getByTestId("soap-wsdl-error").filter({ hasText: "HTTPS olmalı" }).waitFor();
  check("WSDL TR hata metni görünür", true);
  // Allowlist dışı host da ağdan önce reddedilir.
  await page.getByLabel("WSDL adresi (HTTPS)", { exact: true }).fill("https://other.example.com/services/Customer.asmx?wsdl");
  const [notAllowed] = await Promise.all([
    page.waitForResponse((r) => r.url() === `${BASE}/api/connectors/wsdl` && r.request().method() === "POST"),
    page.getByRole("button", { name: "WSDL'den keşfet" }).click(),
  ]);
  check("allowlist dışı WSDL hostu sunucuda ağsız 400", notAllowed.status() === 400);

  // Saplama: sunucu WSDL'yi ERP'den almaz; keşif yanıtı tarayıcıda sabitlenir (rota API testleriyle kapsanır).
  const wsdlRequests = [];
  await page.route(`${BASE}/api/connectors/wsdl`, async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    wsdlRequests.push(body);
    if (body.port !== "CustomerPort12") {
      await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "WSDL birden fazla uyumlu servis/port içeriyor; birini açıkça seçin.", code: "ambiguous_endpoint", choices: [{ service: "CustomerService", port: "CustomerPort", soapVersion: "1.1" }, { service: "CustomerService", port: "CustomerPort12", soapVersion: "1.2" }] }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      endpoint: { service: "CustomerService", port: "CustomerPort12", soapVersion: "1.2", endpointUrl: "https://erp.example.com/services/CustomerWsdl.asmx" },
      operations: [
        { operation: "GetCustomers", soapAction: "urn:erp:customers/GetCustomers", operationNamespace: "urn:erp:customers", responseElement: "GetCustomersResponse", recordsPath: "Customers.Customer" },
        { operation: "GetStatus", operationNamespace: "urn:erp:customers", responseElement: "GetStatusResponse", recordsPath: null, recordsPathReason: "no_repeated_element" },
      ],
      skippedOperations: [{ operation: "DeleteCustomer", reason: "write_operation" }],
      skippedPorts: [],
    }) });
  });
  await page.getByLabel("WSDL adresi (HTTPS)", { exact: true }).fill("https://erp.example.com/services/CustomerWsdl.asmx?wsdl");
  await page.getByRole("button", { name: "WSDL'den keşfet" }).click();
  const choiceSelect = page.getByLabel("Servis / port", { exact: true });
  await choiceSelect.waitFor();
  check("belirsiz uç noktada servis/port seçimi istenir, otomatik seçim yok", (await choiceSelect.inputValue()) === "" && (await page.getByLabel("Keşfedilen okuma operasyonu", { exact: true }).count()) === 0);
  await choiceSelect.selectOption("CustomerService/CustomerPort12");
  const opSelect = page.getByLabel("Keşfedilen okuma operasyonu", { exact: true });
  await opSelect.waitFor();
  check("seçim sunucuya service/port olarak gider", wsdlRequests.at(-1)?.service === "CustomerService" && wsdlRequests.at(-1)?.port === "CustomerPort12");
  check("operasyon listesinde yalnızca okuma operasyonları; ön seçim yok", (await opSelect.inputValue()) === "" && (await opSelect.locator("option").allTextContents()).join("|") === "Operasyon seçin|GetCustomers|GetStatus");
  // Önce yolu çıkarılabilen operasyon, sonra çıkarılamayan: önceki yol formda kalmamalı.
  await opSelect.selectOption("GetCustomers");
  check("çıkarılan kayıt yolu doldurulur", (await page.getByLabel("Kayıt yolu", { exact: true }).inputValue()) === "Customers.Customer");
  await opSelect.selectOption("GetStatus");
  await page.getByTestId("soap-wsdl-notice").filter({ hasText: "kayıt yolunu elle girin" }).waitFor();
  check("kayıt yolu çıkarılamayan operasyonda önceki yol temizlenir + elle giriş notu", (await page.getByLabel("Kayıt yolu", { exact: true }).inputValue()) === "");
  await opSelect.selectOption("GetCustomers");
  const filled = {
    endpoint: await page.getByLabel("SOAP uç noktası (HTTPS)", { exact: true }).inputValue(),
    version: await page.getByLabel("SOAP sürümü", { exact: true }).inputValue(),
    action: await page.getByLabel("SOAPAction", { exact: true }).inputValue(),
    operation: await page.getByLabel("Okuma operasyonu", { exact: true }).inputValue(),
    namespace: await page.getByLabel("Operasyon namespace'i", { exact: true }).inputValue(),
    response: await page.getByLabel("Yanıt öğesi", { exact: true }).inputValue(),
    records: await page.getByLabel("Kayıt yolu", { exact: true }).inputValue(),
  };
  check("WSDL seçimi alanları doldurur", JSON.stringify(filled) === JSON.stringify({ endpoint: "https://erp.example.com/services/CustomerWsdl.asmx", version: "1.2", action: "urn:erp:customers/GetCustomers", operation: "GetCustomers", namespace: "urn:erp:customers", response: "GetCustomersResponse", records: "Customers.Customer" }));
  await page.getByLabel("Kimlik doğrulama", { exact: true }).selectOption("none");
  await page.getByPlaceholder("Bağlantı adı", { exact: false }).fill(`ABYS_BROWSER_SMOKE_SOAP_WSDL_${RUN_ID}`);
  const wsdlCreated = await lastCreateRequest(() => page.getByRole("button", { name: "Bağlantıyı kaydet" }).click());
  const wsdlConfig = wsdlCreated.body.config ?? {};
  check("WSDL'den doldurulan kayıt 200", wsdlCreated.status === 200);
  check("WSDL kaydı gövdesi doldurulan değerleri taşır", wsdlConfig.endpointUrl === filled.endpoint && wsdlConfig.soapVersion === "1.2" && wsdlConfig.soapAction === filled.action && wsdlConfig.operationNamespace === filled.namespace && wsdlConfig.responseElement === "GetCustomersResponse" && wsdlConfig.recordsPath === "Customers.Customer");
  check("WSDL URL/XML konnektör gövdesine girmez", !JSON.stringify(wsdlConfig).toLowerCase().includes("?wsdl") && !JSON.stringify(wsdlConfig).includes("definitions") && !Object.keys(wsdlConfig).some((k) => /wsdl/i.test(k)) && Object.keys(wsdlConfig).every((k) => ALLOWED_SOAP_CONFIG_KEYS.has(k)));
  await page.unroute(`${BASE}/api/connectors/wsdl`);

  // --- EN: aynı form İngilizce ---
  await openSoapForm("en");
  const noteEn = await page.getByTestId("soap-form-note").innerText();
  check("EN not metni", noteEn.startsWith("HTTPS only.") && noteEn.includes("There is no full WSDL import") && noteEn.includes("only UsernameToken PasswordDigest is supported") && noteEn.includes("Pagination is optional"));
  for (const label of ["SOAP endpoint (HTTPS)", "Read operation", "Operation namespace", "Records path", "Authentication", "Credential environment variable name", "Maximum records", "Pagination"]) {
    check(`EN alan görünür: ${label}`, await page.getByLabel(label, { exact: true }).isVisible());
  }
  await page.getByLabel("Maximum records", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Save connection" }).click();
  await page.locator('p[role="alert"]').waitFor();
  check("EN hata metni (en fazla kayıt)", (await page.locator('p[role="alert"]').innerText()).includes("Maximum records must be a positive integer."));
  await shot("soap-form-en-desktop.png");

  // --- Mobil 390px: yatay taşma yok, alanlar görünür ---
  await page.setViewportSize({ width: 390, height: 844 });
  await openSoapForm("tr");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`mobil 390px yatay taşma yok (fark ${overflow}px)`, overflow <= 1);
  const endpoint = page.getByLabel("SOAP uç noktası (HTTPS)", { exact: true });
  const box = await endpoint.boundingBox();
  check("mobil uç nokta alanı ekran genişliğinde", !!box && box.x >= 0 && box.x + box.width <= 390);
  await shot("soap-form-tr-mobile.png");

  check("sayfa hatası yok", pageErrors.length === 0);
  check("BASE_URL dışına istek yok", offHostRequests.length === 0);
  console.log(`SOAP form tarayıcı kabulü: ${passed}/${passed} kontrol geçti`);
} catch (error) {
  console.error("✗", error instanceof Error ? error.message : error);
  if (pageErrors.length) console.error("page errors:", pageErrors);
  if (offHostRequests.length) console.error("off-host requests:", offHostRequests);
  process.exitCode = 1;
} finally {
  await browser.close();
}
