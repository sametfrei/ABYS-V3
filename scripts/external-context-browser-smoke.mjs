#!/usr/bin/env node
/**
 * Gerçek tarayıcı kabul testi: dış bağlam gözleminin karar panelindeki yaşam döngüsü.
 *
 *   data_admin sentetik gözlemi içe alır (201)
 *   → inceleme yetkisi olmayan data_admin panelde Kabul/Reddet görmez
 *   → CEO karar vakasını açar, panelde aday gözlemi "Kabul et" ile kabul eder (review 200)
 *   → kabul edilen gözlemi "Bu vakaya bağla" ile vakaya bağlar (link 200)
 *   → API'de vaka bağlantısı ve accepted durum doğrulanır.
 *
 * Ön koşul: yalnızca atılabilir test DB'si üzerinde çalışan izole uygulama,
 * demo bootstrap ve `scripts/seed-external-context-browser-smoke.ts`.
 *
 *   BASE_URL=http://127.0.0.1:3244 SMOKE_CEO_EMAIL=... SMOKE_CEO_PASSWORD=... \
 *   SMOKE_DATA_ADMIN_EMAIL=... SMOKE_DATA_ADMIN_PASSWORD=... \
 *   SMOKE_VIEWER_EMAIL=... SMOKE_VIEWER_PASSWORD=... \
 *   node scripts/external-context-browser-smoke.mjs
 *
 * Ağ: yalnızca BASE_URL. `sourceUri` (https://example.com/...) yalnızca üst veri olarak
 * saklanır; bu betik bağlantıya tıklamaz, hiçbir sağlayıcıyı çağırmaz.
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

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3244").replace(/\/$/, "");
const CEO_EMAIL = requiredEnv("SMOKE_CEO_EMAIL");
const CEO_PASSWORD = requiredEnv("SMOKE_CEO_PASSWORD");
const ADMIN_EMAIL = requiredEnv("SMOKE_DATA_ADMIN_EMAIL");
const ADMIN_PASSWORD = requiredEnv("SMOKE_DATA_ADMIN_PASSWORD");
const VIEWER_EMAIL = process.env.SMOKE_VIEWER_EMAIL ?? "";
const VIEWER_PASSWORD = process.env.SMOKE_VIEWER_PASSWORD ?? "";
const CHANNEL = process.env.PW_CHANNEL ?? "chrome";
const SHOTS = process.env.SCREENSHOT_DIR ?? "";
const RUN = Date.now().toString(36);
const SUMMARY = `Synthetic input costs increased (${RUN})`;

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

async function login(email, password) {
  await context.clearCookies();
  const response = await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "login page should load");
  await page.waitForFunction(() => {
    const form = document.querySelector("form");
    return !!form && Object.keys(form).some((key) => key.startsWith("__reactProps"));
  });
  await page.fill("#email", email);
  await page.fill("#password", password);
  await Promise.all([page.waitForURL("**/dashboard"), page.locator('button[type="submit"]').click()]);
  await context.addCookies([{ name: "abys_lang", value: "tr", url: BASE }]);
}

