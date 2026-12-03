import { t, type Locale, type ShellKey } from "@/lib/i18n";
import { getSector } from "@/lib/sectors";
import type { RiskApiItem, RiskApiSignal, RiskEvidenceLink } from "@/lib/risk/response";

/**
 * Risk Merkezi görünüm yardımcıları. Saf biçimleme/yönlendirme; iş sayısı
 * hesaplamaz (skorlar motordan gelir, burada yalnızca gösterim için kıstırılır).
 */

export const RISK_API_PATH = "/api/risk";

export type RiskLoadState =
  | { status: "loading" }
  | { status: "unauthorized" }
  | { status: "forbidden" }
  | { status: "error" }
  | { status: "ready" };

/** HTTP durumunu ekran durumuna çevirir. */
export function loadStateFromStatus(status: number): RiskLoadState {
  if (status === 401) return { status: "unauthorized" };
  if (status === 403) return { status: "forbidden" };
  if (status >= 200 && status < 300) return { status: "ready" };
  return { status: "error" };
}

/** Çubuk genişliği (%) — yalnızca 0–100 aralığına kıstırma. */
export function scoreBarPercent(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, score));
}

export function formatScore(score: number, locale: string): string {
  if (!Number.isFinite(score)) return "—";
  return score.toLocaleString(locale, { maximumFractionDigits: 1 });
}

export function severityKey(severity: string): ShellKey {
  const known = severity === "critical" || severity === "warning" || severity === "info";
  return (known ? `alerts.severity.${severity}` : "alerts.severity.warning") as ShellKey;
}

export function severityColors(severity: string): { color: string; soft: string } {
  const s = severity === "critical" || severity === "info" ? severity : "warning";
  return { color: `var(--abys-${s})`, soft: `var(--abys-${s}-soft)` };
}

export function kindKey(kind: string): ShellKey | null {
  switch (kind) {
    case "threshold":
    case "trend":
    case "anomaly":
    case "forecast_breach":
    case "kpi_anomaly":
      return `risk.kind.${kind}` as ShellKey;
    default:
      return null;
  }
}

/** Kalemin sinyal türleri (tekrarsız, ilk görülme sırası). */
export function uniqueKinds(item: RiskApiItem): string[] {
  return [...new Set(item.signals.map((s) => s.kind))];
}

/** Tahmin sinyallerinden en yakın eşik aşımı günü (varsa). */
export function nearestDaysToBreach(item: RiskApiItem): number | null {
  const days = item.signals
    .filter((s) => s.kind === "forecast_breach" && s.daysToBreach !== null)
    .map((s) => s.daysToBreach as number);
  return days.length ? Math.min(...days) : null;
}

export function signalHorizon(signal: RiskApiSignal): number | null {
  return signal.horizonDays ?? null;
}

/** Kanıt bağlantısı: sinyal → uyarılar, karar vakası → iz sayfası; diğerleri referanstır. */
export function evidenceHref(link: RiskEvidenceLink): string | null {
  if (link.type === "signal") return "/dashboard/alerts";
  if (link.type === "decision_case") return `/dashboard/decision-ledger/${encodeURIComponent(link.id)}`;
  return null;
}

export function evidenceLabelKey(type: RiskEvidenceLink["type"]): ShellKey {
  switch (type) {
    case "dataset":
      return "risk.dataset";
    case "observation":
      return "risk.observation";
    case "decision_case":
      return "risk.openCase";
    default:
      return "risk.signals";
  }
}

export function caseHref(caseId: string | null): string | null {
  return caseId ? `/dashboard/decision-ledger/${encodeURIComponent(caseId)}` : null;
}

/** Alanları skora göre azalan sıralar (API zaten sıralı verir; savunmacı). */
export function sortAreas<T extends { score: number; areaId: string }>(areas: T[]): T[] {
  return [...areas].sort((a, b) => b.score - a.score || a.areaId.localeCompare(b.areaId));
}

/** Alan (sektör) kimliğinin görünen adı; "other" ham kimlik olarak gösterilmez. */
export function areaLabel(areaId: string, locale: Locale): string {
  if (!areaId || areaId === "other") return t(locale, "risk.area.general");
  return getSector(areaId)?.label ?? areaId;
}

/** Skor açıklaması bileşenlerden yerel dilde üretilir (sunucu metni Türkçedir). */
export function explanationText(item: RiskApiItem, locale: Locale): string {
  const top = item.signals.find((s) => s.signalId === item.topSignalId) ?? item.signals[0];
  const key = top ? kindKey(top.kind) : null;
  const c = item.components;
  const factor = (n: number) =>
    Number.isFinite(n) ? n.toLocaleString(locale, { maximumFractionDigits: 2 }) : "—";
  return t(locale, item.signals.length === 1 ? "risk.explanationSingle" : "risk.explanation", {
    score: formatScore(c.score, locale),
    severity: factor(c.severityWeight),
    confidence: factor(c.confidence),
    imminence: factor(c.imminence),
    impact: factor(c.impact),
    kind: key ? t(locale, key) : top?.kind ?? "—",
    count: item.signals.length,
  });
}

export const RISK_LIMIT_KEYS: ShellKey[] = ["risk.limit.ordering", "risk.limit.causal"];
