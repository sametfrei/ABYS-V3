/**
 * Dönem kovaları (saf, deterministik). Bir anı, verilen IANA saat dilimindeki
 * yerel takvime göre gün veya aya yerleştirir. Başlangıç dahil, bitiş hariçtir
 * ve ikisi de UTC ISO anı olarak döner; saat dilimi her gözlemde açıkça taşınır.
 */

export type PeriodGranularity = "day" | "month";

export interface PeriodBucket {
  /** "2026-11" (ay) veya "2026-11-05" (gün), yerel takvime göre. */
  key: string;
  granularity: PeriodGranularity;
  timezone: string;
  /** Yerel dönem başlangıcının UTC karşılığı (dahil). */
  start: string;
  /** Bir sonraki dönemin başlangıcı (hariç). */
  end: string;
}

export const DEFAULT_AGGREGATION_TIMEZONE = "Europe/Istanbul";
export const DEFAULT_AGGREGATION_GRANULARITY: PeriodGranularity = "month";

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let cached = formatterCache.get(timezone);
  if (!cached) {
    cached = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(timezone, cached);
  }
  return cached;
}

export function isValidTimezone(timezone: string): boolean {
  try {
    formatter(timezone);
    return true;
  } catch {
    return false;
  }
}

function localParts(utcMs: number, timezone: string) {
  const parts = Object.fromEntries(
    formatter(timezone)
      .formatToParts(new Date(utcMs))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
  return parts;
}

/** Saat diliminin o andaki UTC farkı (ms). */
function offsetMs(utcMs: number, timezone: string): number {
  const p = localParts(utcMs, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Yerel takvim gününün 00:00'ının UTC anı (DST geçişlerinde iki kez düzeltilir). */
function localMidnightUtc(year: number, month: number, day: number, timezone: string): number {
  const guess = Date.UTC(year, month - 1, day);
  let utc = guess - offsetMs(guess, timezone);
  utc = guess - offsetMs(utc, timezone);
  return utc;
}

const pad = (value: number) => String(value).padStart(2, "0");

const DAY_MS = 86_400_000;

/**
 * Saat bilgisi olmayan tarih ("2026-11-05") kanonik normalizasyonda UTC gece
 * yarısına çevrilir. Bu değer yerel takvim günü sayılır; aksi halde negatif
 * UTC farkındaki saat dilimlerinde önceki güne kayardı.
 */
export function isDateOnlyInstant(ms: number): boolean {
  return ms % DAY_MS === 0;
}

function calendarParts(ms: number, timezone: string) {
  if (isDateOnlyInstant(ms)) {
    const d = new Date(ms);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
  return localParts(ms, timezone);
}

export function periodBucket(
  instant: string | Date,
  granularity: PeriodGranularity = DEFAULT_AGGREGATION_GRANULARITY,
  timezone: string = DEFAULT_AGGREGATION_TIMEZONE
): PeriodBucket | null {
  const ms = instant instanceof Date ? instant.getTime() : Date.parse(instant);
  if (!Number.isFinite(ms)) return null;
  const p = calendarParts(ms, timezone);
  if (granularity === "day") {
    const start = localMidnightUtc(p.year, p.month, p.day, timezone);
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
    const end = localMidnightUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timezone);
    return {
      key: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
      granularity,
      timezone,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
    };
  }
  const start = localMidnightUtc(p.year, p.month, 1, timezone);
  const nextYear = p.month === 12 ? p.year + 1 : p.year;
  const nextMonth = p.month === 12 ? 1 : p.month + 1;
  const end = localMidnightUtc(nextYear, nextMonth, 1, timezone);
  return {
    key: `${p.year}-${pad(p.month)}`,
    granularity,
    timezone,
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
  };
}

/** Yerel takvim günü (YYYY-MM-DD); gün düzeyi karşılaştırmalar için. */
export function localDay(instant: string, timezone: string): string | null {
  const ms = Date.parse(instant);
  if (!Number.isFinite(ms)) return null;
  const p = calendarParts(ms, timezone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}
