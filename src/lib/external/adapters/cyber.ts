import { ExternalApiError, type ExternalDraft } from "../types";
import { noteError } from "./context";
import { isoOrNull, makeDraft } from "./draft";
import { isObj, numOf, strOf, type ProviderAdapter } from "./types";

/**
 * Siber güvenlik sinyalleri. Ham açık yığını üretilmez: yalnızca kurumun maruziyet profilindeki satıcı/ürün ve yazılım
 * bileşenleriyle eşleşen (ve KEV için fidye yazılımında kullanıldığı bilinen yeni) kayıtlar sinyale dönüşür.
 */

const bad = (provider: string, why: string) => new ExternalApiError("bad_content", `${provider} yanıtı beklenen yapıda değil (${why}).`);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Satıcı/ürün eşleşmesi: kurumun beyan ettiği ifadenin tüm kelimeleri kayıtta geçmeli. */
export function vendorMatch(declared: string[], vendor: string, product: string): string | null {
  const hay = ` ${norm(`${vendor} ${product}`)} `;
  for (const d of declared) {
    const words = norm(d).split(" ").filter((w) => w.length >= 2);
    if (words.length && words.every((w) => hay.includes(` ${w} `))) return d;
  }
  return null;
}

// ---------------------------------------------------------------- CISA KEV ----------------------------------------------------------------

export interface KevEntry {
  cveId: string;
  vendor: string;
  product: string;
  name: string;
  dateAdded: string;
  dueDate: string | null;
  ransomware: boolean;
  description: string;
  requiredAction: string;
}

export function parseKev(json: unknown): { entries: KevEntry[]; rejected: number; catalogVersion: string } {
  if (!isObj(json) || !Array.isArray(json.vulnerabilities)) throw bad("CISA KEV", "vulnerabilities");
  const entries: KevEntry[] = [];
  let rejected = 0;
  for (const v of json.vulnerabilities as unknown[]) {
    if (!isObj(v)) { rejected++; continue; }
    const cveId = strOf(v.cveID);
    const dateAdded = /^\d{4}-\d{2}-\d{2}$/.test(strOf(v.dateAdded)) ? `${strOf(v.dateAdded)}T00:00:00.000Z` : null;
    if (!/^CVE-\d{4}-\d{4,}$/.test(cveId) || !dateAdded) { rejected++; continue; }
    entries.push({
      cveId, vendor: strOf(v.vendorProject).slice(0, 80), product: strOf(v.product).slice(0, 80), name: strOf(v.vulnerabilityName).slice(0, 200), dateAdded,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(strOf(v.dueDate)) ? `${strOf(v.dueDate)}T00:00:00.000Z` : null,
      ransomware: strOf(v.knownRansomwareCampaignUse).toLowerCase() === "known", description: strOf(v.shortDescription).slice(0, 400), requiredAction: strOf(v.requiredAction).slice(0, 300),
    });
  }
  return { entries, rejected, catalogVersion: strOf(json.catalogVersion) };
}

export interface KevConfig { daysBack: number; includeRansomware: boolean }

