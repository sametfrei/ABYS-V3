/**
 * Danışman analitiği sayfasının yükleyicileri (saf, DOM'suz).
 *
 * Sözleşmeler (src/app/api/integration/advisors/route.ts):
 *   GET /api/integration/advisors →
 *     200 { advisors: AdvisorMetrics[], window, note }   (metricsForOrg çıktısı)
 *   GET /api/integration/advisors?timeline=1&advisor=<encoded> →
 *     200 { advisorRef, timeline: TimelineEntry[] }       (timelineFor çıktısı)
 *   401 (kimlik yok), 429 (API anahtarı hız sınırı); 403 savunma amaçlı ayrı eşlenir.
 * Satır şekilleri src/lib/integrations/advisor-analytics.ts ile birebir.
 * Geçerli boş yanıt yalnız açık bir `advisors: []` / `timeline: []` dizisidir.
 *
 * HTTP, ağ, JSON olmayan gövde, eksik/yanlış dizi, bozuk satır veya başka danışmana
 * ait zaman çizelgesi başarısızlıktır; asla boş listeye çevrilmez.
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

export interface TimelineEntry {
  at: string;
  eventType: string;
  subjectRef: string | null;
  gapMinutesBefore: number | null;
  isIdleGap: boolean;
}

/** `message`: API gövdesindeki `error` metni (yalnız dolu string ise); yoksa yerelleştirilmiş yedek. */
export type AdvisorsError =
  | { kind: "unauthorized" | "forbidden" | "rateLimited"; message?: string }
  | { kind: "http"; status: number; message?: string }
  | { kind: "loadFailed" };

export type LoadResult<T> =
  | ({ ok: true } & T)
  | { ok: false; aborted: true }
  | { ok: false; aborted: false; error: AdvisorsError };

export type AdvisorsResult = LoadResult<{ advisors: AdvisorMetrics[] }>;
export type TimelineResult = LoadResult<{ advisorRef: string; timeline: TimelineEntry[] }>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** Düz nesne: dizi, Date, Map vb. değil. */
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!isRecord(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
/** Süreler negatif olamaz. */
const isDuration = (value: unknown): value is number => isFiniteNumber(value) && value >= 0;
const isNullableDuration = (value: unknown) => value === null || isDuration(value);
const isNullableString = (value: unknown) => value === null || typeof value === "string";
/** Sayaçlar negatif olmayan tam sayıdır. */
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;
/** ISO 8601 tarih-saat (timelineFor `toISOString()` üretir) ve geçerli bir an. */
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const isIsoDateTime = (value: unknown): value is string =>
  typeof value === "string" && ISO_DATE_TIME.test(value) && Number.isFinite(Date.parse(value));

const DURATION_KEYS = ["spanMinutes", "activeMinutes", "gapMinutes", "idleMinutes"] as const;
const COUNT_KEYS = ["eventCount", "abandonedCount", "idleThresholdMinutes"] as const;
const NULLABLE_DURATION_KEYS = [
  "unknownMinutes",
  "avgFirstResponseMinutes",
  "avgNoteAfterCallMinutes",
  "avgSaleCycleMinutes",
] as const;

export function isAdvisorMetrics(value: unknown): value is AdvisorMetrics {
  return (
    isRecord(value) &&
    typeof value.advisorRef === "string" &&
    COUNT_KEYS.every((key) => isCount(value[key])) &&
    DURATION_KEYS.every((key) => isDuration(value[key])) &&
    NULLABLE_DURATION_KEYS.every((key) => isNullableDuration(value[key])) &&
    isNullableString(value.firstEventAt) &&
    isNullableString(value.lastEventAt) &&
    isPlainObject(value.counts) &&
    Object.values(value.counts).every(isCount)
  );
}

export function isAdvisorsPayload(value: unknown): value is { advisors: AdvisorMetrics[] } {
  return isRecord(value) && Array.isArray(value.advisors) && value.advisors.every(isAdvisorMetrics);
}

export function isTimelineEntry(value: unknown): value is TimelineEntry {
  return (
    isRecord(value) &&
    isIsoDateTime(value.at) &&
    typeof value.eventType === "string" &&
    isNullableString(value.subjectRef) &&
    (value.gapMinutesBefore === null || isFiniteNumber(value.gapMinutesBefore)) &&
    typeof value.isIdleGap === "boolean"
  );
}

/** Zaman çizelgesi yalnız istenen danışmana aitse ve dizi açıkça varsa geçerlidir. */
export function isTimelinePayload(
  value: unknown,
  advisorRef: string
): value is { advisorRef: string; timeline: TimelineEntry[] } {
  return (
    isRecord(value) &&
    value.advisorRef === advisorRef &&
    Array.isArray(value.timeline) &&
    value.timeline.every(isTimelineEntry)
  );
}

export function advisorsErrorForStatus(status: number, message?: string): AdvisorsError {
  const extra = message ? { message } : {};
  if (status === 401) return { kind: "unauthorized", ...extra };
  if (status === 403) return { kind: "forbidden", ...extra };
  if (status === 429) return { kind: "rateLimited", ...extra };
  return { kind: "http", status, ...extra };
}

export function advisorsUrl(): string {
  return "/api/integration/advisors";
}

export function timelineUrl(advisorRef: string): string {
  return `/api/integration/advisors?timeline=1&advisor=${encodeURIComponent(advisorRef)}`;
}

/** Hata gövdesinden yalnız dolu string `error` alınır; JSON değilse veya başka tipteyse yok sayılır. */
async function apiErrorText(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && typeof body.error === "string" && body.error.trim()) return body.error.trim();
  } catch {
    // JSON olmayan hata gövdesi: yerelleştirilmiş yedek kullanılır.
  }
  return undefined;
}

