#!/usr/bin/env node
/**
 * İlk kullanım tarayıcı smoke'u: sektör seçmemiş bir CEO'nun Yönetim Merkezi →
 * sektör/ölçek/öncelik sihirbazı → "30 saniyede sektörünüz" → örnek veri (etiketli,
 * vakaya dönüşemez) → kendi verisiyle analiz → karar vakası → kararı kabul → sorumlu
 * ve vadeli aksiyon akışını gerçek Chrome'da doğrular.
 *
 * YALNIZCA atılabilir test DB'si ve sentetik kurumla çalıştırın (kendi verilerinizle değil):
 *   BASE_URL=http://127.0.0.1:3237 EMAIL=ceo-c@abys.test PW='<sentetik parola>' \
 *     node scripts/first-use-browser-smoke.mjs .data/first-use
 * Kullanıcının kurumunda sektör odağı OLMAMALIDIR. Ekran görüntüleri verilen dizine yazılır.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
for (const name of ["BASE_URL", "EMAIL", "PW"]) {
  if (!process.env[name]) throw new Error(`${name} gerekli; varsayılan hedef veya kimlik bilgisi yoktur`);
}
const outDir = process.argv[2] ?? ".data/first-use";
mkdirSync(outDir, { recursive: true });
const BASE = process.env.BASE_URL;
const out = outDir;
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`); };
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
try {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("E-posta", { exact: true }).fill(process.env.EMAIL);
  await page.getByLabel("Parola", { exact: true }).fill(process.env.PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/dashboard$/);
  const card = page.getByTestId("sector-focus-card");
  await card.waitFor({ timeout: 20000 });
  check("Yönetim Merkezi: sektör seçilmemiş kullanıcıya giriş kartı", (await card.innerText()).includes("Sektörümü seç"));
  await page.screenshot({ path: `${out}/fu-1-dashboard.png` });
  await card.getByRole("link", { name: /Sektörümü seç/ }).click();
  await page.waitForURL(/sector-intel/);
  await page.getByTestId("si-wizard").waitFor();
  check("İlk kullanım sihirbazı açıldı", true);
  await page.getByLabel(/Sektör ara/).fill("Suyun");
  await page.getByRole("button", { name: /Suyun toplanması/ }).first().click();
  await page.getByText(/3 · Önceliğiniz/).waitFor();
  await page.getByText(/Gelir getirmeyen su/).first().click();
  await page.screenshot({ path: `${out}/fu-2-wizard.png`, fullPage: true });
  await page.getByRole("button", { name: /^Başla$/ }).click();
  await page.locator('[data-problem="36-nrw"]').waitFor();
  const clarity = page.getByTestId("si-clarity");
  const ctext = await clarity.innerText();
  check("30 saniye bloğu: kaynaklı bulgular + tek birincil aksiyon", (await clarity.locator("li").count()) >= 1 && (await clarity.getByText("Kaynaklı").count()) >= 1, ctext.split("\n").slice(1, 3).join(" | ").slice(0, 160));
  check("Öne çıkan sorunlar en fazla 5", (await page.locator("[data-problem]").count()) <= 5);
  check("Operasyonel süreçler gösteriliyor", (await page.getByTestId("si-processes").count()) === 1);
  check("Bölüm düzeyi uyarısı yok (kendi dosyası)", !(await page.getByTestId("si-overview").innerText()).includes("bölüm düzeyi analiz"));
  await page.screenshot({ path: `${out}/fu-3-overview.png`, fullPage: true });
  await page.getByTestId("si-primary-action").click();
  const prob = page.locator('[data-problem="36-nrw"]');
  await prob.getByRole("button", { name: /Örnek veriyle dene/ }).waitFor();
  check("Birincil aksiyon öncelikli sorunun aracını açtı", (await prob.innerText()).includes("Su dengesi"));
  await prob.getByRole("button", { name: /Örnek veriyle dene/ }).click();
  await prob.locator('[data-run-source="sample"]').waitFor();
  check("Örnek veri açıkça etiketli ve vakaya dönüştürülemiyor", (await prob.getByText(/ÖRNEK VERİ/).count()) >= 1 && (await prob.getByRole("button", { name: /Karar vakasına/ }).count()) === 0);
  const csv = "Bölge;Sisteme Giren;Faturalanan;Ücretsiz;Şebeke_km;Gün;Tarife\nMerkez;120.000;78.000;2.000;40;30;35\nSanayi;60.000;54.000;500;15;30;35\nKuzey;45.000;24.000;1.000;22;30;35\n";
  writeFileSync(`${out}/dma.csv`, csv);
  await prob.locator('input[type="file"]').first().setInputFiles(`${out}/dma.csv`);
  await prob.locator('[data-run-source="upload"]').waitFor();
  const upText = await prob.innerText();
  check("Yüklenen veriyle gerçek hesap (NRW %)", /NRW oranı/.test(upText) && upText.includes("Kuzey"), (upText.match(/Gelir getirmeyen su %[\d,]+/) ?? [""])[0]);
  await prob.getByRole("button", { name: /Karar vakasına dönüştür/ }).click();
  await prob.getByRole("status").waitFor();
  await page.screenshot({ path: `${out}/fu-4-case.png`, fullPage: true });
  await prob.getByRole("link", { name: /Karar Merkezi'ne git/ }).click();
  await page.waitForURL(/\/dashboard\/decisions/);
  const title = "Kayıp hacmi en yüksek bölgelerde kaçak tespiti ve sayaç kontrolü";
  await page.getByText(title).first().waitFor({ timeout: 20000 });
  check("Vaka Karar Merkezi'nde görünüyor", true);
  const row = page.locator("li, article, div").filter({ hasText: title }).filter({ has: page.getByRole("button", { name: /incele/ }) }).last();
  await row.getByRole("button", { name: /incele/ }).click();
  await page.getByRole("button", { name: /Öneriyi kabul et/ }).first().click();
  await page.getByRole("button", { name: /Kararı kaydet/ }).click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  const actions = await page.evaluate(async () => (await (await fetch("/api/actions", { cache: "no-store" })).json()));
  const list = actions.actions ?? actions.items ?? [];
  const act = list.find((a) => (a.title ?? "").includes("Kayıp hacmi"));
  check("Karar → sorumlu ve vadesi olan aksiyon oluştu", Boolean(act && (act.dueAt || act.due_at)), act ? `vade ${(act.dueAt ?? act.due_at ?? "").slice(0, 10)} · durum ${act.status}` : JSON.stringify(Object.keys(actions)));
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.getByTestId("sector-focus-card").waitFor();
  const card2 = await page.getByTestId("sector-focus-card").innerText();
  check("Yönetim Merkezi kartı artık sektörü ve öncelikli sorunu gösteriyor", card2.includes("Suyun") && card2.includes("Gelir getirmeyen su"));
  await page.screenshot({ path: `${out}/fu-5-dashboard-after.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/dashboard/sector-intel`, { waitUntil: "networkidle" });
  await page.getByTestId("si-clarity").waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("Mobil (390px) yatay taşma yok", overflow <= 1, `fark ${overflow}px`);
  await page.screenshot({ path: `${out}/fu-6-mobile.png`, fullPage: true });
} catch (e) {
  check("akış istisnasız tamamlandı", false, String(e).slice(0, 300));
  await page.screenshot({ path: `${out}/fu-error.png`, fullPage: true }).catch(() => {});
}
check("Sayfa hatası yok", errors.length === 0, errors.join(" | ").slice(0, 200));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`TOTAL passed=${results.length - failed} failed=${failed}`);
process.exit(failed ? 1 : 0);