export const kevAdapter: ProviderAdapter<KevConfig> = {
  id: "cisa_kev",
  pacing: { minIntervalMs: 2000, cacheTtlMs: 6 * 60 * 60_000 },
  configFields: [{ key: "daysBack", label: "Son kaç günde eklenenler", kind: "number" }],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const d = numOf(r.daysBack) ?? 30;
    if (d < 1 || d > 365) return { ok: false, errors: ["Gün 1–365 aralığında olmalı."] };
    return { ok: true, config: { daysBack: Math.round(d), includeRansomware: r.includeRansomware !== false } };
  },
  configStatus: () => ({ configured: true, missing: [] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    let json: unknown;
    try {
      json = await ctx.fetch({ cacheKey: "kev", url: "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", ttlMs: kevAdapter.pacing.cacheTtlMs, maxBytes: 12_000_000, timeoutMs: 30_000 });
    } catch (err) {
      noteError(ctx.counters, err, "CISA KEV");
      return { drafts };
    }
    const { entries } = parseKev(json);
    const since = ctx.now().getTime() - ctx.config.daysBack * 86_400_000;
    for (const e of entries) {
      if (Date.parse(e.dateAdded) < since) continue;
      const matched = vendorMatch(ctx.exposure.vendors, e.vendor, e.product);
      if (!matched && !(ctx.config.includeRansomware && e.ransomware)) continue;
      if (drafts.length >= 40) break;
      const url = `https://nvd.nist.gov/vuln/detail/${e.cveId}`;
      drafts.push(makeDraft("cisa_kev", {
        externalId: `kev:${e.cveId}`,
        topic: `Aktif istismar: ${e.cveId} — ${e.vendor} ${e.product}`,
        geography: "Küresel (yazılım)",
        summary: `CISA KEV kataloğuna ${e.dateAdded.slice(0, 10)} tarihinde eklendi: ${e.name}. ${e.description}${e.ransomware ? " Fidye yazılımı kampanyalarında kullanıldığı biliniyor." : ""} Önerilen eylem: ${e.requiredAction}`,
        publishedAt: e.dateAdded,
        observedAt: e.dateAdded,
        validFrom: e.dateAdded,
        validTo: null,
        relevance: matched ? 0.85 : 0.5,
        confidence: 0.95,
        sourceUri: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog",
        core: {
          category: "cyber_vulnerability", sectors: [], countries: [], geography: "Küresel", geographyBasis: "unknown", commodities: [], eventAt: e.dateAdded,
          eventTimeKnown: true, frequency: "irregular", evidenceLevel: "official_record", impactDirection: "risk", impactChannels: ["operations", "regulatory", "safety"],
          impactNote: matched ? `Kurum profilindeki "${matched}" ile eşleşiyor: yama/azaltım önceliği` : "Fidye yazılımında kullanılan aktif istismar; envanter kontrolü önerilir",
          originalRef: { id: e.cveId, url }, keywords: [e.vendor, e.product],
        },
        extra: { matchedExposure: matched, ransomware: e.ransomware, dueDate: e.dueDate, scenarioHint: "Etkilenen sistem envanterini doğrulayın; KEV son tarihine göre yama planlayın." },
      }));
    }
    return { drafts };
  },
};

// ---------------------------------------------------------------- NVD ----------------------------------------------------------------

export interface NvdCve {
  id: string;
  published: string;
  modified: string | null;
  description: string;
  score: number | null;
  severity: string | null;
}

export function parseNvd(json: unknown): { cves: NvdCve[]; rejected: number; total: number } {
  if (!isObj(json) || !Array.isArray(json.vulnerabilities)) throw bad("NVD", "vulnerabilities");
  const cves: NvdCve[] = [];
  let rejected = 0;
  for (const v of json.vulnerabilities as unknown[]) {
    const c = isObj(v) && isObj(v.cve) ? v.cve : null;
    const id = c ? strOf(c.id) : "";
    const published = c ? isoOrNull(c.published) : null;
    if (!c || !/^CVE-\d{4}-\d{4,}$/.test(id) || !published) { rejected++; continue; }
    const desc = Array.isArray(c.descriptions) ? (c.descriptions as unknown[]).filter(isObj).find((d) => d.lang === "en") : undefined;
    const metrics = isObj(c.metrics) ? c.metrics : {};
    const m = [metrics.cvssMetricV31, metrics.cvssMetricV30, metrics.cvssMetricV40].find((x) => Array.isArray(x) && x.length) as unknown[] | undefined;
    const data = m && isObj(m[0]) && isObj(m[0].cvssData) ? m[0].cvssData : null;
    cves.push({ id, published, modified: isoOrNull(c.lastModified), description: desc ? strOf(desc.value).slice(0, 500) : "", score: data ? numOf(data.baseScore) : null, severity: data ? strOf(data.baseSeverity) || null : null });
  }
  return { cves, rejected, total: numOf(json.totalResults) ?? cves.length };
}

const nvdDate = (d: Date) => d.toISOString().replace("Z", "");

export interface NvdConfig { daysBack: number; maxKeywordsPerRun: number }

