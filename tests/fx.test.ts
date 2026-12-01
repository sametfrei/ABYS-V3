import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Kur altyapısı. Sağlayıcı SAHTEdir (ağ yok) ve kurlar yalnızca bu testin deterministik fikstürüdür:
 * ürün kodu sabit/örnek kur kullanmaz. Gerçek TCMB biçimi için ayrıştırıcı test fikstürü kullanılır.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-fx-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

const nextHeaders = (await import("next/headers")) as unknown as { __setTestCookie: (n: string, v: string | undefined) => void };
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { parseTcmbXml, tcmbUrl, createTcmbProvider } = await import("../src/lib/fx/tcmb");
const { lookupRate, ensureBulletins, roundMoney, setFxProviderOverride, addDays } = await import("../src/lib/fx/service");
const { saveBulletin } = await import("../src/lib/db/repos/fx");
const { DEFAULT_FX_SETTINGS } = await import("../src/lib/fx/types");
const connectorsRoute = await import("../src/app/api/connectors/route");
const importRoute = await import("../src/app/api/connectors/[id]/import/route");
const runRoute = await import("../src/app/api/sector-intel/tools/[toolId]/run/route");
const settingsRoute = await import("../src/app/api/fx/settings/route");
const rateRoute = await import("../src/app/api/fx/rate/route");

type Bulletin = import("../src/lib/fx/types").FxBulletin;
type Provider = import("../src/lib/fx/types").FxProvider;

/** Deterministik sahte sağlayıcı: USD = 40 + gün/100, EUR = 44 + gün/100 (TRY). */
function fakeProvider(opts: { holidays?: (d: string) => boolean; failOn?: (d: string) => boolean; currencies?: string[] } = {}): Provider & { calls: string[] } {
  const calls: string[] = [];
  return {
    id: "fake",
    quoteCurrency: "TRY",
    calls,
    async fetchBulletin(date: string): Promise<Bulletin | null> {
      calls.push(date);
      if (opts.failOn?.(date)) throw new Error("ağ hatası");
      if (opts.holidays?.(date)) return null;
      const day = Number(date.slice(8, 10));
      const all = { USD: 40 + day / 100, EUR: 44 + day / 100 } as Record<string, number>;
      const rates = Object.entries(all).filter(([c]) => !opts.currencies || opts.currencies.includes(c)).map(([currency, v]) => ({ currency, unit: 1, forexBuying: v, forexSelling: v + 0.1 }));
      return { date, bulletinNo: `F/${date}`, sourceUrl: `fixture://${date}`, rates };
    },
  };
}
const settings = { ...DEFAULT_FX_SETTINGS, provider: "fake" };
const FIXTURE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="27.11.2026" Date="11/27/2026"  Bulten_No="2026/224" >
  <Currency CrossOrder="0" Kod="USD" CurrencyCode="USD"><Unit>1</Unit><Isim>ABD DOLARI</Isim><ForexBuying>40.1000</ForexBuying><ForexSelling>40.2000</ForexSelling><BanknoteBuying>40.0</BanknoteBuying></Currency>
  <Currency CrossOrder="9" Kod="JPY" CurrencyCode="JPY"><Unit>100</Unit><Isim>JAPON YENİ</Isim><ForexBuying>26.0000</ForexBuying><ForexSelling>26.1000</ForexSelling></Currency>
  <Currency CrossOrder="9" Kod="XDR" CurrencyCode="XDR"><Unit>1</Unit><ForexBuying/><ForexSelling/></Currency>
