/**
 * Organizasyon sayfasının konsolide görünüm yükleyicisi (saf, DOM'suz).
 *
 * Sözleşme: GET /api/organizations/consolidation →
 *   200 { rootOrgId: string, organizations: Row[], totals: Totals, topDecisions: Decision[] }
 *   401 (oturum yok), 403 (view_decisions yok), 503 (migration 18 onayı bekliyor).
 * Alanlar getOrganizationConsolidation / getTopOpenDecisions çıktısıyla birebir:
 * NOT NULL sütunlar, `kind` ∈ group|company|branch, sayılar ve confidence tam sayı.
 * Toplamlar sunucuda `organizations` satırlarından hesaplanır; geçerli boş yanıt
 * `organizations: []`, sıfır toplamlar ve `topDecisions: []` demektir.
 *
 * HTTP, ağ, JSON olmayan gövde veya beklenmeyen şekil başarısızlıktır; sıfır
 * toplamlara çevrilmez (yöneticiye yanlış "0 açık karar" gösterilmez).
 */
export interface ConsolidationTotals {
  openSignals: number;
  openDecisions: number;
  openActions: number;
  overdueActions: number;
}

export interface ConsolidationOrg extends ConsolidationTotals {
  id: string;
  name: string;
  kind: "group" | "company" | "branch";
  currency: string;
}

export interface ConsolidationDecision {
  id: string;
  orgId: string;
  orgName: string;
  title: string;
  severity: string;
  confidence: number;
  createdAt: string;
}

export interface ConsolidationPayload {
  rootOrgId: string;
  organizations: ConsolidationOrg[];
  totals: ConsolidationTotals;
  topDecisions: ConsolidationDecision[];
}

export type ConsolidationError =
  | { kind: "unauthorized" | "forbidden" | "loadFailed" }
  | { kind: "http"; status: number };

export type ConsolidationResult =
  | { ok: true; value: ConsolidationPayload }
  | { ok: false; aborted: true }
  | { ok: false; aborted: false; error: ConsolidationError };

const COUNT_KEYS = ["openSignals", "openDecisions", "openActions", "overdueActions"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** `count(*)::int` → negatif olmayan tam sayı. */
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;
/** Repo `kind` değerini bu üçüne normalleştirir. */
const ORG_KINDS = new Set(["group", "company", "branch"]);
const hasStrings = (row: Record<string, unknown>, keys: readonly string[]) => keys.every((key) => typeof row[key] === "string");

export function isConsolidationTotals(value: unknown): value is ConsolidationTotals {
  return isRecord(value) && COUNT_KEYS.every((key) => isCount(value[key]));
}

export function isConsolidationOrg(value: unknown): value is ConsolidationOrg {
  return isRecord(value) && hasStrings(value, ["id", "name", "kind", "currency"]) && ORG_KINDS.has(value.kind as string) && isConsolidationTotals(value);
}

export function isConsolidationDecision(value: unknown): value is ConsolidationDecision {
  return (
    isRecord(value) &&
    hasStrings(value, ["id", "orgId", "orgName", "title", "severity", "createdAt"]) &&
    Number.isInteger(value.confidence)
  );
}

export function isConsolidationPayload(value: unknown): value is ConsolidationPayload {
  return (
    isRecord(value) &&
    typeof value.rootOrgId === "string" &&
    Array.isArray(value.organizations) &&
    value.organizations.every(isConsolidationOrg) &&
    isConsolidationTotals(value.totals) &&
    Array.isArray(value.topDecisions) &&
    value.topDecisions.every(isConsolidationDecision)
  );
}

export function consolidationErrorForStatus(status: number): ConsolidationError {
  if (status === 401) return { kind: "unauthorized" };
  if (status === 403) return { kind: "forbidden" };
  return { kind: "http", status };
}

export async function loadConsolidation(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<ConsolidationResult> {
  let response: Response;
  try {
    response = await fetchImpl("/api/organizations/consolidation", { cache: "no-store", signal });
  } catch {
    return signal?.aborted ? { ok: false, aborted: true } : { ok: false, aborted: false, error: { kind: "loadFailed" } };
  }
  if (!response.ok) return { ok: false, aborted: false, error: consolidationErrorForStatus(response.status) };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return signal?.aborted ? { ok: false, aborted: true } : { ok: false, aborted: false, error: { kind: "loadFailed" } };
  }
  return isConsolidationPayload(body) ? { ok: true, value: body } : { ok: false, aborted: false, error: { kind: "loadFailed" } };
}

export type ConsolidationStatus = "loading" | "failed" | "ready";

export interface ConsolidationState {
  status: ConsolidationStatus;
  totals: ConsolidationTotals | null;
  metrics: Record<string, ConsolidationOrg>;
  topDecisions: ConsolidationDecision[];
  error: ConsolidationError | null;
}

/** Her yükleme (ilk açılış, yeniden deneme) eski toplam ve kararları göstermeden başlar. */
export function consolidationLoadStart(): ConsolidationState {
  return { status: "loading", totals: null, metrics: {}, topDecisions: [], error: null };
}

/** Sonucun sayfa durumuna çevrilmesi; sıfır toplamlar yalnız geçerli başarılı yanıttan gelir. */
export function consolidationAfterLoad(result: Exclude<ConsolidationResult, { aborted: true }>): ConsolidationState {
  if (!result.ok) return { status: "failed", totals: null, metrics: {}, topDecisions: [], error: result.error };
  const metrics: Record<string, ConsolidationOrg> = {};
  for (const row of result.value.organizations) metrics[row.id] = row;
  return { status: "ready", totals: result.value.totals, metrics, topDecisions: result.value.topDecisions, error: null };
}

/** Hata mesajı için i18n anahtarı ve değişkenleri (mevcut organizasyon anahtarları yeniden kullanılır). */
export function consolidationErrorMessage(error: ConsolidationError): { key: string; values?: Record<string, number> } {
  if (error.kind === "unauthorized") return { key: "organization.sessionRequired" };
  if (error.kind === "forbidden") return { key: "organization.forbidden" };
  if (error.kind === "http") return { key: "organization.consolidationLoadFailedHttp", values: { status: error.status } };
  return { key: "organization.consolidationLoadFailed" };
}
