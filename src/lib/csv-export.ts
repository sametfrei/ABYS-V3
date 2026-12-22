/**
 * Excel'de doğru açılan CSV. Türkçe Excel ayırıcı olarak `;`, ondalık olarak `,`
 * bekler; İngilizce Excel `,` ve `.` bekler. Kaynaktan sayı olarak gelen değerler
 * sayı kalır (eksi değerlere tırnak eklenmez); metinler olduğu gibi yazılır.
 */
export type CsvLocale = "tr" | "en";

const ISO_DATE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const PLAIN_NUMBER = /^[+-]?\d+([.,]\d+)?$/;

function numberText(value: number, locale: CsvLocale): string {
  // Kayan nokta artığı (758.1750000000001) dosyaya taşınmaz.
  const text = String(Number(value.toPrecision(15)));
  return locale === "tr" ? text.replace(".", ",") : text;
}

function dateText(value: string): string | null {
  const m = ISO_DATE.exec(value);
  if (!m) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  // Gün bazlı ERP tarihleri UTC gece yarısı gelir; saat dilimi günü kaydırmasın.
  if (d.getTime() % 86_400_000 === 0) return d.toISOString().slice(0, 10);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function csvCell(value: unknown, locale: CsvLocale): string {
  let text: string;
  if (value === null || value === undefined) return "";
  if (typeof value === "number") text = Number.isFinite(value) ? numberText(value, locale) : "";
  else if (typeof value === "object") text = JSON.stringify(value);
  else {
    text = String(value);
    const date = dateText(text);
    if (date) text = date;
    // Formül olarak çalışabilecek metnin başına tırnak eklenir; düz sayı metni zararsızdır.
    else if (/^[=+\-@\t\r]/.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  }
  return /[",;\r\n]/.test(text) && !(locale === "tr" && typeof value === "number") ? `"${text.replace(/"/g, '""')}"` : text;
}

/** BOM'lu, CRLF satırlı CSV metni. */
export function toCsv(rows: unknown[][], locale: CsvLocale): string {
  return `\uFEFF${csvRows(rows, locale)}`;
}

/** Başlıksız satır parçası: büyük dosyalar parça parça yazılır. */
export function csvRows(rows: unknown[][], locale: CsvLocale): string {
  const separator = locale === "tr" ? ";" : ",";
  return rows.map((row) => row.map((c) => csvCell(c, locale)).join(separator)).join("\r\n");
}
