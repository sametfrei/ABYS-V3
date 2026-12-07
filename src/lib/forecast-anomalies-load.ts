/**
 * Tahmin sayfasının erken uyarı (anomali) yükleyicisi (saf, DOM'suz).
 *
 * Sözleşme: GET /api/anomalies → 200 { results: { label, points, anomalies[] }[] , ... };
 * sunucu yalnız en az bir aykırı gözlemi olan serileri döndürür. Sayfa son
 * anomalinin score/direction/timestamp alanlarını okur; boş `anomalies` dizisi
 * render çökmesine yol açacağından şekil bozukluğu sayılır.
 *
 * HTTP, ağ, JSON olmayan gövde veya beklenmeyen şekil başarısızlıktır;
 * "erken uyarı yok" (boş liste) olarak gösterilmez.
 */
export interface AnomalyPoint {
  score: number;
  direction: "above" | "below";
  timestamp: string | null;
}

export interface AnomalySeries {
  label: string;
  points: number;
  anomalies: AnomalyPoint[];
}

export type AnomaliesResult = { ok: true; results: AnomalySeries[] } | { ok: false; aborted: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function isAnomalyPoint(value: unknown): value is AnomalyPoint {
  return (
    isRecord(value) &&
    typeof value.score === "number" &&
    Number.isFinite(value.score) &&
    (value.direction === "above" || value.direction === "below") &&
    (value.timestamp === null || typeof value.timestamp === "string")
  );
}

export function isAnomalySeries(value: unknown): value is AnomalySeries {
  return (
    isRecord(value) &&
    typeof value.label === "string" &&
    typeof value.points === "number" &&
    Array.isArray(value.anomalies) &&
    value.anomalies.length > 0 &&
    value.anomalies.every(isAnomalyPoint)
  );
}

export async function loadAnomalies(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<AnomaliesResult> {
  try {
    const response = await fetchImpl("/api/anomalies", { cache: "no-store", signal });
    if (!response.ok) return { ok: false, aborted: false };
    const body = (await response.json()) as unknown;
    if (!isRecord(body) || !Array.isArray(body.results) || !body.results.every(isAnomalySeries)) {
      return { ok: false, aborted: false };
    }
    return { ok: true, results: body.results };
  } catch {
    return { ok: false, aborted: Boolean(signal?.aborted) };
  }
}

export type AnomaliesView = "loading" | "failed" | "none" | "alerts";

/** "Uyarı yok" yalnız başarılı ve boş yanıtta; hata ayrı gösterilir. */
export function anomaliesView(alerts: readonly AnomalySeries[] | null, failed: boolean): AnomaliesView {
  if (failed) return "failed";
  if (alerts === null) return "loading";
  return alerts.length === 0 ? "none" : "alerts";
}
