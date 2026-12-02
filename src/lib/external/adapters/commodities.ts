import * as XLSX from "xlsx";
import { ExternalApiError, type ExternalDraft } from "../types";
import { noteError } from "./context";
import { makeDraft } from "./draft";
import { isObj, numOf, strOf, type ProviderAdapter } from "./types";

export const PINK_SHEET_URL =
  "https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx";
export const PINK_SHEET_LANDING = "https://www.worldbank.org/en/research/commodity-markets";

interface PinkSheetSeries {
  id: string;
  header: string;
  label: string;
  commodity: string;
  sectors: string[];
  sourceDescription: string;
  requiresSeriesPermission: boolean;
}

export const PINK_SHEET_SERIES: PinkSheetSeries[] = [
  {
    id: "crude_oil_average",
    header: "Crude oil, average",
    label: "Ham petrol, ortalama gösterge (Brent/Dubai/WTI)",
    commodity: "crude_oil",
    sectors: ["oil_gas", "aviation", "logistics", "chemicals"],
    sourceDescription: "World Bank (Pink Sheet Description sheet: World Bank only)",
    requiresSeriesPermission: false,
  },
  {
    id: "natural_gas_index",
    header: "Natural gas index",
    label: "Doğal gaz fiyat endeksi",
    commodity: "natural_gas",
    sectors: ["energy", "chemicals", "food_beverage"],
    sourceDescription: "World Bank (Pink Sheet Description sheet: World Bank only)",
    requiresSeriesPermission: false,
  },
  {
    id: "tea_average",
    header: "Tea, avg 3 auctions",
    label: "Çay, üç açık artırmanın ortalaması",
    commodity: "tea",
    sectors: ["agriculture", "food_beverage", "retail_consumer"],
    sourceDescription: "World Bank (Pink Sheet Description sheet: World Bank only)",
    requiresSeriesPermission: false,
  },
  {
    id: "aluminum",
    header: "Aluminum",
    label: "Alüminyum",
    commodity: "aluminium",
    sectors: ["automotive", "construction_realestate", "machinery", "mining_metals"],
    sourceDescription: "Bloomberg Finance L.P.; Engineering and Mining Journal; Platts Metals Week; Thomson Reuters Datastream; World Bank",
    requiresSeriesPermission: true,
  },
  {
    id: "copper",
    header: "Copper",
    label: "Bakır",
    commodity: "copper",
    sectors: ["automotive", "construction_realestate", "machinery", "mining_metals"],
    sourceDescription: "Bloomberg Finance L.P.; Engineering and Mining Journal; Platts Metals Week; Thomson Reuters Datastream; World Bank",
    requiresSeriesPermission: true,
  },
  {
    id: "iron_ore",
    header: "Iron ore, cfr spot",
    label: "Demir cevheri, CFR spot",
    commodity: "iron_ore",
    sectors: ["automotive", "construction_realestate", "machinery", "mining_metals"],
    sourceDescription: "VALE; CVRD; UNCTAD; Bloomberg Finance L.P.; Thomson Reuters Datastream; World Bank",
    requiresSeriesPermission: true,
  },
  {
    id: "urea",
    header: "Urea ",
    label: "Üre gübresi",
    commodity: "fertiliser",
    sectors: ["agriculture", "chemicals", "food_beverage"],
    sourceDescription: "Bloomberg Finance L.P.; Bloomberg Green Markets; World Bank",
    requiresSeriesPermission: true,
  },
  {
    id: "maize",
    header: "Maize",
    label: "Mısır",
    commodity: "maize",
    sectors: ["agriculture", "food_beverage", "retail_consumer"],
    sourceDescription: "Bloomberg Finance L.P.; U.S. Department of Agriculture; World Bank",
    requiresSeriesPermission: true,
  },
  {
    id: "wheat_us_hrw",
    header: "Wheat, US HRW",
    label: "ABD sert kırmızı kışlık buğday",
    commodity: "wheat",
    sectors: ["agriculture", "food_beverage", "retail_consumer"],
    sourceDescription: "Bloomberg Finance L.P.; U.S. Department of Agriculture; World Bank",
    requiresSeriesPermission: true,
  },
];

export interface PinkSheetPoint {
  period: string;
  periodEnd: string;
  value: number;
  unit: string;
}

export interface PinkSheetParsedSeries {
  id: string;
  label: string;
  commodity: string;
  sectors: string[];
  sourceDescription: string;
  points: PinkSheetPoint[];
}

export interface PinkSheetParsed {
  updatedAt: string;
  series: PinkSheetParsedSeries[];
}

