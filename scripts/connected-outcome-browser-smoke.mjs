#!/usr/bin/env node
/**
 * Bağlı veri → karar → aksiyon → veriyle ölçülen sonuç tarayıcı smoke'u.
 * Veri yöneticisi dosya konnektörleriyle (müşteri, fatura, tahsilat) sentetik ERP
 * verisini içe aktarır; CEO sektör aracını DOSYA YÜKLEMEDEN bağlı veriyle çalıştırır,
 * vaka → karar → aksiyon üretir; yeni tahsilat senkronlanınca izleme analizi
 * sonucu veriyle ölçer ve Komuta Merkezi'nde görünür.
 *
 * YALNIZCA atılabilir test DB'si ve sentetik kurumla (sektör odağı olmayan):
 *   BASE_URL=http://127.0.0.1:3238 ADMIN_EMAIL=... CEO_EMAIL=... PW='<sentetik>' \
 *     node scripts/connected-outcome-browser-smoke.mjs .data/connected-outcome
 */
import { chromium, request as pwRequest } from "playwright";
import { mkdirSync } from "node:fs";
for (const n of ["BASE_URL", "ADMIN_EMAIL", "CEO_EMAIL", "PW"]) if (!process.env[n]) throw new Error(`${n} gerekli; varsayılan yoktur`);
const BASE = process.env.BASE_URL, PW = process.env.PW, out = process.argv[2] ?? ".data/connected-outcome";
mkdirSync(out, { recursive: true });
const results = [];
const check = (n, ok, d = "") => { results.push(ok); console.log(`${ok ? "✓" : "✗"} ${n}${d ? ` — ${d}` : ""}`); };
const day = (o) => new Date(Date.now() + o * 86400000).toISOString().slice(0, 10);

// Veri yöneticisi: konnektör oluşturma ve dosya içe aktarma (gerçek API, sentetik veri)
const admin = await pwRequest.newContext({ baseURL: BASE });
let r = await admin.post("/api/auth/login", { data: { email: process.env.ADMIN_EMAIL, password: PW } });
check("veri yöneticisi giriş", r.ok());
async function connector(name, entity, idField, fieldMap) {
  const res = await admin.post("/api/connectors", { data: { connectorId: "file-import", name, config: { kind: "file", entity, idField, fieldMap } } });
  return (await res.json()).id;
}
async function imp(id, csv, file) {
  const res = await admin.post(`/api/connectors/${id}/import`, { multipart: { file: { name: file, mimeType: "text/csv", buffer: Buffer.from(csv) } } });
  return { status: res.status(), body: await res.json() };
}
const cust = await connector("ERP müşteri", "customer", "id", { name: "name" });
const inv = await connector("ERP fatura", "invoice", "no", { customerId: "customer_id", invoice_number: "no", amount: "amount", due_date: "due_date", currency: "currency", status: "status" });
const pay = await connector("ERP tahsilat", "payment", "id", { invoiceId: "invoice_id", amount: "amount", status: "status" });
await imp(cust, "id,name\nC1,Anadolu Gıda\nC2,Ege Market", "m.csv");
const invRes = await imp(inv, `no,customer_id,amount,due_date,currency,status\nINV-1,C1,100000,${day(-100)},TRY,open\nINV-2,C1,50000,${day(20)},TRY,open\nINV-3,C2,40000,${day(-10)},TRY,open`, "f.csv");
const payBase = "id,invoice_id,amount,status\nP1,INV-3,10000,completed";
await imp(pay, payBase, "t.csv");
check("konnektörlerle kanonik kayıt yazıldı", invRes.status === 200 && invRes.body.writtenCount === 3, `fatura ${invRes.body.writtenCount}`);

