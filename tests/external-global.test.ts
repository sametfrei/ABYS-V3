import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Küresel dış istihbarat katmanı. Tüm sağlayıcılar SAHTE fetch ile test edilir (ağ yok, gerçek anahtar yok).
 * Bu testler canlı entegrasyonu KANITLAMAZ; yalnızca ayrıştırma, hata yönetimi, kota/önbellek, lisans kapısı,
 * sektör eşlemesi ve kiracı izolasyonunu doğrular.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-extg-${process.pid}-${randomUUID()}`);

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
const { syncExternalProvider } = await import("../src/lib/external/sync");
const { saveExternalSettings } = await import("../src/lib/db/repos/external-settings");
const { saveOrgExposure, EMPTY_EXPOSURE } = await import("../src/lib/db/repos/external-exposure");
const { consumeQuota, getProviderUsage } = await import("../src/lib/db/repos/external-runtime");
const { SOURCE_CATALOG, CATALOG_BY_ID, activationGate, expectedActivation, catalogCoversProviders } = await import("../src/lib/external/catalog");
const { EXTERNAL_PROVIDERS, SOURCE_LICENSES } = await import("../src/lib/external/types");
const { parseUsgsFeed, parseEonetEvents, parseGdacsEvents } = await import("../src/lib/external/adapters/disaster");
const { parseOpenFdaShortages } = await import("../src/lib/external/adapters/health");
const { parsePinkSheetWorkbook } = await import("../src/lib/external/adapters/commodities");
const { providerFixtures } = await import("./fixtures/external-providers");
const { parseKev, parseNvd, parseOsvBatch, parseOsvVuln, vendorMatch, OSV_EXCLUDED_PREFIXES } = await import("../src/lib/external/adapters/cyber");
const { parseJsonStat, parseEia, parseFaostat, parseComtrade, parseWto, periodEnd } = await import("../src/lib/external/adapters/stats");
const { parseTed, parseSparql, commoditiesInText } = await import("../src/lib/external/adapters/eu");
const { sectorsForNace, sectorsForCpv, impactsFor, sectorsForOrgNace } = await import("../src/lib/external/sectors");
const { freshness } = await import("../src/lib/external/signal");
const { toIso2, countryFromName } = await import("../src/lib/external/geo");
const { getScoredSignals } = await import("../src/lib/external/intelligence");
const { getOrgScenarios } = await import("../src/lib/external/scenarios");
const { getExternalStatus } = await import("../src/lib/external/status");
const signalsRoute = await import("../src/app/api/external-intel/signals/route");
const scenariosRoute = await import("../src/app/api/external-intel/scenarios/route");
const exposureRoute = await import("../src/app/api/external-intel/exposure/route");
const settingsRoute = await import("../src/app/api/external-intel/settings/route");
const catalogRoute = await import("../src/app/api/external-intel/catalog/route");
const statusRoute = await import("../src/app/api/external-intel/status/route");
const forecastRoute = await import("../src/app/api/forecast/route");

const ORG_A = "org-extg-a";
const ORG_B = "org-extg-b";
const NOW = new Date();
const iso = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();
const day = 86_400_000;
const EIA_KEY = "EIA-SECRET-ABCDEF123";
const ENV = { EIA_API_KEY: EIA_KEY, FAOSTAT_ACCESS_TOKEN: "FAO-TOKEN-XYZ987", COMTRADE_API_KEY: "COMTRADE-KEY-111", WTO_API_KEY: "WTO-KEY-222" };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", ...headers } });

// ---------------------------------------------------------------- fikstürler ----------------------------------------------------------------
const FX = {
  usgs: () => ({
    type: "FeatureCollection", metadata: { generated: NOW.getTime() },
    features: [
      { id: "us7000abcd", properties: { mag: 6.1, place: "10 km SSW of Elazig, Turkey", time: NOW.getTime() - 2 * 3_600_000, updated: NOW.getTime() - 3_600_000, url: "https://earthquake.usgs.gov/earthquakes/eventpage/us7000abcd", alert: "orange", tsunami: 0, status: "reviewed" }, geometry: { coordinates: [39.2, 38.6, 10] } },
      { id: "us7000small", properties: { mag: 4.6, place: "Fiji region", time: NOW.getTime() - 3 * 3_600_000, url: "https://earthquake.usgs.gov/earthquakes/eventpage/us7000small", status: "automatic" }, geometry: { coordinates: [178, -18, 500] } },
      { id: "broken", properties: { mag: "x" }, geometry: { coordinates: [] } },
    ],
  }),
  eonet: () => ({ events: [
    { id: "EONET_1", title: "Wildfire near Izmir, Turkey", categories: [{ id: "wildfires", title: "Wildfires" }], sources: [{ id: "GDACS", url: "https://www.gdacs.org/report.aspx?eventid=1" }], geometry: [{ date: iso(2 * day), type: "Point", coordinates: [27.1, 38.4] }, { date: iso(day), type: "Point", coordinates: [27.2, 38.5] }], closed: null },
    { id: "EONET_bad", title: "", categories: [], geometry: [] },
  ] }),
  gdacs: () => ({ features: [{ properties: { eventtype: "EQ", eventid: 1001, episodeid: 1, name: "Earthquake in Turkey", alertlevel: "Orange", iso3: "TUR", country: "Turkey", fromdate: iso(day), todate: iso(day), url: { report: "https://www.gdacs.org/report.aspx?eventid=1001" }, severitydata: { severitytext: "Magnitude 6.1M" }, affectedcountries: [{ iso3: "TUR" }] } }] }),
  kev: () => ({ catalogVersion: "2026.12.01", count: 3, vulnerabilities: [
    { cveID: "CVE-2026-1111", vendorProject: "Fortinet", product: "FortiOS", vulnerabilityName: "FortiOS auth bypass", dateAdded: iso(3 * day).slice(0, 10), shortDescription: "Auth bypass.", requiredAction: "Apply updates.", dueDate: iso(-14 * day).slice(0, 10), knownRansomwareCampaignUse: "Unknown" },
    { cveID: "CVE-2026-3333", vendorProject: "Acme", product: "Widget", vulnerabilityName: "Acme RCE", dateAdded: iso(2 * day).slice(0, 10), shortDescription: "RCE.", requiredAction: "Patch.", knownRansomwareCampaignUse: "Known" },
    { cveID: "CVE-2020-0001", vendorProject: "Fortinet", product: "FortiOS", vulnerabilityName: "old", dateAdded: "2020-01-01", shortDescription: "old", requiredAction: "x", knownRansomwareCampaignUse: "Unknown" },
    { cveID: "NOT-A-CVE", dateAdded: "2026-01-01" },
  ] }),
  nvd: () => ({ totalResults: 1, vulnerabilities: [{ cve: { id: "CVE-2026-2222", published: iso(4 * day), lastModified: iso(3 * day), descriptions: [{ lang: "en", value: "Critical RCE in FortiOS." }], metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.8, baseSeverity: "CRITICAL" } }] } } }, { cve: { id: "bad" } }] }),
  osvBatch: () => ({ results: [{ vulns: [{ id: "GHSA-aaaa-bbbb-cccc", modified: iso(day) }, { id: "UBUNTU-CVE-2026-1", modified: iso(day) }] }] }),
  osvVuln: () => ({ id: "GHSA-aaaa-bbbb-cccc", summary: "Prototype pollution in lodash", modified: iso(day), published: iso(5 * day), aliases: ["CVE-2026-4444"], database_specific: { severity: "HIGH" } }),
  eurostat: () => {
    const periods = Array.from({ length: 13 }, (_, i) => { const d = new Date(Date.UTC(2025, 8 + i, 1)); return d.toISOString().slice(0, 7); });
    return { version: "2.0", class: "dataset", label: "Production in industry", updated: iso(5 * day), id: ["freq", "unit", "s_adj", "nace_r2", "geo", "time"], size: [1, 1, 1, 1, 1, 13], dimension: { time: { category: { index: Object.fromEntries(periods.map((p, i) => [p, i])) } } }, value: Object.fromEntries(periods.map((_, i) => [String(i), 100 + i])) };
  },
  eia: (series: string) => ({ response: { total: 2, data: [{ period: iso(day).slice(0, 10), series, value: series === "RBRTE" ? "88.5" : 2.9, units: "$/BBL" }, { period: iso(35 * day).slice(0, 10), series, value: 70, units: "$/BBL" }, { period: "bad", value: 1 }] } }),
  faostat: () => ({ data: [{ "Area Code": "223", Area: "Türkiye", "Item Code": "15", Element: "Production", Year: "2023", Unit: "t", Value: "17000000", Flag: "A" }, { "Area Code": "223", Area: "Türkiye", "Item Code": "15", Year: "2022", Unit: "t", Value: "20000000" }] }),
  ted: () => ({ totalNoticeCount: 1, notices: [{ "publication-number": "712345-2026", "notice-title": { eng: "Construction of a logistics hub" }, "publication-date": `${iso(day).slice(0, 10)}+01:00`, "buyer-country": ["DEU"], "classification-cpv": ["45213250"], "deadline-receipt-tender-date-lot": [`${iso(-30 * day).slice(0, 10)}+01:00`], "notice-type": "cn-standard", "buyer-name": { eng: ["Stadt Hamburg"] } }, { "publication-number": "bad" }] }),
  eurlex: () => ({ head: { vars: ["celex", "date", "title", "type"] }, results: { bindings: [
    { celex: { value: "32026R1234" }, date: { value: iso(2 * day).slice(0, 10) }, title: { value: "Commission Implementing Regulation (EU) 2026/1234 imposing a definitive anti-dumping duty on imports of certain steel products originating in China" }, type: { value: "http://publications.europa.eu/resource/authority/resource-type/REG_IMPL" } },
    { celex: { value: "32026D0999" }, date: { value: iso(2 * day).slice(0, 10) }, title: { value: "Council Decision on the appointment of a member of the Committee of the Regions" }, type: { value: "http://publications.europa.eu/resource/authority/resource-type/DEC" } },
    { celex: { value: "bad celex!" }, date: { value: "x" }, title: { value: "" } },
  ] } }),
  comtrade: () => ({ data: [{ reporterCode: 792, reporterDesc: "Türkiye", period: 2025, flowCode: "M", primaryValue: 3.4e11 }, { reporterCode: 792, reporterDesc: "Türkiye", period: 2024, flowCode: "M", primaryValue: 3.2e11 }] }),
  wto: () => ({ Dataset: [{ IndicatorCode: "ITS_MTV_AX", Indicator: "Merchandise exports", ReportingEconomyCode: "792", ReportingEconomy: "Türkiye", Year: 2025, Value: 260000, Unit: "Million US dollar" }] }),
};

type Route = [RegExp, (url: string, init?: RequestInit) => Response | Promise<Response>];
function router(routes: Route[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const r = routes.find(([re]) => re.test(url));
    if (!r) throw new Error(`beklenmeyen istek ${url}`);
    return r[1](url, init);
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const okRoutes = (): Route[] => [
  [/earthquake\.usgs\.gov/, () => json(FX.usgs())],
  [/eonet\.gsfc\.nasa\.gov/, () => json(FX.eonet())],
  [/gdacs\.org/, () => json(FX.gdacs())],
  [/known_exploited_vulnerabilities/, () => json(FX.kev())],
  [/services\.nvd\.nist\.gov/, () => json(FX.nvd())],
  [/api\.osv\.dev\/v1\/querybatch/, () => json(FX.osvBatch())],
  [/api\.osv\.dev\/v1\/vulns\//, () => json(FX.osvVuln())],
  [/ec\.europa\.eu\/eurostat/, () => json(FX.eurostat())],
  [/api\.eia\.gov/, (u) => json(FX.eia(/series\]\[\]=([A-Z0-9_]+)/.exec(u)?.[1] ?? "RBRTE"))],
  [/faostatservices/, () => json(FX.faostat())],
  [/api\.ted\.europa\.eu/, () => json(FX.ted())],
  [/publications\.europa\.eu\/webapi\/rdf\/sparql/, () => json(FX.eurlex())],
  [/comtradeapi\.un\.org/, () => json(FX.comtrade())],
  [/api\.wto\.org/, () => json(FX.wto())],
  [/api\.fda\.gov\/drug\/shortages/, () => json(providerFixtures(NOW).openfda())],
  [/thedocs\.worldbank\.org.*CMO-Historical-Data-Monthly\.xlsx/, () => new Response(providerFixtures(NOW).pinkSheetWorkbook(), { status: 200, headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } })],
];

const CONFIGS: Record<string, Record<string, unknown>> = {
  usgs: { minMagnitude: 5.5 }, eonet: {}, gdacs: {}, cisa_kev: { daysBack: 30 }, nvd: { daysBack: 14 }, osv: {},
  eurostat: { geos: ["DE"], series: ["industrial_production"] }, eia: { series: ["brent", "jet_fuel", "diesel"] }, faostat: { areas: ["223"], items: ["15"] },
  ted: { cpvCodes: ["45000000"], countries: ["DE"] }, eurlex: {}, comtrade: { reporters: ["792"] }, wto: { economies: ["792"] },
  openfda: { availability: ["Unavailable", "Limited Availability"] }, pink_sheet: { series: ["crude_oil_average", "aluminum"] },
};
const NEW_PROVIDERS = ["usgs", "eonet", "gdacs", "cisa_kev", "nvd", "osv", "eurostat", "eia", "faostat", "ted", "eurlex", "comtrade", "wto", "openfda", "pink_sheet"] as const;
const INTERNAL_ONLY = ["eonet", "gdacs", "comtrade", "wto"];
const APPROVED_ENV = { ...ENV, ABYS_EXTERNAL_LICENSE_APPROVED: "pink_sheet", ABYS_EXTERNAL_PINK_SHEET_SERIES_APPROVED: "aluminum", ABYS_EXTERNAL_INTERNAL_MODE: "1", ABYS_EXTERNAL_INTERNAL_ORG_ID: ORG_A, ABYS_EXTERNAL_INTERNAL_PROVIDERS: INTERNAL_ONLY.join(",") };

describe("Küresel dış istihbarat", () => {
  let adminA = "", ceoA = "", auditorA = "", adminB = "";
  const as = (c: string | undefined) => nextHeaders.__setTestCookie(SESSION_COOKIE, c);
  const req = (method: string, body?: unknown, url = "http://localhost/api/external-intel/x") => new NextRequest(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const reset = async () => { await getDb().query("DELETE FROM external_api_cache"); await getDb().query("DELETE FROM external_api_state"); };
  const enable = (org: string, provider: string, config = CONFIGS[provider]) => saveExternalSettings({ orgId: org, provider: provider as never, actor: "t", enabled: true, intervalMinutes: 60, config });
  const deps = (impl: typeof fetch, env: Record<string, string> = APPROVED_ENV) => ({ fetchImpl: impl, env, now: () => NOW, sleep: async () => {}, minIntervalMs: 1, maxWaitMs: 5000 });

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const id of [ORG_A, ORG_B]) await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'logistics')", [id]);
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [["eg-admin-a", ORG_A, "data_admin"], ["eg-ceo-a", ORG_A, "ceo"], ["eg-aud-a", ORG_A, "auditor"], ["eg-admin-b", ORG_B, "data_admin"]] as const) {
      await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, org, `${id}@eg.test`, id, role, pw]);
    }
    adminA = await createSession("eg-admin-a", ORG_A);
    ceoA = await createSession("eg-ceo-a", ORG_A);
    auditorA = await createSession("eg-aud-a", ORG_A);
    adminB = await createSession("eg-admin-b", ORG_B);
    await saveOrgExposure(ORG_A, { ...EMPTY_EXPOSURE, countries: ["TR"], regions: ["Karadeniz"], inputs: ["diesel", "steel"], vendors: ["Fortinet FortiOS"], softwareComponents: [{ ecosystem: "npm", name: "lodash", version: "4.17.20" }], suppliers: [{ name: "S1", country: "DE" }] }, "t");
  });
  beforeEach(reset);
  afterAll(async () => { as(undefined); await getDb().close(); });

  describe("kaynak kataloğu ve lisans", () => {
    it("her adaptör sağlayıcısının katalog kaydı, statüsü, kanıtı ve doğrulama tarihi vardır; statü ↔ etkinleştirme tutarlı", () => {
      expect(catalogCoversProviders()).toEqual([]);
      const statuses = new Set(["commercial_free", "free_test_only", "paid", "business_license_required", "legal_review", "internal_only", "not_relevant"]);
      for (const e of SOURCE_CATALOG) {
        expect(statuses.has(e.status), e.id).toBe(true);
        expect(e.evidence.length, e.id).toBeGreaterThan(0);
        for (const u of e.evidence) expect(u.startsWith("https://"), `${e.id} ${u}`).toBe(true);
        expect(e.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(e.license.attribution.length, e.id).toBeGreaterThan(0);
        expect(expectedActivation(e.status, e.implementation), e.id).toContain(e.activation);
      }
      for (const p of EXTERNAL_PROVIDERS) {
        const l = SOURCE_LICENSES[p];
        expect(l.licenseId && l.attributionText && l.licenseUrl.startsWith("https://") && l.termsUrl.startsWith("https://"), p).toBeTruthy();
      }
    });

    it("ticari olmayan / izinli kaynaklar engellidir; review_required operatör onayı olmadan açılmaz", () => {
      for (const id of ["opensky", "open_meteo", "acled"]) expect(CATALOG_BY_ID.get(id)?.activation).toBe("blocked");
      expect(CATALOG_BY_ID.get("opensky")?.status).toBe("free_test_only");
      for (const id of INTERNAL_ONLY) {
        expect(CATALOG_BY_ID.get(id)?.status, id).toBe("internal_only");
        expect(CATALOG_BY_ID.get(id)?.activation, id).toBe("internal_only");
        expect(activationGate(id, {}, ORG_A).allowed, id).toBe(false);
        expect(activationGate(id, APPROVED_ENV, ORG_A).allowed, id).toBe(true);
        expect(activationGate(id, APPROVED_ENV, ORG_B).allowed, `${id} other tenant`).toBe(false);
      }
      expect(activationGate("usgs", {}).allowed).toBe(true);
      expect(activationGate("opensky", { ABYS_EXTERNAL_LICENSE_APPROVED: "opensky" }).allowed).toBe(false);
      expect(activationGate("unido", {}).allowed).toBe(false);
    });

    it("APILayer taraması: 178 kaydın tamamı statü, gerekçe, kanıt ve tarihle; hiçbiri entegre gösterilmez", () => {
      const rows = JSON.parse(readFileSync(path.join(process.cwd(), "docs/data/apilayer-catalog.json"), "utf8")) as { name: string; status: string; reason: string; links: string[]; verifiedAt: string; integrated: boolean }[];
      expect(rows).toHaveLength(178);
      expect(new Set(rows.map((r) => r.name)).size).toBe(178);
      for (const r of rows) {
        expect(["commercial_free", "free_test_only", "paid", "business_license_required", "legal_review", "not_relevant"]).toContain(r.status);
        expect(r.reason.length).toBeGreaterThan(5);
        expect(r.links.length).toBeGreaterThan(0);
        expect(r.verifiedAt).toBe("2026-12-02");
        expect(r.integrated).toBe(false);
      }
      const doc = readFileSync(path.join(process.cwd(), "docs/APILAYER_CATALOG.md"), "utf8");
      expect(doc.match(/^\| \d+ \|/gm)?.length).toBe(178);
    });

    it("lisans kapısı ayar API'sinde: review_required kaynak etkinleştirilemez (409)", async () => {
      as(adminA);
      const r = await settingsRoute.PUT(req("PUT", { provider: "gdacs", enabled: true, config: {} }));
      expect(r.status).toBe(409);
      expect((await settingsRoute.PUT(req("PUT", { provider: "gdacs", enabled: false, config: {} }))).status).toBe(200);
      expect((await settingsRoute.PUT(req("PUT", { provider: "usgs", enabled: true, config: {} }))).status).toBe(200);
    });

    it("iç-kullanım modu ve kurum kapsamı olmadan Comtrade senkronu istek yapmadan atlanır", async () => {
      await enable(ORG_A, "comtrade");
      const r0 = router(okRoutes());
      const res = await syncExternalProvider({ orgId: ORG_A, provider: "comtrade", trigger: "manual", actor: "t", deps: deps(r0.impl, ENV) });
      expect(res).toMatchObject({ status: "skipped", errorCode: "internal_use_required" });
      expect(r0.calls).toHaveLength(0);
    });
  });

  describe("ayrıştırıcılar (geçerli + bozuk veri)", () => {
    it("USGS / EONET / GDACS", () => {
      const u = parseUsgsFeed(FX.usgs());
      expect(u.quakes).toHaveLength(2);
      expect(u.rejected).toBe(1);
      expect(u.quakes[0]).toMatchObject({ mag: 6.1, countryIso2: "TR", tsunami: false, alert: "orange" });
      expect(() => parseUsgsFeed({ type: "Feature" })).toThrow(/beklenen yapıda değil/);
      const e = parseEonetEvents(FX.eonet());
      expect(e.events).toHaveLength(1);
      expect(e.rejected).toBe(1);
      expect(e.events[0].lastDate > e.events[0].firstDate).toBe(true);
      expect(() => parseEonetEvents({})).toThrow();
      const g = parseGdacsEvents(FX.gdacs());
      expect(g.events[0]).toMatchObject({ type: "EQ", alertLevel: "Orange", countries: ["TR"] });
      expect(parseGdacsEvents({ features: [{ properties: { eventtype: "XX" } }] }).rejected).toBe(1);
    });

    it("CISA KEV / NVD / OSV", () => {
      const k = parseKev(FX.kev());
      expect(k.entries).toHaveLength(3);
      expect(k.rejected).toBe(1);
      expect(vendorMatch(["Fortinet FortiOS"], "Fortinet", "FortiOS")).toBe("Fortinet FortiOS");
      expect(vendorMatch(["Microsoft Exchange"], "Fortinet", "FortiOS")).toBeNull();
      const n = parseNvd(FX.nvd());
      expect(n.cves).toHaveLength(1);
      expect(n.cves[0]).toMatchObject({ id: "CVE-2026-2222", score: 9.8, severity: "CRITICAL" });
      expect(() => parseNvd({ vulnerabilities: "x" })).toThrow();
      expect(parseOsvBatch(FX.osvBatch(), 1)[0]).toHaveLength(2);
      expect(() => parseOsvBatch(FX.osvBatch(), 2)).toThrow(/results uzunluğu/);
      expect(parseOsvVuln(FX.osvVuln()).severity).toBe("HIGH");
      expect(OSV_EXCLUDED_PREFIXES.test("UBUNTU-CVE-2026-1")).toBe(true);
      expect(OSV_EXCLUDED_PREFIXES.test("CGA-1234")).toBe(true);
      expect(OSV_EXCLUDED_PREFIXES.test("GHSA-aaaa-bbbb-cccc")).toBe(false);
    });

    it("Eurostat JSON-stat / EIA / FAOSTAT / Comtrade / WTO", () => {
      const es = parseJsonStat(FX.eurostat());
      expect(es.points).toHaveLength(13);
      expect(es.points[12].value).toBe(112);
      expect(() => parseJsonStat({ ...FX.eurostat(), size: [1, 1, 1, 1, 2, 13] })).toThrow(/birden çok seri/);
      expect(() => parseJsonStat({ id: ["geo"], size: [1], dimension: {}, value: {} })).toThrow(/time/);
      expect(parseEia(FX.eia("RBRTE")).points).toHaveLength(2);
      expect(() => parseEia({ data: [] })).toThrow();
      expect(parseFaostat(FX.faostat()).rows).toHaveLength(2);
      expect(parseFaostat({ data: [{ Year: "abc" }] }).rows).toHaveLength(0);
      expect(parseComtrade(FX.comtrade()).rows).toHaveLength(2);
      expect(parseWto(FX.wto()).rows[0].year).toBe(2025);
      expect(() => parseWto({})).toThrow();
      expect(periodEnd("2025")).toBe("2025-12-31T23:59:59.000Z");
      expect(periodEnd("2026-02")).toBe("2026-02-28T23:59:59.000Z");
      expect(periodEnd("2026-Q1")).toBe("2026-03-31T23:59:59.000Z");
      expect(periodEnd("garbage")).toBeNull();
    });

    it("openFDA Drug Shortages / World Bank Pink Sheet XLSX", () => {
      const open = parseOpenFdaShortages(providerFixtures(NOW).openfda());
      expect(open.total).toBe(3);
      expect(open.records).toHaveLength(1);
      expect(open.rejected).toBe(1);
      expect(open.records[0]).toMatchObject({ availability: "Unavailable", status: "Current", genericName: "Furosemide Injection", productNdc: ["0001-0001"] });
      expect(() => parseOpenFdaShortages({ results: [] })).toThrow();

      const workbook = parsePinkSheetWorkbook(providerFixtures(NOW).pinkSheetWorkbook(), ["crude_oil_average", "aluminum"]);
      expect(workbook.updatedAt.slice(0, 10)).toBe("2026-11-03");
      expect(workbook.series).toHaveLength(2);
      expect(workbook.series[0]).toMatchObject({ id: "crude_oil_average", sourceDescription: expect.stringContaining("World Bank") });
      expect(workbook.series[0].points.map((p) => p.value)).toEqual([60, 62]);
      expect(workbook.series[0].points[1]).toMatchObject({ period: "2026-10", unit: "($/bbl)" });
      expect(() => parsePinkSheetWorkbook(new Uint8Array([1, 2, 3]), ["crude_oil_average"])).toThrow();
    });

    it("TED / CELLAR SPARQL", () => {
      const t = parseTed(FX.ted());
      expect(t.notices).toHaveLength(1);
      expect(t.rejected).toBe(1);
      expect(t.notices[0]).toMatchObject({ buyerCountries: ["DE"], cpv: ["45213250"], buyer: "Stadt Hamburg" });
      expect(() => parseTed({ notices: "x" })).toThrow();
      const s = parseSparql(FX.eurlex());
      expect(s.acts).toHaveLength(2);
      expect(s.rejected).toBe(1);
      expect(commoditiesInText(s.acts[0].title)).toContain("steel");
      expect(() => parseSparql({ results: {} })).toThrow();
    });
  });

  describe("sektör eşlemesi ve coğrafya", () => {
    it("NACE / CPV / kategori → sektör", () => {
      expect(sectorsForNace("29.31")).toContain("automotive");
      expect(sectorsForNace("C")).toContain("manufacturing_general");
      expect(sectorsForNace("H")).toContain("logistics");
      expect(sectorsForNace("30.30")).toContain("aviation");
      expect(sectorsForNace("25.40")).toContain("defense");
      expect(sectorsForOrgNace("savunma-havacilik", ["C"])).toEqual(expect.arrayContaining(["defense", "aviation"]));
      expect(sectorsForCpv("45213250")).toContain("construction_realestate");
      expect(sectorsForCpv("35000000")).toContain("defense");
      expect(impactsFor("energy_price").map((i) => i.sector)).toEqual(expect.arrayContaining(["aviation", "logistics"]));
      expect(impactsFor("public_procurement", ["construction_realestate"])[0]).toMatchObject({ sector: "construction_realestate", direction: "opportunity" });
      expect(toIso2("TUR")).toBe("TR");
      expect(toIso2("UK")).toBe("GB");
      expect(toIso2("ZZZ")).toBeNull();
      expect(countryFromName("Turkey")).toBe("TR");
    });

    it("tazelik: olay zamanı bilinmiyorsa yayın zamanı esas; dönemsel istatistik ve süresi dolan ayrı", () => {
      const now = NOW.getTime();
      expect(freshness({ eventAt: null, eventTimeKnown: false, publishedAt: iso(3_600_000), validTo: null, frequency: "irregular" }, now)).toMatchObject({ status: "fresh", basis: "published" });
      expect(freshness({ eventAt: iso(30 * day), eventTimeKnown: true, publishedAt: iso(day), validTo: null, frequency: "realtime" }, now)).toMatchObject({ status: "stale", basis: "event" });
      expect(freshness({ eventAt: iso(day), eventTimeKnown: true, publishedAt: iso(day), validTo: iso(3_600_000), frequency: "daily" }, now).status).toBe("expired");
      expect(freshness({ eventAt: iso(400 * day), eventTimeKnown: true, publishedAt: iso(30 * day), validTo: iso(300 * day), frequency: "annual" }, now).status).toBe("fresh");
    });
  });

  describe("sağlayıcı senkronları (sahte fetch)", () => {
    it.each(NEW_PROVIDERS.map((p) => [p]))("%s: aday gözlem + lisans/atıf + ortak sinyal; ikinci çalıştırma önbellekten ve mükerrersiz", async (p) => {
      await enable(ORG_A, p);
      const r1 = router(okRoutes());
      const a = await syncExternalProvider({ orgId: ORG_A, provider: p, trigger: "manual", actor: "t", deps: deps(r1.impl) });
      expect(a.status, JSON.stringify(a)).toBe("success");
      expect(a.apiCalls).toBeGreaterThan(0);
      const lic = SOURCE_LICENSES[p];
      const rows = (await getDb().query<{ payload: Record<string, unknown>; license_id: string; attribution_text: string; n: number }>(
        `SELECT o.payload, s.license_id, s.attribution_text FROM external_context_observations o JOIN external_context_sources s ON s.id = o.source_id WHERE o.org_id = $1 AND s.provider = $2`, [ORG_A, lic.provider])).rows;
      expect(rows.length, p).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r.license_id).toBe(lic.licenseId);
        expect(r.attribution_text).toBe(lic.attributionText);
        const sig = r.payload.signal as Record<string, unknown>;
        expect(sig, p).toBeTruthy();
        expect(typeof sig.category).toBe("string");
        expect(sig.eventTimeKnown === false ? sig.eventAt === null : true).toBe(true);
        expect((sig.originalRef as { url: string }).url.startsWith("https://")).toBe(true);
      }
      const reviews = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM external_context_reviews WHERE org_id = $1", [ORG_A]);
      expect(reviews.rows[0].n).toBe(0); // otomatik kabul yok
      const r2 = router(okRoutes());
      const b = await syncExternalProvider({ orgId: ORG_A, provider: p, trigger: "manual", actor: "t", deps: deps(r2.impl) });
      if (p === "pink_sheet") {
        // Never cache the complete workbook: it contains third-party rows outside the default WB-only series.
        expect(r2.calls.map((call) => call.url), p).toContain("https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx");
        expect(b.cacheHits).toBe(0);
      } else {
        expect(r2.calls, p).toHaveLength(0);
        expect(b.cacheHits).toBeGreaterThan(0);
      }
      expect(b.ingested).toBe(0);
      expect(b.duplicates).toBeGreaterThan(0);
    });

    it("eşik altı / eşleşmeyen kayıtlar sinyale dönüşmez (ham yığın yok)", async () => {
      const db = getDb();
      const count = async (prov: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM external_context_observations o JOIN external_context_sources s ON s.id=o.source_id WHERE o.org_id=$1 AND s.provider=$2`, [ORG_A, prov])).rows[0].n;
      expect(await count(SOURCE_LICENSES.usgs.provider)).toBe(1); // M4.6 alınmadı
      expect(await count(SOURCE_LICENSES.cisa_kev.provider)).toBe(2); // eşleşen + fidye yazılımı; eski kayıt yok
      expect(await count(SOURCE_LICENSES.eurlex.provider)).toBe(1); // konu dışı karar yok
      expect(await count(SOURCE_LICENSES.osv.provider)).toBe(1); // Ubuntu kaydı alınmadı
    });

    it("eksik anahtar/maruziyet → yapılandırılmamış; istek yok", async () => {
      await enable(ORG_B, "eia");
      await enable(ORG_B, "nvd");
      const r0 = router(okRoutes());
      expect(await syncExternalProvider({ orgId: ORG_B, provider: "eia", trigger: "manual", actor: "t", deps: deps(r0.impl, {}) })).toMatchObject({ status: "skipped", errorCode: "not_configured" });
      const nvd = await syncExternalProvider({ orgId: ORG_B, provider: "nvd", trigger: "manual", actor: "t", deps: deps(r0.impl) });
      expect(nvd.errorCode).toBe("not_configured");
      expect(nvd.notConfigured?.join(" ")).toMatch(/satıcı/);
      expect(r0.calls).toHaveLength(0);
    });

    it("Eurostat AB/EFTA/aday dışı ülke kodunu reddeder (ticari kullanım istisnası)", async () => {
      as(adminA);
      const r = await settingsRoute.PUT(req("PUT", { provider: "eurostat", enabled: true, config: { geos: ["US"] } }));
      expect(r.status).toBe(400);
      expect(JSON.stringify(await r.json())).toMatch(/AB\/EFTA\/aday/);
    });
  });

  describe("hata yönetimi: zaman aşımı, 429, 5xx, bozuk yanıt, kota", () => {
    const providers = ["usgs", "cisa_kev", "eurostat", "eia", "ted", "eurlex"] as const;

    it.each(providers.map((p) => [p]))("%s: zaman aşımı sınıflanır, çökme yok", async (p) => {
      await enable(ORG_A, p);
      const slow = (async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; }) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: p, trigger: "manual", actor: "t", deps: deps(slow) });
      expect(r.status).toBe("failed");
      expect(r.errorCode).toBe("timeout");
      expect((await getProviderUsage(p)).backoffUntil).not.toBeNull(); // üstel geri çekilme
    });

    it.each(providers.map((p) => [p]))("%s: 429 → geri çekilme; sonraki çalıştırma istek yapmaz", async (p) => {
      await enable(ORG_A, p);
      let n = 0;
      const limited = (async () => { n++; return json("Too many requests", 429, { "retry-after": "120" }); }) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: p, trigger: "manual", actor: "t", deps: deps(limited) });
      expect(r.rateLimited).toBe(true);
      expect(n).toBe(1);
      await syncExternalProvider({ orgId: ORG_A, provider: p, trigger: "manual", actor: "t", deps: deps(limited) });
      expect(n).toBe(1);
    });

    it.each(providers.map((p) => [p]))("%s: 5xx → http_error + geri çekilme", async (p) => {
      await enable(ORG_A, p);
      const down = (async () => json({ error: "down" }, 503)) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: p, trigger: "manual", actor: "t", deps: deps(down) });
      expect(r.errorCode).toBe("http_error");
      expect((await getProviderUsage(p)).lastStatus).toBe(503);
    });

    it.each(providers.map((p) => [p]))("%s: HTTP 200 + düz metin / bozuk JSON / yanlış şema → bad_content", async (p) => {
      await enable(ORG_A, p);
      for (const body of ["<html>maintenance</html>", "{oops", JSON.stringify({ unexpected: true })]) {
        await reset();
        const f = (async () => new Response(body, { status: 200, headers: { "content-type": body.startsWith("<") ? "text/html" : "application/json" } })) as unknown as typeof fetch;
        const r = await syncExternalProvider({ orgId: ORG_A, provider: p, trigger: "manual", actor: "t", deps: deps(f) });
        expect(r.errorCode, `${p} ${body}`).toBe("bad_content");
        expect(r.ingested).toBe(0);
      }
    });

    it("kota: günlük sınır dolunca istek yapılmaz (atomik sayaç)", async () => {
      await consumeQuota("tq", { dailyLimit: 2 });
      await consumeQuota("tq", { dailyLimit: 2 });
      await expect(consumeQuota("tq", { dailyLimit: 2 })).rejects.toThrow(/kota/);
      expect((await getProviderUsage("tq")).callsToday).toBe(2);
      // Katalog sınırı (Comtrade 500/gün) dolu → senkron istek yapmadan quota
      await getDb().query("INSERT INTO external_api_state (provider, quota_day, calls_day, quota_month, calls_month) VALUES ('comtrade', (now() AT TIME ZONE 'UTC')::date, 500, to_char(now() AT TIME ZONE 'UTC','YYYY-MM'), 500)");
      await enable(ORG_A, "comtrade");
      const r0 = router(okRoutes());
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "comtrade", trigger: "manual", actor: "t", deps: deps(r0.impl) });
      expect(r.errorCode).toBe("quota");
      expect(r0.calls).toHaveLength(0);
    });

    it("anahtar hiçbir hata iletisine, çalıştırma kaydına veya durum yanıtına sızmaz", async () => {
      await enable(ORG_A, "eia");
      const boom = (async (u: string) => { throw new Error(`connect ECONNREFUSED ${u}`); }) as unknown as typeof fetch;
      const r = await syncExternalProvider({ orgId: ORG_A, provider: "eia", trigger: "manual", actor: "t", deps: deps(boom) });
      expect(JSON.stringify(r)).not.toContain(EIA_KEY);
      const runs = JSON.stringify((await getDb().query("SELECT * FROM external_sync_runs")).rows);
      expect(runs).not.toContain(EIA_KEY);
      const st = JSON.stringify(await getExternalStatus(ORG_A, { ...process.env, ...ENV }));
      expect(st).not.toContain(EIA_KEY);
      expect(st).toContain("EIA_API_KEY");
      as(adminA);
      expect(await (await statusRoute.GET()).text()).not.toContain(EIA_KEY);
      expect(await (await catalogRoute.GET()).text()).not.toContain(EIA_KEY);
    });
  });

  describe("istihbarat, senaryo, kiracı ve rol", () => {
    it("sinyaller kuruma göre puanlanır; neden ve ABYS çıkarımı kaynak beyanından ayrıdır", async () => {
      const { signals } = await getScoredSignals(ORG_A, { now: NOW });
      expect(signals.length).toBeGreaterThan(5);
      const quake = signals.find((s) => s.provider === "usgs")!;
      expect(quake.reasons.join(" ")).toMatch(/Faaliyet ülkeniz \(TR\)/);
      const diesel = signals.find((s) => s.provider === "eia" && s.commodities.includes("diesel"))!;
      expect(diesel.reasons.join(" ")).toMatch(/Kritik girdiniz: diesel/);
      as(adminA);
      const body = (await (await signalsRoute.GET(req("GET", undefined, "http://localhost/api/external-intel/signals?sector=logistics"))).json()) as { highlights: { what: { sourceStatement: string }; abysInference: { note: string; whyItMatters: string[] }; usedInNumericForecast: boolean }[]; signals: unknown[] };
      expect(body.highlights.length).toBeGreaterThan(0);
      expect(body.highlights.length).toBeLessThanOrEqual(5);
      for (const h of body.highlights) {
        expect(h.what.sourceStatement.length).toBeGreaterThan(0);
        expect(h.abysInference.note).toMatch(/ABYS/);
        expect(h.usedInNumericForecast).toBe(false);
      }
      const filtered = (await (await signalsRoute.GET(req("GET", undefined, "http://localhost/api/external-intel/signals?country=TR"))).json()) as { signals: { where: { countries: string[] } }[] };
      for (const s of filtered.signals) expect(s.where.countries.map((c) => toIso2(c) ?? c)).toContain("TR");
    });

    it("senaryolar: kanıt varsa nitel değerlendirme; yoksa sonuç üretilmez; sayısal tahmine girmez", async () => {
      const a = await getOrgScenarios(ORG_A, NOW);
      const log = a.find((s) => s.id === "logistics_disruption")!;
      expect(log.status).toBe("assessed");
      expect(log.alternatives).toHaveLength(3);
      expect(log.numericForecastAffected).toBe(false);
      expect(log.backtest.status).toBe("not_backtested");
      const cyber = a.find((s) => s.id === "cyber_supply")!;
      expect(cyber.status).toBe("assessed");
      expect(a.find((s) => s.id === "automotive_supply")!.status).toBe("assessed"); // üretim + anti-damping + PPI/enerji
      const b = await getOrgScenarios(ORG_B, NOW);
      for (const s of b) {
        expect(s.status, s.id).toBe("insufficient_data");
        expect(s.alternatives).toBeNull();
        expect(s.riskLevel).toBeNull();
      }
      expect(b.find((s) => s.id === "cyber_supply")!.missing.join(" ")).toMatch(/yazılım/);
      as(auditorA);
      expect((await scenariosRoute.GET()).status).toBe(200);
    });

    it("kiracı izolasyonu: B, A'nın sinyal/maruziyet/ayarlarını görmez; B'nin profili A'yı değiştirmez", async () => {
      as(adminB);
      const s = (await (await signalsRoute.GET(req("GET", undefined, "http://localhost/api/external-intel/signals"))).json()) as { signals: unknown[] };
      expect(s.signals).toEqual([]);
      const e = (await (await exposureRoute.GET()).json()) as { exposure: { countries: string[]; vendors: string[] } };
      expect(e.exposure.countries).toEqual([]);
      expect((await exposureRoute.PUT(req("PUT", { countries: ["FR"], orgId: ORG_A }))).status).toBe(200);
      as(adminA);
      const ea = (await (await exposureRoute.GET()).json()) as { exposure: { countries: string[]; vendors: string[] } };
      expect(ea.exposure.countries).toEqual(["TR"]);
      expect(ea.exposure.vendors).toEqual(["Fortinet FortiOS"]);
    });

    it("roller: denetçi okur ama profil yazamaz; ceo veri yükleme iznine sahip değil; doğrulama hataları 400", async () => {
      as(undefined);
      expect((await signalsRoute.GET(req("GET", undefined, "http://localhost/api/external-intel/signals"))).status).toBe(401);
      as(auditorA);
      expect((await signalsRoute.GET(req("GET", undefined, "http://localhost/api/external-intel/signals"))).status).toBe(200);
      expect((await exposureRoute.PUT(req("PUT", { countries: ["TR"] }))).status).toBe(403);
      as(ceoA);
      expect((await exposureRoute.PUT(req("PUT", { countries: ["TR"] }))).status).toBe(403);
      as(adminA);
      expect((await exposureRoute.PUT(req("PUT", { softwareComponents: [{ ecosystem: "fake", name: "x" }] }))).status).toBe(400);
      expect((await exposureRoute.PUT(req("PUT", { countries: ["TURKEY1"] }))).status).toBe(400);
    });

    it("dış veri sayısal tahmini değiştirmez (çok sağlayıcılı sinyallerle regresyon)", async () => {
      const db = getDb();
      await db.query("INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ('ds-eg', $1, 'logistics', 't', '', 'u')", [ORG_A]);
      const vals = [100, 104, 103, 108, 110, 109, 115, 117];
      for (let i = 0; i < vals.length; i++) await db.query("INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at) VALUES ($1, $2, 'ds-eg', 'Gelir', $3, $4)", [`egv-${i}`, ORG_A, String(vals[i]), new Date(NOW.getTime() - (10 - i) * day)]);
      as(ceoA);
      const res = (await (await forecastRoute.GET(req("GET", undefined, "http://localhost/api/forecast?label=Gelir&horizon=3"))).json()) as { forecast: unknown; externalContext: { numericForecastAffected: boolean; items: unknown[] } };
      const { forecastSeries } = await import("../src/lib/forecasting");
      expect(res.forecast).toEqual(JSON.parse(JSON.stringify(forecastSeries(vals, 3))));
      expect(res.externalContext.numericForecastAffected).toBe(false);
      expect(res.externalContext.items.length).toBeGreaterThan(0);
    });
  });
});