/** Resmî aylık XLSX: sabit satır konumları başlık ve birim satırlarından okunur; kolonlar adına göre çözülür. */
export function parsePinkSheetWorkbook(bytes: Uint8Array, selectedSeries: string[] = PINK_SHEET_SERIES.map((s) => s.id)): PinkSheetParsed {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: "array", cellDates: false });
  } catch {
    throw new ExternalApiError("bad_content", "World Bank Pink Sheet dosyası XLSX olarak açılamadı.");
  }
  const sheet = workbook.Sheets["Monthly Prices"];
  if (!sheet) throw new ExternalApiError("bad_content", "World Bank Pink Sheet içinde Monthly Prices sayfası bulunamadı.");
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null, blankrows: false }) as unknown[][];
  if (rows.length < 7 || !Array.isArray(rows[4]) || !Array.isArray(rows[5])) {
    throw new ExternalApiError("bad_content", "World Bank Pink Sheet başlık/birim satırları eksik.");
  }
  const headerRow = rows[4];
  const unitsRow = rows[5];
  const updateText = strOf((rows[3] ?? [])[0]);
  const updateMatch = /Updated on\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/i.exec(updateText);
  const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const month = updateMatch ? monthNames.indexOf(updateMatch[1].toLowerCase()) : -1;
  const updatedDay = updateMatch ? Number(updateMatch[2]) : 0;
  const updatedYear = updateMatch ? Number(updateMatch[3]) : 0;
  if (month < 0 || updatedDay < 1 || updatedDay > 31 || updatedYear < 2000) throw new ExternalApiError("bad_content", "World Bank Pink Sheet güncelleme tarihi okunamadı.");
  const updatedAt = new Date(Date.UTC(updatedYear, month, updatedDay, 12)).toISOString();
  const monthRows = rows.slice(6).filter((r) => Array.isArray(r) && typeof r[0] === "string" && /^\d{4}M(0[1-9]|1[0-2])$/.test(r[0] as string));
  if (monthRows.length < 2) throw new ExternalApiError("bad_content", "World Bank Pink Sheet aylık dönem satırları eksik.");

  const selected = PINK_SHEET_SERIES.filter((s) => selectedSeries.includes(s.id));
  if (!selected.length || selected.length !== new Set(selectedSeries).size) {
    throw new ExternalApiError("bad_content", "World Bank Pink Sheet bilinmeyen veya boş seri seçimi.");
  }

  const out: PinkSheetParsedSeries[] = [];
  for (const s of selected) {
    const col = headerRow.findIndex((v) => typeof v === "string" && v.trim() === s.header.trim());
    if (col <= 0) throw new ExternalApiError("bad_content", `World Bank Pink Sheet serisi bulunamadı: ${s.header.trim()}.`);
    const unit = strOf(unitsRow[col]).trim();
    if (!unit) throw new ExternalApiError("bad_content", `World Bank Pink Sheet birimi eksik: ${s.header.trim()}.`);
    const points: PinkSheetPoint[] = [];
    for (const row of monthRows) {
      const period = row[0] as string;
      const raw = row[col];
      const value = numOf(raw);
      if (value === null || value < 0) continue; // boş hücreler ve "…" veri değildir
      const m = /^(\d{4})M(\d{2})$/.exec(period)!;
      const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0, 23, 59, 59));
      points.push({ period: `${m[1]}-${m[2]}`, periodEnd: end.toISOString(), value, unit });
    }
    if (points.length < 2) throw new ExternalApiError("bad_content", `World Bank Pink Sheet serisi için yeterli aylık veri yok: ${s.header.trim()}.`);
    points.sort((a, b) => a.period.localeCompare(b.period));
    out.push({ id: s.id, label: s.label, commodity: s.commodity, sectors: s.sectors, sourceDescription: s.sourceDescription, points });
  }
  return { updatedAt, series: out };
}

const pct = (a: number, b: number) => (b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null);
const fmt = (n: number, d = 1) => n.toLocaleString("tr-TR", { maximumFractionDigits: d });

export interface PinkSheetConfig { series: string[] }

