/**
 * Yönetici Komuta Merkezi'nin veri modeli ve saf davranışları.
 *
 * UI'dan bağımsızdır: HTTP yükleme, yanıt doğrulama, modül seçicileri ve
 * klavye gezinme matematiği burada test edilir. Böylece her modül yalnızca
 * kendisine ait veriyi tüketir ve tenant izolasyonu tek noktadan doğrulanır.
 */

import { hasPermission, type Permission } from "@/lib/auth/permissions";
import type { KpiTitleParts } from "@/lib/signal-title";
import { SAFETY_HAZARDS, type SafetyHazard } from "@/lib/safety-hazards";
import type { RiskApiItem } from "@/lib/risk/response";
import type { AreaRiskScore } from "@/lib/risk/score";

export interface Brief {
  caseId: string;
  currentCondition: string;
  businessImpact: string;
  nextDevelopment: string;
  recommendedAction: string;
  /** Doluysa öneri gösterilmez, sabit can güvenliği uyarısı çıkar. */
  safetyHazards?: SafetyHazard[];
  /** Acil olmayan kusur: öneri durur, üstünde sabit uyarı çıkar. */
  safetyDefect?: boolean;
  /** Can güvenliği kartında null: puan hesaplanmaz. */
  confidence: number | null;
  confidenceRationale: string;
  topEvidence: { fact: string; reliability: string }[];
}

export interface CalibrationBucket {
  key: string;
  label: string;
  min: number;
  max: number;
  withOutcome: number;
  improvedRate: number | null;
  status: "measured" | "insufficient_evidence";
  direction: "overconfident" | "aligned" | "underconfident" | null;
  adjustedConfidence: number | null;
  samplesNeeded: number;
}

export interface CalibrationSummary {
  status: "measured" | "partial" | "insufficient_evidence";
  threshold: number;
  buckets: CalibrationBucket[];
}

export interface DecisionItem {
  id: string;
  title: string;
  severity: string;
  /** Can güvenliği kartında null: puan hesaplanmaz. */
  confidence: number | null;
}

export interface SignalItem {
  id: string;
  title: string;
  severity: string;
  /** KPI sinyalinde başlığı kullanıcının dilinde kurmak için parçalar. */
  kpi?: KpiTitleParts | null;
}

export interface ActionItem {
  id: string;
  title: string;
  owner: string;
  status: string;
  overdue?: boolean;
  overdueDays?: number | null;
}

export interface OutcomeItem {
  result: string;
  note: string;
  lesson: string | null;
}

export interface CommandData {
  brief: Brief | null;
  calibration?: CalibrationSummary | null;
  decisions: DecisionItem[];
  decisionsTotal?: number;
  signals: {
    bySeverity: Record<string, number>;
    top: SignalItem[];
    total?: number;
  };
  /** KPI motorunun hedef aşımı olarak sınıflandırdığı açık fırsatlar. */
  opportunities?: {
    total: number;
    top: SignalItem[];
  };
  actions: {
    byStatus: Record<string, number>;
    open: ActionItem[];
    openTotal?: number;
    overdueCount?: number;
  };
  outcomes: OutcomeItem[];
  outcomesImprovedTotal?: number;
  outcomesWorsened?: OutcomeItem[];
  outcomesWorsenedTotal?: number;
  outcomesNonWorsened?: OutcomeItem[];
  outcomesNonWorsenedTotal?: number;
  lastActivityAt: string | null;
  dataStatus?: DataStatus;
  /** Birleşik risk sıralaması (`/api/risk` ile aynı skor); yoksa eski yanıt. */
  riskRanking?: { items: RiskApiItem[]; areas: AreaRiskScore[]; total: number };
}

/** Yöneticiye veri/AI durumunu dürüstçe söylemek için kaynak durum özeti. */
export interface DataStatus {
  lastObservationAt: string | null;
  lastSuccessfulSyncAt: string | null;
  /** En son çalıştırması başarısız olan konnektör sayısı. */
  failingConnectors: number;
  /** Son senkron sonrası zekâ hattı başarısız olan konnektör sayısı. */
  pipelineFailures: number;
  pendingQualityIssues: number;
  ai: "configured" | "not_configured" | "deterministic" | "unreachable";
  /**
   * Açık aykırılık sinyali olup onaylı KPI tanımı olmayan metrikler. Bu
   * sinyaller tasarım gereği "sınıflandırılmamış" kalır (risk/fırsat
   * denmez); yönetici tanım akışına yönlendirilir.
   */
  undefinedKpis?: { total: number; labels: string[] };
  /** Kurum Sektörel İstihbarat'ta sektör odağını seçti mi? (yoksa ilk kullanım akışına yönlendirilir) */
  sectorFocus?: boolean;
}

