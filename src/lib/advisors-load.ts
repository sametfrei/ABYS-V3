/**
 * Danışman analitiği sayfasının metrik yükleyicisi (saf, DOM'suz).
 *
 * Sözleşme: GET /api/integration/advisors →
 *   200 { advisors: AdvisorMetrics[], window, note }
 *   401 (kimlik yok), 429 (API anahtarı hız sınırı); 403 savunma amaçlı ayrı eşlenir.
 * Satırlar metricsForOrg (src/lib/integrations/advisor-analytics.ts) çıktısıyla birebir.
 * Geçerli boş yanıt `advisors: []` demektir (henüz portal olayı yok).
 *
 * HTTP, ağ, JSON olmayan gövde, eksik/yanlış `advisors` dizisi veya bozuk satır
 * başarısızlıktır; asla "danışman yok" boş listesine çevrilmez.
 */
export interface AdvisorMetrics {
  advisorRef: string;
  eventCount: number;
  firstEventAt: string | null;
  lastEventAt: string | null;
  spanMinutes: number;
  activeMinutes: number;
  gapMinutes: number;
  unknownMinutes: number | null;
  /** @deprecated gapMinutes kullanın */
  idleMinutes: number;
  avgFirstResponseMinutes: number | null;
  avgNoteAfterCallMinutes: number | null;
  avgSaleCycleMinutes: number | null;
  abandonedCount: number;
  counts: Record<string, number>;
  idleThresholdMinutes: number;
}

export type AdvisorsError =
  | { kind: "unauthorized" | "forbidden" | "rateLimited" | "loadFailed" }
  | { kind: "http"; status: number };

export type AdvisorsResult =
  | { ok: true; advisors: AdvisorMetrics[] }
  | { ok: false; aborted: true }
  | { ok: false; aborted: false; error: AdvisorsError };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isNullableNumber = (value: unknown) => value === null || isFiniteNumber(value);
const isNullableString = (value: unknown) => value === null || typeof value === "string";
/** Olay sayıları negatif olmayan tam sayıdır. */
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;

const NUMBER_KEYS = ["spanMinutes", "activeMinutes", "gapMinutes", "idleMinutes", "idleThresholdMinutes"] as const;
const NULLABLE_NUMBER_KEYS = [
  "unknownMinutes",
  "avgFirstResponseMinutes",
  "avgNoteAfterCallMinutes",
  "avgSaleCycleMinutes",
] as const;

export function isAdvisorMetrics(value: unknown): value is AdvisorMetrics {
  return (
    isRecord(value) &&
    typeof value.advisorRef === "string" &&
    isCount(value.eventCount) &&
    isCount(value.abandonedCount) &&
    isNullableString(value.firstEventAt) &&
    isNullableString(value.lastEventAt) &&
    NUMBER_KEYS.every((key) => isFiniteNumber(value[key])) &&
    NULLABLE_NUMBER_KEYS.every((key) => isNullableNumber(value[key])) &&
    isRecord(value.counts) &&
    Object.values(value.counts).every(isCount)
  );
}

export function isAdvisorsPayload(value: unknown): value is { advisors: AdvisorMetrics[] } {
  return isRecord(value) && Array.isArray(value.advisors) && value.advisors.every(isAdvisorMetrics);
}

export function advisorsErrorForStatus(status: number): AdvisorsError {
  if (status === 401) return { kind: "unauthorized" };
  if (status === 403) return { kind: "forbidden" };
  if (status === 429) return { kind: "rateLimited" };
  return { kind: "http", status };
}

export async function loadAdvisors(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<AdvisorsResult> {
  const failed = (): AdvisorsResult =>
    signal?.aborted ? { ok: false, aborted: true } : { ok: false, aborted: false, error: { kind: "loadFailed" } };
  let response: Response;
  try {
    response = await fetchImpl("/api/integration/advisors", { cache: "no-store", signal });
  } catch {
    return failed();
  }
  if (!response.ok) return { ok: false, aborted: false, error: advisorsErrorForStatus(response.status) };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return failed();
  }
  if (signal?.aborted) return { ok: false, aborted: true };
  return isAdvisorsPayload(body)
    ? { ok: true, advisors: body.advisors }
    : { ok: false, aborted: false, error: { kind: "loadFailed" } };
}

export type AdvisorsStatus = "loading" | "failed" | "ready";

export interface AdvisorsState {
  status: AdvisorsStatus;
  advisors: AdvisorMetrics[] | null;
  error: AdvisorsError | null;
}

/** Her yükleme (ilk açılış, yeniden deneme) eski danışman kartlarını göstermeden başlar. */
export function advisorsLoadStart(): AdvisorsState {
  return { status: "loading", advisors: null, error: null };
}

/** Boş liste yalnız geçerli başarılı yanıttan gelir; hata listeyi null bırakır. */
export function advisorsAfterLoad(result: Exclude<AdvisorsResult, { aborted: true }>): AdvisorsState {
  if (!result.ok) return { status: "failed", advisors: null, error: result.error };
  return { status: "ready", advisors: result.advisors, error: null };
}

/** Hata mesajı için i18n anahtarı ve değişkenleri. */
export function advisorsErrorMessage(error: AdvisorsError): { key: string; values?: Record<string, number> } {
  if (error.kind === "unauthorized") return { key: "advisors.sessionRequired" };
  if (error.kind === "forbidden") return { key: "advisors.forbidden" };
  if (error.kind === "rateLimited") return { key: "advisors.rateLimited" };
  if (error.kind === "http") return { key: "advisors.loadFailedHttp", values: { status: error.status } };
  return { key: "advisors.loadFailed" };
}
