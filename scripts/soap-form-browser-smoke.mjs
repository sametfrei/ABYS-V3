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
  check("TR not: HTTPS + allowlist değişkeni + WSDL/WS-Security yok", note.includes("HTTPS") && note.includes("ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS") && note.includes("WSDL") && note.includes("WS-Security"));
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

  // --- Geçerli kayıt: yalnızca kind:'soap' gövdesi ---
  await page.getByLabel("Okuma operasyonu", { exact: true }).fill("GetCustomers");
  await page.getByLabel("SOAP sürümü", { exact: true }).selectOption("1.2");
  await page.getByLabel("En fazla kayıt", { exact: true }).fill("500");
  await page.getByPlaceholder("Bağlantı adı", { exact: false }).fill("ABYS_BROWSER_SMOKE_SOAP");
  const created = await lastCreateRequest(() => page.getByRole("button", { name: "Bağlantıyı kaydet" }).click());
  const config = created.body.config ?? {};
  check("oluşturma 200", created.status === 200);
  check("gövde connectorId soap-generic, kind soap", created.body.connectorId === "soap-generic" && config.kind === "soap");
  check("gövdede REST/hesaplanan/olay alanı yok", ["baseUrl", "path", "pagination", "computedKpiMap", "eventTypeField", "eventSubjectField", "eventTimeField"].every((k) => !(k in config)));
  check("gövde değerleri formdan", config.soapVersion === "1.2" && config.maxRecords === 500 && config.parameters?.Status === "active" && config.secretEnvVar === SECRET_ENV);
  const allowed = new Set(["kind", "endpointUrl", "soapVersion", "soapAction", "operation", "operationNamespace", "responseElement", "parameters", "authType", "secretEnvVar", "apiKeyHeader", "entity", "recordsPath", "idField", "updatedAtField", "updatedSinceParam", "maxRecords", "fieldMap", "kpiFieldMap", "kpiObservedAtField"]);
  check("gövdede yalnızca SOAP alanları; sır değeri alanı yok", Object.keys(config).every((k) => allowed.has(k)));
  await page.getByRole("status").filter({ hasText: "Konnektör tanımlandı." }).waitFor();
  check("TR başarı mesajı", true);
  await page.getByText("SOAP · GetCustomers · https://erp.example.com/services/Customer.asmx").first().waitFor();
  check("liste etiketi SOAP · operasyon · uç nokta", true);

  // --- EN: aynı form İngilizce ---
  await openSoapForm("en");
  const noteEn = await page.getByTestId("soap-form-note").innerText();
  check("EN not metni", noteEn.startsWith("HTTPS only.") && noteEn.includes("WSDL import, pagination and WS-Security are not supported"));
  for (const label of ["SOAP endpoint (HTTPS)", "Read operation", "Operation namespace", "Records path", "Authentication", "Credential environment variable name", "Maximum records"]) {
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
