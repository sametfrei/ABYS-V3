/**
 * Kayıtlı rapor listesinin istemci tarafı yüklemesi.
 *
 * Başarısız istek (ağ hatası, HTTP hata kodu, beklenmeyen gövde) boş liste
 * olarak gösterilmez: çağıran hata durumunu ayrı gösterir. Boş liste yalnız
 * başarılı ve sıfır sonuçlu yanıt içindir.
 */
export interface SavedReportView {
  id: string;
  title: string;
  reportType: string;
  roleId: string;
  content: string;
  createdAt: string;
  createdByName: string;
}

export type SavedReportsResult = { ok: true; reports: SavedReportView[] } | { ok: false };

export async function loadSavedReports(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<SavedReportsResult> {
  try {
    const response = await fetchImpl("/api/reports", { cache: "no-store", signal });
    if (!response.ok) return { ok: false };
    const body = (await response.json()) as { reports?: unknown };
    if (!body || !Array.isArray(body.reports)) return { ok: false };
    return { ok: true, reports: body.reports as SavedReportView[] };
  } catch {
    return { ok: false };
  }
}
