import { ANOMALY_MAX_SCORE } from "@/lib/anomaly";
import { t, type Locale, type ShellKey } from "@/lib/i18n";

/** KPI sinyal başlığının dilden bağımsız parçaları (signals.payload'dan). */
export interface KpiTitleParts {
  classification: "risk" | "opportunity" | "unclassified";
  label: string;
  direction: "above" | "below";
  score: number;
}

/** Yükten KPI başlık parçalarını güvenle çıkarır; eksik/geçersizse null. */
export function kpiTitleParts(payload: Record<string, unknown> | null | undefined): KpiTitleParts | null {
  if (!payload) return null;
  const { kind, classification, label, direction } = payload as Record<string, unknown>;
  const score = typeof payload.score === "number" ? payload.score : Number(payload.score);
  if (kind !== "kpi_anomaly" && kind !== "kpi_opportunity") return null;
  if (classification !== "risk" && classification !== "opportunity" && classification !== "unclassified") return null;
  if (typeof label !== "string" || label.length === 0) return null;
  if (direction !== "above" && direction !== "below") return null;
  if (!Number.isFinite(score)) return null;
  // Eski sürümün sakladığı dev skorlar da üst sınırla gösterilir.
  return { classification, label, direction, score: Math.min(ANOMALY_MAX_SCORE, score) };
}

/**
 * Başlık veritabanında Türkçe saklanır; KPI sinyalinde kullanıcının dilinde
 * yeniden kurulur. Türkçe çıktı saklanan başlıkla aynıdır.
 */
export function kpiSignalTitle(locale: Locale, parts: KpiTitleParts): string {
  return t(locale, `alerts.kpi.title.${parts.classification}` as ShellKey, {
    label: parts.label,
    direction: t(locale, parts.direction === "below" ? "alerts.kpi.dirBelow" : "alerts.kpi.dirAbove"),
    // Motorun sakladığı başlıkla aynı biçim (TR: virgül, 1 ondalık); EN: nokta.
    score: Number.isFinite(Number(parts.score))
      ? Number(parts.score).toLocaleString(locale === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: 1 })
      : parts.score,
  });
}
