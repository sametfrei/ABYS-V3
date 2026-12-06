import type { ShellKey } from "@/lib/i18n";

/**
 * Karar gözden geçirme takvimi — saf yardımcılar (sunucu ve arayüz ortak).
 * Tarihler takvim günü (YYYY-MM-DD, UTC) olarak karşılaştırılır.
 */

export type ReviewBucket = "overdue" | "due_soon" | "upcoming";

/** Yaklaşan sayılma eşiği (gün). */
export const REVIEW_DUE_SOON_DAYS = 7;
/** En fazla bu kadar gün ileriye planlanabilir (~5 yıl). */
export const REVIEW_MAX_DAYS_AHEAD = 5 * 366;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Geçerli bir takvim günü mü (ör. 2026-02-30 reddedilir). */
export function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** b - a, gün olarak (ikisi de YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / 86_400_000);
}

export function reviewBucket(reviewDate: string, today: string): ReviewBucket {
  const days = daysBetween(today, reviewDate);
  if (days < 0) return "overdue";
  if (days <= REVIEW_DUE_SOON_DAYS) return "due_soon";
  return "upcoming";
}

/** Planlama tarihi doğrulaması: bugün veya ileri, en fazla ~5 yıl. */
export function reviewDateProblem(reviewDate: string, today: string): "invalid" | "past" | "too_far" | null {
  if (!isCalendarDate(reviewDate)) return "invalid";
  const days = daysBetween(today, reviewDate);
  if (days < 0) return "past";
  if (days > REVIEW_MAX_DAYS_AHEAD) return "too_far";
  return null;
}

/** Kalan/geciken gün metninin anahtarı ve gün sayısı. */
export function reviewTimingKey(daysUntil: number): { key: ShellKey; days: number } {
  if (daysUntil < 0) return { key: "reviews.daysOverdue", days: -daysUntil };
  if (daysUntil === 0) return { key: "reviews.dueToday", days: 0 };
  return { key: "reviews.daysLeft", days: daysUntil };
}
