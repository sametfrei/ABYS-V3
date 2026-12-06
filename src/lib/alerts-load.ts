/**
 * Uyarılar sayfasının sinyal listesi yüklemesi (istemci).
 *
 * HTTP hatası, ağ hatası veya beklenmeyen gövde boş liste değil, hata olarak
 * döner; "Sinyal bulunamadı." yalnız başarılı ve sıfır sonuçlu yanıt içindir.
 */
export type SignalRowsResult<T> = { ok: true; signals: T[]; asOf: string | null } | { ok: false };

export async function loadSignalRows<T>(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<SignalRowsResult<T>> {
  try {
    const response = await fetchImpl("/api/signals", { cache: "no-store", signal });
    if (!response.ok) return { ok: false };
    const body = (await response.json()) as { signals?: unknown; asOf?: unknown };
    if (!body || !Array.isArray(body.signals)) return { ok: false };
    return { ok: true, signals: body.signals as T[], asOf: typeof body.asOf === "string" ? body.asOf : null };
  } catch {
    return { ok: false };
  }
}

/** Boş durum metni yalnız başarılı ve sıfır sonuçlu yüklemede gösterilir. */
export function showAlertsEmpty(status: "loading" | "ready" | "error", count: number): boolean {
  return status === "ready" && count === 0;
}

/**
 * Yükleme sonucunun sayfa durumuna çevrilmesi. Başarısız yükleme önceki satırları
 * ve zaman damgasını temizler: eski sinyaller hata kutusunun altında güncelmiş
 * gibi gösterilmez; yeniden denemede de eski satır görünmez.
 */
export function signalLoadState<T>(result: SignalRowsResult<T>): { rows: T[] | null; asOf: string | null; status: "ready" | "error" } {
  return result.ok ? { rows: result.signals, asOf: result.asOf, status: "ready" } : { rows: null, asOf: null, status: "error" };
}
