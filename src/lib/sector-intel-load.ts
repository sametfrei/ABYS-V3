/**
 * Sektörel İstihbarat sayfasının istemci yükleyicileri (saf, DOM'suz).
 *
 * HTTP hatası, ağ hatası, iptal, JSON olmayan gövde veya beklenmeyen şekil
 * `{ ok: false }` döner; çağıran bunu boş ya da önceki sektörün verisi olarak
 * göstermez.
 */
export type LoadResult<T> = { ok: true; value: T } | { ok: false };

async function getObject(fetchImpl: typeof fetch, url: string, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetchImpl(url, { cache: "no-store", signal });
    if (!response.ok) return null;
    const body = (await response.json()) as unknown;
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Sayfanın doğrudan dolaştığı dizi alanları. */
const DOSSIER_ARRAYS = ["problems", "questions", "unmetNeeds", "opportunities", "risks", "outlook", "kpis", "costDrivers", "decisions"] as const;

export function isSectorViewShape(body: unknown): boolean {
  if (!isObject(body) || !isObject(body.node) || typeof body.node.code !== "string") return false;
  if (!isObject(body.dossier) || typeof body.dossier.summary !== "string") return false;
  const dossier = body.dossier;
  if (!DOSSIER_ARRAYS.every((key) => Array.isArray(dossier[key]))) return false;
  return Array.isArray(body.sources) && Array.isArray(body.tools);
}

export async function loadSectorView<V>(code: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<LoadResult<V>> {
  const body = await getObject(fetchImpl, `/api/sector-intel/${encodeURIComponent(code)}`, signal);
  return body && isSectorViewShape(body) ? { ok: true, value: body as V } : { ok: false };
}

export interface CatalogPayload<Item, F, R, B> {
  catalog: Item[];
  focus: F | null;
  recentRuns: R[];
  measurableBaselines: B[];
}

export async function loadSectorCatalog<Item, F, R, B>(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<LoadResult<CatalogPayload<Item, F, R, B>>> {
  const body = await getObject(fetchImpl, "/api/sector-intel", signal);
  if (!body || !Array.isArray(body.catalog)) return { ok: false };
  return {
    ok: true,
    value: {
      catalog: body.catalog as Item[],
      focus: isObject(body.focus) ? (body.focus as F) : null,
      recentRuns: Array.isArray(body.recentRuns) ? (body.recentRuns as R[]) : [],
      measurableBaselines: Array.isArray(body.measurableBaselines) ? (body.measurableBaselines as B[]) : [],
    },
  };
}

export type SectorLoadStatus = "idle" | "loading" | "failed" | "ready";

/**
 * Görünüm bölümünde ne gösterileceği. Yükleme sürerken veya başarısızken,
 * elde önceki sektörün görünümü kalmış olsa bile gösterilmez.
 */
export function sectorViewState(status: SectorLoadStatus, hasView: boolean): SectorLoadStatus {
  if (status === "loading" || status === "failed" || status === "idle") return status;
  return hasView ? "ready" : "failed";
}
