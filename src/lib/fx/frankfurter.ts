import type { FxBulletin, FxBulletinRate, FxProvider, FxProviderDetail } from "./types";

/**
 * Frankfurter v2 — karma (blended) orta referans kurlar (anahtarsız, SLA yok):
 *   https://api.frankfurter.dev/v2/rates?date=YYYY-MM-DD&base=EUR&expand=providers
 *
 * ÖNEMLİ — bu bir *orta referans kurdur* (birden çok kaynağın harmanı): TCMB alış/satış kuru, ECB'nin resmî
 * euro referans kuru ya da bankanın/piyasanın canlı işlem kuru DEĞİLDİR; alış/satış (bid/ask) içermez ve banka
 * icra kuru olarak sunulmaz. Kur türü "reference" olarak saklanır. Yanıttaki kurlar "1 EUR = r yabancı para"
 * biçimindedir; burada `quoteCurrency` (EUR) cinsinden birim başına değere (1/r) çevrilir. Sağlayıcı katkıları
 * (key, tarih, kur, excluded) para birimi başına denetim izi için korunur. Sunucu adresi sabittir.
 */

const BASE = "https://api.frankfurter.dev/v2/rates";
const CURRENCIES_URL = "https://api.frankfurter.dev/v2/currencies?scope=all";
const TIMEOUT_MS = 10_000;

/** `quotes` = izinli (katalogdan süzülmüş) ISO para birimi kodları; sıralı olarak sorguya eklenir. */
export function frankfurterUrl(date: string, quotes: Iterable<string>): string {
  const q = new URLSearchParams({ date, base: "EUR", expand: "providers", quotes: [...quotes].sort().join(",") });
  return `${BASE}?${q.toString()}`;
}

/**
 * /v2/currencies kataloğundan yalnız type=currency, ISO alfa (3 harf) ve ISO sayısal (3 rakam) kodlu kayıtları alır;
 * kripto, maden ve muhasebe birimleri (iso_numeric boş) ABYS kur dönüşümüne girmez. EUR (978) zorunludur.
 */
export function parseFrankfurterCurrencies(body: unknown): Set<string> {
  if (!Array.isArray(body)) throw new Error("Frankfurter para birimi kataloğu ayrıştırılamadı: dizi bekleniyordu.");
  const allowed = new Set<string>();
  let eurOk = false;
  for (const row of body) {
    if (!isObj(row)) throw new Error("Frankfurter para birimi kataloğu ayrıştırılamadı: satır nesne değil.");
    if (typeof row.iso_code !== "string" || typeof row.type !== "string") throw new Error("Frankfurter para birimi kataloğu ayrıştırılamadı: iso_code/type eksik.");
    if (row.type !== "currency" || !/^[A-Z]{3}$/.test(row.iso_code)) continue;
    if (typeof row.iso_numeric !== "string" || !/^\d{3}$/.test(row.iso_numeric)) continue;
    allowed.add(row.iso_code);
    if (row.iso_code === "EUR" && row.iso_numeric === "978") eurOk = true;
  }
  if (!eurOk) throw new Error("Frankfurter para birimi kataloğunda EUR (978) bulunamadı.");
  return allowed;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isPositive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseDetails(v: unknown, currency: string): FxProviderDetail[] | undefined {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v)) throw new Error(`Frankfurter ${currency} sağlayıcı katkıları dizi değil.`);
  return v.map((p) => {
    if (!isObj(p) || typeof p.key !== "string" || p.key.trim() === "") throw new Error(`Frankfurter ${currency} sağlayıcı anahtarı geçersiz.`);
    if (typeof p.date !== "string" || !ISO_DATE.test(p.date)) throw new Error(`Frankfurter ${currency} sağlayıcı tarihi geçersiz.`);
    if (!isPositive(p.rate)) throw new Error(`Frankfurter ${currency} sağlayıcı kuru geçersiz.`);
    if (p.excluded !== undefined && typeof p.excluded !== "boolean") throw new Error(`Frankfurter ${currency} excluded alanı geçersiz.`);
    return { key: p.key, date: p.date, rate: p.rate, excluded: p.excluded === true };
  });
}