</Tarih_Date>`;

describe("TCMB adapter", () => {
  it("URL biçimi ve XML ayrıştırma: birim çarpanı, boş kurlar, bülten no", () => {
    expect(tcmbUrl("2026-11-27")).toBe("https://www.tcmb.gov.tr/kurlar/202611/27112026.xml");
    const b = parseTcmbXml(FIXTURE_XML, "2026-11-27", "x");
    expect(b.date).toBe("2026-11-27");
    expect(b.bulletinNo).toBe("2026/224");
    expect(b.rates.map((r) => r.currency)).toEqual(["USD", "JPY"]); // kuru olmayan XDR atlandı
    expect(b.rates[1]).toMatchObject({ unit: 100, forexBuying: 26 });
  });

  it("beklenen tarihle uyuşmayan veya bozuk bülteni reddeder", () => {
    expect(() => parseTcmbXml(FIXTURE_XML, "2026-11-26", "x")).toThrow(/uyuşmuyor/);
    expect(() => parseTcmbXml("<html/>", "2026-11-27", "x")).toThrow(/ayrıştırılamadı/);
  });

  it("HTTP 404 → bülten yok (null); 5xx → hata; yönlendirme izlenmez", async () => {
    const mk = (status: number, body = "") => createTcmbProvider((async () => new Response(body, { status })) as typeof fetch);
    expect(await mk(404).fetchBulletin("2026-11-28")).toBeNull();
    await expect(mk(503).fetchBulletin("2026-11-27")).rejects.toThrow(/HTTP 503/);
    expect((await mk(200, FIXTURE_XML).fetchBulletin("2026-11-27"))?.rates).toHaveLength(2);
  });
});

describe("kur seçimi", () => {
  beforeAll(async () => {
    await migrate();
  });
  afterAll(async () => {
    setFxProviderOverride(undefined);
  });

  it("işlem tarihinden ÖNCEKİ son bülten; hafta sonu ve pazartesi cuma bültenini kullanır", async () => {
    const provider = fakeProvider();
    const get = (date: string, over = settings) => lookupRate({ settings: over, provider, from: "USD", to: "TRY", date });
    const tue = await get("2026-10-13"); // Salı → Pazartesi 12 bülteni
    expect(tue).toMatchObject({ ok: true, bulletinDate: "2026-10-12", rate: 40.12, ageDays: 1, projected: false, provider: "fake" });
    const sat = await get("2026-10-17"); // Cumartesi → Cuma 16
    expect(sat).toMatchObject({ ok: true, bulletinDate: "2026-10-16", rate: 40.16 });
    const mon = await get("2026-10-19"); // Pazartesi → Cuma 16 (hafta sonu bülteni yok)
    expect(mon).toMatchObject({ ok: true, bulletinDate: "2026-10-16", ageDays: 3 });
    // Aynı gün kuralı açıkken aynı günün bülteni.
    expect(await get("2026-10-13", { ...settings, sameDayRule: true })).toMatchObject({ ok: true, bulletinDate: "2026-10-13", rate: 40.13 });
    // Satış kuru seçeneği.
    expect(await get("2026-10-13", { ...settings, rateType: "forex_selling" })).toMatchObject({ rate: 40.22, rateType: "forex_selling" });
  });

  it("resmî tatilde (bülten yok) en yakın önceki iş günü bülteni; hafta sonları ağa gitmez", async () => {
    const provider = fakeProvider({ holidays: (d) => d === "2026-04-23" || d === "2026-04-22" });
    const r = await lookupRate({ settings, provider, from: "USD", to: "TRY", date: "2026-04-24" }); // Cuma; Çar-Per tatil
    expect(r).toMatchObject({ ok: true, bulletinDate: "2026-04-21", ageDays: 3 });
    expect(provider.calls.some((d) => ["2026-04-18", "2026-04-19"].includes(d))).toBe(false); // hafta sonu fetch yok
    const before = provider.calls.length;
    await lookupRate({ settings, provider, from: "USD", to: "TRY", date: "2026-04-24" });
    expect(provider.calls.length).toBe(before); // önbellek: tekrar ağ yok
  });

  it("geçmiş tarihli işlem O TARİHİN kuruyla dönüştürülür, güncel kurla değil", async () => {
    const provider = fakeProvider();
    const old = await lookupRate({ settings, provider, from: "USD", to: "TRY", date: "2026-03-10" });
    expect(old).toMatchObject({ ok: true, bulletinDate: "2026-03-09", rate: 40.09 });
    const recent = await lookupRate({ settings, provider, from: "USD", to: "TRY", date: "2026-11-27" });
    expect(recent.ok && recent.rate).not.toBe(old.ok && old.rate);
  });

  it("gelecek tarihli (planlanan) hareket için son bülten kullanılır ve 'projected' işaretlenir", async () => {
    const provider = fakeProvider();
    const future = addDays(new Date().toISOString().slice(0, 10), 30);
    const r = await lookupRate({ settings, provider, from: "USD", to: "TRY", date: future });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.projected).toBe(true);
      expect(r.bulletinDate <= new Date().toISOString().slice(0, 10)).toBe(true);
    }
  });

  it("çapraz kur: EUR→USD = EURTRY / USDTRY; TRY→USD tersi; aynı para birimi 1", async () => {
    const provider = fakeProvider();
    const cross = await lookupRate({ settings, provider, from: "EUR", to: "USD", date: "2026-10-13" });
    expect(cross.ok && cross.rate).toBeCloseTo(44.12 / 40.12, 10);
    const inv = await lookupRate({ settings, provider, from: "TRY", to: "USD", date: "2026-10-13" });
    expect(inv.ok && inv.rate).toBeCloseTo(1 / 40.12, 10);
    expect(await lookupRate({ settings, provider, from: "TRY", to: "TRY", date: "2026-10-13" })).toMatchObject({ ok: true, rate: 1 });
  });

  it("eski kur kullanılmaz (stale); hiç kur yoksa missing; sağlayıcı yoksa no_provider; ağ hatası kaydedilmez", async () => {
    await saveBulletin("fake", { date: "2025-02-27", bulletinNo: "old", sourceUrl: "fixture", rates: [{ currency: "USD", unit: 1, forexBuying: 36, forexSelling: 36.1 }] });
    const allHoliday = fakeProvider({ holidays: (d) => d.startsWith("2025-03") });
    const stale = await lookupRate({ settings, provider: allHoliday, from: "USD", to: "TRY", date: "2025-03-20" });
    expect(stale).toMatchObject({ ok: false, reason: "stale" });
    const none = await lookupRate({ settings, provider: fakeProvider({ holidays: () => true }), from: "USD", to: "TRY", date: "2024-06-20" });
    expect(none).toMatchObject({ ok: false, reason: "missing" });
    expect(await lookupRate({ settings, provider: null, from: "USD", to: "TRY", date: "2026-10-13" })).toMatchObject({ ok: false, reason: "no_provider" });

    const flaky = fakeProvider({ failOn: () => true });
    const res = await ensureBulletins(flaky, "2024-09-02", "2024-09-06");
    expect(res).toMatchObject({ fetched: 0, errors: 5 });
    const retry = fakeProvider();
    expect((await ensureBulletins(retry, "2024-09-02", "2024-09-06")).fetched).toBe(5); // hata 'yok' diye kaydedilmedi
  });

  it("alım sınırı: tek seferde en fazla N bülten; kalanı skipped", async () => {
    const provider = fakeProvider();
    const res = await ensureBulletins(provider, "2023-01-02", "2023-01-31", 5);
    expect(res.networkCalls).toBe(5);
    expect(res.skipped).toBeGreaterThan(0);
  });

  it("yuvarlama: iki ondalık, sıfırdan uzağa yarım yukarı; negatif simetrik", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(roundMoney(40090)).toBe(40090);
    expect(roundMoney(0)).toBe(0);
  });
});

describe("analizde kur dönüşümü (uçtan uca)", () => {
  const ORG = "org-fx-a";
  const json = (body: unknown) => new NextRequest("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const put = (body: unknown) => new NextRequest("http://localhost/api/fx/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });
  const upload = (csv: string) => {
    const form = new FormData();
    form.append("file", new File([csv], "d.csv", { type: "text/csv" }));
    return new Request("http://localhost/x", { method: "POST", body: form });
  };
  let admin: string;
  let ceo: string;

  async function feed(entity: string, columns: string[], rows: (string | number)[][]) {
    nextHeaders.__setTestCookie(SESSION_COOKIE, admin);
    const map = Object.fromEntries(columns.filter((c) => c !== "id").map((c) => [c, c]));
    const created = await connectorsRoute.POST(json({ connectorId: "file-import", name: `FX ${entity}`, config: { kind: "file", entity, idField: "id", fieldMap: map } }));
    const id = ((await created.json()) as { id: string }).id;
    const res = await importRoute.POST(upload([columns.join(","), ...rows.map((r) => r.join(","))].join("\n")), p({ id }));
    expect(res.status, await res.clone().text()).toBe(200);
  }

  beforeAll(async () => {
    const db = getDb();
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, 'FX A', 'retail')", [ORG]);
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, role] of [["fx-admin", "data_admin"], ["fx-ceo", "ceo"]] as const) {
      await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, ORG, `${id}@fx.test`, id, role, pw]);
    }
    admin = await createSession("fx-admin", ORG);
    ceo = await createSession("fx-ceo", ORG);
    setFxProviderOverride(fakeProvider({ currencies: ["USD"] }));
  });
  afterAll(async () => {
    setFxProviderOverride(undefined);
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    await getDb().close();
  });

  it("USD fatura işlem tarihindeki kurla TRY'ye dönüşür; tahsilat oranı korunur; orijinal kayıt değişmez; kanıt sonuçta", async () => {
    await feed("customer", ["id", "name"], [["C1", "Dış Alıcı"]]);
    await feed("invoice", ["id", "customerId", "invoice_number", "amount", "invoice_date", "due_date", "currency"], [
      ["I1", "C1", "I-1", 1000, "2026-10-12", "2026-10-30", "USD"], // Pzt → Cuma 9 bülteni: 40,09
      ["I2", "C1", "I-2", 5000, "2026-10-12", "2026-10-30", "TRY"],
      ["I3", "C1", "I-3", 700, "2026-10-12", "2026-10-30", "GBP"], // hiçbir bülten GBP içermiyor → dışlanır
    ]);
    await feed("payment", ["id", "invoiceId", "amount", "currency"], [["P1", "I1", 500, "USD"], ["P2", "I2", 1000, "TRY"], ["P3", "I1", 5, "TRY"]]);

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    const res = await runRoute.POST(json({ source: "connected" }), p({ toolId: "receivables_risk" }));
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const run = (JSON.parse(text) as { run: { result: { metrics: { key: string; value: number }[]; issues: string[]; provenance?: { fx?: { baseCurrency: string; provider: string; excludedMissing: number; rounding: string; originalTotals: Record<string, number>; pairs: { from: string; to: string; count: number; bulletinFrom: string; bulletinTo: string; rateMin: number; bulletinNos: string[] }[] } } } } }).run;
    const m = (k: string) => run.result.metrics.find((x) => x.key === k)?.value;
    // I1: 1000 USD × 40,09 = 40.090 TL, %50 tahsil → 20.045; I2: 5.000 TL − 1.000 = 4.000 → açık 24.045
    expect(m("open_balance")).toBe(24045);
    const fx = run.result.provenance!.fx!;
    expect(fx).toMatchObject({ baseCurrency: "TRY", provider: "fake", excludedMissing: 1 });
    expect(fx.originalTotals).toEqual({ USD: 1000 });
    expect(fx.pairs).toEqual([expect.objectContaining({ from: "USD", to: "TRY", count: 1, bulletinFrom: "2026-10-09", bulletinTo: "2026-10-09", rateMin: 40.09, bulletinNos: ["F/2026-10-09"] })]);
    expect(run.result.issues.join(" ")).toMatch(/1 kayıt USD→TRY dönüştürüldü \(kaynak: FAKE döviz alış; işlem tarihi itibarıyla bülten 2026-10-09; kur 40\.09\)\. Orijinal tutarlar korunur/);
    expect(run.result.issues.join(" ")).toMatch(/1 fatura dönüştürülemedi ve dışlandı — kur bulunamadı \(GBP:/);
    expect(run.result.issues.join(" ")).toMatch(/1 tahsilat faturadan farklı para biriminde/);

    // Kaynak kayıtlar sessizce DEĞİŞMEDİ: orijinal tutar ve para birimi duruyor.
    const rec = await getDb().query<{ data: { fields: { amount: number; currency: string } } }>("SELECT data FROM connector_records WHERE org_id = $1 AND external_id = 'I1' AND entity = 'invoice'", [ORG]);
    expect(rec.rows[0].data.fields).toMatchObject({ amount: 1000, currency: "USD" });
    // Sonuç kaydı (kanıt) kalıcıdır.
    const stored = await getDb().query<{ result: { provenance: { fx: { pairs: unknown[] } } } }>("SELECT result FROM solution_runs WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1", [ORG]);
    expect(stored.rows[0].result.provenance.fx.pairs).toHaveLength(1);
  });

  it("planlanan (gelecek tarihli) USD nakit hareketi son bültenle dönüştürülür ve tahmini diye işaretlenir", async () => {
    const future = addDays(new Date().toISOString().slice(0, 10), 10);
    await feed("cash_movement", ["id", "movement_date", "direction", "amount", "currency"], [["M1", future, "inflow", 1000, "USD"], ["M2", future, "outflow", 5000, "TRY"]]);
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    const res = await runRoute.POST(json({ source: "connected" }), p({ toolId: "cash_flow_runway" }));
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const run = (JSON.parse(text) as { run: { result: { issues: string[]; provenance?: { fx?: { projected: number; converted: number } } } } }).run;
    expect(run.result.provenance?.fx).toMatchObject({ projected: 1, converted: 1 });
    expect(run.result.issues.join(" ")).toMatch(/1 gelecek tarihli kayıt için en son yayımlanmış kur kullanıldı/);
  });

  it("ayarlar ve kur sorgusu: yetki, doğrulama ve şeffaflık", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    expect((await settingsRoute.PUT(put({ baseCurrency: "USD", rateType: "forex_selling", maxStalenessDays: 5, sameDayRule: true }))).status).toBe(403);
    const get = (await (await settingsRoute.GET()).json()) as { settings: { baseCurrency: string }; providerAvailable: boolean };
    expect(get.settings.baseCurrency).toBe("TRY");
    nextHeaders.__setTestCookie(SESSION_COOKIE, admin);
    expect((await settingsRoute.PUT(put({ baseCurrency: "abc1", rateType: "forex_selling", maxStalenessDays: 5, sameDayRule: true }))).status).toBe(400);
    expect((await settingsRoute.PUT(put({ baseCurrency: "TRY", rateType: "forex_buying", maxStalenessDays: 99, sameDayRule: false }))).status).toBe(400);
    const saved = await settingsRoute.PUT(put({ baseCurrency: "TRY", rateType: "forex_selling", maxStalenessDays: 5, sameDayRule: false }));
    expect(saved.status).toBe(200);
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    const rate = await rateRoute.GET(new NextRequest("http://localhost/api/fx/rate?from=USD&date=2026-10-13"));
    const body = (await rate.json()) as { lookup: { ok: boolean; rate: number; rateType: string; bulletinDate: string } };
    expect(rate.status).toBe(200);
    expect(body.lookup).toMatchObject({ ok: true, rate: 40.22, rateType: "forex_selling", bulletinDate: "2026-10-12" });
    expect((await rateRoute.GET(new NextRequest("http://localhost/api/fx/rate?from=US&date=x"))).status).toBe(400);
  });
});
