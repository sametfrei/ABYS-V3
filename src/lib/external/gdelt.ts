import { createHash } from "node:crypto";
import { fetchJson } from "./http";
import { guessEventGeography, NEWS_CATEGORY_BY_ID, recencyFactor, sectorOverlap, type NewsCategory } from "./relevance";
import { ExternalApiError, SOURCE_LICENSES, type ExternalDraft } from "./types";

/**
 * GDELT Project DOC 2.0 API (anahtarsız). Yalnızca BAŞLIK ve kaynak metaverisi saklanır; yayıncı sayfaları kazınmaz,
 * haber metni kopyalanmaz. İstekler seri ve kontrollüdür (en az 6 sn küresel aralık, önbellek, 429 geri çekilme).
 */

export const GDELT_ENDPOINT = "https://api.gdeltproject.org/api/v2/doc/doc";
export const GDELT_MIN_INTERVAL_MS = 6_000;
export const GDELT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const GDELT_MAX_RECORDS = 25;

export function buildGdeltUrl(category: NewsCategory): string {
  const q = encodeURIComponent(category.query);
  return `${GDELT_ENDPOINT}?query=${q}&mode=artlist&format=json&maxrecords=${GDELT_MAX_RECORDS}&timespan=1d&sort=datedesc`;
}

