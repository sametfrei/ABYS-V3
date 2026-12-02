import * as XLSX from "xlsx";
/**
 * Dış sağlayıcı test fikstürleri. Biçimler sağlayıcıların belgelenmiş yanıt yapısına göre yazılmıştır; CANLI yanıt
 * değildir ve canlı entegrasyonu kanıtlamaz. Ürün kodu bu değerleri kullanmaz.
 */
export function providerFixtures(now: Date) {
  const iso = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();
  const day = 86_400_000;
  return {
    usgs: () => ({
      type: "FeatureCollection", metadata: { generated: now.getTime() },
      features: [
        { id: "us7000mx01", properties: { mag: 6.4, place: "15 km N of Malatya, Turkey", time: now.getTime() - 2 * 3_600_000, updated: now.getTime() - 3_600_000, url: "https://earthquake.usgs.gov/earthquakes/eventpage/us7000mx01", alert: "yellow", tsunami: 0, status: "reviewed" }, geometry: { coordinates: [38.3, 38.4, 12] } },
      ],
    }),
    eonet: () => ({ events: [{ id: "EONET_MX1", title: "Wildfire near Antalya, Turkey", categories: [{ id: "wildfires", title: "Wildfires" }], sources: [{ id: "GDACS", url: "https://www.gdacs.org/report.aspx?eventid=9" }], geometry: [{ date: iso(day), type: "Point", coordinates: [30.7, 36.9] }], closed: null }] }),
    gdacs: () => ({ features: [{ properties: { eventtype: "FL", eventid: 2002, episodeid: 3, name: "Flood in Germany", alertlevel: "Orange", iso3: "DEU", country: "Germany", fromdate: iso(day), todate: iso(-2 * day), url: { report: "https://www.gdacs.org/report.aspx?eventid=2002" }, severitydata: { severitytext: "Flood" }, affectedcountries: [{ iso3: "DEU" }] } }] }),
    cisa_kev: () => ({ catalogVersion: "2026.12.02", count: 1, vulnerabilities: [{ cveID: "CVE-2026-7777", vendorProject: "Fortinet", product: "FortiOS", vulnerabilityName: "FortiOS heap overflow", dateAdded: iso(2 * day).slice(0, 10), shortDescription: "Heap overflow.", requiredAction: "Apply updates.", dueDate: iso(-14 * day).slice(0, 10), knownRansomwareCampaignUse: "Known" }] }),
    nvd: () => ({ totalResults: 1, vulnerabilities: [{ cve: { id: "CVE-2026-8888", published: iso(3 * day), lastModified: iso(2 * day), descriptions: [{ lang: "en", value: "Critical issue in FortiOS." }], metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.6, baseSeverity: "CRITICAL" } }] } } }] }),
    osvBatch: () => ({ results: [{ vulns: [{ id: "GHSA-mx01-mx02-mx03", modified: iso(day) }] }] }),
    osvVuln: () => ({ id: "GHSA-mx01-mx02-mx03", summary: "ReDoS in lodash", modified: iso(day), published: iso(4 * day), aliases: ["CVE-2026-9999"], database_specific: { severity: "MODERATE" } }),
    eurostat: () => {
      const periods = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(2025, 8 + i, 1)).toISOString().slice(0, 7));
      return { version: "2.0", class: "dataset", label: "PPI", updated: iso(4 * day), id: ["freq", "unit", "s_adj", "nace_r2", "geo", "time"], size: [1, 1, 1, 1, 1, 13], dimension: { time: { category: { index: Object.fromEntries(periods.map((p, i) => [p, i])) } } }, value: Object.fromEntries(periods.map((_, i) => [String(i), 110 + i * 0.5])) };
    },
    eia: (series: string) => ({ response: { total: 2, data: [{ period: iso(day).slice(0, 10), series, value: 95, units: "$/BBL" }, { period: iso(40 * day).slice(0, 10), series, value: 80, units: "$/BBL" }] } }),
    faostat: () => ({ data: [{ "Area Code": "223", Area: "Türkiye", "Item Code": "56", Year: "2023", Unit: "t", Value: "8000000" }, { "Area Code": "223", Area: "Türkiye", "Item Code": "56", Year: "2022", Unit: "t", Value: "8500000" }] }),
    ted: () => ({ totalNoticeCount: 1, notices: [{ "publication-number": "799001-2026", "notice-title": { eng: "Supply of buses" }, "publication-date": `${iso(day).slice(0, 10)}+01:00`, "buyer-country": ["FRA"], "classification-cpv": ["34121000"], "notice-type": "cn-standard", "buyer-name": { eng: ["Ville de Lyon"] } }] }),
    eurlex: () => ({ head: { vars: ["celex", "date", "title", "type"] }, results: { bindings: [{ celex: { value: "32026R2001" }, date: { value: iso(day).slice(0, 10) }, title: { value: "Council Regulation (EU) 2026/2001 concerning restrictive measures in view of the situation in the Black Sea region" }, type: { value: "http://publications.europa.eu/resource/authority/resource-type/REG" } }] } }),
    comtrade: () => ({ data: [{ reporterCode: 792, reporterDesc: "Türkiye", period: 2025, flowCode: "X", primaryValue: 2.6e11 }, { reporterCode: 792, reporterDesc: "Türkiye", period: 2024, flowCode: "X", primaryValue: 2.5e11 }] }),
    wto: () => ({ Dataset: [{ IndicatorCode: "ITS_MTV_AM", Indicator: "Merchandise imports", ReportingEconomyCode: "792", ReportingEconomy: "Türkiye", Year: 2025, Value: 340000, Unit: "Million US dollar" }] }),
    openfda: () => ({
      meta: { results: { skip: 0, limit: 100, total: 3 } },
      results: [
        { generic_name: "Furosemide Injection", proprietary_name: "Lasix", company_name: "Example Pharma", presentation: "Injection 10 mg/mL", status: "Current", availability: "Unavailable", shortage_reason: "Manufacturing delay", update_date: "11/30/2026", initial_posting_date: "04/07/2020", related_info_link: "https://www.accessdata.fda.gov/scripts/drugshortages/" , openfda: { product_ndc: ["0001-0001"] } },
        { generic_name: "Available Drug", company_name: "Example Pharma", presentation: "Tablet 10 mg", status: "Current", availability: "Available", update_date: "11/30/2026", initial_posting_date: "01/01/2025" },
        { generic_name: "Broken Record", company_name: "Example Pharma", presentation: "Injection 10 mg", status: "Current", availability: "Unavailable", update_date: "bad-date", initial_posting_date: "01/01/2025" },
      ],
    }),
    pinkSheetWorkbook: () => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ["World Bank Commodity Price Data (The Pink Sheet)"],
        ["monthly prices in nominal US dollars, 1960 to present"],
        ["(monthly series are available only in nominal US dollars)"],
        ["Updated on November 03, 2026"],
        [null, "Crude oil, average", "Aluminum"],
        [null, "($/bbl)", "($/mt)"],
        ["2026M09", 60, 3000],
        ["2026M10", 62, 3100],
      ]);
      XLSX.utils.book_append_sheet(wb, ws, "Monthly Prices");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Description"]]), "Description");
      return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    },
  };
}

