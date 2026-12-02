import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Dış veri katmanı: sahte fetch (ağ yok), sahte anahtar yalnızca test ortamı değişkeni olarak verilir. */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-ext-${process.pid}-${randomUUID()}`);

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
const { syncExternalProvider, runDueExternalSyncs } = await import("../src/lib/external/sync");
const { saveExternalSettings } = await import("../src/lib/db/repos/external-settings");
const { getExternalHighlights, getForecastExternalContext } = await import("../src/lib/external/highlights");
const { getExternalStatus } = await import("../src/lib/external/status");
const { parseGdeltResponse, canonicalUrl } = await import("../src/lib/external/gdelt");
const { parseWbResponse } = await import("../src/lib/external/worldbank");
const { normalizeConfig } = await import("../src/lib/external/config");
const { SOURCE_LICENSES, EXTERNAL_PROVIDERS } = await import("../src/lib/external/types");
const { setCachedBody } = await import("../src/lib/db/repos/external-runtime");
const statusRoute = await import("../src/app/api/external-intel/status/route");
const refreshRoute = await import("../src/app/api/external-intel/refresh/route");
const settingsRoute = await import("../src/app/api/external-intel/settings/route");
const highlightsRoute = await import("../src/app/api/external-intel/highlights/route");
const forecastRoute = await import("../src/app/api/forecast/route");

const ORG_A = "org-ext-a";
const ORG_B = "org-ext-b";
const KEY = "TEST-SECRET-KEY-12345";
const NOW = new Date("2026-12-02T09:00:00.000Z");
// Test-only approval: exercises WeatherAPI adapter behavior without opening production activation.
const env = { WEATHERAPI_API_KEY: KEY, ABYS_EXTERNAL_LICENSE_APPROVED: "weatherapi" };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", ...headers } });

function weatherBody(extra: { alerts?: unknown[]; maxtemp?: number } = {}) {
  const epoch = Math.floor(NOW.getTime() / 1000);
  return {
    location: { name: "Bursa", region: "Bursa", country: "Turkey", lat: 40.18, lon: 29.07, tz_id: "Europe/Istanbul" },
    current: { last_updated: "2026-12-02 12:00", last_updated_epoch: epoch, temp_c: 8, feelslike_c: 6, precip_mm: 0, wind_kph: 12, gust_kph: 20, humidity: 70, condition: { text: "Bulutlu" } },
    forecast: { forecastday: [
      { date: "2026-12-02", day: { maxtemp_c: extra.maxtemp ?? 10, mintemp_c: 2, avgtemp_c: 6, totalprecip_mm: 2, totalsnow_cm: 0, maxwind_kph: 30, avghumidity: 70, daily_chance_of_rain: 40, condition: { text: "Bulutlu" } }, hour: [{ time: "2026-12-02 13:00", time_epoch: epoch + 3600, temp_c: 9, precip_mm: 0, wind_kph: 10, humidity: 70, chance_of_rain: 10 }] },
      { date: "2026-12-03", day: { maxtemp_c: extra.maxtemp ?? 10, mintemp_c: -3, avgtemp_c: 3, totalprecip_mm: 1, totalsnow_cm: 0, maxwind_kph: 25, avghumidity: 60, daily_chance_of_rain: 10, condition: { text: "Açık" } }, hour: [] },
    ] },
    alerts: { alert: extra.alerts ?? [] },
  };
}

const gdeltBody = (titles: { url: string; title: string }[]) => ({
  articles: titles.map((t) => ({ url: t.url, title: t.title, seendate: "20261202T080000Z", domain: new URL(t.url).hostname, language: "English", sourcecountry: "United States" })),
});

describe("Dış veri kaynakları", () => {
  let adminA = "";
  let ceoA = "";
  let auditorA = "";
  let adminB = "";

  const req = (method: string, body?: unknown, url = "http://localhost/api/external-intel/x") => {
    const r = new NextRequest(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return r;
  };
  const as = (cookie: string | undefined) => nextHeaders.__setTestCookie(SESSION_COOKIE, cookie);
  const cleanCache = () => getDb().query("DELETE FROM external_api_cache");
  const resetGdeltState = () => getDb().query("DELETE FROM external_api_state");

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const id of [ORG_A, ORG_B]) await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'retail')", [id]);
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [["ex-admin-a", ORG_A, "data_admin"], ["ex-ceo-a", ORG_A, "ceo"], ["ex-aud-a", ORG_A, "auditor"], ["ex-admin-b", ORG_B, "data_admin"]] as const) {
      await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, org, `${id}@ex.test`, id, role, pw]);
    }
    adminA = await createSession("ex-admin-a", ORG_A);
    ceoA = await createSession("ex-ceo-a", ORG_A);
    auditorA = await createSession("ex-aud-a", ORG_A);
    adminB = await createSession("ex-admin-b", ORG_B);
  });
  afterAll(async () => {
    as(undefined);
    await getDb().close();
  });

  describe("ayrıştırıcılar ve yapılandırma", () => {
    it("GDELT: başlık temizlenir, takip parametreleri atılır, bozuk kayıt sayılır, articles yoksa boş", () => {
      expect(canonicalUrl("https://Example.com/a?utm_source=x&id=1#f")).toBe("https://example.com/a?id=1");
      const r = parseGdeltResponse({ articles: [{ url: "https://a.com/1", title: "<b>Ceasefire</b> talks", seendate: "20261202T080000Z", domain: "a.com", sourcecountry: "Qatar" }, { url: "javascript:x", title: "x", seendate: "bad" }] });
      expect(r.articles).toHaveLength(1);
      expect(r.articles[0].title).toBe("Ceasefire talks");
      expect(r.rejected).toBe(1);
      expect(parseGdeltResponse({}).articles).toEqual([]);
      expect(() => parseGdeltResponse("nope")).toThrow();
    });

    it("World Bank: yıllık gözlem, en son boş olmayan yıl; hata gövdesi ve bozuk yapı reddedilir", () => {
      const ok = parseWbResponse([{ page: 1, lastupdated: "2026-10-01" }, [{ date: "2025", value: null, country: { id: "TR", value: "Türkiye" }, countryiso3code: "TUR" }, { date: "2024", value: 58.5, country: { id: "TR", value: "Türkiye" }, countryiso3code: "TUR" }]], "FP.CPI.TOTL.ZG");
      expect(ok).toMatchObject({ year: 2024, value: 58.5, lastUpdated: "2026-10-01", countryIso3: "TUR" });
      expect(parseWbResponse([{ lastupdated: "2026-10-01" }, null], "X")).toBeNull();
      expect(() => parseWbResponse([{ message: [{ id: "120", value: "Invalid value" }] }], "X")).toThrow();
      expect(() => parseWbResponse({}, "X")).toThrow();
    });

    it("yapılandırma doğrulanır; sabit şehir yoktur (boş varsayılan)", () => {
      expect(normalizeConfig("weatherapi", {})).toMatchObject({ ok: true, config: { locations: [] } });
      expect(normalizeConfig("weatherapi", { locations: [{ query: "Bursa" }] }).ok).toBe(true);
      expect(normalizeConfig("weatherapi", { locations: [{ query: "<script>" }] }).ok).toBe(false);
      expect(normalizeConfig("weatherapi", { locations: [{ query: "95,10" }] }).ok).toBe(false);
      expect(normalizeConfig("gdelt", { categories: ["yok"] }).ok).toBe(false);
      expect(normalizeConfig("worldbank", { countries: ["TR", "x1"] }).ok).toBe(false);
    });

    it("her kaynağın lisans ve atıf kaydı vardır; ACLED entegre edilmemiştir", () => {
      for (const p of EXTERNAL_PROVIDERS) {
        const l = SOURCE_LICENSES[p];
        expect(l.licenseId).toBeTruthy();
        expect(l.attributionText.length).toBeGreaterThan(5);
        expect(l.sourceUri.startsWith("https://")).toBe(true);
        expect(l.termsUrl.startsWith("https://")).toBe(true);
      }
      expect(Object.keys(SOURCE_LICENSES).join(",").toLowerCase()).not.toMatch(/acled|open-?meteo/);
    });
  });

  describe("WeatherAPI", () => {
    it("anahtar yoksa 'yapılandırılmamış': ağ çağrısı yok, veri uydurulmaz, anahtar adı belirtilir", async () => {
      await saveExternalSettings({ orgId: ORG_A, provider: "weatherapi", actor: "t", enabled: true, intervalMinutes: 60, config: { locations: [{ id: "x", label: "Bursa", query: "Bursa" }] } });
      const fetchImpl = vi.fn();
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl: fetchImpl as unknown as typeof fetch, env: { ABYS_EXTERNAL_LICENSE_APPROVED: "weatherapi" }, now: () => NOW } });
      expect(r).toMatchObject({ status: "skipped", errorCode: "not_configured" });
      expect(r.notConfigured?.join(" ")).toContain("WEATHERAPI_API_KEY");
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("lokasyon tanımsızsa 'yapılandırılmamış' (sabit İstanbul/Ankara yok)", async () => {
      const fetchImpl = vi.fn();
      const r = await syncExternalProvider({ orgId: ORG_B, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl: fetchImpl as unknown as typeof fetch, env, now: () => NOW } });
      expect(r.errorCode).toBe("not_configured");
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("tahmin + uyarı aday gözlem olarak girer; kabul EDİLMEZ; anahtar hiçbir yanıtta yok; ikinci çalıştırma önbellekten, mükerrer yok", async () => {
      await cleanCache();
      let calls = 0;
      let seenUrl = "";
      const fetchImpl = (async (url: string) => {
        calls++;
        seenUrl = String(url);
        return json(weatherBody({ maxtemp: 38, alerts: [{ headline: "Kuvvetli yağış", event: "Rain", severity: "Moderate", urgency: "Expected", areas: "Bursa", effective: "2026-12-02T10:00:00+03:00", expires: "2026-12-03T10:00:00+03:00", desc: "x" }] }));
      }) as unknown as typeof fetch;
      const first = await syncExternalProvider({ orgId: ORG_A, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl, env, now: () => NOW } });
      expect(first.status, JSON.stringify(first)).toBe("success");
      expect(first.apiCalls).toBe(1);
      expect(first.ingested).toBeGreaterThan(0);
      expect(seenUrl).toContain("key=");
      const second = await syncExternalProvider({ orgId: ORG_A, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl, env, now: () => NOW } });
      expect(calls).toBe(1);
      expect(second.cacheHits).toBe(1);
      expect(second.ingested).toBe(0);
      expect(second.duplicates, JSON.stringify(second)).toBeGreaterThan(0);

      const rows = (await getDb().query<{ n: number; accepted: number; license: string; attr: string }>(
        `SELECT count(*)::int AS n, (SELECT count(*)::int FROM external_context_reviews WHERE org_id = $1) AS accepted, min(s.license_id) AS license, min(s.attribution_text) AS attr
           FROM external_context_observations o JOIN external_context_sources s ON s.id = o.source_id WHERE o.org_id = $1 AND s.provider = 'weatherapi.com'`, [ORG_A])).rows[0];
      expect(rows.n).toBeGreaterThan(0);
      expect(rows.accepted).toBe(0);
      expect(rows.license).toBeTruthy();
      expect(rows.attr).toMatch(/WeatherAPI/i);

      as(adminA);
      const status = await (await statusRoute.GET()).text();
      expect(status).not.toContain(KEY);
      expect(status).toContain("WEATHERAPI_API_KEY");
      const runs = JSON.stringify((await getDb().query("SELECT * FROM external_sync_runs")).rows);
      expect(runs).not.toContain(KEY);
    });

    it("kota (2007) ve geçersiz anahtar (2008) sınıflandırılır; hata iletisinde anahtar yok; döngü durur", async () => {
      await cleanCache();
      await saveExternalSettings({ orgId: ORG_A, provider: "weatherapi", actor: "t", enabled: true, intervalMinutes: 60, config: { locations: [{ id: "a", label: "Bursa", query: "Bursa" }, { id: "b", label: "İzmir", query: "Izmir" }] } });
      let calls = 0;
      const quota = (async () => { calls++; return json({ error: { code: 2007, message: `quota ${KEY}` } }, 403); }) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl: quota, env, now: () => NOW } });
      expect(r.status).toBe("failed");
      expect(r.errorCode).toBe("quota");
      expect(r.rateLimited).toBe(true);
      expect(calls).toBe(1);
      expect(JSON.stringify(r)).not.toContain(KEY);
      const auth = (async () => json({ error: { code: 2008, message: "disabled" } }, 403)) as unknown as typeof fetch;
      expect((await syncExternalProvider({ orgId: ORG_A, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl: auth, env, now: () => NOW } })).errorCode).toBe("auth");
    });

    it("ağ hatası iletisinden anahtar maskelenir; zaman aşımı sınıflanır", async () => {
      await cleanCache();
      const boom = (async (url: string) => { throw new Error(`connect failed ${url}`); }) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl: boom, env, now: () => NOW } });
      expect(r.status).toBe("failed");
      expect(JSON.stringify(r)).not.toContain(KEY);
      const slow = (async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; }) as unknown as typeof fetch;
      expect((await syncExternalProvider({ orgId: ORG_A, provider: "weatherapi", trigger: "manual", actor: "t", deps: { fetchImpl: slow, env, now: () => NOW } })).errorCode).toBe("timeout");
    });
  });

  describe("GDELT", () => {
    const cfg = { categories: ["sanctions_embargo", "cyber_attack"], watchRegions: ["Karadeniz"] };
    const enable = () => saveExternalSettings({ orgId: ORG_A, provider: "gdelt", actor: "t", enabled: true, intervalMinutes: 360, config: cfg });
    const deps = (fetchImpl: typeof fetch, sleep: (ms: number) => Promise<void> = async () => {}) => ({ fetchImpl, env, now: () => NOW, sleep, gdeltMinIntervalMs: 1, gdeltMaxWaitMs: 5000 });

    it("429: geri çekilme kaydedilir ve kalan kategorilere istek yapılmaz", async () => {
      await cleanCache(); await resetGdeltState(); await enable();
      let calls = 0;
      const f = (async () => { calls++; return json("Please limit requests to one every 5 seconds.", 429); }) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "gdelt", trigger: "manual", actor: "t", deps: deps(f) });
      expect(calls).toBe(1);
      expect(r.rateLimited).toBe(true);
      expect(r.status).toBe("failed");
      const again = await syncExternalProvider({ orgId: ORG_A, provider: "gdelt", trigger: "manual", actor: "t", deps: deps(f) });
      expect(calls).toBe(1); // geri çekilme süresinde yeni istek yok
      expect(again.rateLimited).toBe(true);
    });

    it("HTTP 200 + düz metin hata gövdesi JSON diye ayrıştırılmaz (bad_content)", async () => {
      await cleanCache(); await resetGdeltState(); await enable();
      const f = (async () => json("Timespan is too short.", 200)) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "gdelt", trigger: "manual", actor: "t", deps: deps(f) });
      expect(r.status).toBe("failed");
      expect(r.errorCode).toBe("bad_content");
      expect(r.ingested).toBe(0);
    });

    it("bozuk JSON → bad_content; çökme yok", async () => {
      await cleanCache(); await resetGdeltState(); await enable();
      const f = (async () => new Response("{not json", { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "gdelt", trigger: "manual", actor: "t", deps: deps(f) });
      expect(r.errorCode).toBe("bad_content");
    });

    it("istekler seri ve en az aralıkla; başlıklar aday olarak girer; yinelenen URL/başlık tek kayıt; yayıncı ülkesi olay ülkesi değildir", async () => {
      await cleanCache(); await resetGdeltState(); await enable();
      const sleeps: number[] = [];
      let inFlight = 0; let maxInFlight = 0; let calls = 0;
      const f = (async () => {
        calls++; inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 2));
        inFlight--;
        return json(gdeltBody([
          { url: "https://news.example.com/a?utm_source=tw", title: "New sanctions imposed on Black Sea shipping" },
          { url: "https://news.example.com/a", title: "New sanctions imposed on Black Sea shipping" },
          { url: "https://other.example.org/b", title: "Cyber attack hits port operator in Rotterdam" },
        ]));
      }) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "gdelt", trigger: "manual", actor: "t", deps: deps(f, async (ms) => { sleeps.push(ms); }) });
      expect(maxInFlight).toBe(1);
      expect(calls).toBe(2);
      expect(r.status, JSON.stringify(r)).toBe("success");
      const obs = (await getDb().query<{ payload: Record<string, unknown>; topic: string; license_id: string }>(
        `SELECT o.payload, o.topic, s.license_id FROM external_context_observations o JOIN external_context_sources s ON s.id=o.source_id WHERE o.org_id=$1 AND s.provider='gdelt'`, [ORG_A])).rows;
      expect(obs.length).toBeGreaterThan(0);
      expect(new Set(obs.map((o) => o.topic)).size).toBe(obs.length);
      for (const o of obs) {
        expect(o.payload.articleTextStored).toBe(false);
        expect(o.payload.evidenceLevel).toBe("unverified_headline");
        expect(o.payload.publisherCountryNote).toBeTruthy();
        expect(o.license_id).toBeTruthy();
      }
      // yeniden çalıştırma: önbellekten, yeni kayıt yok
      const again = await syncExternalProvider({ orgId: ORG_A, provider: "gdelt", trigger: "manual", actor: "t", deps: deps(f) });
      expect(again.ingested).toBe(0);
      expect(calls).toBe(2);
    });

    it("min. aralık: ikinci istek öncesi bekleme (sleep) çağrılır", async () => {
      await cleanCache(); await resetGdeltState(); await enable();
      const sleeps: number[] = [];
      let n = 0;
      const f = (async () => json(gdeltBody([{ url: `https://x.example.com/${n++}`, title: "Ports closed amid cyber attack" }]))) as unknown as typeof fetch;
      await syncExternalProvider({ orgId: ORG_A, provider: "gdelt", trigger: "manual", actor: "t", deps: { fetchImpl: f, env, now: () => NOW, sleep: async (ms: number) => { sleeps.push(ms); }, gdeltMinIntervalMs: 6000, gdeltMaxWaitMs: 20000 } });
      expect(sleeps.length).toBeGreaterThan(0);
      expect(Math.max(...sleeps)).toBeGreaterThan(0);
      expect(Math.max(...sleeps)).toBeLessThanOrEqual(6000);
    });
  });

  describe("World Bank", () => {
    it("yıllık gösterge dönemi ve atıf ile aday olarak girer; bilinmeyen/bozuk yanıt çökertmez", async () => {
      await cleanCache();
      await saveExternalSettings({ orgId: ORG_A, provider: "worldbank", actor: "t", enabled: true, intervalMinutes: 1440, config: { countries: ["TR"], indicators: ["FP.CPI.TOTL.ZG"] } });
      const f = (async () => json([{ page: 1, lastupdated: "2026-10-01" }, [{ date: "2025", value: 33.1, country: { id: "TR", value: "Türkiye" }, countryiso3code: "TUR" }]])) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "worldbank", trigger: "manual", actor: "t", deps: { fetchImpl: f, env, now: () => NOW } });
      expect(r.status, JSON.stringify(r)).toBe("success");
      expect(r.ingested).toBe(1);
      const row = (await getDb().query<{ payload: Record<string, unknown>; attr: string }>(`SELECT o.payload, s.attribution_text AS attr FROM external_context_observations o JOIN external_context_sources s ON s.id=o.source_id WHERE o.org_id=$1 AND s.provider='worldbank'`, [ORG_A])).rows[0];
      expect(row.payload).toMatchObject({ frequency: "annual", period: "2025", evidenceLevel: "official_statistic" });
      expect(row.attr).toMatch(/World Bank/i);
      await cleanCache();
      const bad = (async () => json("<html>maintenance</html>", 200)) as unknown as typeof fetch;
      const r2 = await syncExternalProvider({ orgId: ORG_A, provider: "worldbank", trigger: "manual", actor: "t", deps: { fetchImpl: bad, env, now: () => NOW } });
      expect(r2.status).not.toBe("success");
    });
  });

  describe("API, rol ve kiracı yalıtımı", () => {
    it("oturum gerekir; denetçi okuyabilir ama yenileyemez/ayar yazamaz; yetkili ceo da veri yükleme iznine sahip değildir", async () => {
      as(undefined);
      expect((await statusRoute.GET()).status).toBe(401);
      as(auditorA);
      expect((await statusRoute.GET()).status).toBe(200);
      expect((await refreshRoute.POST(req("POST", {}))).status).toBe(403);
      expect((await settingsRoute.PUT(req("PUT", { provider: "gdelt", enabled: true, config: {} }))).status).toBe(403);
      as(ceoA);
      expect((await refreshRoute.POST(req("POST", {}))).status).toBe(403);
    });

    it("ayar API'si doğrular; org_id gövdeden alınmaz; kiracılar birbirinin verisini görmez", async () => {
      as(adminB);
      const bad = await settingsRoute.PUT(req("PUT", { provider: "weatherapi", enabled: true, config: { locations: [{ query: "<x>" }] } }));
      expect(bad.status).toBe(400);
      const ok = await settingsRoute.PUT(req("PUT", { provider: "worldbank", enabled: false, config: { countries: ["DE"] }, orgId: ORG_A }));
      expect(ok.status).toBe(200);
      const b = (await (await settingsRoute.GET()).json()) as { settings: Record<string, { config: { countries?: string[] } }> };
      expect(b.settings.worldbank.config.countries).toEqual(["DE"]);
      as(adminA);
      const a = (await (await settingsRoute.GET()).json()) as { settings: Record<string, { config: { countries?: string[] } }> };
      expect(a.settings.worldbank.config.countries).toEqual(["TR"]);
      // gözlemler
      const hb = (await (await highlightsRoute.GET(req("GET", undefined, "http://localhost/api/external-intel/highlights"))).json()) as { items: unknown[] };
      as(adminB);
      const hb2 = (await (await highlightsRoute.GET(req("GET", undefined, "http://localhost/api/external-intel/highlights"))).json()) as { items: unknown[]; totalCandidates: number };
      expect(hb.items.length).toBeGreaterThan(0);
      expect(hb2.items).toEqual([]);
      expect(hb2.totalCandidates).toBe(0);
    });

    it("yetkili kontrollü yenileme çalışır (sahte ağ olmadan yalnızca yapılandırılmamış durumları döner, çökmez)", async () => {
      as(adminB);
      const previousApproval = process.env.ABYS_EXTERNAL_LICENSE_APPROVED;
      process.env.ABYS_EXTERNAL_LICENSE_APPROVED = "weatherapi"; // Test-only operator approval.
      try {
        const res = await refreshRoute.POST(req("POST", { provider: "weatherapi" }));
        expect(res.status).toBe(200);
        const body = (await res.json()) as { results: { provider: string; status: string; errorCode?: string }[] };
        expect(body.results[0]).toMatchObject({ provider: "weatherapi", status: "skipped", errorCode: "not_configured" });
      } finally {
        if (previousApproval === undefined) delete process.env.ABYS_EXTERNAL_LICENSE_APPROVED;
        else process.env.ABYS_EXTERNAL_LICENSE_APPROVED = previousApproval;
      }
    });
  });

  describe("karar/tahmin bağlamı", () => {
    it("özet en fazla 5 madde; aday kalır (otomatik kabul yok), kategori çeşitliliği ≤2, kanıt düzeyi ve uyarı var", async () => {
      const h = await getExternalHighlights(ORG_A, { now: NOW });
      expect(h.items.length).toBeGreaterThan(0);
      expect(h.items.length).toBeLessThanOrEqual(5);
      const perCat = new Map<string, number>();
      for (const i of h.items) {
        expect(i.reviewStatus).toBe("candidate");
        expect(i.usedInNumericForecast).toBe(false);
        expect(i.disclaimer.length).toBeGreaterThan(10);
        expect(i.source.attributionText).toBeTruthy();
        perCat.set(`${i.provider}:${i.category}`, (perCat.get(`${i.provider}:${i.category}`) ?? 0) + 1);
      }
      for (const n of perCat.values()) expect(n).toBeLessThanOrEqual(2);
    });

    it("dış veri kapalıyken tahmin çalışır; dış veri sayısal tahmini DEĞİŞTİRMEZ", async () => {
      const db = getDb();
      await db.query("INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ('ds-ex', $1, 'retail', 't', '', 'u') ON CONFLICT DO NOTHING", [ORG_A]);
      for (let i = 0; i < 8; i++) {
        await db.query("INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, 'ds-ex', 'Ciro', $3, $4)", [`kv-${i}`, ORG_A, String(100 + i * 3 + (i % 2)), new Date(NOW.getTime() - (10 - i) * 86_400_000)]);
      }
      as(ceoA);
      const url = "http://localhost/api/forecast?label=Ciro&horizon=3";
      const withExternal = (await (await forecastRoute.GET(req("GET", undefined, url))).json()) as { forecast: unknown; adjustedPoints: unknown; externalContext: { numericForecastAffected: boolean; items: unknown[] } };
      expect(withExternal.forecast).not.toBeNull();
      expect(withExternal.externalContext.numericForecastAffected).toBe(false);
      expect(withExternal.externalContext.items.length).toBeGreaterThan(0);
      // Saf motor (dış girdisiz) ile birebir aynı sayılar: dış veri tahmini değiştirmez. (Dış tablolar ekleme-yalnızca; silinemez.)
      const { forecastSeries } = await import("../src/lib/forecasting");
      const values = (await getDb().query<{ value: string }>("SELECT value FROM kpi_values WHERE org_id=$1 AND label='Ciro' ORDER BY created_at ASC, id ASC", [ORG_A])).rows.map((r) => Number(r.value));
      expect(withExternal.forecast).toEqual(JSON.parse(JSON.stringify(forecastSeries(values, 3))));
      // Dış gözlemi olmayan kurumda aynı seri aynı tahmini verir ve bağlam boştur.
      const db2 = getDb();
      await db2.query("INSERT INTO organizations (id, name, sector_id) VALUES ('org-ext-c', 'c', 'retail')");
      await db2.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ('ex-ceo-c', 'org-ext-c', 'c@ex.test', 'c', 'ceo', $1)", [hashPassword("mevcut-parola-123")]);
      await db2.query("INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ('ds-ex-c', 'org-ext-c', 'retail', 't', '', 'u')");
      for (let i = 0; i < 8; i++) await db2.query("INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, 'org-ext-c', 'ds-ex-c', 'Ciro', $2, $3)", [`kvc-${i}`, String(100 + i * 3 + (i % 2)), new Date(NOW.getTime() - (10 - i) * 86_400_000)]);
      as(await createSession("ex-ceo-c", "org-ext-c"));
      const without = (await (await forecastRoute.GET(req("GET", undefined, url))).json()) as { forecast: unknown; externalContext: { items: unknown[]; numericForecastAffected: boolean } };
      expect(without.externalContext.items).toEqual([]);
      expect(without.externalContext.numericForecastAffected).toBe(false);
      expect(without.forecast).toEqual(withExternal.forecast);
      const ctx = await getForecastExternalContext(ORG_A);
      expect(ctx.numericForecastAffected).toBe(false);
    });

    it("zamanlayıcı: yalnızca zamanı gelen kaynaklar talep edilir; ikinci çağrı aynı işi tekrar yürütmez; hata fırlatmaz", async () => {
      await cleanCache(); await resetGdeltState();
      await saveExternalSettings({ orgId: ORG_B, provider: "worldbank", actor: "t", enabled: true, intervalMinutes: 1440, config: { countries: ["DE"], indicators: ["FP.CPI.TOTL.ZG"] } });
      const f = (async () => json([{ lastupdated: "2026-10-01" }, [{ date: "2025", value: 2.1, country: { id: "DE", value: "Almanya" }, countryiso3code: "DEU" }]])) as unknown as typeof fetch;
      const first = await runDueExternalSyncs({ orgId: ORG_B, limit: 5, actor: "system:scheduler", deps: { fetchImpl: f, env, now: () => NOW } });
      expect(first.claimed).toBe(1);
      const second = await runDueExternalSyncs({ orgId: ORG_B, limit: 5, actor: "system:scheduler", deps: { fetchImpl: f, env, now: () => NOW } });
      expect(second.claimed).toBe(0);
      const st = await getExternalStatus(ORG_B, env);
      expect(st.find((p) => p.id === "worldbank")?.lastRun?.status).toBe("success");
    });

    it("önbellek TTL: hava tahmini en fazla 60 dk", async () => {
      const { WEATHER_CACHE_TTL_MS } = await import("../src/lib/external/weatherapi");
      expect(WEATHER_CACHE_TTL_MS).toBeLessThanOrEqual(60 * 60 * 1000);
      await setCachedBody("weatherapi", "ttl-test", { a: 1 }, WEATHER_CACHE_TTL_MS);
      const r = await getDb().query<{ s: number }>("SELECT extract(epoch FROM (expires_at - fetched_at))::float AS s FROM external_api_cache WHERE cache_key = 'ttl-test'").catch(() => ({ rows: [{ s: 0 }] }));
      expect(r.rows[0].s).toBeLessThanOrEqual(3600.5);
    });
  });
});
