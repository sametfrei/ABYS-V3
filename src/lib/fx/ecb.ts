import type { FxBulletin, FxBulletinRate, FxProvider } from "./types";

/**
 * Avrupa Merkez Bankası (ECB) euro referans kurları — ECB Data Portal SDMX REST API (resmî, anahtarsız):
 *   https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A?startPeriod=YYYY-MM-DD&endPeriod=YYYY-MM-DD&format=csvdata
 *
 * ÖNEMLİ — bu bir *referans kurdur*: ECB'nin yayımladığı tek, gösterge niteliğinde günlük kurdur
 * (≈14:15 CET uzlaşı). TCMB döviz alış/satış kuru ya da bankanın gerçek işlem kuru DEĞİLDİR; kur türü
 * "reference" olarak saklanır ve gösterilir. Kurlar "1 EUR = x yabancı para" biçiminde yayımlanır; burada
 * `quoteCurrency` (EUR) cinsinden birim başına değere (1/x) çevrilir. Hafta sonu / TARGET tatilinde veri
 * yoktur (HTTP 404 veya boş yanıt → "bülten yok"). Sunucu adresi sabittir.
 */

const BASE = "https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A";
const TIMEOUT_MS = 10_000;

export function ecbUrl(date: string): string {
  return `${BASE}?startPeriod=${date}&endPeriod=${date}&format=csvdata`;
}

/** Tırnaklı alanları destekleyen minimal CSV satır ayrıştırıcısı. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

/** Saf ayrıştırıcı. Boş veri → null (bülten yok). Tarih/payda uyuşmazlığı ve bozuk başlık hata verir. */
export function parseEcbCsv(csv: string, expectedDate: string, sourceUrl: string): FxBulletin | null {
  const rows = parseCsv(csv.replace(/^﻿/, ""));
  if (rows.length === 0) return null;
  const header = rows[0];
  const col = (n: string) => header.indexOf(n);
  const [iCur, iDen, iTime, iVal] = [col("CURRENCY"), col("CURRENCY_DENOM"), col("TIME_PERIOD"), col("OBS_VALUE")];
  if ([iCur, iDen, iTime, iVal].some((i) => i < 0)) throw new Error("ECB yanıtı ayrıştırılamadı: beklenen sütunlar yok.");
  const rates: FxBulletinRate[] = [];
  for (const r of rows.slice(1)) {
    if (r[iTime] !== expectedDate) throw new Error(`ECB gözlem tarihi beklenenle uyuşmuyor (${r[iTime]} ≠ ${expectedDate}).`);
    if (r[iDen] !== "EUR") throw new Error("ECB yanıtının payda para birimi EUR değil.");
    if (!/^[A-Z]{3}$/.test(r[iCur] ?? "")) continue;
    const perEur = Number(r[iVal]);
    if (!Number.isFinite(perEur) || perEur <= 0) continue; // boş/NaN gözlem: kur uydurulmaz
    rates.push({ currency: r[iCur], unit: 1, forexBuying: null, forexSelling: null, reference: Number((1 / perEur).toFixed(10)) });
  }
  if (rates.length === 0) return null;
  return { date: expectedDate, bulletinNo: null, sourceUrl, rates };
}

export function createEcbProvider(fetchImpl: typeof fetch = fetch): FxProvider {
  return {
    id: "ecb",
    quoteCurrency: "EUR",
    rateTypes: ["reference"],
    async fetchBulletin(date: string): Promise<FxBulletin | null> {
      const url = ecbUrl(date);
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "text/csv" }, redirect: "error" });
      if (res.status === 404 || res.status === 204) return null;
      if (!res.ok) throw new Error(`ECB kur servisi HTTP ${res.status} döndü.`);
      return parseEcbCsv(await res.text(), date, url);
    },
  };
}
