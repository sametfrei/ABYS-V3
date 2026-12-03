import Papa from "papaparse";
import * as XLSX from "xlsx";

export interface ParsedTable {
  headers: string[];
  rows: string[][];
}

/**
 * Ayrıştırma tavanları (güvenlik incelemesi M2): küçük bir dosya, şişirilmiş
 * `<dimension ref>` veya çok sayıda boş hücre ile devasa dizilere açılmasın.
 * Tavanı aşan dosyalar kırpılır; çağıran taraf kendi satır sınırını ayrıca uygular.
 */
export const PARSE_MAX_ROWS = 50_000;
export const PARSE_MAX_COLS = 200;

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function isCsvLike(mime: string, fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (
    mime === "text/csv" ||
    mime === "text/tab-separated-values" ||
    mime === "application/csv" ||
    mime === "text/plain"
  ) {
    return true;
  }
  return lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt");
}

function isExcelLike(mime: string, fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (
    mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mime === "application/vnd.ms-excel"
  ) {
    return true;
  }
  return lower.endsWith(".xlsx") || lower.endsWith(".xls");
}

function parseCsv(buf: Buffer): ParsedTable {
  const text = stripBom(buf.toString("utf-8"));
  if (!text.trim()) return { headers: [], rows: [] };

  const result = Papa.parse<string[]>(text, {
    skipEmptyLines: true,
    preview: PARSE_MAX_ROWS + 1,
    delimitersToGuess: [",", ";", "\t", "|"],
  });
  const data = result.data;
  if (data.length === 0) return { headers: [], rows: [] };

  const [headerRow, ...rest] = data;
  return {
    headers: headerRow.map((h) => (h ?? "").trim()),
    rows: rest.map((row) => row.slice(0, PARSE_MAX_COLS).map((cell) => cell ?? "")),
  };
}

/** Sayfanın bildirdiği aralığı satır/sütun tavanına kırpar (yerinde). */
export function clampSheetRange(sheet: XLSX.WorkSheet): void {
  const ref = sheet["!ref"];
  if (!ref) return;
  const range = XLSX.utils.decode_range(ref);
  range.e.r = Math.min(range.e.r, range.s.r + PARSE_MAX_ROWS);
  range.e.c = Math.min(range.e.c, range.s.c + PARSE_MAX_COLS - 1);
  sheet["!ref"] = XLSX.utils.encode_range(range);
}

function parseExcel(buf: Buffer): ParsedTable {
  // Yalnızca ilk sayfa ve tavan kadar satır okunur.
  const workbook = XLSX.read(buf, { type: "buffer", sheets: 0, sheetRows: PARSE_MAX_ROWS + 1, dense: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return { headers: [], rows: [] };

  const sheet = workbook.Sheets[firstSheetName];
  // Bildirilen boyut (!ref) güvenilmez: defval ile boş hücreler dizilere açılır.
  // Aralık satır/sütun tavanına kırpılır.
  if (sheet) clampSheetRange(sheet);
  const data = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
  }) as unknown as string[][];
  if (data.length === 0) return { headers: [], rows: [] };

  const [headerRow, ...rest] = data;
  return {
    headers: headerRow.map((h) => String(h ?? "").trim()),
    rows: rest.map((row) => row.map((cell) => String(cell ?? ""))),
  };
}

/**
 * CSV/TSV/XLSX/XLS içeriğinden başlık + satır dizisi çıkarır. Boş dosya ve
 * yalnızca başlık satırı olan dosya için çökmeden boş rows döner.
 */
export function parseTable(buf: Buffer, mime: string, fileName: string): ParsedTable {
  const normalizedMime = (mime || "").toLowerCase();

  if (isExcelLike(normalizedMime, fileName)) {
    return parseExcel(buf);
  }
  if (isCsvLike(normalizedMime, fileName)) {
    return parseCsv(buf);
  }
  throw new Error(`Desteklenmeyen dosya türü: ${mime || fileName}`);
}
