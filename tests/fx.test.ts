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
const { parseEcbCsv, ecbUrl, createEcbProvider } = await import("../src/lib/fx/ecb");
const { parseFrankfurterRates, parseFrankfurterCurrencies, frankfurterUrl, createFrankfurterProvider } = await import("../src/lib/fx/frankfurter");
const { effectiveRateType, resolveProvider, resolveProviderForPair, setFxProviderRouter } = await import("../src/lib/fx/service");
const { parseTcmbXml, tcmbUrl, createTcmbProvider } = await import("../src/lib/fx/tcmb");
const { lookupRate, ensureBulletins, roundMoney, setFxProviderOverride, addDays } = await import("../src/lib/fx/service");
const { saveBulletin, latestRate, saveFxSettings } = await import("../src/lib/db/repos/fx");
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
    rateTypes: ["forex_buying", "forex_selling"],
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

const ECB_CSV = `KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS,TITLE
EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-11-27,1.25,A,"US dollar/Euro, ECB reference rate"
EXR.D.TRY.EUR.SP00.A,D,TRY,EUR,SP00,A,2026-11-27,50,A,"Turkish lira/Euro, ECB reference rate"
EXR.D.JPY.EUR.SP00.A,D,JPY,EUR,SP00,A,2026-11-27,,A,"Japanese yen/Euro"
`;

describe("ECB adapter (EUR bazlı resmî referans kuru)", () => {
  it("URL, EUR başına yabancı kuru EUR cinsinden birim kura çevirir, boş gözlemi atlar", () => {
    expect(ecbUrl("2026-11-27")).toBe("https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A?startPeriod=2026-11-27&endPeriod=2026-11-27&format=csvdata");
    const b = parseEcbCsv(ECB_CSV, "2026-11-27", "x")!;
    expect(b.rates.map((r) => r.currency)).toEqual(["USD", "TRY"]); // JPY boş: kur uydurulmadı
    expect(b.rates[0]).toMatchObject({ reference: 0.8, forexBuying: null, forexSelling: null, unit: 1 });
    expect(b.rates[1].reference).toBe(0.02);
  });

  it("tarih/payda uyuşmazlığı ve bozuk başlık hata; boş yanıt → bülten yok", () => {
    expect(() => parseEcbCsv(ECB_CSV, "2026-11-26", "x")).toThrow(/uyuşmuyor/);
    expect(() => parseEcbCsv("a,b\n1,2", "2026-11-27", "x")).toThrow(/ayrıştırılamadı/);
    expect(() => parseEcbCsv(ECB_CSV.replace(/,EUR,SP00/g, ",USD,SP00"), "2026-11-27", "x")).toThrow(/EUR değil/);
    expect(parseEcbCsv("", "2026-11-27", "x")).toBeNull();
  });

  it("HTTP 404/204 → bülten yok; 5xx → hata; kur türü yalnızca reference", async () => {
    const mk = (status: number, body = "") => createEcbProvider((async () => new Response(status === 204 ? null : body, { status })) as typeof fetch);
    expect(await mk(404).fetchBulletin("2026-11-28")).toBeNull();
    expect(await mk(204).fetchBulletin("2026-11-28")).toBeNull();
    await expect(mk(500).fetchBulletin("2026-11-27")).rejects.toThrow(/HTTP 500/);
    const p = mk(200, ECB_CSV);
    expect((await p.fetchBulletin("2026-11-27"))?.rates).toHaveLength(2);
    expect(p.rateTypes).toEqual(["reference"]);
    expect(effectiveRateType(p, "forex_buying")).toBe("reference");
    expect(effectiveRateType(createTcmbProvider(), "forex_selling")).toBe("forex_selling");
  });

  it("kur seçimi: USD→TRY çapraz kur EUR üzerinden; tür 'reference' olarak raporlanır; alış/satış gibi sunulmaz", async () => {
    const calls: string[] = [];
    const provider: Provider = {
      id: "ecb-fake",
      quoteCurrency: "EUR",
      rateTypes: ["reference"],
      async fetchBulletin(date) {
        calls.push(date);
        return { date, bulletinNo: null, sourceUrl: `fixture://${date}`, rates: [{ currency: "USD", unit: 1, forexBuying: null, forexSelling: null, reference: 0.8 }, { currency: "TRY", unit: 1, forexBuying: null, forexSelling: null, reference: 0.02 }] };
      },
    };
    const r = await lookupRate({ settings: { ...DEFAULT_FX_SETTINGS, provider: "ecb-fake" }, provider, from: "USD", to: "TRY", date: "2026-10-13" });
    expect(r).toMatchObject({ ok: true, rateType: "reference", provider: "ecb-fake", bulletinDate: "2026-10-12" });
    expect(r.ok && r.rate).toBeCloseTo(40, 8);
    const eur = await lookupRate({ settings: { ...DEFAULT_FX_SETTINGS, provider: "ecb-fake" }, provider, from: "EUR", to: "TRY", date: "2026-10-13" });
    expect(eur.ok && eur.rate).toBeCloseTo(50, 8);
    // ECB'nin yayımlamadığı para birimi: kur uydurulmaz.
    expect(await lookupRate({ settings: { ...DEFAULT_FX_SETTINGS, provider: "ecb-fake" }, provider, from: "XXX", to: "TRY", date: "2026-10-13" })).toMatchObject({ ok: false, reason: "missing" });
  });
});

