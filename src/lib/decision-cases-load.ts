/**
 * Kararlar sayfasının vaka listesi yüklemesi (istemci).
 *
 * Başarısız istek (HTTP hata kodu, ağ hatası, beklenmeyen gövde) boş liste
 * değil, hata olarak döner: "Açık karar vakası yok" ve otomatik açılan analiz
 * aracı yalnız başarılı ve sıfır vakalı yanıtta gösterilir. Vakalar ve kalibrasyon
 * aynı uçtan tek istekle okunur.
 */
export type DecisionCasesResult<Row, Calibration> =
  | { ok: true; rows: Row[]; calibration: Calibration | null }
  | { ok: false };

export async function loadDecisionCases<Row, Calibration>(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<DecisionCasesResult<Row, Calibration>> {
  try {
    const response = await fetchImpl("/api/decision-cases", { cache: "no-store", signal });
    if (!response.ok) return { ok: false };
    const body = (await response.json()) as { cases?: unknown; calibration?: unknown };
    if (!body || !Array.isArray(body.cases)) return { ok: false };
    return {
      ok: true,
      rows: body.cases as Row[],
      calibration: body.calibration && typeof body.calibration === "object" ? (body.calibration as Calibration) : null,
    };
  } catch {
    return { ok: false };
  }
}

export type CasesLoadStatus = "loading" | "ready" | "error";

/** Analiz aracı yalnız başarılı ve vakasız yüklemede kendiliğinden açılır. */
export function defaultShowAnalyzer(status: CasesLoadStatus, caseCount: number): boolean {
  return status === "ready" && caseCount === 0;
}

/** "Açık karar vakası yok" yalnız başarılı yüklemede ve analiz aracı kapalıyken. */
export function showNoOpenCases(status: CasesLoadStatus, openCount: number, analyzerOpen: boolean): boolean {
  return status === "ready" && openCount === 0 && !analyzerOpen;
}

/**
 * Yükleme sonucunun sayfa durumuna çevrilmesi. Başarısız yükleme vakaları ve
 * kalibrasyonu temizler; başarılı yanıtta kalibrasyon yoksa da null atanır,
 * böylece önceki yüklemeden kalan kalibrasyon gösterilmez.
 */
export function casesLoadState<Row, Calibration>(
  result: DecisionCasesResult<Row, Calibration>
): { rows: Row[] | null; calibration: Calibration | null; status: "ready" | "error" } {
  return result.ok
    ? { rows: result.rows, calibration: result.calibration, status: "ready" }
    : { rows: null, calibration: null, status: "error" };
}