export type Route = [RegExp, (url: string, init?: RequestInit) => Response | Promise<Response>];

export const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", ...headers } });

export function fakeFetch(routes: Route[]) {
  const calls: string[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    const r = routes.find(([re]) => re.test(url));
    if (!r) throw new Error(`beklenmeyen istek ${url}`);
    return r[1](url, init);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

export function okProviderRoutes(now: Date): Route[] {
  const f = providerFixtures(now);
  return [
    [/earthquake\.usgs\.gov/, () => jsonResponse(f.usgs())],
    [/eonet\.gsfc\.nasa\.gov/, () => jsonResponse(f.eonet())],
    [/gdacs\.org/, () => jsonResponse(f.gdacs())],
    [/known_exploited_vulnerabilities/, () => jsonResponse(f.cisa_kev())],
    [/services\.nvd\.nist\.gov/, () => jsonResponse(f.nvd())],
    [/api\.osv\.dev\/v1\/querybatch/, () => jsonResponse(f.osvBatch())],
    [/api\.osv\.dev\/v1\/vulns\//, () => jsonResponse(f.osvVuln())],
    [/ec\.europa\.eu\/eurostat/, () => jsonResponse(f.eurostat())],
    [/api\.eia\.gov/, (u) => jsonResponse(f.eia(/series\]\[\]=([A-Z0-9_]+)/.exec(u)?.[1] ?? "RBRTE"))],
    [/faostatservices/, () => jsonResponse(f.faostat())],
    [/api\.ted\.europa\.eu/, () => jsonResponse(f.ted())],
    [/publications\.europa\.eu\/webapi\/rdf\/sparql/, () => jsonResponse(f.eurlex())],
    [/comtradeapi\.un\.org/, () => jsonResponse(f.comtrade())],
    [/api\.wto\.org/, () => jsonResponse(f.wto())],
    [/api\.fda\.gov\/drug\/shortages/, () => jsonResponse(f.openfda())],
    [/thedocs\.worldbank\.org.*CMO-Historical-Data-Monthly\.xlsx/, () => new Response(f.pinkSheetWorkbook(), { status: 200, headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } })],
  ];
}

export const PROVIDER_CONFIGS: Record<string, Record<string, unknown>> = {
  usgs: { minMagnitude: 5.5 }, eonet: {}, gdacs: {}, cisa_kev: { daysBack: 30 }, nvd: { daysBack: 14 }, osv: {},
  eurostat: { geos: ["DE"], series: ["producer_prices"] }, eia: { series: ["jet_fuel"] }, faostat: { areas: ["223"], items: ["56"] },
  ted: { cpvCodes: ["34000000"], countries: ["FR"] }, eurlex: {}, comtrade: { reporters: ["792"] }, wto: { economies: ["792"] },
  openfda: { availability: ["Unavailable", "Limited Availability"] }, pink_sheet: { series: ["crude_oil_average", "aluminum"] },
};