const FF_ROWS = [
  { date: "2026-11-27", base: "EUR", quote: "EUR", rate: 1 },
  { date: "2026-11-27", base: "EUR", quote: "USD", rate: 1.25, providers: [{ key: "ECB", date: "2026-11-27", rate: 1.25 }, { key: "BOC", date: "2026-11-26", rate: 1.3, excluded: true }] },
  { date: "2026-11-27", base: "EUR", quote: "TRY", rate: 50 },
];

const FF_ALLOWED = new Set(["EUR", "USD", "TRY"]);
const FF_CATALOG = [
  { iso_code: "EUR", iso_numeric: "978", type: "currency" },
  { iso_code: "USD", iso_numeric: "840", type: "currency" },
  { iso_code: "TRY", iso_numeric: "949", type: "currency" },
  { iso_code: "ADA", iso_numeric: null, type: "crypto" },
  { iso_code: "AAVE", iso_numeric: null, type: "crypto" },
  { iso_code: "XAU", iso_numeric: "959", type: "metal" },
  { iso_code: "XAG", iso_numeric: null, type: "metal" },
  { iso_code: "XDR", iso_numeric: null, type: "currency" },
];
/** Katalog + kur uçlarını yönlendiren sahte fetch; çağrıları kaydeder. */
const ffFetch = (rates: () => Response, catalog: () => Response = () => new Response(JSON.stringify(FF_CATALOG))) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return url.startsWith("https://api.frankfurter.dev/v2/currencies") ? catalog() : rates();
  }) as unknown as typeof fetch;
  return { f, calls };
};

