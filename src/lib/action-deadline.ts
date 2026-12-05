/**
 * Aksiyon vadesi — deterministik, saat diliminden bağımsız hesap.
 * Yalnızca açık veya yürütülen aksiyonlar gecikebilir; tamamlanan/iptal edilen
 * aksiyonlar vade geçmiş olsa bile "geciken" sayılmaz.
 */

export const OPEN_ACTION_STATUSES = ["open", "in_progress"] as const;

export function isOpenStatus(status: string): boolean {
  return (OPEN_ACTION_STATUSES as readonly string[]).includes(status);
}

/** Vadesi geçmiş açık aksiyon için geçen tam gün sayısı; değilse null. */
export function overdueDays(
  dueAt: string | null | undefined,
  status: string,
  now: Date = new Date()
): number | null {
  if (!dueAt || !isOpenStatus(status)) return null;
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return null;
  const diff = now.getTime() - due.getTime();
  if (diff <= 0) return null;
  return Math.floor(diff / (24 * 60 * 60 * 1000));
}

export function isOverdue(
  dueAt: string | null | undefined,
  status: string,
  now: Date = new Date()
): boolean {
  return overdueDays(dueAt, status, now) !== null;
}

/** Vakada hedef süre yoksa onaylanan aksiyona verilen varsayılan vade (gün). */
export const DEFAULT_ACTION_DUE_DAYS = 30;
export const MAX_ACTION_DUE_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Vakanın önerdiği hedef süreyi (gün) doğrular; geçersiz/eksikse varsayılanı
 * döndürür. Sayısal metin ("14") kabul edilir; kesirli, ≤0 veya 365 üstü
 * değerler reddedilir.
 */
export function resolveActionDueDays(dueInDays: unknown): {
  days: number;
  source: "case" | "default";
} {
  const parsed =
    typeof dueInDays === "number"
      ? dueInDays
      : typeof dueInDays === "string" && dueInDays.trim() !== ""
        ? Number(dueInDays)
        : Number.NaN;
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= MAX_ACTION_DUE_DAYS) {
    return { days: parsed, source: "case" };
  }
  return { days: DEFAULT_ACTION_DUE_DAYS, source: "default" };
}

/** Onay anından itibaren aksiyon vadesi (ISO). */
export function actionDueAtFrom(approvedAt: Date, days: number): string {
  return new Date(approvedAt.getTime() + days * DAY_MS).toISOString();
}
