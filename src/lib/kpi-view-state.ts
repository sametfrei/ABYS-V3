/**
 * KPI sayfası listelerinin görünüm durumu (saf).
 *
 * Yükleme başarısızsa liste "boş" sayılmaz: "Henüz KPI noktası/tanımı yok"
 * yalnız başarılı ve sıfır sonuçlu yüklemede gösterilir; başarısız yükleme
 * sonsuz "Yükleniyor…" olarak da kalmaz.
 */
export type ListView = "loading" | "failed" | "empty" | "list";

export function listView(items: readonly unknown[] | null, failed: boolean): ListView {
  if (failed) return "failed";
  if (items === null) return "loading";
  return items.length === 0 ? "empty" : "list";
}

/**
 * KPI uçlarının istemci yükleyicileri. Her biri kendi hatasını yakalar ve
 * gövdeyi doğrular: HTTP hatası, ağ hatası veya beklenmeyen gövde `{ ok: false }`
 * döner; çağıran bunu boş liste olarak göstermez.
 */
export type Loaded<T> = { ok: true; value: T } | { ok: false };

async function getJson(fetchImpl: typeof fetch, url: string): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetchImpl(url, { cache: "no-store" });
    if (!response.ok) return null;
    const body = (await response.json()) as unknown;
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function loadKpiLabels<Row>(fetchImpl: typeof fetch = fetch): Promise<Loaded<Row[]>> {
  const body = await getJson(fetchImpl, "/api/kpi-values");
  return body && Array.isArray(body.labels) ? { ok: true, value: body.labels as Row[] } : { ok: false };
}

export async function loadKpiPoints<P>(label: string, fetchImpl: typeof fetch = fetch): Promise<Loaded<P[]>> {
  const body = await getJson(fetchImpl, `/api/kpi-values?label=${encodeURIComponent(label)}`);
  return body && Array.isArray(body.points) ? { ok: true, value: body.points as P[] } : { ok: false };
}

export interface DefinitionsPayload<D, C> {
  definitions: D[];
  capabilities: C | null;
}

export async function loadKpiDefinitions<D, C>(fetchImpl: typeof fetch = fetch): Promise<Loaded<DefinitionsPayload<D, C>>> {
  const body = await getJson(fetchImpl, "/api/kpi-definitions");
  if (!body || !Array.isArray(body.definitions)) return { ok: false };
  const capabilities = body.capabilities && typeof body.capabilities === "object" ? (body.capabilities as C) : null;
  return { ok: true, value: { definitions: body.definitions as D[], capabilities } };
}

/**
 * KPI tanımları bölümünün görünümü. Yükleme sürerken ya da başarısızken
 * "Henüz KPI tanımı yok" gösterilmez; boş durum yalnız yükleme bitmiş,
 * başarılı ve sıfır tanımlıyken.
 */
export function definitionsView(loading: boolean, failed: boolean, count: number): ListView {
  if (loading) return "loading";
  if (failed) return "failed";
  return count === 0 ? "empty" : "list";
}

/**
 * Tanım yüklemesi sonucunun sayfa durumuna çevrilmesi. Başarısız yenilemede
 * eski tanımlar ve yetkiler gösterilmez (tanımlar boşalır, yetkiler kapanır).
 */
export function definitionsAfterLoad<D, C>(
  result: Loaded<DefinitionsPayload<D, C>>,
  noCapabilities: C
): { definitions: D[]; capabilities: C; failed: boolean } {
  return result.ok
    ? { definitions: result.value.definitions, capabilities: result.value.capabilities ?? noCapabilities, failed: false }
    : { definitions: [], capabilities: noCapabilities, failed: true };
}