export type DataNoticeKind =
  | "no_data"
  | "no_kpi_mapping"
  | "stale_data"
  | "sync_failed"
  | "pipeline_failed"
  | "quality_pending"
  | "kpi_undefined"
  | "sector_focus_missing"
  | "ai_unavailable"
  | "ai_unreachable";

export interface DataNotice {
  kind: DataNoticeKind;
  severity: "critical" | "warning" | "info";
  /** Bildirimin dayandığı sayı veya gün (mesajda kullanılır). */
  value: number | null;
  href: string;
  /** Mesajda kullanılan ek metin (ör. ilk tanımsız metrik adı). */
  subject?: string;
}

/**
 * Bildirim bağlantısının hedef sayfasını kullanabilmek için gereken izin
 * (dashboard-shell gezinme kuralıyla aynı). Yetkisiz rolde bildirim yine
 * gösterilir ama tıklanınca 403 veren sayfaya götürmez.
 */
const NOTICE_LINK_PERMISSION: { prefix: string; permission: Permission }[] = [
  { prefix: "/dashboard/connectors", permission: "ingest_data" },
  { prefix: "/dashboard/data-quality", permission: "ingest_data" },
  { prefix: "/dashboard/kpi", permission: "edit_kpi" },
];

export function canFollowNotice(notice: Pick<DataNotice, "href">, role: string | null | undefined): boolean {
  if (!role) return false;
  const rule = NOTICE_LINK_PERMISSION.find((item) => notice.href.startsWith(item.prefix));
  return rule ? hasPermission(role, rule.permission) : true;
}

export const STALE_DATA_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Saf: veri durumundan yönetici bildirimleri türetir. Hiçbir bildirim
 * uydurulmaz; her biri DataStatus içindeki bir alana dayanır.
 */
