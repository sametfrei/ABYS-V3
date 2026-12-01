import type { FxBulletin, FxBulletinRate, FxProvider } from "./types";

/**
 * T.C. Merkez Bankası günlük döviz kurları (resmî, anahtarsız):
 *   https://www.tcmb.gov.tr/kurlar/YYYYMM/DDMMYYYY.xml
 * Hafta sonu ve resmî tatilde dosya yoktur (HTTP 404) → "bülten yok".
 * Sunucu adresi sabittir (kullanıcı girdisi URL'e girmez).
 */

const BASE = "https://www.tcmb.gov.tr/kurlar";
const TIMEOUT_MS = 8_000;

export function tcmbUrl(date: string): string {
  const [y, m, d] = date.split("-");
  return `${BASE}/${y}${m}/${d}${m}${y}.xml`;
}

const parseNum = (v: string | undefined): number | null => {
  if (!v) return null;
  const n = Number(v.trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Saf ayrıştırıcı (test edilebilir). Beklenen tarih XML'deki tarihle eşleşmezse hata verir. */
export function parseTcmbXml(xml: string, expectedDate: string, sourceUrl: string): FxBulletin {
  const head = /<Tarih_Date[^>]*\bTarih="(\d{2})\.(\d{2})\.(\d{4})"[^>]*?(?:\bBulten_No="([^"]*)")?[^>]*>/.exec(xml);
  if (!head) throw new Error("TCMB bülteni ayrıştırılamadı: Tarih_Date öğesi yok.");
  const date = `${head[3]}-${head[2]}-${head[1]}`;
  if (date !== expectedDate) throw new Error(`TCMB bülten tarihi beklenenle uyuşmuyor (${date} ≠ ${expectedDate}).`);
  const bulletinNo = head[4] ?? /Bulten_No="([^"]*)"/.exec(xml)?.[1] ?? null;
  const rates: FxBulletinRate[] = [];
  for (const m of xml.matchAll(/<Currency\b[^>]*\bKod="([A-Z]{3})"[^>]*>([\s\S]*?)<\/Currency>/g)) {
    const body = m[2];
    const tag = (name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(body)?.[1];
    const unit = Math.round(parseNum(tag("Unit")) ?? 1);
    const forexBuying = parseNum(tag("ForexBuying"));
    const forexSelling = parseNum(tag("ForexSelling"));
    if (forexBuying === null && forexSelling === null) continue;
    rates.push({ currency: m[1], unit, forexBuying, forexSelling });
  }
  if (rates.length === 0) throw new Error("TCMB bülteni kur içermiyor.");
  return { date, bulletinNo, sourceUrl, rates };
}

export function createTcmbProvider(fetchImpl: typeof fetch = fetch): FxProvider {
  return {
    id: "tcmb",
    quoteCurrency: "TRY",
    rateTypes: ["forex_buying", "forex_selling"],
    async fetchBulletin(date: string): Promise<FxBulletin | null> {
      const url = tcmbUrl(date);
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/xml,text/xml" }, redirect: "error" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`TCMB kur servisi HTTP ${res.status} döndü.`);
      return parseTcmbXml(await res.text(), date, url);
    },
  };
}