export const pinkSheetAdapter: ProviderAdapter<PinkSheetConfig> = {
  id: "pink_sheet",
  pacing: { minIntervalMs: 1000, cacheTtlMs: 24 * 60 * 60_000 },
  configFields: [{
    key: "series",
    label: "Aylık emtia fiyat serileri",
    kind: "checklist",
    options: PINK_SHEET_SERIES.map((s) => ({ value: s.id, label: s.label })),
  }],
  normalizeConfig(raw) {
    const r = isObj(raw) ? raw : {};
    const all = PINK_SHEET_SERIES.map((s) => s.id);
    const series = Array.isArray(r.series) ? [...new Set(r.series.filter((x): x is string => typeof x === "string"))] : ["crude_oil_average", "natural_gas_index", "tea_average"];
    const invalid = series.filter((s) => !all.includes(s));
    if (!series.length || invalid.length) return { ok: false, errors: ["En az bir geçerli Pink Sheet serisi seçin."] };
    return { ok: true, config: { series } };
  },
  configStatus(config, env) {
    const byId = new Map(PINK_SHEET_SERIES.map((s) => [s.id, s]));
    const selected = config.series.map((id) => byId.get(id)).filter((s): s is PinkSheetSeries => Boolean(s));
    const permissioned = new Set((env.ABYS_EXTERNAL_PINK_SHEET_SERIES_APPROVED ?? "").split(",").map((x) => x.trim()).filter(Boolean));
    const blocked = selected.filter((s) => s.requiresSeriesPermission && !permissioned.has(s.id)).map((s) => s.id);
    return {
      configured: config.series.length > 0 && blocked.length === 0,
      missing: config.series.length === 0 ? ["En az bir emtia serisi seçin"] : blocked.length ? [`Üçüncü taraf kaynaklı seriler için yazılı izin/operatör listesi: ABYS_EXTERNAL_PINK_SHEET_SERIES_APPROVED=${blocked.join(",")}`] : [],
    };
  },
  async collect(ctx) {
    const drafts: ExternalDraft[] = [];
    try {
      const bytes = await ctx.fetchBinary({
        cacheKey: "monthly-2026-11",
        url: PINK_SHEET_URL,
        ttlMs: pinkSheetAdapter.pacing.cacheTtlMs,
        cache: false, // Full workbook contains third-party rows; never persist the raw mixed-rights XLSX cache.
        accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        maxBytes: 5_000_000,
        timeoutMs: 45_000,
      });
      const parsed = parsePinkSheetWorkbook(bytes, ctx.config.series);
      for (const s of parsed.series) {
        const last = s.points[s.points.length - 1];
        const prev = s.points[s.points.length - 2];
        const change = pct(last.value, prev.value);
        const seriesMeta = PINK_SHEET_SERIES.find((x) => x.id === s.id)!;
        const sourceUrl = PINK_SHEET_URL;
        const valueBasis = s.id === "natural_gas_index"
          ? "2010=100 bazlı fiyat endeksidir; USD birim fiyatı değildir."
          : "Aylık nominal USD referans fiyatıdır; yerel işlem fiyatı değildir.";
        drafts.push(makeDraft("pink_sheet", {
          externalId: `pink_sheet:${s.id}:${last.period}:${last.value}`,
          topic: `World Bank Pink Sheet: ${s.label} (${last.period})`,
          geography: "Küresel gösterge fiyatı",
          summary: `${s.label}: ${fmt(last.value)} ${last.unit} (${last.period}). Önceki aya göre ABYS hesabı: ${change === null ? "hesaplanamadı" : `%${fmt(change)}`}. ${valueBasis} Kaynak açıklaması: ${s.sourceDescription}.`,
          publishedAt: parsed.updatedAt,
          observedAt: ctx.now().toISOString(),
          validFrom: last.periodEnd,
          validTo: null,
          relevance: 0.58,
          confidence: 0.9,
          sourceUri: sourceUrl,
          core: {
            category: "commodity_price",
            sectors: s.sectors,
            countries: [],
            geography: "Küresel gösterge fiyatı",
            geographyBasis: "provider_field",
            commodities: [s.commodity],
            eventAt: last.periodEnd,
            eventTimeKnown: true,
            frequency: "monthly",
            evidenceLevel: "official_statistic",
            impactDirection: "mixed",
            impactChannels: ["cost", "supply"],
            impactNote: `${s.label}: ${valueBasis}`,
            originalRef: { id: `${s.id}/${last.period}`, url: sourceUrl },
            metric: { value: last.value, unit: last.unit, period: last.period, changePct: change, baseline: prev.period },
          },
          extra: {
            derivedChange: true,
            seriesId: seriesMeta.id,
            sourceDescription: s.sourceDescription,
            workbookUpdatedAt: parsed.updatedAt,
            attribution: "The World Bank: Commodity Price Data (The Pink Sheet).",
          },
        }));
      }
    } catch (err) {
      noteError(ctx.counters, err, "World Bank Pink Sheet");
    }
    return { drafts };
  },
};