export function deriveDataNotices(status: DataStatus | undefined, now: number = Date.now()): DataNotice[] {
  if (!status) return [];
  const notices: DataNotice[] = [];
  const last = status.lastObservationAt ? new Date(status.lastObservationAt).getTime() : NaN;
  if (!Number.isFinite(last)) {
    // Konnektör senkronu başarılı olduysa veri VAR; eksik olan KPI eşlemesidir.
    // "Veri bağlayın" demek yanıltıcı olur (veri sektör araçlarına zaten akıyor).
    if (status.lastSuccessfulSyncAt) {
      notices.push({ kind: "no_kpi_mapping", severity: "info", value: null, href: "/dashboard/connectors" });
    } else {
      notices.push({ kind: "no_data", severity: "warning", value: null, href: "/dashboard/connectors" });
    }
  } else {
    // Ayın ilk günüyle damgalı gözlem o AYIN toplamıdır: yaşı ay sonundan sayılır ve
    // bir sonraki ay kapanmadan (yeni gözlem gelemeyeceği için) eski sayılmaz.
    const observed = new Date(last);
    const monthly = observed.getUTCDate() === 1 && last % DAY_MS === 0;
    const periodEnd = monthly ? Date.UTC(observed.getUTCFullYear(), observed.getUTCMonth() + 1, 1) : last;
    const nextDue = monthly ? Date.UTC(observed.getUTCFullYear(), observed.getUTCMonth() + 2, 1) : last;
    const ageDays = Math.floor((now - periodEnd) / DAY_MS);
    if (Math.floor((now - nextDue) / DAY_MS) >= STALE_DATA_DAYS) {
      notices.push({ kind: "stale_data", severity: "warning", value: ageDays, href: "/dashboard/connectors" });
    }
  }
  if (status.failingConnectors > 0) {
    notices.push({ kind: "sync_failed", severity: "critical", value: status.failingConnectors, href: "/dashboard/connectors" });
  }
  if (status.pipelineFailures > 0) {
    notices.push({ kind: "pipeline_failed", severity: "critical", value: status.pipelineFailures, href: "/dashboard/operations" });
  }
  if (status.pendingQualityIssues > 0) {
    notices.push({ kind: "quality_pending", severity: "info", value: status.pendingQualityIssues, href: "/dashboard/data-quality" });
  }
  const undefinedKpis = status.undefinedKpis;
  if (undefinedKpis && undefinedKpis.total > 0 && undefinedKpis.labels.length > 0) {
    const first = undefinedKpis.labels[0];
    notices.push({
      kind: "kpi_undefined",
      severity: "info",
      value: undefinedKpis.total,
      href: `/dashboard/kpi?define=${encodeURIComponent(first)}`,
      subject: first,
    });
  }
  if (status.sectorFocus === false) {
    notices.push({ kind: "sector_focus_missing", severity: "info", value: null, href: "/dashboard/sector-intel" });
  }
  if (status.ai === "unreachable") {
    notices.push({ kind: "ai_unreachable", severity: "warning", value: null, href: "/dashboard/operations" });
  } else if (status.ai !== "configured") {
    notices.push({ kind: "ai_unavailable", severity: "info", value: null, href: "/dashboard/operations" });
  }
  const rank = { critical: 0, warning: 1, info: 2 } as const;
  return notices.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

function isDataStatus(value: unknown): value is DataStatus {
  if (!isRecord(value)) return false;
  return (
    (value.lastObservationAt === null || typeof value.lastObservationAt === "string") &&
    (value.lastSuccessfulSyncAt === null || typeof value.lastSuccessfulSyncAt === "string") &&
    typeof value.failingConnectors === "number" &&
    typeof value.pipelineFailures === "number" &&
    typeof value.pendingQualityIssues === "number" &&
    (value.sectorFocus === undefined || typeof value.sectorFocus === "boolean") &&
    (value.undefinedKpis === undefined ||
      (isRecord(value.undefinedKpis) &&
        typeof value.undefinedKpis.total === "number" &&
        Array.isArray(value.undefinedKpis.labels) &&
        value.undefinedKpis.labels.every(isString))) &&
    (value.ai === "configured" ||
      value.ai === "not_configured" ||
      value.ai === "deterministic" ||
      value.ai === "unreachable")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || isNumber(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isNumber(value);
}

function isSeverityCounts(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.values(value).every(isNumber);
}

function isBrief(value: unknown): value is Brief {
  return (
    isRecord(value) &&
    isString(value.caseId) &&
    isString(value.currentCondition) &&
    isString(value.businessImpact) &&
    isString(value.nextDevelopment) &&
    isString(value.recommendedAction) &&
    (value.safetyHazards === undefined ||
      (Array.isArray(value.safetyHazards) && value.safetyHazards.every((h) => SAFETY_HAZARDS.includes(h as SafetyHazard)))) &&
    (value.safetyDefect === undefined || typeof value.safetyDefect === "boolean") &&
    (value.confidence === null || isNumber(value.confidence)) &&
    isString(value.confidenceRationale) &&
    Array.isArray(value.topEvidence) &&
    value.topEvidence.every(
      (item) => isRecord(item) && isString(item.fact) && isString(item.reliability)
    )
  );
}

function isCalibrationBucket(value: unknown): value is CalibrationBucket {
  return (
    isRecord(value) &&
    isString(value.key) &&
    isString(value.label) &&
    isNumber(value.min) &&
    isNumber(value.max) &&
    isNumber(value.withOutcome) &&
    isNullableNumber(value.improvedRate) &&
    (value.status === "measured" || value.status === "insufficient_evidence") &&
    (value.direction === null ||
      value.direction === "overconfident" ||
      value.direction === "aligned" ||
      value.direction === "underconfident") &&
    isNullableNumber(value.adjustedConfidence) &&
    isNumber(value.samplesNeeded)
  );
}

function isCalibration(value: unknown): value is CalibrationSummary {
  return (
    isRecord(value) &&
    (value.status === "measured" ||
      value.status === "partial" ||
      value.status === "insufficient_evidence") &&
    isNumber(value.threshold) &&
    Array.isArray(value.buckets) &&
    value.buckets.every(isCalibrationBucket)
  );
}

function isDecision(value: unknown): value is DecisionItem {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.title) &&
    isString(value.severity) &&
    (value.confidence === null || isNumber(value.confidence))
  );
}

function isKpiTitleParts(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.classification === "risk" || value.classification === "opportunity" || value.classification === "unclassified") &&
    isString(value.label) &&
    (value.direction === "above" || value.direction === "below") &&
    typeof value.score === "number" &&
    Number.isFinite(value.score)
  );
}

function isSignal(value: unknown): value is SignalItem {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.title) &&
    isString(value.severity) &&
    (value.kpi === undefined || value.kpi === null || isKpiTitleParts(value.kpi))
  );
}

