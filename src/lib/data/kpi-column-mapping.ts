/**
 * Dosyadan KPI değeri içe aktarma — deterministik sütun eşleme ve satır
 * doğrulaması (AI yok). Saf fonksiyonlar: DB/ağ erişimi yoktur.
 *
 * Desteklenen şekiller:
 *  - "long": tarih + KPI etiketi + değer sütunları
 *  - "wide": tarih sütunu + her KPI için bir sütun (başlık = KPI etiketi)
 */

export const KPI_UPLOAD_MAX_ROWS = 5_000;
export const KPI_UPLOAD_MAX_ENTRIES = 20_000;
export const KPI_LABEL_MAX = 120;

export type NumberFormat = "auto" | "tr" | "en";

export interface KpiColumnMapping {
  format: "long" | "wide";
  dateColumn: string;
  /** long: etiket sütunu */
  labelColumn?: string;
  /** long: değer sütunu */
  valueColumn?: string;
  /** wide: KPI sütunları (başlık etiket olur) */
  valueColumns?: string[];
  /** Tüm satırlar tek KPI ise etiket (long'da labelColumn yokken) */
  fixedLabel?: string;
  numberFormat?: NumberFormat;
}

export interface KpiRowError {
  /** Dosyadaki satır numarası (başlık = 1). */
  row: number;
  column: string;
  message: string;
}

