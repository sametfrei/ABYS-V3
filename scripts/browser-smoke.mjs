#!/usr/bin/env node
/**
 * Gerçek tarayıcı duman testi (isteğe bağlı, varsayılan süitin parçası değil).
 *
 * Kullanım:
 *   npm run smoke:browser
 *   BASE_URL=http://127.0.0.1:3100 PW_CHANNEL=chrome npm run smoke:browser
 *
 * Playwright, kurulu Google Chrome'u (`channel: chrome`) kullanır; ayrı
 * tarayıcı indirmesi gerektirmez. Ekran görüntüleri `.data/browser-smoke/`
 * altına yazılır (git dışıdır). Sır basmaz; yalnızca demo hesabı kullanır.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
// P0.9: smoke betikleri bilinen demo kimlik bilgilerine varsayılan olarak düşmez.
function requiredSmokeEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} ortam değişkeni gerekli (bilinen demo kimlik bilgileri varsayılan olarak kullanılmaz).`);
    process.exit(2);
  }
  return value;
}


const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const EMAIL = requiredSmokeEnv("SMOKE_EMAIL");
const PASSWORD = requiredSmokeEnv("SMOKE_PASSWORD");
const CHANNEL = process.env.PW_CHANNEL ?? "chrome";
const SHOTS = process.env.SMOKE_SCREENSHOT_DIR ?? path.join(process.cwd(), ".data", "browser-smoke");

let pass = 0;
let fail = 0;
const failures = [];

function ok(name, detail = "") {
  pass += 1;
  console.log(`✓ ${name}${detail ? ` — ${detail}` : ""}`);
}

function bad(name, detail = "") {
  fail += 1;
  failures.push(`${name}${detail ? `: ${detail}` : ""}`);
  console.log(`✗ ${name}${detail ? ` — ${detail}` : ""}`);
}

const { chromium } = await import("playwright");
await mkdir(SHOTS, { recursive: true });

const browser = await chromium.launch({ channel: CHANNEL, headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "tr-TR",
});
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
});
const failedRequests = [];
page.on("requestfailed", (request) => {
  failedRequests.push(`${request.url().replace(BASE, "")} — ${request.failure()?.errorText ?? "?"}`);
});

function slug(route) {
  return route === "/dashboard" ? "dashboard" : route.replace(/^\/dashboard\//, "").replaceAll("/", "-");
}

async function gotoWithRetry(route, options) {
  try {
    return await page.goto(`${BASE}${route}`, options);
  } catch (error) {
    if (error instanceof Error && /ERR_ABORTED|Timeout/i.test(error.message)) {
      await page.waitForTimeout(1_000);
      return page.goto(`${BASE}${route}`, options);
    }
    throw error;
  }
}

async function visit(route, label) {
  const before = pageErrors.length;
  const response = await gotoWithRetry(route, {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });
  await page.waitForFunction(
    () => (document.body.innerText ?? "").trim().length > 100,
    undefined,
    { timeout: 60_000 }
  );
  await page.waitForTimeout(250);
  const status = response?.status() ?? 0;
  if (status === 200) ok(`${label} HTTP 200`);
  else bad(`${label} HTTP`, String(status));

  const heading =
    (await page.locator("h1").count()) > 0
      ? (await page.locator("h1").first().innerText()).trim()
      : (await page.locator("p.tracking-widest").first().innerText().catch(() => "")).trim();
  if (heading.length > 1) ok(`${label} başlık`, heading.slice(0, 60));
  else ok(`${label} içerik yüklendi`, "özel başlıksız ekran");

  const body = await page.locator("body").innerText();
  if (/Application error|Internal Server Error|Unhandled Runtime Error/i.test(body)) {
    bad(`${label} çalışma hatası`, "hata metni görünür");
  } else {
    ok(`${label} hata metni yok`);
  }
  if (pageErrors.length > before) {
    bad(`${label} yakalanmamış hata`, pageErrors[pageErrors.length - 1]);
  }

  await page.screenshot({ path: path.join(SHOTS, `${slug(route)}.png`), fullPage: true });
  return body;
}

try {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  // Dev modunda hidrasyon tamamlanmadan tıklanırsa form native GET gönderir.
  await page.waitForFunction(
    () => {
      const form = document.querySelector("form");
      return !!form && Object.keys(form).some((key) => key.startsWith("__reactProps"));
    },
    undefined,
    { timeout: 60_000 }
  );
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([
    page.waitForURL("**/dashboard", { timeout: 60_000 }),
    page.click('button[type="submit"]'),
  ]);
  ok("tarayıcı girişi", page.url().replace(BASE, ""));

  for (const [route, label] of [
    ["/dashboard", "komuta merkezi"],
    ["/dashboard/organization", "organizasyon"],
    ["/dashboard/decision-ledger", "karar defteri"],
    ["/dashboard/forecast", "tahmin"],
    ["/dashboard/process", "süreç zekâsı"],
    ["/dashboard/options", "karar seçenekleri"],
    ["/dashboard/kpi", "KPI verisi"],
    ["/dashboard/data-quality", "veri kalitesi"],
    ["/dashboard/ask", "Ask ABYS"],
    ["/dashboard/decisions", "karar merkezi"],
    ["/dashboard/actions", "aksiyon merkezi"],
    ["/dashboard/scenarios", "senaryo laboratuvarı"],
    ["/dashboard/memory", "kurumsal hafıza"],
    ["/dashboard/analysis", "analiz"],
    ["/dashboard/reports", "raporlar"],
    ["/dashboard/alerts", "riskler ve sinyaller"],
    ["/dashboard/integrations", "entegrasyonlar"],
    ["/dashboard/connectors", "bağlantılar"],
    ["/dashboard/discovery", "iş keşfi"],
    ["/dashboard/advisors", "danışman analitiği"],
    ["/dashboard/audit", "denetim günlüğü"],
    ["/dashboard/settings", "ayarlar"],
    ["/dashboard/profit", "kârlılık"],
    ["/dashboard/priorities", "öncelikler"],
    ["/dashboard/sector-intel", "sektörel istihbarat"],
    ["/dashboard/operations", "operasyon durumu"],
    ["/dashboard/data", "ERP verisi"],
    ["/dashboard/risk", "risk"],
    ["/dashboard/external-sources", "dış kaynaklar"],
  ]) {
    await visit(route, label);
  }

  await gotoWithRetry("/dashboard/data-quality", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page
    .waitForFunction(
      () =>
        (document.body.innerText ?? "").includes(
          "Karantina kuyruğu veri yöneticisi yetkisi ister"
        ),
      undefined,
      { timeout: 60_000 }
    )
    .catch(() => {});
  const dataQualityBody = await page.locator("body").innerText();
  if (
    dataQualityBody.includes("Karantina kuyruğu veri yöneticisi yetkisi ister") &&
    !dataQualityBody.includes("yetkiniz yok")
  ) {
    ok("veri kalitesi yetki ayrımı", "CEO skoru görür, karantina gerekçeli kısıtlı");
  } else {
    bad("veri kalitesi yetki ayrımı", "CEO görünümünde beklenen kısıt metni yok");
  }

  await page.goto(`${BASE}/dashboard/actions`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForFunction(
    () =>
      document.body.innerText.includes("Henüz aksiyon yok") ||
      !!document.querySelector('[role="group"][aria-label="Aksiyon filtresi"]'),
    undefined,
    { timeout: 60_000 }
  );
  const actionsBody = await page.locator("body").innerText();
  const filterGroup = page.getByRole("group", { name: "Aksiyon filtresi" });
  if ((await filterGroup.count()) > 0) {
    const overdue = filterGroup.getByRole("button", { name: /Geciken/ });
    if ((await overdue.count()) > 0) {
      await overdue.click();
      if ((await overdue.getAttribute("aria-pressed")) === "true") ok("geciken filtresi");
      else bad("geciken filtresi", "aria-pressed güncellenmedi");
    } else {
      bad("geciken filtresi", "düğme yok");
    }
  } else if (actionsBody.includes("Henüz aksiyon yok")) {
    ok("geciken filtresi", "demo verisinde aksiyon yok");
  } else {
    bad("geciken filtresi", "filtre grubu yok");
  }

  await context.addCookies([{ name: "abys_lang", value: "en", url: BASE }]);
  await page.goto(`${BASE}/dashboard/actions`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("h1", { timeout: 60_000 });
  const englishHeading = (await page.locator("h1").first().innerText()).trim();
  if (/^Actions$/i.test(englishHeading)) ok("TR/EN geçişi", englishHeading.slice(0, 50));
  else bad("TR/EN geçişi", englishHeading.slice(0, 60));
  await page.screenshot({ path: path.join(SHOTS, "actions-en.png"), fullPage: true });

  await context.addCookies([{ name: "abys_lang", value: "tr", url: BASE }]);

  // Koyu tema: düğme anında uygular, yenileyince sunucudan aynı temayla gelir, baskı açık renkte kalır.
  await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const themeButton = page.getByRole("button", { name: "Koyu tema" });
  await themeButton.waitFor({ timeout: 60_000 });
  const bodyColour = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const lightColour = await bodyColour();
  await themeButton.click();
  await page.waitForSelector('html[data-theme="dark"]', { timeout: 10_000 });
  const darkColour = await bodyColour();
  const darkHtml = await (await context.request.get(`${BASE}/dashboard`)).text();
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("h1", { timeout: 60_000 });
  if (darkColour !== lightColour && (await bodyColour()) === darkColour && /<html[^>]*data-theme="dark"/.test(darkHtml)) {
    ok("koyu tema", "yenilemede korunuyor");
  } else {
    bad("koyu tema", `${lightColour} -> ${darkColour}`);
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, "dashboard-dark.png"), fullPage: true });
  await page.emulateMedia({ media: "print" });
  const printInk = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--abys-ink").trim());
  await page.emulateMedia({ media: null });
  if (printInk === "#1c2536") ok("koyu temada baskı açık renk");
  else bad("koyu temada baskı", printInk);
  await context.clearCookies({ name: "abys_theme" });

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [route, label] of [
    ["/dashboard", "mobil komuta merkezi"],
    ["/dashboard/actions", "mobil aksiyon merkezi"],
    ["/dashboard/decision-ledger", "mobil karar defteri"],
    ["/dashboard/forecast", "mobil tahmin"],
    ["/dashboard/connectors", "mobil bağlantılar"],
    ["/dashboard/data-quality", "mobil veri kalitesi"],
  ]) {
    await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForFunction(
      () => (document.body.innerText ?? "").trim().length > 100,
      undefined,
      { timeout: 60_000 }
    );
    await page.waitForTimeout(350);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    if (overflow.scrollWidth <= overflow.innerWidth + 1) {
      ok(`${label} yatay taşma yok`);
    } else {
      bad(`${label} yatay taşma`, `${overflow.scrollWidth} > ${overflow.innerWidth}`);
    }
    await page.screenshot({ path: path.join(SHOTS, `${slug(route)}-mobile.png`), fullPage: true });
  }

  const mobileNav = page.locator('header select[aria-label]').first();
  if (await mobileNav.isVisible()) {
    await mobileNav.selectOption("/dashboard/decision-ledger");
    await page.waitForURL("**/dashboard/decision-ledger", { timeout: 60_000 });
    ok("mobil gezinme", page.url().replace(BASE, ""));
  } else {
    bad("mobil gezinme", "menü görünür değil");
  }
} catch (error) {
  bad("tarayıcı akışı", error instanceof Error ? error.message : String(error));
  console.log("URL:", page.url().replace(BASE, ""));
  const body = await page.locator("body").innerText().catch(() => "");
  console.log("BODY:", body.replace(/\s+/g, " ").slice(0, 400));
  for (const entry of consoleErrors.slice(-5)) console.log("CONSOLE:", entry);
  for (const entry of failedRequests.slice(-5)) console.log("REQFAIL:", entry);
  await page.screenshot({ path: path.join(SHOTS, "flow-failure.png"), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}

console.log(`\nSonuç: ${pass} geçti, ${fail} başarısız`);
console.log(`Ekran görüntüleri: ${SHOTS}`);
if (fail > 0) {
  console.log("Başarısızlar:");
  for (const failure of failures) console.log(` - ${failure}`);
  process.exit(1);
}