describe("Frankfurter adapter (karma orta referans kuru)", () => {
  it("katalog: yalnız type=currency + ISO alfa + ISO sayısal kabul edilir; kripto/maden/boş iso_numeric dışlanır; EUR zorunlu", () => {
    expect([...parseFrankfurterCurrencies(FF_CATALOG)].sort()).toEqual(["EUR", "TRY", "USD"]);
    // 3 harfli kripto ve maden (iso_numeric dolu olsa bile) dışlanır
    expect(parseFrankfurterCurrencies([...FF_CATALOG, { iso_code: "BTC", iso_numeric: "123", type: "crypto" }]).has("BTC")).toBe(false);
    expect(parseFrankfurterCurrencies(FF_CATALOG).has("XAU")).toBe(false);
    expect(parseFrankfurterCurrencies(FF_CATALOG).has("ADA")).toBe(false);
    expect(parseFrankfurterCurrencies(FF_CATALOG).has("XDR")).toBe(false);
    expect(() => parseFrankfurterCurrencies(FF_CATALOG.filter((c) => c.iso_code !== "EUR"))).toThrow(/EUR/);
    expect(() => parseFrankfurterCurrencies({})).toThrow(/dizi/);
    expect(() => parseFrankfurterCurrencies([1])).toThrow(/nesne/);
    expect(() => parseFrankfurterCurrencies([{ iso_code: "EUR" }])).toThrow(/eksik/);
  });

  it("katalog bir kez istenir; rates URL'sine sıralı süzülmüş quotes eklenir; beklenmeyen satır reddedilir", async () => {
    const { f, calls } = ffFetch(() => new Response(JSON.stringify(FF_ROWS.map((r) => ({ ...r, date: new URL(calls[calls.length - 1].url).searchParams.get("date") })))));
    const p = createFrankfurterProvider(f);
    await p.fetchBulletin("2026-11-27");
    await p.fetchBulletin("2026-11-26");
    expect(calls.filter((c) => c.url.startsWith("https://api.frankfurter.dev/v2/currencies"))).toHaveLength(1);
    const rateCalls = calls.filter((c) => c.url.startsWith("https://api.frankfurter.dev/v2/rates?"));
    expect(rateCalls).toHaveLength(2);
    expect(new URL(rateCalls[0].url).searchParams.get("quotes")).toBe("EUR,TRY,USD");
    const cat = calls[0];
    expect(cat.url).toBe("https://api.frankfurter.dev/v2/currencies?scope=all");
    expect(cat.init).toMatchObject({ redirect: "error", headers: { accept: "application/json" } });
    expect(cat.init?.signal).toBeInstanceOf(AbortSignal);
    const bad = createFrankfurterProvider(ffFetch(() => new Response(JSON.stringify([...FF_ROWS, { date: "2026-11-27", base: "EUR", quote: "ADA", rate: 2 }]))).f);
    await expect(bad.fetchBulletin("2026-11-27")).rejects.toThrow(/beklenmeyen/);
    expect(() => parseFrankfurterRates([{ date: "2026-11-27", base: "EUR", quote: "AAVE", rate: 2 }], "2026-11-27", "x", FF_ALLOWED)).toThrow(/geçersiz/);
  });

  it("katalog hatası (HTTP/JSON/boş) kur isteği yapmadan hata verir ve sonraki çağrıda yeniden denenir", async () => {
    for (const [mkCat, re] of [
      [() => new Response("", { status: 500 }), /HTTP 500/],
      [() => new Response("<html>"), /JSON/],
      [() => new Response("", { status: 404 }), /HTTP 404/],
    ] as const) {
      const { f, calls } = ffFetch(() => new Response(JSON.stringify(FF_ROWS)), mkCat);
      await expect(createFrankfurterProvider(f).fetchBulletin("2026-11-27")).rejects.toThrow(re);
      expect(calls.some((c) => c.url.includes("/v2/rates"))).toBe(false);
    }
    let fail = true;
    const { f, calls } = ffFetch(() => new Response(JSON.stringify(FF_ROWS)), () => (fail ? new Response("", { status: 503 }) : new Response(JSON.stringify(FF_CATALOG))));
    const p = createFrankfurterProvider(f);
    await expect(p.fetchBulletin("2026-11-27")).rejects.toThrow(/HTTP 503/);
    fail = false;
    expect((await p.fetchBulletin("2026-11-27"))?.rates).toHaveLength(2);
    expect(calls.filter((c) => new URL(c.url).pathname === "/v2/currencies")).toHaveLength(2);
  });

  it("URL sabit HTTPS host ve URLSearchParams; EUR başına kur 1/r'a çevrilir, EUR kimliği saklanmaz, katkılar korunur", () => {
    const u = new URL(frankfurterUrl("2026-11-27", ["USD", "EUR", "TRY"]));
    expect(u.origin + u.pathname).toBe("https://api.frankfurter.dev/v2/rates");
    expect(Object.fromEntries(u.searchParams)).toEqual({ date: "2026-11-27", base: "EUR", expand: "providers", quotes: "EUR,TRY,USD" });
    const b = parseFrankfurterRates(FF_ROWS, "2026-11-27", "x", FF_ALLOWED)!;
    expect(b.rates.map((r) => r.currency)).toEqual(["USD", "TRY"]);
    expect(b.rates[0]).toMatchObject({ reference: 0.8, forexBuying: null, forexSelling: null, unit: 1 });
    expect(b.rates[0].providerDetails).toEqual([{ key: "ECB", date: "2026-11-27", rate: 1.25, excluded: false }, { key: "BOC", date: "2026-11-26", rate: 1.3, excluded: true }]);
    expect(b.rates[1].reference).toBe(0.02);
    expect(b.rates[1].providerDetails).toBeUndefined();
    expect(b.sourceUrl).toBe("x");
  });

  it("bozuk tarih/baz/değer/biçim hata verir; boş dizi → bülten yok; kur uydurulmaz", () => {
    const row = (o: object) => [{ ...FF_ROWS[1], ...o }];
    expect(() => parseFrankfurterRates(row({ date: "2026-11-26" }), "2026-11-27", "x", FF_ALLOWED)).toThrow(/uyuşmuyor/);
    expect(() => parseFrankfurterRates(row({ base: "USD" }), "2026-11-27", "x", FF_ALLOWED)).toThrow(/EUR değil/);
    expect(() => parseFrankfurterRates(row({ quote: "usd" }), "2026-11-27", "x", FF_ALLOWED)).toThrow(/geçersiz/);
    for (const rate of [0, -1, "1.2", null, Number.NaN, Infinity]) expect(() => parseFrankfurterRates(row({ rate }), "2026-11-27", "x", FF_ALLOWED)).toThrow(/geçersiz/);
    expect(() => parseFrankfurterRates(row({ providers: [{ key: "A", date: "bad", rate: 1 }] }), "2026-11-27", "x", FF_ALLOWED)).toThrow(/geçersiz/);
    expect(() => parseFrankfurterRates(row({ providers: [{ key: "A", date: "2026-11-27", rate: 0 }] }), "2026-11-27", "x", FF_ALLOWED)).toThrow(/geçersiz/);
    expect(() => parseFrankfurterRates([FF_ROWS[1], FF_ROWS[1]], "2026-11-27", "x", FF_ALLOWED)).toThrow(/birden çok/);
    expect(() => parseFrankfurterRates([{ ...FF_ROWS[0], rate: 2 }], "2026-11-27", "x", FF_ALLOWED)).toThrow(/özdeşlik/);
    expect(() => parseFrankfurterRates({ message: "not found" }, "2026-11-27", "x", FF_ALLOWED)).toThrow(/ayrıştırılamadı/);
    expect(parseFrankfurterRates([], "2026-11-27", "x", FF_ALLOWED)).toBeNull();
    expect(parseFrankfurterRates([FF_ROWS[0]], "2026-11-27", "x", FF_ALLOWED)).toBeNull();
  });

  it("HTTP: 404/204 → bülten yok; 5xx → hata; geçersiz JSON → hata; istek ayarları güvenli; tür yalnızca reference", async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const mk = (status: number, body: string | null = "") =>
      createFrankfurterProvider((async (url: string, init?: RequestInit) => {
        if (new URL(url).pathname === "/v2/currencies") return new Response(JSON.stringify(FF_CATALOG));
        seen = { url, init };
        return new Response(status === 204 ? null : body, { status });
      }) as unknown as typeof fetch);
    expect(await mk(404).fetchBulletin("2026-11-28")).toBeNull();
    expect(await mk(204).fetchBulletin("2026-11-28")).toBeNull();
    expect(await mk(200, "[]").fetchBulletin("2026-11-28")).toBeNull();
    await expect(mk(500).fetchBulletin("2026-11-27")).rejects.toThrow(/HTTP 500/);
    await expect(mk(429).fetchBulletin("2026-11-27")).rejects.toThrow(/HTTP 429/);
    await expect(mk(200, "<html>").fetchBulletin("2026-11-27")).rejects.toThrow(/JSON/);
    const p = mk(200, JSON.stringify(FF_ROWS));
    expect((await p.fetchBulletin("2026-11-27"))?.rates).toHaveLength(2);
    expect(seen?.url.startsWith("https://api.frankfurter.dev/v2/rates?")).toBe(true);
    expect(seen?.init).toMatchObject({ redirect: "error", headers: { accept: "application/json" } });
    expect(seen?.init?.signal).toBeInstanceOf(AbortSignal);
    expect(p.id).toBe("frankfurter");
    expect(p.quoteCurrency).toBe("EUR");
    expect(p.rateTypes).toEqual(["reference"]);
    expect(effectiveRateType(p, "forex_buying")).toBe("reference");
  });

  it("resolveProvider üç sağlayıcıyı ayırır; varsayılan TCMB kalır", () => {
    const prev = process.env.ABYS_FX_PROVIDER;
    delete process.env.ABYS_FX_PROVIDER; // test ortamı sağlayıcıyı kapatır; seçimi doğrudan sınarız
    try {
      expect(resolveProvider("tcmb")?.id).toBe("tcmb");
      expect(resolveProvider("ecb")?.id).toBe("ecb");
      expect(resolveProvider("frankfurter")?.id).toBe("frankfurter");
      expect(resolveProvider("bilinmeyen")).toBeNull();
      expect(resolveProviderForPair("tcmb", "USD", "TRY")?.id).toBe("tcmb");
      expect(resolveProviderForPair("tcmb", "TRY", "EUR")?.id).toBe("tcmb");
      expect(resolveProviderForPair("tcmb", "USD", "EUR")?.id).toBe("frankfurter");
      expect(resolveProviderForPair("tcmb", "JPY", "CHF")?.id).toBe("frankfurter");
    } finally {
      if (prev !== undefined) process.env.ABYS_FX_PROVIDER = prev;
    }
    expect(DEFAULT_FX_SETTINGS.provider).toBe("tcmb");
  });

  it("EUR pivot çapraz kur ve katkı izi lookup sonucuna taşınır; TRY/EUR sağlayıcıları karışmaz", async () => {
    const provider = createFrankfurterProvider(ffFetch(() => new Response(JSON.stringify(FF_ROWS))).f);
    const settings = { ...DEFAULT_FX_SETTINGS, provider: "frankfurter", rateType: "reference" as const };
    const r = await lookupRate({ settings, provider, from: "USD", to: "TRY", date: "2026-11-30", today: "2026-11-30" });
    expect(r).toMatchObject({ ok: true, provider: "frankfurter", rateType: "reference", bulletinDate: "2026-11-27" });
    expect(r.ok && r.rate).toBeCloseTo(40, 8);
    expect(r.ok && r.providerDetails).toEqual([{ currency: "USD", contributions: [{ key: "ECB", date: "2026-11-27", rate: 1.25, excluded: false }, { key: "BOC", date: "2026-11-26", rate: 1.3, excluded: true }] }]);
    const eur = await lookupRate({ settings, provider, from: "EUR", to: "TRY", date: "2026-11-30", today: "2026-11-30" });
    expect(eur.ok && eur.rate).toBeCloseTo(50, 8);
    expect(eur.ok && eur.providerDetails).toBeUndefined();
    expect(await lookupRate({ settings, provider, from: "GBP", to: "TRY", date: "2026-11-30", today: "2026-11-30" })).toMatchObject({ ok: false, reason: "missing" });
    // Frankfurter önbelleği ECB/TCMB'ye sızmaz.
    expect(await latestRate("ecb", "USD", "reference", "2026-11-30")).not.toMatchObject({ bulletinDate: "2026-11-27", rate: 0.8 });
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
  it("ECB referans kuru kalıcılaşır (kısıt genişletildi) ve ayarlarla seçilebilir; TCMB verisi karışmaz", async () => {
    await saveBulletin("ecb", { date: "2026-10-12", bulletinNo: null, sourceUrl: "fixture://x", rates: [{ currency: "USD", unit: 1, forexBuying: null, forexSelling: null, reference: 0.8 }, { currency: "TRY", unit: 1, forexBuying: null, forexSelling: null, reference: 0.02 }] });
    const { latestRate } = await import("../src/lib/db/repos/fx");
    expect(await latestRate("ecb", "USD", "reference", "2026-10-13")).toMatchObject({ rate: 0.8, bulletinDate: "2026-10-12" });
    expect(await latestRate("ecb", "USD", "forex_buying", "2026-10-13")).toBeNull(); // referans, alış kuru olarak sunulmaz
    nextHeaders.__setTestCookie(SESSION_COOKIE, admin);
    expect((await settingsRoute.PUT(put({ baseCurrency: "TRY", provider: "bogus", rateType: "reference", maxStalenessDays: 5, sameDayRule: false }))).status).toBe(400);
    const ff = await settingsRoute.PUT(put({ baseCurrency: "TRY", provider: "frankfurter", rateType: "reference", maxStalenessDays: 5, sameDayRule: false }));
    expect(ff.status).toBe(200);
    expect(((await ff.json()) as { settings: { provider: string } }).settings.provider).toBe("frankfurter");
    expect((await settingsRoute.PUT(put({ baseCurrency: "TRY", provider: "nope", rateType: "reference", maxStalenessDays: 5, sameDayRule: false }))).status).toBe(400);
    await saveBulletin("frankfurter", { date: "2026-10-12", bulletinNo: null, sourceUrl: "fixture://ff", rates: [{ currency: "USD", unit: 1, forexBuying: null, forexSelling: null, reference: 0.8, providerDetails: [{ key: "ECB", date: "2026-10-12", rate: 1.25, excluded: false }, { key: "BOC", date: "2026-10-11", rate: 1.3, excluded: true }] }, { currency: "TRY", unit: 1, forexBuying: null, forexSelling: null, reference: 0.02 }] });
    expect(await latestRate("frankfurter", "USD", "reference", "2026-10-13")).toMatchObject({ rate: 0.8, providerDetails: [{ key: "ECB", rate: 1.25, excluded: false }, { key: "BOC", date: "2026-10-11", excluded: true }] });
    const tryRate = await latestRate("frankfurter", "TRY", "reference", "2026-10-13");
    expect(tryRate && "providerDetails" in tryRate).toBe(false); // ayrıntı yoksa alan yok (nullable)
    expect(await latestRate("ecb", "USD", "reference", "2026-10-13")).toMatchObject({ rate: 0.8 });
    expect((await latestRate("ecb", "USD", "reference", "2026-10-13"))?.providerDetails).toBeUndefined();
    const lk = await lookupRate({ settings: { ...DEFAULT_FX_SETTINGS, provider: "frankfurter", rateType: "reference" }, provider: { id: "frankfurter", quoteCurrency: "EUR", rateTypes: ["reference"], fetchBulletin: async () => null }, from: "USD", to: "TRY", date: "2026-10-13", today: "2026-10-13" });
    expect(lk.ok && lk.providerDetails?.[0]).toMatchObject({ currency: "USD", contributions: [{ key: "ECB" }, { key: "BOC", excluded: true }] });
    const ok = await settingsRoute.PUT(put({ baseCurrency: "TRY", provider: "ecb", rateType: "reference", maxStalenessDays: 5, sameDayRule: false }));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { settings: { provider: string; rateType: string } }).settings).toMatchObject({ provider: "ecb", rateType: "reference" });
    await settingsRoute.PUT(put({ baseCurrency: "TRY", provider: "tcmb", rateType: "forex_selling", maxStalenessDays: 5, sameDayRule: false }));
  });

  it("aynı analizde farklı sağlayıcılar: TRY→TCMB (alış), EUR→Frankfurter (reference); özet ayrı ayrı; orijinal kayıt korunur", async () => {
    // Çift bazlı sahte sağlayıcılar (ağ yok). Kurlar yalnızca bu testin fikstürüdür.
    const tcmbLike: Provider & { calls: string[] } = { ...fakeProvider(), id: "tcmb", rateTypes: ["forex_buying", "forex_selling"] } as never;
    const frankLike: Provider = {
      id: "frankfurter",
      quoteCurrency: "EUR",
      rateTypes: ["reference"],
      async fetchBulletin(date: string): Promise<Bulletin | null> {
        return { date, bulletinNo: null, sourceUrl: "fixture://frankfurter", rates: [{ currency: "USD", unit: 1, forexBuying: null, forexSelling: null, reference: 0.9 }] };
      },
    };
    setFxProviderRouter((from, to) => (from === "TRY" || to === "TRY" ? tcmbLike : frankLike));
    try {
      await saveFxSettings(ORG, "test", { ...DEFAULT_FX_SETTINGS, baseCurrency: "USD", rateType: "forex_buying", maxStalenessDays: 10 });
      await feed("invoice", ["id", "customerId", "invoice_number", "amount", "invoice_date", "due_date", "currency"], [
        ["X1", "C1", "X-1", 900, "2026-10-13", "2026-10-30", "EUR"], // EUR→USD: Frankfurter reference 1/0,90 → 1.000,00
        ["X2", "C1", "X-2", 4012, "2026-10-13", "2026-10-30", "TRY"], // TRY→USD: TCMB alış 40,12 → 100,00
        ["X3", "C1", "X-3", 250, "2026-10-13", "2026-10-30", "USD"], // baz para birimi: dönüşmez
      ]);
      nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
      const res = await runRoute.POST(json({ source: "connected" }), p({ toolId: "receivables_risk" }));
      const text = await res.text();
      expect(res.status, text).toBe(200);
      const run = (JSON.parse(text) as { run: { result: { metrics: { key: string; value: number }[]; issues: string[]; provenance?: { fx?: { baseCurrency: string; provider: string; pairs: { from: string; provider: string; rateType: string; count: number }[] } } } } }).run;
      const fx = run.result.provenance!.fx!;
      expect(fx.baseCurrency).toBe("USD");
      expect(fx.provider).toBe("frankfurter + tcmb"); // iki sağlayıcı da kullanıldı
      expect(fx.pairs.map((x) => [x.from, x.provider, x.rateType]).sort()).toEqual([["EUR", "frankfurter", "reference"], ["TRY", "tcmb", "forex_buying"]]);
      expect(fx.pairs.find((x) => x.from === "EUR")?.count).toBe(1);
      const issues = run.result.issues.join(" ");
      expect(issues).toMatch(/EUR→USD dönüştürüldü \(kaynak: FRANKFURTER karma orta referans kuru \(alış\/satış, canlı piyasa veya banka işlem kuru değildir\)/);
      expect(issues).toMatch(/TRY→USD dönüştürüldü \(kaynak: TCMB döviz alış/);
      // Önceki testlerden kalan faturalar da aynı baz para birimine çevrildi; yeni üçü toplamda yer alır.
      expect(Number(run.result.metrics.find((m) => m.key === "open_balance")?.value)).toBeGreaterThanOrEqual(1350);
      // Kaynak kayıtlar değişmedi.
      const rec = await getDb().query<{ data: { fields: { amount: number; currency: string } } }>("SELECT data FROM connector_records WHERE org_id = $1 AND external_id = 'X1' AND entity = 'invoice'", [ORG]);
      expect(rec.rows[0].data.fields).toMatchObject({ amount: 900, currency: "EUR" });
    } finally {
      setFxProviderRouter(undefined);
      await saveFxSettings(ORG, "test", { ...DEFAULT_FX_SETTINGS, rateType: "forex_selling", maxStalenessDays: 5 });
    }
  });

  it("ayar API'si otomatik yönlendirmeyi açıklar; eski provider alanı geriye dönük kabul edilir ama yönlendirmeyi değiştirmez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, admin);
    const legacy = await settingsRoute.PUT(put({ baseCurrency: "TRY", rateType: "forex_buying", provider: "ecb", maxStalenessDays: 10, sameDayRule: false }));
    expect(legacy.status).toBe(200);
    const prev = process.env.ABYS_FX_PROVIDER;
    delete process.env.ABYS_FX_PROVIDER;
    setFxProviderOverride(undefined); // beforeAll'daki sahte sağlayıcı yönlendirmeyi gölgelemesin
    try {
      const body = (await (await settingsRoute.GET()).json()) as { settings: { provider: string }; providerAvailable: boolean; provider: string; automaticRouting: { tryPairs: string; nonTryPairs: string; userSelectable: boolean; legacyProviderIgnored: boolean; legacyProviderSetting: string; rateTypes: Record<string, string[]> } };
      expect(body.settings.provider).toBe("ecb"); // saklandı
      expect(body.provider).toBe("automatic");
      expect(body.automaticRouting).toMatchObject({ tryPairs: "tcmb", nonTryPairs: "frankfurter", userSelectable: false, legacyProviderIgnored: true, legacyProviderSetting: "ecb" });
      expect(body.automaticRouting.rateTypes.frankfurter).toEqual(["reference"]);
      // Eski ayar yönlendirmeyi etkilemez.
      expect(resolveProviderForPair("ecb", "USD", "TRY")?.id).toBe("tcmb");
      expect(resolveProviderForPair("ecb", "TRY", "EUR")?.id).toBe("tcmb");
      expect(resolveProviderForPair("tcmb", "USD", "EUR")?.id).toBe("frankfurter");
      expect(resolveProviderForPair("tcmb", "JPY", "CHF")?.id).toBe("frankfurter");
    } finally {
      if (prev !== undefined) process.env.ABYS_FX_PROVIDER = prev;
    }
    process.env.ABYS_FX_PROVIDER = "none";
    const off = (await (await settingsRoute.GET()).json()) as { provider: string | null; providerAvailable: boolean; automaticRouting: { enabled: boolean } };
    expect(off).toMatchObject({ provider: null, providerAvailable: false, automaticRouting: { enabled: false } }); // ABYS_FX_PROVIDER=none
    setFxProviderOverride(fakeProvider({ currencies: ["USD"] }));
  });

});