export interface KpiEntry {
  label: string;
  value: number;
  observedAt: string;
  row: number;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** CSV/Excel formül enjeksiyonu: etiket formül karakteriyle başlayamaz. */
export function isFormulaLike(text: string): boolean {
  return FORMULA_PREFIX.test(text) || /^\s*[=@]/.test(text);
}

/**
 * Sayı ayrıştırır: "1.234,56", "1,234.56", "1234,5", "%12,5", "₺1.200", "(500)".
 * "auto": iki ayraç varsa sonuncusu ondalık; tek virgül ondalık (TR); tek nokta
 * ondalık; birden çok aynı ayraç binliktir. "1.234" otomatik modda 1,234 okunur
 * (belirsiz) — Türkçe binlik için numberFormat="tr" seçilmelidir.
 */
export function parseLocaleNumber(raw: unknown, format: NumberFormat = "auto"): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/[\s '’]/g, "").replace(/^(₺|TL|TRY|\$|€|£|USD|EUR|%)/i, "").replace(/(₺|TL|TRY|\$|€|£|USD|EUR|%)$/i, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return null;

  const dots = (s.match(/\./g) ?? []).length;
  const commas = (s.match(/,/g) ?? []).length;
  let decimalSep: "." | "," | null = null;
  if (format === "tr") decimalSep = commas > 0 ? "," : null;
  else if (format === "en") decimalSep = dots > 0 ? "." : null;
  else if (dots > 0 && commas > 0) decimalSep = s.lastIndexOf(".") > s.lastIndexOf(",") ? "." : ",";
  else if (commas === 1) decimalSep = ",";
  else if (dots === 1) decimalSep = ".";
  else decimalSep = null;

  let normalized: string;
  if (decimalSep) {
    const thousands = decimalSep === "." ? "," : ".";
    const idx = s.lastIndexOf(decimalSep);
    const intPart = s.slice(0, idx);
    const fracPart = s.slice(idx + 1);
    if (intPart.includes(decimalSep) || fracPart.includes(thousands)) return null;
    if (!isValidGrouping(intPart, thousands)) return null;
    normalized = `${intPart.split(thousands).join("")}.${fracPart}`;
  } else {
    const sep = dots > 0 ? "." : commas > 0 ? "," : null;
    if (sep && !isValidGrouping(s, sep)) return null;
    normalized = sep ? s.split(sep).join("") : s;
  }
  if (!/^[0-9]*\.?[0-9]*$/.test(normalized) || normalized === ".") return null;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/** Binlik ayraçlı kısım: ilk grup 1-3 hane, sonrakiler tam 3 hane. */
function isValidGrouping(part: string, sep: string): boolean {
  if (!part.includes(sep)) return true;
  const groups = part.split(sep);
  if (groups[0].length < 1 || groups[0].length > 3) return false;
  return groups.slice(1).every((g) => g.length === 3);
}

function validCalendar(y: number, m: number, d: number): boolean {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Tarih ayrıştırır → ISO (UTC). Kabul: YYYY-MM-DD[ T]HH:mm[:ss], YYYY/MM/DD,
 * DD.MM.YYYY, DD/MM/YYYY (gün önce), YYYY-MM (ayın ilk günü). Gerçek takvim
 * doğrulaması yapılır; 2 haneli yıl ve belirsiz biçimler reddedilir.
 */
export function parseFlexibleDate(raw: unknown): string | null {
  if (raw instanceof Date) return Number.isFinite(raw.getTime()) ? raw.toISOString() : null;
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  const time = String.raw`(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?(?:Z)?)?`;
  let m = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${time}$`).exec(s);
  let y: number, mo: number, d: number, hh: string | undefined, mi: string | undefined, ss: string | undefined;
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    [hh, mi, ss] = [m[4], m[5], m[6]];
  } else {
    m = new RegExp(String.raw`^(\d{1,2})[./](\d{1,2})[./](\d{4})${time}$`).exec(s);
    if (m) {
      [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
      [hh, mi, ss] = [m[4], m[5], m[6]];
    } else {
      const ym = /^(\d{4})-(\d{2})$/.exec(s);
      if (!ym) return null;
      [y, mo, d] = [Number(ym[1]), Number(ym[2]), 1];
    }
  }
  if (!validCalendar(y, mo, d)) return null;
  const h = hh === undefined ? 0 : Number(hh);
  const mn = mi === undefined ? 0 : Number(mi);
  const sc = ss === undefined ? 0 : Number(ss);
  if (h > 23 || mn > 59 || sc > 59) return null;
  return new Date(Date.UTC(y, mo - 1, d, h, mn, sc)).toISOString();
}

function norm(h: string): string {
  return h.toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/[^a-z0-9ğüşöç]/g, "");
}

const DATE_HINTS = ["tarih", "date", "dönem", "donem", "period", "zaman", "time", "gün", "gun", "ay", "month"];
const LABEL_HINTS = ["kpi", "metrik", "metric", "gösterge", "gosterge", "etiket", "label", "ad", "name", "kpiadı", "kpiadi"];
const VALUE_HINTS = ["değer", "deger", "value", "tutar", "miktar", "amount", "sonuç", "sonuc"];

function pick(headers: string[], hints: string[], exclude: string[] = []): string | undefined {
  const normed = headers.map((h) => ({ h, n: norm(h) }));
  for (const hint of hints) {
    const found = normed.find((c) => !exclude.includes(c.h) && c.n === norm(hint));
    if (found) return found.h;
  }
  for (const hint of hints) {
    const found = normed.find((c) => !exclude.includes(c.h) && c.n.includes(norm(hint)));
    if (found) return found.h;
  }
  return undefined;
}

/** Başlıklardan önerilen eşleme (kullanıcı önizlemede değiştirebilir). */
export function suggestKpiMapping(headers: string[], sampleRows: Record<string, unknown>[] = []): KpiColumnMapping | null {
  const clean = headers.filter((h) => h.trim());
  if (clean.length < 2) return null;
  const dateColumn = pick(clean, DATE_HINTS) ?? clean[0];
  const labelColumn = pick(clean, LABEL_HINTS, [dateColumn]);
  const valueColumn = pick(clean, VALUE_HINTS, [dateColumn, ...(labelColumn ? [labelColumn] : [])]);
  if (labelColumn && valueColumn) {
    return { format: "long", dateColumn, labelColumn, valueColumn, numberFormat: "auto" };
  }
  const others = clean.filter((h) => h !== dateColumn);
  const numericCols = others.filter((h) => {
    const vals = sampleRows.map((r) => r[h]).filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
    return vals.length === 0 || vals.some((v) => parseLocaleNumber(v) !== null);
  });
  if (numericCols.length === 0) return null;
  return { format: "wide", dateColumn, valueColumns: numericCols, numberFormat: "auto" };
}

export interface MappingResult {
  entries: KpiEntry[];
  errors: KpiRowError[];
  labels: string[];
  /** Boş hücre nedeniyle atlanan (hata olmayan) değer sayısı. */
  skippedEmpty: number;
}

export function validateMapping(mapping: KpiColumnMapping, headers: string[]): string | null {
  const has = (c: string | undefined) => !!c && headers.includes(c);
  if (!has(mapping.dateColumn)) return `Tarih sütunu bulunamadı: ${mapping.dateColumn ?? ""}`;
  if (mapping.format === "long") {
    if (!has(mapping.valueColumn)) return "Değer sütunu bulunamadı.";
    if (!mapping.labelColumn && !mapping.fixedLabel?.trim()) return "KPI etiketi sütunu veya sabit etiket gerekli.";
    if (mapping.labelColumn && !has(mapping.labelColumn)) return `Etiket sütunu bulunamadı: ${mapping.labelColumn}`;
  } else {
    if (!mapping.valueColumns?.length) return "En az bir KPI sütunu seçilmeli.";
    const missing = mapping.valueColumns.find((c) => !headers.includes(c));
    if (missing) return `KPI sütunu bulunamadı: ${missing}`;
    if (mapping.valueColumns.includes(mapping.dateColumn)) return "Tarih sütunu KPI sütunu olamaz.";
  }
  return null;
}

function cell(row: Record<string, unknown>, col: string): string {
  const v = row[col];
  return v === null || v === undefined ? "" : String(v).trim();
}

/** Eşlemeyi tüm satırlara uygular; hatalı hücreler satır numarasıyla raporlanır. */
export function applyKpiMapping(rows: Record<string, unknown>[], mapping: KpiColumnMapping): MappingResult {
  const entries: KpiEntry[] = [];
  const errors: KpiRowError[] = [];
  const labels = new Set<string>();
  let skippedEmpty = 0;
  const fmt = mapping.numberFormat ?? "auto";

  const checkLabel = (label: string, row: number, column: string): string | null => {
    if (!label) {
      errors.push({ row, column, message: "KPI etiketi boş." });
      return null;
    }
    if (label.length > KPI_LABEL_MAX) {
      errors.push({ row, column, message: `KPI etiketi ${KPI_LABEL_MAX} karakteri aşıyor.` });
      return null;
    }
    if (isFormulaLike(label)) {
      errors.push({ row, column, message: "KPI etiketi formül karakteriyle başlıyor (= + - @)." });
      return null;
    }
    return label;
  };

  if (mapping.format === "wide") {
    for (const col of mapping.valueColumns ?? []) {
      const l = col.trim();
      if (!l || l.length > KPI_LABEL_MAX || isFormulaLike(l)) {
        errors.push({ row: 1, column: col, message: "KPI sütun başlığı geçersiz (boş, çok uzun veya formül karakteriyle başlıyor)." });
      }
    }
    if (errors.length > 0) return { entries, errors, labels: [], skippedEmpty };
  }

  rows.forEach((raw, i) => {
    const rowNo = i + 2;
    const dateRaw = cell(raw, mapping.dateColumn);
    const observedAt = parseFlexibleDate(dateRaw);
    if (!observedAt) {
      errors.push({ row: rowNo, column: mapping.dateColumn, message: `Geçersiz tarih: "${dateRaw.slice(0, 40)}"` });
      return;
    }
    const targets: { label: string; column: string }[] =
      mapping.format === "wide"
        ? (mapping.valueColumns ?? []).map((c) => ({ label: c.trim(), column: c }))
        : (() => {
            const column = mapping.valueColumn as string;
            const labelRaw = mapping.labelColumn ? cell(raw, mapping.labelColumn) : (mapping.fixedLabel ?? "").trim();
            const label = checkLabel(labelRaw, rowNo, mapping.labelColumn ?? "fixedLabel");
            return label ? [{ label, column }] : [];
          })();
    for (const target of targets) {
      const text = cell(raw, target.column);
      if (!text) {
        skippedEmpty += 1;
        continue;
      }
      const value = parseLocaleNumber(text, fmt);
      if (value === null) {
        errors.push({ row: rowNo, column: target.column, message: `Geçersiz sayı: "${text.slice(0, 40)}"` });
        continue;
      }
      labels.add(target.label);
      entries.push({ label: target.label, value, observedAt, row: rowNo });
    }
  });

  return { entries, errors, labels: [...labels], skippedEmpty };
}