async function api(method, url, body) {
  return page.evaluate(
    async ({ method, url, body }) => {
      const response = await fetch(url, {
        method,
        cache: "no-store",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    { method, url, body }
  );
}

async function openCase(title) {
  const response = await page.goto(`${BASE}/dashboard/decisions`, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "decisions page should load");
  const header = page.getByTestId("case-card-header").filter({ hasText: title }).first();
  await header.waitFor();
  await header.click();
  await page.getByText("KARAR ZEKÂSI — KANIT ÖZETİ").first().waitFor();
}

try {
  // --- 1. data_admin sentetik gözlemi içe alır ---
  await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  check("data_admin oturumu açıldı", true);
  const ingest = await api("POST", "/api/external-context", {
    source: {
      provider: "synthetic",
      category: "market",
      name: "Synthetic market feed",
      sourceUri: "https://example.com/synthetic-market",
      licenseId: "TEST-LICENSE",
      attributionText: "Synthetic data; browser smoke.",
      accessMode: "manual",
    },
    observation: {
      externalId: `browser-smoke-${RUN}`,
      topic: "input-cost",
      geography: "synthetic",
      summary: SUMMARY,
      publishedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      observedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      relevanceScore: 0.9,
      confidence: 0.9,
      payload: { synthetic: true },
    },
  });
  check(`gözlem içe alındı (HTTP ${ingest.status})`, ingest.status === 201);
  const observationId = ingest.body?.observation?.id ?? ingest.body?.id;
  check("gözlem kimliği döndü", typeof observationId === "string" && observationId.length > 0);
  const reviewDenied = await api("POST", `/api/external-context/${observationId}/review`, { decision: "accepted" });
  check("data_admin gözlemi kabul edemez (403)", reviewDenied.status === 403);

  // Vaka listesi (CEO ile aynı kurum)
  const cases = await api("GET", "/api/decision-cases");
  const caseList = (cases.body?.cases ?? []).filter((item) => item.status === "open");
  check(`kurumda en az 1 açık karar vakası var (${caseList.length})`, cases.status === 200 && caseList.length >= 1);
  const target = { id: caseList[0].id, title: caseList[0].case?.title ?? "" };
  check("hedef vakanın başlığı var", target.title.length > 0);

  // --- 2. inceleme yetkisi olmayan ikinci data_admin Kabul/Reddet görmez ---
  if (VIEWER_EMAIL && VIEWER_PASSWORD) {
    await login(VIEWER_EMAIL, VIEWER_PASSWORD);
    await openCase(target.title);
    await page.waitForLoadState("networkidle");
    // "Reddet" karar seçenekleri bölümünde de bulunur; kontrol dış bağlam bölümüyle sınırlıdır.
    check("inceleme yetkisiz data_admin dış bağlam inceleme bölümünü görmez", (await page.getByText("DIŞ BAĞLAM — KAYNAK VE LİSANS İZİ").count()) === 0);
    check("inceleme yetkisiz data_admin aday gözlem satırını ve Kabul/Reddet'i görmez", (await page.getByText(SUMMARY).count()) === 0);
    check("inceleme yetkisiz data_admin 'Kabul et' görmez", (await page.getByRole("button", { name: "Kabul et", exact: true }).count()) === 0);
  }

  // --- 3. CEO panelde kabul eder ve vakaya bağlar ---
  await login(CEO_EMAIL, CEO_PASSWORD);
  check("CEO oturumu açıldı", true);
  await openCase(target.title);
  const candidate = page.locator("div.border-t.pt-2").filter({ hasText: SUMMARY }).filter({ has: page.getByRole("button", { name: "Kabul et", exact: true }) }).first();
  await candidate.waitFor();
  check("aday gözlem panelde görünür (kaynak + lisans izi)", (await candidate.innerText()).includes("Synthetic market feed") && (await candidate.innerText()).includes("TEST-LICENSE"));
  await shot("external-context-before-accept.png");

  const [reviewResponse] = await Promise.all([
    page.waitForResponse((r) => r.url() === `${BASE}/api/external-context/${observationId}/review` && r.request().method() === "POST"),
    candidate.getByRole("button", { name: "Kabul et", exact: true }).click(),
  ]);
  check(`'Kabul et' → review HTTP ${reviewResponse.status()}`, reviewResponse.status() === 200);

  const accepted = page.locator("div.border-t.pt-2").filter({ hasText: SUMMARY }).filter({ has: page.getByRole("button", { name: "Bu vakaya bağla", exact: true }) }).first();
  await accepted.waitFor();
  check("kabul edilen gözlem 'Bu vakaya bağla' ile görünür", true);
  const [linkResponse] = await Promise.all([
    page.waitForResponse((r) => r.url() === `${BASE}/api/decision-cases/${target.id}/external-context` && r.request().method() === "POST"),
    accepted.getByRole("button", { name: "Bu vakaya bağla", exact: true }).click(),
  ]);
  check(`'Bu vakaya bağla' → link HTTP ${linkResponse.status()}`, linkResponse.status() === 200);
  await page.getByRole("button", { name: "Bu vakaya bağla", exact: true }).filter({ hasText: "Bu vakaya bağla" }).first().waitFor({ state: "detached", timeout: 15_000 }).catch(() => {});
  await shot("external-context-after-link.png");

  // --- 4. API doğrulaması ---
  const linked = await api("GET", `/api/decision-cases/${target.id}/external-context`);
  const linkedIds = JSON.stringify(linked.body ?? {});
  check("vaka bağlantıları gözlem kimliğini içerir", linked.status === 200 && linkedIds.includes(observationId));
  const acceptedList = await api("GET", "/api/external-context?status=accepted");
  const acceptedRow = (acceptedList.body?.observations ?? []).find((item) => item.id === observationId);
  check("gözlem accepted listesinde", acceptedList.status === 200 && !!acceptedRow);
  check("accepted kaydında lisans ve kaynak üst verisi korunur", acceptedRow?.licenseId === "TEST-LICENSE" && acceptedRow?.sourceName === "Synthetic market feed");

  check("sayfa hatası yok", pageErrors.length === 0);
  check("BASE_URL dışına tarayıcı isteği yok", offHostRequests.length === 0);
  console.log(`Dış bağlam karar paneli tarayıcı kabulü: ${passed}/${passed} kontrol geçti`);
} catch (error) {
  console.error("✗", error instanceof Error ? error.message : error);
  if (pageErrors.length) console.error("page errors:", pageErrors);
  if (offHostRequests.length) console.error("off-host requests:", offHostRequests);
  await shot("external-context-failure.png").catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
