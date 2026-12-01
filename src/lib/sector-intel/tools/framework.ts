/**
 * Çözüm aracı çerçevesi: deterministik, saf hesaplama.
 *
 * Her araç bir iş problemini şu zincirle çözer:
 * gerekli veri → analiz yöntemi → hesaplama → karar önerisi → aksiyon →
 * sorumlu/takip → başarı KPI'ı. AI sayı üretmez; tüm sayılar burada hesaplanır.
 */

export type Row = Record<string, unknown>;

export interface ColumnSpec {
  key: string;
  label: string;
  /** Kabul edilen alternatif başlıklar (TR/EN, büyük-küçük harf duyarsız). */
  aliases: string[];
  type: "string" | "number" | "date";
  required: boolean;
  description: string;
}

export interface ToolMetric {
  key: string;
  label: string;
  value: number | string | null;
  unit?: string;
}

export interface ToolFinding {
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  /** Bulguyu üreten satır/hesap kanıtı. */
  evidence: string[];
}

export interface ToolRecommendation {
  title: string;
  detail: string;
  /** Önerilen sorumlu rol (kişi değil). */
  ownerRole: string;
  dueInDays: number;
  successKpi: string;
  /** Ölçülebilir hedef (varsa, verideki temele dayalı). */
  target: string | null;
}

export interface ToolResult {
  ok: boolean;
  /** Eksik sütun / geçersiz satır gibi giriş sorunları. */
  issues: string[];
  rowsUsed: number;
  rowsRejected: number;
  metrics: ToolMetric[];
  findings: ToolFinding[];
  recommendation: ToolRecommendation | null;
  /** En önemli satırlar (ör. öncelikli SKU, tahsilat listesi). */
  table: { columns: string[]; rows: (string | number | null)[][] };
  /** Ekonomik etki (veriden hesaplanan; yoksa null). */
  financialImpact: { label: string; value: number; unit: string } | null;
  method: string;
  /** Girdinin kanıtı (ör. kur dönüşümü özeti: kaynak, bülten tarihleri, kurlar, dışlananlar). */
  provenance?: Record<string, unknown>;
}

export interface SolutionTool {
  id: string;
  name: string;
  problem: string;
  columns: ColumnSpec[];
  method: string;
  successKpi: string;
  /**
   * Karar sonrası sonucu veriyle ölçmek için birincil metrik: aynı araç yeni
   * veriyle yeniden çalıştırıldığında bu metrik başlangıçla karşılaştırılır.
   */
  outcomeMetric: { key: string; direction: "lower_is_better" | "higher_is_better" };
  /** Açıkça "örnek veri" olarak etiketlenen, deterministik örnek satırlar. */
  sampleRows: () => Row[];
  run: (rows: Row[], options?: { asOf?: string }) => ToolResult;
}

function norm(s: string): string {
  return s
    .replace(/İ/g, "i")
    .toLowerCase()
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/** Satır başlıklarını spec anahtarlarına eşler; bulunamayan zorunlu sütunları döndürür. */
export function resolveColumns(
  rows: Row[],
  columns: ColumnSpec[]
): { mapping: Map<string, string>; missing: ColumnSpec[] } {
  const headers = new Set<string>();
  for (const row of rows.slice(0, 50)) for (const k of Object.keys(row)) headers.add(k);
  const byNorm = new Map([...headers].map((h) => [norm(h), h]));
  const mapping = new Map<string, string>();
  for (const col of columns) {
    for (const candidate of [col.key, ...col.aliases]) {
      const hit = byNorm.get(norm(candidate));
      if (hit) {
        mapping.set(col.key, hit);
        break;
      }
    }
  }
  const missing = columns.filter((c) => c.required && !mapping.has(c.key));
  return { mapping, missing };
}

/** "1.234,5" / "1,234.5" / "%12" / 12 → sayı. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let s = value.trim().replace(/[%\s₺$€]|TL|TRY/gi, "");
  if (!s) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // İkisi birden: sondaki ayırıcı ondalıktır.
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    // "1,234,567" binlik; "12,5" ondalık (TR).
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (lastDot >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    // "12.500" / "1.234.567": TR binlik ayırıcı. "12.5" ondalık kalır.
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** ISO veya GG.AA.YYYY → UTC ms. */
export function toDateMs(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === "number" && value > 20000 && value < 80000) {
    // Excel seri tarihi
    return Date.UTC(1899, 11, 30) + value * 86400000;
  }
  if (typeof value !== "string") return null;
  const s = value.trim();
  const tr = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s);
  if (tr) return Date.UTC(Number(tr[3]), Number(tr[2]) - 1, Number(tr[1]));
  const ms = Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s);
  return Number.isFinite(ms) ? ms : null;
}

export const DAY_MS = 86400000;

export function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function fmt(n: number, digits = 0): string {
  return n.toLocaleString("tr-TR", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export interface ParsedRows<T> {
  rows: T[];
  rejected: number;
  issues: string[];
}

/**
 * Satırları tipli nesnelere çevirir. Zorunlu alanı boş/geçersiz satır
 * reddedilir ve sayılır (sessizce düzeltilmez).
 */
export function parseRows<T extends Record<string, unknown>>(
  raw: Row[],
  columns: ColumnSpec[]
): ParsedRows<T> {
  const { mapping, missing } = resolveColumns(raw, columns);
  if (missing.length > 0) {
    return {
      rows: [],
      rejected: raw.length,
      issues: [`Eksik zorunlu sütun: ${missing.map((c) => `${c.key} (${c.label})`).join(", ")}`],
    };
  }
  const rows: T[] = [];
  let rejected = 0;
  const reasons = new Map<string, number>();
  for (const r of raw) {
    const out: Record<string, unknown> = {};
    let bad: string | null = null;
    for (const col of columns) {
      const header = mapping.get(col.key);
      const v = header === undefined ? undefined : r[header];
      const empty = v === undefined || v === null || (typeof v === "string" && v.trim() === "");
      if (empty) {
        if (col.required) bad = `${col.key} boş`;
        out[col.key] = null;
        continue;
      }
      if (col.type === "number") {
        const n = toNumber(v);
        if (n === null) {
          if (col.required) bad = `${col.key} sayı değil`;
          out[col.key] = null;
        } else out[col.key] = n;
      } else if (col.type === "date") {
        const d = toDateMs(v);
        if (d === null) {
          if (col.required) bad = `${col.key} tarih değil`;
          out[col.key] = null;
        } else out[col.key] = d;
      } else out[col.key] = String(v).trim();
      if (bad) break;
    }
    if (bad) {
      rejected++;
      reasons.set(bad, (reasons.get(bad) ?? 0) + 1);
    } else rows.push(out as T);
  }
  const issues = [...reasons].map(([reason, n]) => `${n} satır reddedildi: ${reason}`);
  return { rows, rejected, issues };
}

export function emptyResult(method: string, issues: string[], rejected = 0): ToolResult {
  return {
    ok: false,
    issues,
    rowsUsed: 0,
    rowsRejected: rejected,
    metrics: [],
    findings: [],
    recommendation: null,
    table: { columns: [], rows: [] },
    financialImpact: null,
    method,
  };
}