function isAction(value: unknown): value is ActionItem {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.title) &&
    isString(value.owner) &&
    isString(value.status) &&
    (value.overdue === undefined || typeof value.overdue === "boolean") &&
    (value.overdueDays === undefined || isNullableNumber(value.overdueDays))
  );
}

function isOutcome(value: unknown): value is OutcomeItem {
  return (
    isRecord(value) &&
    isString(value.result) &&
    isString(value.note) &&
    (value.lesson === null || isString(value.lesson))
  );
}

function isOutcomeList(value: unknown): value is OutcomeItem[] {
  return Array.isArray(value) && value.every(isOutcome);
}

/**
 * Sunucudan gelen JSON'un UI'ı çökertmeyecek asgari sözleşmeye uyduğunu
 * doğrular. Eksik/fazla alanlar değil, UI'ın gerçekten okuduğu alanlar.
 */
export function isCommandData(value: unknown): value is CommandData {
  if (!isRecord(value)) return false;
  if (!(value.brief === null || isBrief(value.brief))) return false;
  if (
    value.calibration !== undefined &&
    value.calibration !== null &&
    !isCalibration(value.calibration)
  ) {
    return false;
  }
  if (!Array.isArray(value.decisions) || !value.decisions.every(isDecision)) return false;
  if (!isOptionalNumber(value.decisionsTotal)) return false;
  if (
    !isRecord(value.signals) ||
    !isSeverityCounts(value.signals.bySeverity) ||
    !Array.isArray(value.signals.top) ||
    !value.signals.top.every(isSignal) ||
    !isOptionalNumber(value.signals.total)
  ) {
    return false;
  }
  if (
    value.opportunities !== undefined &&
    (!isRecord(value.opportunities) ||
      !isNumber(value.opportunities.total) ||
      !Array.isArray(value.opportunities.top) ||
      !value.opportunities.top.every(isSignal))
  ) {
    return false;
  }
  if (
    !isRecord(value.actions) ||
    !isSeverityCounts(value.actions.byStatus) ||
    !Array.isArray(value.actions.open) ||
    !value.actions.open.every(isAction) ||
    !isOptionalNumber(value.actions.openTotal) ||
    !isOptionalNumber(value.actions.overdueCount)
  ) {
    return false;
  }
  if (!isOutcomeList(value.outcomes)) return false;
  if (!isOptionalNumber(value.outcomesImprovedTotal)) return false;
  if (value.outcomesWorsened !== undefined && !isOutcomeList(value.outcomesWorsened)) return false;
  if (!isOptionalNumber(value.outcomesWorsenedTotal)) return false;
  if (value.outcomesNonWorsened !== undefined && !isOutcomeList(value.outcomesNonWorsened)) {
    return false;
  }
  if (!isOptionalNumber(value.outcomesNonWorsenedTotal)) return false;
  if (!(value.lastActivityAt === null || isString(value.lastActivityAt))) return false;
  if (value.dataStatus !== undefined && !isDataStatus(value.dataStatus)) return false;
  return true;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type CommandCenterFailureReason = "http" | "network" | "invalid" | "timeout";

export type CommandCenterLoadResult =
  | { ok: true; data: CommandData }
  | { ok: false; reason: CommandCenterFailureReason; status?: number };

export const COMMAND_CENTER_URL = "/api/command-center";
export const COMMAND_CENTER_TIMEOUT_MS = 15_000;

export interface LoadCommandCenterOptions {
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/**
 * Komuta merkezini yükler; HTTP, ağ, geçersiz JSON ve zaman aşımı hatalarını
 * fırlatmak yerine tipli sonuç olarak döndürür. Zaman aşımı, fetch sinyali
 * yok saysa bile promise'in askıda kalmasını engeller.
 */
export async function loadCommandCenter(
  options: LoadCommandCenterOptions = {}
): Promise<CommandCenterLoadResult> {
  const {
    fetchImpl = fetch,
    signal,
    timeoutMs = COMMAND_CENTER_TIMEOUT_MS,
  } = options;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", onExternalAbort, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error("command-center-timeout"));
    }, Math.max(1, timeoutMs));
  });

  try {
    const response = await Promise.race([
      fetchImpl(COMMAND_CENTER_URL, { cache: "no-store", signal: controller.signal }),
      timeout,
    ]);

    if (!response.ok) {
      return { ok: false, reason: "http", status: response.status };
    }

    let payload: unknown;
    try {
      // Gövde okuması da zaman aşımına tabidir: başlıklar gelip gövde
      // askıda kalsa bile yükleme ekranı sonsuza kadar kalmaz.
      payload = await Promise.race([response.json(), timeout]);
    } catch {
      return { ok: false, reason: timedOut ? "timeout" : "invalid" };
    }

    if (timedOut) return { ok: false, reason: "timeout" };
    if (!isCommandData(payload)) return { ok: false, reason: "invalid" };
    return { ok: true, data: payload };
  } catch {
    return { ok: false, reason: timedOut ? "timeout" : "network" };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

export interface ExecutiveOverviewContent {
  brief: Brief | null;
  calibration: CalibrationSummary | null;
}

export function selectExecutiveOverview(data: CommandData): ExecutiveOverviewContent {
  return {
    brief: data.brief,
    calibration: data.calibration ?? null,
  };
}

export interface CriticalIntelligenceContent {
  signals: SignalItem[];
  opportunities: SignalItem[];
  opportunitiesTotal: number;
}

/** Kritik istihbarat kritik/uyarı sinyallerini ve hedef aşan fırsatları sahiplenir. */
export function selectCriticalIntelligence(data: CommandData): CriticalIntelligenceContent {
  const opportunities = data.opportunities?.top ?? [];
  return {
    signals: data.signals.top.filter(
      (signal) => signal.severity === "critical" || signal.severity === "warning"
    ),
    opportunities,
    opportunitiesTotal: data.opportunities?.total ?? opportunities.length,
  };
}

export interface DecisionCenterContent {
  decisions: DecisionItem[];
  decisionsTotal: number;
  outcomes: OutcomeItem[];
  outcomesTotal: number;
}

/**
 * Karar Merkezi açık kararları ve kötüleşmeyen ölçülmüş sonuçları sahiplenir.
 * Kötüleşen sonuçlar Risk Merkezi'ndedir; aynı kayıt iki modülde görünmez.
 */
export function selectDecisionCenter(data: CommandData): DecisionCenterContent {
  const outcomes =
    data.outcomesNonWorsened ??
    data.outcomes.filter((outcome) => outcome.result !== "worsened");
  return {
    decisions: data.decisions,
    decisionsTotal: data.decisionsTotal ?? data.decisions.length,
    outcomes,
    outcomesTotal: data.outcomesNonWorsenedTotal ?? outcomes.length,
  };
}

export interface RiskCenterContent {
  bySeverity: Record<string, number>;
  signalsTotal: number;
  overdueActions: ActionItem[];
  overdueTotal: number;
  worsenedOutcomes: OutcomeItem[];
  worsenedTotal: number;
  /** Skora göre sıralı KPI riskleri (boşsa boş liste; yer tutucu yok). */
  ranked: RiskApiItem[];
  rankedTotal: number;
  rankedAreas: AreaRiskScore[];
}

/** Risk Merkezi risk dağılımını, geciken aksiyonları ve kötüleşen sonuçları sahiplenir. */
export function selectRiskCenter(data: CommandData): RiskCenterContent {
  const bySeverity = data.signals.bySeverity;
  const signalsTotal =
    data.signals.total ??
    Object.values(bySeverity).reduce((sum, value) => sum + value, 0);
  const overdueActions = data.actions.open.filter((action) => action.overdue);
  const worsenedOutcomes =
    data.outcomesWorsened ??
    data.outcomes.filter((outcome) => outcome.result === "worsened");
  return {
    bySeverity,
    signalsTotal,
    overdueActions,
    overdueTotal: data.actions.overdueCount ?? overdueActions.length,
    worsenedOutcomes,
    worsenedTotal: data.outcomesWorsenedTotal ?? worsenedOutcomes.length,
    ranked: data.riskRanking?.items ?? [],
    rankedTotal: data.riskRanking?.total ?? 0,
    rankedAreas: data.riskRanking?.areas ?? [],
  };
}

/**
 * WAI-ARIA tabs klavye matematiği. Ok tuşları başa/sona sarar; Home/End
 * sırasıyla ilk/son sekmeye gider. İlgisiz tuşlar ve boş liste null döner.
 */
export function nextTabIndexForKey(
  key: string,
  currentIndex: number,
  count: number
): number | null {
  if (count <= 0) return null;
  const index = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < count
    ? currentIndex
    : 0;

  switch (key) {
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
