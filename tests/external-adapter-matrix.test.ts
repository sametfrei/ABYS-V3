import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fakeFetch, jsonResponse, okProviderRoutes, PROVIDER_CONFIGS } from "./fixtures/external-providers";

/**
 * Adaptör test matrisi: 15 yeni sağlayıcının HER BİRİ için yanıt ayrıştırma, bozuk veri, kota, önbellek, hız sınırı /
 * geri çekilme, zaman aşımı ve 5xx, lisans/kullanım koşulu, sektör eşlemesi ve kurumlar arası izolasyon.
 * Sahte fetch; canlı entegrasyonu kanıtlamaz.
 *
 * Lisans kapısı iki biçimde de karşılanır: commit'lenmiş `review_required` onay listesi ve kurum içi mod
 * (`ABYS_EXTERNAL_INTERNAL_*`). Böylece test, kapının hangi sürümü yürürlükteyse onunla çalışır.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-extm-${process.pid}-${randomUUID()}`);

const { migrate, getDb } = await import("../src/lib/db/client");
const { syncExternalProvider } = await import("../src/lib/external/sync");
const { saveExternalSettings } = await import("../src/lib/db/repos/external-settings");
const { saveOrgExposure, EMPTY_EXPOSURE } = await import("../src/lib/db/repos/external-exposure");
const { getProviderUsage } = await import("../src/lib/db/repos/external-runtime");
const { CATALOG_BY_ID, activationGate } = await import("../src/lib/external/catalog");
const { SOURCE_LICENSES, LICENSE_NOTES } = await import("../src/lib/external/types");
const { getScoredSignals } = await import("../src/lib/external/intelligence");

const ORG_A = "org-extm-a";
const ORG_B = "org-extm-b";
const NOW = new Date();
const GATED = ["eonet", "gdacs", "comtrade", "wto", "pink_sheet"];
const INTERNAL_ONLY = ["eonet", "gdacs", "comtrade", "wto"];
const KEYS = { EIA_API_KEY: "EIA-MATRIX-KEY-123456", FAOSTAT_ACCESS_TOKEN: "FAO-MATRIX-TOKEN-123", COMTRADE_API_KEY: "CT-MATRIX-KEY-12345", WTO_API_KEY: "WTO-MATRIX-KEY-1234" };
const ENV: Record<string, string> = {
  ...KEYS,
  ABYS_EXTERNAL_LICENSE_APPROVED: GATED.join(","),
  ABYS_EXTERNAL_INTERNAL_MODE: "1",
  ABYS_EXTERNAL_INTERNAL_ORG_ID: ORG_A,
  ABYS_EXTERNAL_INTERNAL_PROVIDERS: INTERNAL_ONLY.join(","),
  ABYS_EXTERNAL_PINK_SHEET_SERIES_APPROVED: "aluminum",
};
const PROVIDERS = ["usgs", "eonet", "gdacs", "cisa_kev", "nvd", "osv", "eurostat", "eia", "faostat", "ted", "eurlex", "comtrade", "wto", "openfda", "pink_sheet"] as const;
type P = (typeof PROVIDERS)[number];

const deps = (impl: typeof fetch) => ({ fetchImpl: impl, env: ENV, now: () => NOW, sleep: async () => {}, minIntervalMs: 1, maxWaitMs: 5000 });
const run = (p: P, impl: typeof fetch, org = ORG_A) => syncExternalProvider({ orgId: org, provider: p, trigger: "manual", actor: "matrix", deps: deps(impl) });
const fn = (f: () => Response | Promise<Response>) => { let n = 0; const impl = (async () => { n++; return f(); }) as unknown as typeof fetch; return { impl, count: () => n }; };
const obsCount = async (org: string, p: P) =>
  (await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM external_context_observations o JOIN external_context_sources s ON s.id = o.source_id WHERE o.org_id = $1 AND s.provider = $2", [org, SOURCE_LICENSES[p].provider])).rows[0].n;

describe("Dış sağlayıcı adaptör matrisi (15 sağlayıcı)", () => {
  beforeAll(async () => {
    await migrate();
    for (const id of [ORG_A, ORG_B]) await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'manufacturing')", [id]);
    await saveOrgExposure(ORG_A, { ...EMPTY_EXPOSURE, countries: ["TR"], vendors: ["Fortinet FortiOS"], softwareComponents: [{ ecosystem: "npm", name: "lodash", version: "4.17.20" }], inputs: ["jet_fuel"] }, "matrix");
    for (const p of PROVIDERS) {
      await saveExternalSettings({ orgId: ORG_A, provider: p, actor: "matrix", enabled: true, intervalMinutes: 60, config: PROVIDER_CONFIGS[p] });
      await saveExternalSettings({ orgId: ORG_B, provider: p, actor: "matrix", enabled: true, intervalMinutes: 60, config: PROVIDER_CONFIGS[p] });
    }
  });
  beforeEach(async () => {
    await getDb().query("DELETE FROM external_api_cache");
    await getDb().query("DELETE FROM external_api_state");
  });
  afterAll(async () => { await getDb().close(); });

  describe.each(PROVIDERS.map((p) => [p]))("%s", (p) => {
    it("ayrıştırma + önbellek: aday gözlem üretir; ikinci çalıştırma ağ çağrısı yapmaz ve mükerrer kayıt oluşturmaz", async () => {
      const f1 = fakeFetch(okProviderRoutes(NOW));
      const a = await run(p, f1.impl);
      expect(a.status, JSON.stringify(a)).toBe("success");
      expect(a.ingested).toBeGreaterThan(0);
      expect(f1.calls.length).toBeGreaterThan(0);
      const f2 = fakeFetch(okProviderRoutes(NOW));
      const b = await run(p, f2.impl);
      if (p === "pink_sheet") {
        // Mixed-rights workbook is deliberately not persisted in the shared raw-response cache.
        expect(f2.calls.length).toBeGreaterThan(0);
        expect(b.cacheHits).toBe(0);
      } else {
        expect(f2.calls).toHaveLength(0);
        expect(b.cacheHits).toBeGreaterThan(0);
      }
      expect(b.ingested).toBe(0);
    });

    it("bozuk veri: düz metin, bozuk JSON ve yanlış şema bad_content ile reddedilir; kayıt girmez", async () => {
      const before = await obsCount(ORG_A, p);
      for (const [body, ct] of [["<html>bakım</html>", "text/html"], ["{bozuk", "application/json"], [JSON.stringify({ beklenmeyen: [1, 2] }), "application/json"]] as const) {
        await getDb().query("DELETE FROM external_api_cache");
        await getDb().query("DELETE FROM external_api_state");
        const r = await run(p, fn(() => new Response(body, { status: 200, headers: { "content-type": ct } })).impl);
        expect(r.errorCode, `${p}: ${body}`).toBe("bad_content");
        expect(r.status).toBe("failed");
      }
      expect(await obsCount(ORG_A, p)).toBe(before);
    });

    it("zaman aşımı: timeout olarak sınıflanır, çökme yok, üstel geri çekilme başlar", async () => {
      const r = await run(p, fn(() => { const e = new Error("t"); e.name = "TimeoutError"; throw e; }).impl);
      expect(r.status).toBe("failed");
      expect(r.errorCode).toBe("timeout");
      expect((await getProviderUsage(p)).backoffUntil).not.toBeNull();
    });

    it("5xx: http_error olarak sınıflanır ve geri çekilme kaydedilir", async () => {
      const r = await run(p, fn(() => jsonResponse({ error: "unavailable" }, 503)).impl);
      expect(r.errorCode).toBe("http_error");
      const u = await getProviderUsage(p);
      expect(u.lastStatus).toBe(503);
      expect(u.backoffUntil).not.toBeNull();
    });

    it("429: hız sınırı işaretlenir; geri çekilme süresinde ikinci çalıştırma istek yapmaz", async () => {
      const f = fn(() => jsonResponse("Too Many Requests", 429, { "retry-after": "90" }));
      const r = await run(p, f.impl);
      expect(r.rateLimited).toBe(true);
      expect(f.count()).toBe(1);
      const again = await run(p, f.impl);
      expect(f.count()).toBe(1);
      expect(again.rateLimited).toBe(true);
    });

    it("kota: katalog sınırı doluysa istek yapılmaz (sınırsız kaynaklar katalogda açıkça null)", async () => {
      const entry = CATALOG_BY_ID.get(p)!;
      if (entry.access.dailyLimit === null && entry.access.monthlyLimit === null) {
        expect(entry.access.freeQuota.length).toBeGreaterThan(0); // sınırsız/yayımlanmamış olduğu belgelenmiş
        return;
      }
      await getDb().query(
        "INSERT INTO external_api_state (provider, quota_day, calls_day, quota_month, calls_month) VALUES ($1, (now() AT TIME ZONE 'UTC')::date, $2, to_char(now() AT TIME ZONE 'UTC','YYYY-MM'), $3)",
        [p, entry.access.dailyLimit ?? 0, entry.access.monthlyLimit ?? 0]
      );
      const f = fakeFetch(okProviderRoutes(NOW));
      const r = await run(p, f.impl);
      expect(r.errorCode).toBe("quota");
      expect(f.calls).toHaveLength(0);
    });

    it("lisans/kullanım koşulu: lisans, atıf, kanıt ve doğrulama tarihi var; kısıtlı kaynak onaysız açılmaz", () => {
      const lic = SOURCE_LICENSES[p];
      const entry = CATALOG_BY_ID.get(p)!;
      expect(lic.licenseId.length).toBeGreaterThan(3);
      expect(lic.attributionText.length).toBeGreaterThan(10);
      expect(lic.termsUrl.startsWith("https://")).toBe(true);
      expect(LICENSE_NOTES[p].length).toBeGreaterThan(20);
      expect(entry.evidence.length).toBeGreaterThan(0);
      expect(entry.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (GATED.includes(p)) expect(activationGate(p, {}).allowed).toBe(false);
      else expect(entry.status).toBe("commercial_free");
    });

    it("sektör eşlemesi ve izolasyon: sinyal sektör etkisi taşır; B kurumu A'nın verisini görmez", async () => {
      await run(p, fakeFetch(okProviderRoutes(NOW)).impl);
      const { signals } = await getScoredSignals(ORG_A, { now: NOW, filter: { provider: p }, limit: 50 });
      expect(signals.length, p).toBeGreaterThan(0);
      for (const s of signals) {
        expect(s.sectors.length + s.impacts.length, `${p} ${s.category}`).toBeGreaterThan(0);
        expect(s.license.attribution).toBe(SOURCE_LICENSES[p].attributionText);
      }
      expect(await obsCount(ORG_B, p)).toBe(0);
      const b = await getScoredSignals(ORG_B, { now: NOW, filter: { provider: p } });
      expect(b.signals).toHaveLength(0);
    });
  });

  it("anahtarlar hiçbir sonuç veya çalıştırma kaydına sızmaz", async () => {
    const boom = (async (u: string) => { throw new Error(`ECONNREFUSED ${u}`); }) as unknown as typeof fetch;
    for (const p of ["eia", "faostat", "comtrade", "wto"] as const) {
      await getDb().query("DELETE FROM external_api_state");
      const r = await run(p, boom);
      for (const k of Object.values(KEYS)) expect(JSON.stringify(r)).not.toContain(k);
    }
    const runs = JSON.stringify((await getDb().query("SELECT * FROM external_sync_runs")).rows);
    for (const k of Object.values(KEYS)) expect(runs).not.toContain(k);
  });
});