export const nvdAdapter: ProviderAdapter<NvdConfig> = {
  id: "nvd",
  pacing: { minIntervalMs: 6500, cacheTtlMs: 6 * 60 * 60_000 },
  configFields: [{ key: "daysBack", label: "Son kaç günde yayımlananlar (≤120)", kind: "number" }],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const d = numOf(r.daysBack) ?? 14;
    const k = numOf(r.maxKeywordsPerRun) ?? 5;
    if (d < 1 || d > 120) return { ok: false, errors: ["NVD sorgu aralığı 1–120 gün olmalı."] };
    return { ok: true, config: { daysBack: Math.round(d), maxKeywordsPerRun: Math.max(1, Math.min(10, Math.round(k))) } };
  },
  configStatus: (_c, _env, exposure) => (exposure.vendors.length ? { configured: true, missing: [] } : { configured: false, missing: ["Maruziyet profilinde en az bir yazılım satıcısı/ürünü"] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const key = (ctx.env.NVD_API_KEY ?? "").trim();
    const offset = numOf(ctx.state.keywordOffset) ?? 0;
    const vendors = ctx.exposure.vendors;
    const picked = Array.from({ length: Math.min(ctx.config.maxKeywordsPerRun, vendors.length) }, (_, i) => vendors[(offset + i) % vendors.length]);
    const end = ctx.now();
    const start = new Date(end.getTime() - ctx.config.daysBack * 86_400_000);
    for (const kw of picked) {
      if (ctx.counters.stop) break;
      try {
        const url = `https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(kw)}&cvssV3Severity=CRITICAL&pubStartDate=${encodeURIComponent(nvdDate(start))}&pubEndDate=${encodeURIComponent(nvdDate(end))}&resultsPerPage=50`;
        const json = await ctx.fetch({ cacheKey: `kw:${kw.toLowerCase()}:${ctx.config.daysBack}:${end.toISOString().slice(0, 10)}`, url, ttlMs: nvdAdapter.pacing.cacheTtlMs, headers: key ? { apiKey: key } : undefined, secrets: [key], rateLimitStatuses: key ? [] : [403], timeoutMs: 30_000 });
        for (const c of parseNvd(json).cves) {
          const url2 = `https://nvd.nist.gov/vuln/detail/${c.id}`;
          drafts.push(makeDraft("nvd", {
            externalId: `nvd:${c.id}:${c.modified ?? c.published}`,
            topic: `Kritik açık ${c.id} (${kw})${c.score !== null ? ` — CVSS ${c.score}` : ""}`,
            geography: "Küresel (yazılım)",
            summary: `NVD kaydı, ${c.published.slice(0, 10)} yayımlandı. ${c.description} Eşleşme kurum profilindeki "${kw}" anahtar kelimesiyle yapıldı (anahtar kelime araması; ürün sürümü doğrulanmadı).`,
            publishedAt: c.published,
            observedAt: c.published,
            relevance: 0.7,
            confidence: 0.6,
            sourceUri: url2,
            core: {
              category: "cyber_vulnerability", sectors: [], countries: [], geography: "Küresel", geographyBasis: "unknown", commodities: [], eventAt: c.published,
              eventTimeKnown: true, frequency: "irregular", evidenceLevel: "official_record", impactDirection: "risk", impactChannels: ["operations", "regulatory"],
              impactNote: `"${kw}" ile ilgili kritik açık: sürüm/maruziyet doğrulaması gerekir`, originalRef: { id: c.id, url: url2 },
              metric: c.score !== null ? { value: c.score, unit: "CVSS", period: c.published.slice(0, 10) } : null, keywords: [kw],
            },
            extra: { matchedExposure: kw, severity: c.severity, nvdNotice: "This product uses the NVD API but is not endorsed or certified by the NVD." },
          }));
        }
      } catch (err) {
        if (noteError(ctx.counters, err, `NVD "${kw}"`, [key])) break;
      }
    }
    return { drafts, state: { ...ctx.state, keywordOffset: vendors.length ? (offset + picked.length) % vendors.length : 0 } };
  },
};

// ---------------------------------------------------------------- OSV ----------------------------------------------------------------

/** Ticari yeniden kullanıma kısıtlayıcı lisanslı kaynaklar (CC-BY-SA, CC-BY-NC-ND): alınmaz. */
export const OSV_EXCLUDED_PREFIXES = /^(UBUNTU|USN|CGA|CHAINGUARD|WOLFI|ALPINE|ALSA|ALBA)-/i;

export interface OsvVuln {
  id: string;
  summary: string;
  published: string | null;
  modified: string;
  aliases: string[];
  severity: string | null;
}

export function parseOsvBatch(json: unknown, expected: number): string[][] {
  if (!isObj(json) || !Array.isArray(json.results) || json.results.length !== expected) throw bad("OSV", "results uzunluğu");
  return (json.results as unknown[]).map((r) => (isObj(r) && Array.isArray(r.vulns) ? (r.vulns as unknown[]).filter(isObj).map((v) => strOf(v.id)).filter(Boolean) : []));
}

