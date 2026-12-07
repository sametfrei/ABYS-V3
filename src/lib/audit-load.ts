/**
 * Denetim günlüğü ekranının istemci yükleyicisi (saf, DOM'suz).
 *
 * Sözleşme: GET /api/audit?limit=N → 200 { events: AuditEvent[] };
 * hata durumunda { error } ile 400/401/403/5xx. HTTP, ağ, JSON olmayan gövde
 * ve `events` dizisi olmayan ya da bozuk satır içeren yanıt boş liste değil
 * hata döner. İptal edilen
 * istek ayrıca işaretlenir; çağıran onu yok sayar (yeni limitin yanıtını ezmez).
 */
export type AuditLoadError =
  | { kind: "unauthorized" | "forbidden" | "invalidRequest" | "loadFailed" | "verifyMissing" | "verifyFailed" }
  | { kind: "http"; status: number; serverError?: string };

export function auditErrorForStatus(status: number, serverError?: string): AuditLoadError {
  if (status === 401) return { kind: "unauthorized" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 400) return { kind: "invalidRequest" };
  return { kind: "http", status, serverError };
}

const REQUIRED_STRING_FIELDS = ["id", "actor", "type", "summary", "created_at"] as const;
const isStringOrNull = (value: unknown) => value === null || typeof value === "string";

/**
 * Sayfanın doğrudan okuduğu alanlar doğrulanır: id, actor, type, summary,
 * created_at metin; detail metin ya da null; hash alanları varsa metin ya da null.
 * Bozuk tek bir satır bile yanıtı geçersiz kılar (render çökmesi yerine hata).
 */
export function isAuditEventRow(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (!REQUIRED_STRING_FIELDS.every((key) => typeof row[key] === "string")) return false;
  if (!isStringOrNull(row.detail)) return false;
  for (const key of ["entry_hash", "prev_hash"] as const) {
    if (key in row && row[key] !== undefined && !isStringOrNull(row[key])) return false;
  }
  return true;
}

export type AuditLoadResult<E> =
  | { ok: true; events: E[] }
  | { ok: false; aborted: true }
  | { ok: false; aborted: false; error: AuditLoadError };

export async function loadAuditEvents<E>(limit: number, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<AuditLoadResult<E>> {
  let response: Response;
  try {
    response = await fetchImpl(`/api/audit?limit=${encodeURIComponent(String(limit))}`, { cache: "no-store", signal });
  } catch {
    return signal?.aborted ? { ok: false, aborted: true } : { ok: false, aborted: false, error: { kind: "loadFailed" } };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    if (signal?.aborted) return { ok: false, aborted: true };
    body = null;
  }
  const record = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!response.ok) {
    const serverError = typeof record?.error === "string" ? record.error : undefined;
    return { ok: false, aborted: false, error: auditErrorForStatus(response.status, serverError) };
  }
  if (!record || !Array.isArray(record.events) || !record.events.every(isAuditEventRow)) {
    return { ok: false, aborted: false, error: { kind: "loadFailed" } };
  }
  return { ok: true, events: record.events as E[] };
}

/** Her yükleme (ilk açılış, limit değişimi, yeniden deneme) bu durumdan başlar. */
export function auditLoadStart<E>(): { loading: true; error: null; events: E[] } {
  return { loading: true, error: null, events: [] };
}

export type AuditListView = "loading" | "failed" | "empty" | "list";

/** Boş durum yalnız başarılı ve sıfır olaylı yüklemede. */
export function auditListView(loading: boolean, failed: boolean, count: number): AuditListView {
  if (loading) return "loading";
  if (failed) return "failed";
  return count === 0 ? "empty" : "list";
}