/** Saf, katı ayrıştırıcı. Boş dizi → null (bülten yok). Biçim/tarih/baz/değer hatası fırlatır; kur uydurulmaz. */
export function parseFrankfurterRates(body: unknown, expectedDate: string, sourceUrl: string, allowed: ReadonlySet<string>): FxBulletin | null {
  if (!Array.isArray(body)) throw new Error("Frankfurter yanıtı ayrıştırılamadı: dizi bekleniyordu.");
  if (body.length === 0) return null;
  const rates: FxBulletinRate[] = [];
  const seen = new Set<string>();
  for (const row of body) {
    if (!isObj(row)) throw new Error("Frankfurter yanıtı ayrıştırılamadı: satır nesne değil.");
    if (row.date !== expectedDate) throw new Error(`Frankfurter kur tarihi beklenenle uyuşmuyor (${String(row.date)} ≠ ${expectedDate}).`);
    if (row.base !== "EUR") throw new Error("Frankfurter yanıtının baz para birimi EUR değil.");
    if (typeof row.quote !== "string" || !/^[A-Z]{3}$/.test(row.quote)) throw new Error("Frankfurter para birimi kodu geçersiz.");
    if (!allowed.has(row.quote)) throw new Error(`Frankfurter beklenmeyen para birimi satırı: ${row.quote}.`);
    if (!isPositive(row.rate)) throw new Error(`Frankfurter ${row.quote} kuru geçersiz.`);
    if (seen.has(row.quote)) throw new Error(`Frankfurter ${row.quote} birden çok kez yayımlanmış.`);
    seen.add(row.quote);
    const providerDetails = parseDetails(row.providers, row.quote);
    if (row.quote === "EUR") {
      if (row.rate !== 1) throw new Error("Frankfurter EUR özdeşlik kuru 1 değil.");
      continue; // EUR/EUR sağlayıcı baz birimidir; saklanmaz (kimlik = 1)
    }
    const rate: FxBulletinRate = { currency: row.quote, unit: 1, forexBuying: null, forexSelling: null, reference: Number((1 / row.rate).toFixed(10)) };
    if (providerDetails && providerDetails.length > 0) rate.providerDetails = providerDetails;
    rates.push(rate);
  }
  if (rates.length === 0) return null;
  return { date: expectedDate, bulletinNo: null, sourceUrl, rates };
}

async function getJson(fetchImpl: typeof fetch, url: string, what: string): Promise<{ status: number; body?: unknown }> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" }, redirect: "error" });
  if (res.status === 404 || res.status === 204) return { status: res.status };
  if (!res.ok) throw new Error(`Frankfurter ${what} servisi HTTP ${res.status} döndü.`);
  try {
    return { status: res.status, body: await res.json() };
  } catch {
    throw new Error(`Frankfurter ${what} yanıtı ayrıştırılamadı: geçersiz JSON.`);
  }
}

export function createFrankfurterProvider(fetchImpl: typeof fetch = fetch): FxProvider {
  let catalog: Promise<Set<string>> | null = null;
  const loadCatalog = (): Promise<Set<string>> => {
    if (!catalog) {
      const p = getJson(fetchImpl, CURRENCIES_URL, "para birimi kataloğu").then((r) => {
        if (r.body === undefined) throw new Error(`Frankfurter para birimi kataloğu HTTP ${r.status} ile boş döndü.`);
        return parseFrankfurterCurrencies(r.body);
      });
      catalog = p;
      p.catch(() => {
        if (catalog === p) catalog = null; // başarısız yükleme önbelleğe alınmaz; sonraki çağrı yeniden dener
      });
    }
    return catalog;
  };
  return {
    id: "frankfurter",
    quoteCurrency: "EUR",
    rateTypes: ["reference"],
    async fetchBulletin(date: string): Promise<FxBulletin | null> {
      const allowed = await loadCatalog();
      const url = frankfurterUrl(date, allowed);
      const r = await getJson(fetchImpl, url, "kur");
      if (r.body === undefined) return null;
      return parseFrankfurterRates(r.body, date, url, allowed);
    },
  };
}
