import { createHash } from "node:crypto";
import type { ExternalDraft } from "../types";
import { ExternalApiError } from "../types";
import { noteError } from "./context";
import { makeDraft } from "./draft";
import { isObj, strList, strOf, type ProviderAdapter } from "./types";

const bad = (why: string) => new ExternalApiError("bad_content", `openFDA Drug Shortages yanıtı beklenen yapıda değil (${why}).`);
const OPENFDA_ENDPOINT = "https://api.fda.gov/drug/shortages.json";
const OPENFDA_PAGE_SIZE = 100;
const OPENFDA_MAX_PAGES = 5;
const ACTIVE_AVAILABILITY = ["Unavailable", "Limited Availability"] as const;

export interface OpenFdaConfig {
  availability: string[];
}

export interface OpenFdaShortage {
  id: string;
  genericName: string;
  brandName: string;
  company: string;
  presentation: string;
  status: string;
  availability: string;
  shortageReason: string;
  updateDate: string;
  initialPostingDate: string | null;
  relatedInfoUrl: string | null;
  productNdc: string[];
}

function dateIso(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (m) {
    const year = Number(m[3]);
    const month = Number(m[1]) - 1;
    const day = Number(m[2]);
    const d = new Date(Date.UTC(year, month, day, 12));
    return d.getUTCFullYear() === year && d.getUTCMonth() === month && d.getUTCDate() === day ? d.toISOString() : null;
  }
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function safeHttps(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 1000) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Yalnızca hâlen Current olup erişimi unavailable/limited olan kayıtlardan tedarik riski üretir. */
export function parseOpenFdaShortages(json: unknown): { records: OpenFdaShortage[]; total: number; rejected: number } {
  if (!isObj(json) || !Array.isArray(json.results) || !isObj(json.meta) || !isObj(json.meta.results)) throw bad("meta/results");
  const total = Number(json.meta.results.total);
  if (!Number.isInteger(total) || total < 0) throw bad("meta.results.total");
  const records: OpenFdaShortage[] = [];
  let rejected = 0;
  for (const raw of json.results as unknown[]) {
    if (!isObj(raw)) { rejected++; continue; }
    const availability = strOf(raw.availability).trim();
    const status = strOf(raw.status).trim();
    if (status !== "Current" || !(ACTIVE_AVAILABILITY as readonly string[]).includes(availability)) continue;
    const genericName = strOf(raw.generic_name).trim().slice(0, 240);
    const presentation = strOf(raw.presentation).trim().slice(0, 500);
    const company = strOf(raw.company_name).trim().slice(0, 180);
    const updateDate = dateIso(strOf(raw.update_date));
    if ((!genericName && !presentation) || !updateDate) { rejected++; continue; }
    const brandName = strOf(raw.proprietary_name).trim().slice(0, 180);
    const shortageReason = strOf(raw.shortage_reason).trim().slice(0, 500);
    const initialPostingDate = dateIso(strOf(raw.initial_posting_date));
    const relatedInfoUrl = safeHttps(raw.related_info_link);
    const openfda = isObj(raw.openfda) ? raw.openfda : {};
    const productNdc = Array.isArray(openfda.product_ndc)
      ? openfda.product_ndc.filter((v): v is string => typeof v === "string").map((v) => v.slice(0, 40)).slice(0, 12)
      : [];
    const idMaterial = [genericName, brandName, company, presentation, updateDate].join("|").toLowerCase();
    const id = createHash("sha256").update(idMaterial).digest("hex").slice(0, 32);
    records.push({ id, genericName, brandName, company, presentation, status, availability, shortageReason, updateDate, initialPostingDate, relatedInfoUrl, productNdc });
  }
  return { records, total, rejected };
}

function buildUrl(config: OpenFdaConfig, skip: number, apiKey?: string): string {
  const params = new URLSearchParams();
  if (apiKey) params.set("api_key", apiKey);
  params.set("search", `status:"Current" AND (${config.availability.map((x) => `availability:"${x}"`).join(" OR ")})`);
  params.set("limit", String(OPENFDA_PAGE_SIZE));
  params.set("sort", "update_date:desc");
  params.set("skip", String(skip));
  return `${OPENFDA_ENDPOINT}?${params.toString()}`;
}

export const openFdaAdapter: ProviderAdapter<OpenFdaConfig> = {
  id: "openfda",
  pacing: { minIntervalMs: 1000, cacheTtlMs: 6 * 60 * 60_000 },
  configFields: [{
    key: "availability",
    label: "Kıtlık durumu",
    kind: "checklist",
    options: [
      { value: "Unavailable", label: "Kullanılamıyor" },
      { value: "Limited Availability", label: "Sınırlı bulunabilirlik" },
    ],
  }],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const availability = Array.isArray(r.availability) ? strList(r.availability, 2, 40) : [...ACTIVE_AVAILABILITY];
    if (!availability.length || availability.some((x) => !(ACTIVE_AVAILABILITY as readonly string[]).includes(x))) {
      return { ok: false, errors: ["En az bir geçerli openFDA kıtlık durumu seçin."] };
    }
    return { ok: true, config: { availability } };
  },
  configStatus: (config) => ({
    configured: config.availability.length > 0,
    missing: config.availability.length ? [] : ["En az bir kıtlık durumu seçin"],
  }),
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    const apiKey = (ctx.env.OPENFDA_API_KEY ?? "").trim();
    const firstUrl = buildUrl(ctx.config, 0, apiKey);
    let first: ReturnType<typeof parseOpenFdaShortages>;
    try {
      first = parseOpenFdaShortages(await ctx.fetch({
        cacheKey: `current-shortages:0:${ctx.config.availability.join(",")}`,
        url: firstUrl,
        ttlMs: openFdaAdapter.pacing.cacheTtlMs,
        secrets: [apiKey],
        maxBytes: 2_000_000,
      }));
    } catch (err) {
      noteError(ctx.counters, err, "openFDA", [apiKey]);
      return { drafts };
    }

    const requiredPages = Math.max(1, Math.ceil(first.total / OPENFDA_PAGE_SIZE));
    const pages = Math.min(OPENFDA_MAX_PAGES, requiredPages);
    if (requiredPages > pages) {
      ctx.counters.errors.push({ code: "result_limit", message: `openFDA toplam ${first.total} kaydın ilk ${pages * OPENFDA_PAGE_SIZE} kaydıyla sınırlandı; daha fazlası için sayfalama artırılmalı.` });
    }
    const parsedPages = [first];
    for (let page = 1; page < pages; page++) {
      if (ctx.counters.stop) break;
      try {
        parsedPages.push(parseOpenFdaShortages(await ctx.fetch({
          cacheKey: `current-shortages:${page * OPENFDA_PAGE_SIZE}:${ctx.config.availability.join(",")}`,
          url: buildUrl(ctx.config, page * OPENFDA_PAGE_SIZE, apiKey),
          ttlMs: openFdaAdapter.pacing.cacheTtlMs,
          secrets: [apiKey],
          maxBytes: 2_000_000,
        })));
      } catch (err) {
        if (noteError(ctx.counters, err, `openFDA sayfa ${page + 1}`, [apiKey])) break;
        break;
      }
    }

    const rejected = parsedPages.reduce((sum, page) => sum + page.rejected, 0);
    if (rejected > 0) ctx.counters.skipped += rejected;
    const records = parsedPages.flatMap((p) => p.records);
    const seen = new Set<string>();
    for (const item of records) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      const product = item.genericName || item.presentation;
      const label = item.brandName ? `${product} (${item.brandName})` : product;
      const detail = [
        item.availability,
        item.company ? `Firma: ${item.company}` : "",
        item.shortageReason ? `Neden: ${item.shortageReason}` : "",
      ].filter(Boolean).join("; ");
      const sourceUrl = "https://open.fda.gov/apis/drug/shortages/";
      const severityText = item.availability === "Unavailable" ? "bulunamıyor" : "sınırlı bulunabilirlik";
      // Initial posting can be years old while the shortage is still Current; use last FDA update for freshness.
      const eventAt = item.updateDate;
      drafts.push(makeDraft("openfda", {
        externalId: `openfda:shortage:${item.id}`,
        topic: `ABD ilaç tedarik uyarısı: ${label}`,
        geography: "ABD",
        summary: `${label}: ${severityText}. ${detail}. FDA kaydı ${item.updateDate.slice(0, 10)} tarihinde güncellendi. Bu, ilaç/tedarik zinciri sinyalidir; tıbbi karar veya tedavi tavsiyesi değildir.`,
        publishedAt: item.updateDate,
        observedAt: ctx.now().toISOString(),
        validFrom: item.initialPostingDate ?? eventAt,
        validTo: null,
        relevance: item.availability === "Unavailable" ? 0.72 : 0.55,
        confidence: 0.95,
        sourceUri: sourceUrl,
        core: {
          category: "disaster_supply_chain",
          sectors: ["health_pharma"],
          countries: ["US"],
          geography: "ABD",
          geographyBasis: "provider_field",
          commodities: [],
          eventAt,
          eventTimeKnown: true,
          frequency: "daily",
          evidenceLevel: "official_record",
          impactDirection: "risk",
          impactChannels: ["supply", "operations"],
          impactNote: `FDA listesinde ${item.availability.toLocaleLowerCase("en-US")} statüsündeki ürün`,
          originalRef: { id: item.id, url: sourceUrl },
        },
        extra: {
          openFda: true,
          status: item.status,
          availability: item.availability,
          shortageReason: item.shortageReason,
          genericName: item.genericName,
          brandName: item.brandName,
          company: item.company,
          presentation: item.presentation,
          productNdc: item.productNdc,
          relatedInfoUrl: item.relatedInfoUrl,
          sourceUpdatedAt: item.updateDate,
          disclaimer: "Do not rely on openFDA to make decisions regarding medical care. Results may be unvalidated.",
        },
      }));
    }
    return { drafts };
  },
};