export function parseOsvVuln(json: unknown): OsvVuln {
  if (!isObj(json) || !strOf(json.id) || !isoOrNull(json.modified)) throw bad("OSV", "vuln id/modified");
  const ds = isObj(json.database_specific) ? strOf(json.database_specific.severity) : "";
  const sev = Array.isArray(json.severity) && isObj(json.severity[0]) ? strOf(json.severity[0].score) : "";
  return {
    id: strOf(json.id), summary: (strOf(json.summary) || strOf(json.details)).replace(/\s+/g, " ").slice(0, 300), published: isoOrNull(json.published), modified: isoOrNull(json.modified)!,
    aliases: Array.isArray(json.aliases) ? (json.aliases as unknown[]).map(strOf).filter(Boolean).slice(0, 5) : [], severity: ds || sev || null,
  };
}

export interface OsvConfig { maxDetailsPerRun: number }

export const osvAdapter: ProviderAdapter<OsvConfig> = {
  id: "osv",
  pacing: { minIntervalMs: 300, cacheTtlMs: 12 * 60 * 60_000 },
  configFields: [],
  normalizeConfig(raw) {
    const n = isObj(raw) ? numOf(raw.maxDetailsPerRun) : null;
    return { ok: true, config: { maxDetailsPerRun: Math.max(1, Math.min(50, Math.round(n ?? 20))) } };
  },
  configStatus: (_c, _env, exposure) => (exposure.softwareComponents.length ? { configured: true, missing: [] } : { configured: false, missing: ["Maruziyet profilinde en az bir yazılım bileşeni (ekosistem + paket adı)"] }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const comps = ctx.exposure.softwareComponents.slice(0, 100);
    const body = JSON.stringify({ queries: comps.map((c) => ({ package: { ecosystem: c.ecosystem, name: c.name }, ...(c.version ? { version: c.version } : {}) })) });
    let ids: string[][];
    try {
      const json = await ctx.fetch({ cacheKey: `batch:${Buffer.from(body).toString("base64url").slice(0, 180)}`, url: "https://api.osv.dev/v1/querybatch", method: "POST", body, headers: { "content-type": "application/json" }, ttlMs: osvAdapter.pacing.cacheTtlMs, timeoutMs: 30_000 });
      ids = parseOsvBatch(json, comps.length);
    } catch (err) {
      noteError(ctx.counters, err, "OSV");
      return { drafts };
    }
    let details = 0;
    for (let i = 0; i < comps.length && !ctx.counters.stop; i++) {
      for (const id of ids[i]) {
        if (OSV_EXCLUDED_PREFIXES.test(id)) continue;
        if (details >= ctx.config.maxDetailsPerRun) break;
        details++;
        try {
          const v = parseOsvVuln(await ctx.fetch({ cacheKey: `vuln:${id}`, url: `https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, ttlMs: osvAdapter.pacing.cacheTtlMs }));
          const c = comps[i];
          const link = `https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`;
          drafts.push(makeDraft("osv", {
            externalId: `osv:${v.id}:${c.ecosystem}:${c.name}:${c.version ?? "any"}:${v.modified}`,
            topic: `Bileşen açığı ${v.id} — ${c.ecosystem}/${c.name}${c.version ? `@${c.version}` : ""}`,
            geography: "Küresel (yazılım)",
            summary: `OSV.dev kaydı: ${v.summary || "özet yok"}${v.aliases.length ? ` (takma adlar: ${v.aliases.join(", ")})` : ""}. ${c.version ? "Belirtilen sürüm etkilenen aralıkta." : "Sürüm belirtilmedi: paketin herhangi bir sürümünü etkileyebilir, doğrulama gerekir."}`,
            publishedAt: v.published ?? v.modified,
            observedAt: v.modified,
            relevance: c.version ? 0.85 : 0.6,
            confidence: c.version ? 0.85 : 0.5,
            sourceUri: link,
            core: {
              category: "cyber_vulnerability", sectors: [], countries: [], geography: "Küresel", geographyBasis: "unknown", commodities: [], eventAt: v.published,
              eventTimeKnown: Boolean(v.published), frequency: "irregular", evidenceLevel: "official_record", impactDirection: "risk", impactChannels: ["operations", "regulatory"],
              impactNote: `Kurumun kullandığı ${c.ecosystem}/${c.name} bileşeninde bilinen açık`, originalRef: { id: v.id, url: link }, keywords: [c.name],
            },
            extra: { component: c, severity: v.severity, sourceLicenseNote: "Kayıt, kaynak veritabanının lisansını taşır (ID önekine bakınız)." },
          }));
        } catch (err) {
          if (noteError(ctx.counters, err, `OSV ${id}`)) break;
        }
      }
    }
    return { drafts };
  },
};