const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "tr-TR" })).newPage();
const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
try {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("E-posta", { exact: true }).fill(process.env.CEO_EMAIL);
  await page.getByLabel("Parola", { exact: true }).fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/dashboard$/);
  await page.goto(`${BASE}/dashboard/sector-intel`, { waitUntil: "networkidle" });
  await page.getByTestId("si-wizard").waitFor();
  await page.getByLabel(/Sektör ara/).fill("Toptan ticaret");
  await page.getByRole("button", { name: /Toptan ticaret/ }).first().click();
  await page.getByText(/3 · Önceliğiniz/).waitFor();
  await page.getByText(/geç ödemeleri/).first().click();
  await page.getByRole("button", { name: /^Başla$/ }).click();
  const prob = page.locator('[data-problem="46-ar"]');
  await prob.waitFor();
  await prob.getByRole("button", { name: /Alacak riski/ }).first().click();
  await prob.getByTestId("si-run-connected").click();
  await prob.locator('[data-run-source="connected"]').waitFor();
  const t1 = await prob.innerText();
  check("Bağlı veriyle analiz (dosya yüklemeden)", t1.includes("Bağlı veri") && t1.includes("72,2"), (t1.match(/Vadesi geçmiş oranı\s*\n?\s*[\d,]+ %/) ?? [""])[0].replace(/\n/g, " "));
  await page.screenshot({ path: `${out}/cu-1-connected.png`, fullPage: true });
  await prob.getByRole("button", { name: /Karar vakasına dönüştür/ }).click();
  await prob.getByRole("status").waitFor();
  check("Vaka oluşturuldu", true);
  await page.goto(`${BASE}/dashboard/decisions`, { waitUntil: "networkidle" });
  const title = "Tahsilat önceliği listesine göre aranacak müşteriler";
  await page.getByText(title).first().waitFor();
  const row = page.locator("li, article, div").filter({ hasText: title }).filter({ has: page.getByRole("button", { name: /incele/ }) }).last();
  await row.getByRole("button", { name: /incele/ }).click();
  await page.getByRole("button", { name: /Öneriyi kabul et/ }).first().click();
  await page.getByRole("button", { name: /Kararı kaydet/ }).click();
  await page.waitForTimeout(1500);
  const acts = await page.evaluate(async () => (await (await fetch("/api/actions", { cache: "no-store" })).json()));
  check("Karar → aksiyon", (acts.actions ?? []).some((a) => (a.title ?? "").includes("Tahsilat")));

  // Aksiyon sonrası yeni tahsilat ERP'den gelir
  const again = await imp(pay, `${payBase}\nP2,INV-1,100000,completed`, "t2.csv");
  check("Yeni tahsilat senkronlandı", again.status === 200);

  await page.goto(`${BASE}/dashboard/sector-intel`, { waitUntil: "networkidle" });
  await prob.waitFor();
  await prob.getByRole("button", { name: /Alacak riski/ }).first().click();
  await prob.getByTestId("si-run-connected").click();
  await prob.locator('[data-run-source="connected"]').waitFor();
  const m = prob.getByTestId("si-measure");
  await m.waitFor();
  check("İzleme analizinde 'Sonucu ölç' önerisi", (await m.innerText()).includes(title));
  await m.getByRole("button", { name: /Sonucu ölç/ }).click();
  await m.getByRole("status").waitFor();
  const note = await m.getByRole("status").innerText();
  check("Sonuç veriyle ölçüldü ve karara bağlandı", /72,2 % → 37,5 %/.test(note) && note.includes("iyileşti"), note.slice(0, 140));
  await page.screenshot({ path: `${out}/cu-2-measured.png`, fullPage: true });
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const cc = await page.evaluate(async () => (await (await fetch("/api/command-center", { cache: "no-store" })).json()));
  check("Komuta Merkezi ölçülen sonucu raporluyor", cc.outcomesImprovedTotal === 1 && (cc.outcomes?.[0]?.note ?? "").startsWith("Veriyle ölçülen"));
  const body = await page.locator("body").innerText();
  check("Yönetici özetinde iyileşen sonuç sayısı görünür", /1\s*\n?\s*İyileşme sağlanan sonuç/.test(body));
  check("Bağlı veri varken 'veri bağlayın' denmez; KPI eşlemesi istenir", !body.includes("veri bağlandığında oluşur") && body.includes("Bağlı veri var ancak KPI gözlemi yok"));
  await page.screenshot({ path: `${out}/cu-3-dashboard.png`, fullPage: true });
} catch (e) {
  check("akış istisnasız", false, String(e).slice(0, 300));
  await page.screenshot({ path: `${out}/cu-error.png`, fullPage: true }).catch(() => {});
}
check("Sayfa hatası yok", errors.length === 0, errors.join(" | ").slice(0, 200));
await browser.close(); await admin.dispose();
const f = results.filter((x) => !x).length; console.log(`TOTAL passed=${results.length - f} failed=${f}`); process.exit(f ? 1 : 0);