async function loadJson<T>(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
  parse: (body: unknown) => T | null
): Promise<LoadResult<T>> {
  const failed = (): LoadResult<T> =>
    signal?.aborted ? { ok: false, aborted: true } : { ok: false, aborted: false, error: { kind: "loadFailed" } };
  let response: Response;
  try {
    response = await fetchImpl(url, { cache: "no-store", signal });
  } catch {
    return failed();
  }
  if (!response.ok) {
    const message = await apiErrorText(response);
    if (signal?.aborted) return { ok: false, aborted: true };
    return { ok: false, aborted: false, error: advisorsErrorForStatus(response.status, message) };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return failed();
  }
  if (signal?.aborted) return { ok: false, aborted: true };
  const value = parse(body);
  return value ? { ok: true, ...value } : { ok: false, aborted: false, error: { kind: "loadFailed" } };
}

export function loadAdvisors(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<AdvisorsResult> {
  return loadJson(advisorsUrl(), fetchImpl, signal, (body) =>
    isAdvisorsPayload(body) ? { advisors: body.advisors } : null
  );
}

export function loadTimeline(
  advisorRef: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<TimelineResult> {
  return loadJson(timelineUrl(advisorRef), fetchImpl, signal, (body) =>
    isTimelinePayload(body, advisorRef) ? { advisorRef: body.advisorRef, timeline: body.timeline } : null
  );
}

export type AdvisorsStatus = "loading" | "failed" | "ready";

export interface AdvisorsState {
  status: AdvisorsStatus;
  advisors: AdvisorMetrics[] | null;
  error: AdvisorsError | null;
}

/** Her yükleme (ilk açılış, yeniden deneme) eski danışman kartlarını ve hatayı göstermeden başlar. */
export function advisorsLoadStart(): AdvisorsState {
  return { status: "loading", advisors: null, error: null };
}

/** Boş liste yalnız geçerli başarılı yanıttan gelir; hata listeyi null bırakır. */
export function advisorsAfterLoad(result: Exclude<AdvisorsResult, { aborted: true }>): AdvisorsState {
  if (!result.ok) return { status: "failed", advisors: null, error: result.error };
  return { status: "ready", advisors: result.advisors, error: null };
}

export interface TimelineState {
  advisorRef: string;
  status: AdvisorsStatus;
  timeline: TimelineEntry[] | null;
  error: AdvisorsError | null;
}

/** Açılış ve yeniden deneme: önceki danışmanın/denemenin olayları ve hatası gösterilmez. */
export function timelineLoadStart(advisorRef: string): TimelineState {
  return { advisorRef, status: "loading", timeline: null, error: null };
}

/**
 * Sonucu yalnız hâlâ açık olan danışmana uygular; başka danışmana ait (geç gelen)
 * yanıt veya iptal edilmiş istek mevcut durumu değiştirmez.
 */
export function timelineAfterLoad(current: TimelineState | null, advisorRef: string, result: TimelineResult): TimelineState | null {
  if (!current || current.advisorRef !== advisorRef || current.status !== "loading") return current;
  if (!result.ok) {
    if (result.aborted) return current;
    return { advisorRef, status: "failed", timeline: null, error: result.error };
  }
  return { advisorRef, status: "ready", timeline: result.timeline, error: null };
}

export type AdvisorsMessage =
  | { text: string }
  | { key: string; values?: Record<string, number> };

/**
 * Hata mesajı: API'nin string hata metni korunur; yoksa i18n anahtarı.
 * `scope` zaman çizelgesi ise genel yedek "advisors.timelineFailed" olur.
 */
export function advisorsErrorMessage(error: AdvisorsError, scope: "list" | "timeline" = "list"): AdvisorsMessage {
  if ("message" in error && error.message) return { text: error.message };
  if (error.kind === "unauthorized") return { key: "advisors.sessionRequired" };
  if (error.kind === "forbidden") return { key: "advisors.forbidden" };
  if (error.kind === "rateLimited") return { key: "advisors.rateLimited" };
  if (error.kind === "http") {
    return scope === "timeline"
      ? { key: "advisors.timelineFailedHttp", values: { status: error.status } }
      : { key: "advisors.loadFailedHttp", values: { status: error.status } };
  }
  return { key: scope === "timeline" ? "advisors.timelineFailed" : "advisors.loadFailed" };
}