export interface GdeltArticle {
  url: string;
  title: string;
  domain: string;
  language: string;
  /** Yayıncının ülkesi (GDELT `sourcecountry`) — OLAYIN gerçekleştiği ülke DEĞİLDİR. */
  publisherCountry: string;
  seenAt: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOf = (v: unknown): string => (typeof v === "string" ? v : "");

/** GDELT `seendate`: YYYYMMDDTHHMMSSZ → ISO. */
export function parseSeenDate(v: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(v);
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

/** Başlıktan kontrol karakterleri/HTML temizlenir ve kısaltılır (haber metni alınmaz). */
export function cleanTitle(raw: string): string {
  return raw.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Aynı haberin farklı izleme parametreleriyle tekrar kaydedilmemesi için kanonik URL. */
export function canonicalUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|source$)/i.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.toLowerCase();
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

/** GDELT yanıtı: {"articles":[...]}; sonuç yoksa boş nesne dönebilir. Beklenmeyen yapı bad_content'tir. */
export function parseGdeltResponse(json: unknown): { articles: GdeltArticle[]; rejected: number } {
  if (!isObj(json)) throw new ExternalApiError("bad_content", "GDELT yanıtı beklenen yapıda değil.");
  if (json.articles === undefined) return { articles: [], rejected: 0 };
  if (!Array.isArray(json.articles)) throw new ExternalApiError("bad_content", "GDELT 'articles' alanı dizi değil.");
  const out: GdeltArticle[] = [];
  let rejected = 0;
  for (const a of json.articles as unknown[]) {
    if (!isObj(a)) { rejected++; continue; }
    const url = canonicalUrl(strOf(a.url));
    const title = cleanTitle(strOf(a.title));
    const seenAt = parseSeenDate(strOf(a.seendate));
    if (!url || !title || !seenAt) { rejected++; continue; }
    out.push({ url, title, domain: strOf(a.domain).slice(0, 120), language: strOf(a.language).slice(0, 40), publisherCountry: strOf(a.sourcecountry).slice(0, 60), seenAt });
  }
  return { articles: out, rejected };
}

export interface GdeltFetchDeps {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function fetchGdeltCategory(category: NewsCategory, deps: GdeltFetchDeps = {}): Promise<{ articles: GdeltArticle[]; rejected: number }> {
  const json = await fetchJson(buildGdeltUrl(category), { provider: "GDELT", fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs ?? 30_000 });
  return parseGdeltResponse(json);
}

const sha = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 20);
const normTitle = (t: string) => t.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export interface NewsDraftOptions {
  orgSections: string[];
  watchRegions: string[];
  now?: Date;
}

/**
 * Makaleleri dış bağlam gözlemlerine çevirir: kategori (sorgudan), başlık doğrulaması, olay coğrafyası ÇIKARIMI,
 * sektör ilgisi. Güven en fazla 0,5 (otomatik, doğrulanmamış başlık). HTTPS olmayan bağlantılar alınmaz.
 */
export function gdeltDrafts(articles: GdeltArticle[], categoryId: string, options: NewsDraftOptions, seen: Set<string> = new Set()): { drafts: ExternalDraft[]; skippedNonHttps: number; duplicatesInBatch: number } {
  const category = NEWS_CATEGORY_BY_ID.get(categoryId);
  if (!category) return { drafts: [], skippedNonHttps: 0, duplicatesInBatch: 0 };
  const lic = SOURCE_LICENSES.gdelt;
  const source = { provider: lic.provider, category: lic.category, name: lic.name, sourceUri: lic.sourceUri, licenseId: lic.licenseId, licenseUrl: lic.licenseUrl, termsUrl: lic.termsUrl, attributionText: lic.attributionText, accessMode: "api" as const };
  const now = (options.now ?? new Date()).getTime();
  const watch = options.watchRegions.map((r) => r.toLocaleLowerCase("tr-TR"));
  const drafts: ExternalDraft[] = [];
  let skippedNonHttps = 0;
  let duplicatesInBatch = 0;
  for (const a of articles) {
    if (!a.url.startsWith("https://")) { skippedNonHttps++; continue; }
    const urlKey = sha(a.url);
    const titleKey = `${normTitle(a.title)}|${a.domain}`;
    if (seen.has(urlKey) || seen.has(titleKey)) { duplicatesInBatch++; continue; }
    seen.add(urlKey);
    seen.add(titleKey);
    const geo = guessEventGeography(a.title);
    const lower = a.title.toLocaleLowerCase("tr-TR");
    const confirmed = category.keywords.some((k) => lower.includes(k));
    const geoWatch = geo.places.some((p) => watch.some((w) => w && (p.toLocaleLowerCase("tr-TR").includes(w) || w.includes(p.toLocaleLowerCase("tr-TR")))));
    const overlap = sectorOverlap(category.sections, options.orgSections);
    const rec = recencyFactor(Date.parse(a.seenAt), now, 48);
    const relevance = Math.max(0, Math.min(1, category.baseRelevance * overlap * rec * (geoWatch ? 1.25 : 1) * (confirmed ? 1 : 0.7)));
    const geoText = geo.basis === "unknown" ? "Belirsiz (olay coğrafyası kesin değil)" : `${geo.places.join(", ")} (başlıktan çıkarım; doğrulanmadı)`;
    drafts.push({
      source,
      observation: {
        externalId: `gdelt:${urlKey}`,
        topic: `${category.labelTr}: ${a.title}`.slice(0, 160),
        geography: geoText.slice(0, 160),
        summary: `${a.title}${a.domain ? ` — ${a.domain}` : ""}. Kategori: ${category.labelTr}. Otomatik taranmış, doğrulanmamış haber başlığı.`.slice(0, 1000),
        publishedAt: a.seenAt,
        observedAt: a.seenAt,
        validFrom: null,
        validTo: null,
        relevanceScore: relevance,
        confidence: confirmed ? 0.5 : 0.35,
        sourceUri: a.url,
        payload: {
          kind: "news_headline", evidenceLevel: "unverified_headline", categoryId: category.id, categoryLabel: category.labelTr,
          sections: category.sections, headline: a.title, publisherDomain: a.domain, language: a.language,
          publisherCountry: a.publisherCountry, publisherCountryNote: "Yayıncı ülkesidir; olayın gerçekleştiği ülke DEĞİLDİR.",
          eventGeography: geo.places, geographyBasis: geo.basis, categoryConfirmedByTitle: confirmed,
          publishedAtBasis: "gdelt_seendate", scenarioHint: category.scenarioHint,
          articleTextStored: false, matchedWatchRegion: geoWatch,
        },
      },
    });
  }
  return { drafts, skippedNonHttps, duplicatesInBatch };
}
