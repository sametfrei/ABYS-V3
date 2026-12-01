/** Bağlı veri oluşturucuları için ortak tipler ve saf yardımcılar. */

export type Rec = { configId: string; externalId: string; fields: Record<string, unknown>; syncedAt: number };

export const EXCLUDED_STATUS = new Set(["cancelled", "canceled", "void", "voided", "draft", "iptal", "taslak", "deleted"]);
export const CLOSED_PROJECT = new Set(["completed", "closed", "done", "cancelled", "canceled", "tamamlandı", "tamamlandi", "kapandı", "kapandi", "iptal"]);

export const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null;
export const status = (f: Record<string, unknown>) => str(f.status).toLocaleLowerCase("tr-TR");

const DAY = 86_400_000;
export const parseDay = (v: unknown): number | null => {
  const t = Date.parse(str(v));
  return Number.isFinite(t) ? t : null;
};
export const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Pazartesi başlangıçlı hafta başı (UTC). */
export function weekStart(t: number): number {
  const d = new Date(t);
  const dow = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - dow * DAY;
}

export interface ConnectedContext {
  orgId: string;
  notes: string[];
}
