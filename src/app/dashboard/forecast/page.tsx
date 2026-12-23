"use client";

import { MIN_CALIBRATION_EVALUATIONS } from "@/lib/forecast-calibration";
import type { BaselineComparison } from "@/lib/forecasting";
import { clientErrorMessage } from "@/lib/client-error-message";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { pickDefaultForecastLabel } from "@/lib/forecast-default";
import { anomaliesView, loadAnomalies } from "@/lib/forecast-anomalies-load";
import { localizeServerText } from "@/lib/server-text-i18n";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { ExportLink } from "@/components/ExportLink";
import { CostPressurePanel } from "@/components/CostPressurePanel";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";

interface SeriesSource {
  scope: string;
  kind: "org" | "connector";
  sourceLabel: string;
  numericPoints: number;
}

interface LabelRow {
  label: string;
  numericPoints: number;
  totalPoints: number;
  lastAt: string | null;
  forecastable: boolean;
  ambiguous?: boolean;
  sources?: SeriesSource[];
  openSignals?: { critical: number; warning: number };
}

interface ForecastPoint {
  step: number;
  value: number;
  p10: number;
  p90: number;
}

interface BacktestRow {
  model: string;
  mae: number;
  rmse: number;
  mape: number | null;
  points: number;
  params: Record<string, number>;
}

interface AnomalySummary {
  label: string;
  points: number;
  anomalies: { score: number; direction: "above" | "below"; timestamp: string | null }[];
}

interface ForecastData {
  label: string;
  history: { values: number[]; timestamps: string[] };
  forecast: {
    model: string;
    horizon: number;
    points: ForecastPoint[];
    backtest: BacktestRow[];
    selectedMae: number;
    evidence: "low" | "medium" | "high";
    note: string;
    comparison: BaselineComparison;
  } | null;
  intervalAdjustment?: {
    status: "insufficient_evidence" | "applied";
    evaluated: number;
    observedHitRate: number | null;
    targetCoverage: number;
    factor: number;
    note: string;
  };
  adjustedPoints?: ForecastPoint[] | null;
  series?: {
    scope: string | null;
    resolution: "single" | "merged" | "explicit" | "ambiguous" | "empty";
    ambiguous: boolean;
    sources: SeriesSource[];
    mergeContract: { method: string; configIds: string[] } | null;
  };
  insufficientData: boolean;
  minRequired: number;
  provenance: {
    numericPoints: number;
    excludedPoints: number;
    lastAt: string | null;
    engine: string;
    assumptions: string[];
  };
}

const EVIDENCE_LABEL: Record<string, ShellKey> = {
  high: "forecast.evidenceHigh",
  medium: "forecast.evidenceMedium",
  low: "forecast.evidenceLow",
};

const MODEL_LABEL: Record<string, ShellKey> = {
  naive: "forecast.modelNaive",
  ses: "forecast.modelSes",
  "linear-trend": "forecast.modelLinearTrend",
  "moving-average": "forecast.modelMovingAverage",
  ridge: "forecast.modelRidge",
  "seasonal-naive": "forecast.modelSeasonalNaive",
  "seasonal-growth": "forecast.modelSeasonalGrowth",
};

/** Tahmin basit yöntemi geçti mi; gerçekleşen sonuçla yeterince ölçülmediyse "deneysel" yazılır. */
function BaselineNote({ comparison: c, evaluated, locale }: { comparison: BaselineComparison; evaluated: number; locale: Locale }) {
  const name = (model: string) => (MODEL_LABEL[model] ? t(locale, MODEL_LABEL[model]) : model);
  return (
    <div className="mt-2 space-y-1 text-xs text-abys-muted" data-testid="baseline-comparison">
      <p>
        {c.challengerUsed
          ? formatMessage(locale, "forecast.beatsBaseline", { baseline: name(c.baseline), pct: fmt(c.improvementPct ?? 0, locale), won: c.periodsWon, periods: c.periods })
          : formatMessage(locale, "forecast.usesBaseline", { baseline: name(c.baseline) })}
      </p>
      {evaluated < MIN_CALIBRATION_EVALUATIONS && (
        <p>
          <span className="font-semibold text-abys-ink">{t(locale, "forecast.experimental")}</span>{" "}
          {formatMessage(locale, "forecast.experimentalWhy", { done: evaluated, need: MIN_CALIBRATION_EVALUATIONS })}
        </p>
      )}
    </div>
  );
}

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

function formatMessage(
  locale: Locale,
  key: ShellKey,
  values: Record<string, string | number>
): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    t(locale, key)
  );
}

function fmt(n: number, locale: Locale): string {
  return n.toLocaleString(locale === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 2 });
}

function formatObservationTime(value: string | null, locale: Locale): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString(locale);
}

function ForecastEvidencePanel({ data }: { data: ForecastData }) {
  const locale = useLocale();
  const forecast = data.forecast;
  const firstPoint = forecast?.points[0];
  const evidenceLabel = forecast
    ? EVIDENCE_LABEL[forecast.evidence]
      ? t(locale, EVIDENCE_LABEL[forecast.evidence])
      : t(locale, "forecast.evidenceUnknown")
    : null;
  const hasMae = forecast !== null && Number.isFinite(forecast.selectedMae);
  const observationTime = formatObservationTime(data.provenance.lastAt, locale);
  const hasRange = Boolean(firstPoint && Number.isFinite(firstPoint.p10) && Number.isFinite(firstPoint.p90));
  const assumptions = data.provenance.assumptions ?? [];

  return (
    <section aria-labelledby="forecast-evidence-heading" className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
      <h2 id="forecast-evidence-heading" className="text-sm font-semibold text-abys-navy mb-3">
        {t(locale, "forecast.evidenceHeading")}
      </h2>
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg bg-white/70 px-3 py-2">
          <dt className="text-[10px] text-abys-muted">
            {t(locale, "forecast.evidenceLevel")}
          </dt>
          <dd className="mt-0.5 text-sm font-medium text-abys-ink">
            {evidenceLabel ?? t(locale, "forecast.missingInResponse")}
          </dd>
          <dd className="mt-0.5 text-[11px] text-abys-muted">
            {forecast && hasMae
              ? formatMessage(locale, "forecast.backtestMae", { mae: fmt(forecast.selectedMae, locale) })
              : t(locale, "forecast.maeMissing")}
          </dd>
        </div>
        <div className="rounded-lg bg-white/70 px-3 py-2">
          <dt className="text-[10px] text-abys-muted">
            {t(locale, "forecast.dataFreshness")}
          </dt>
          <dd className="mt-0.5 text-sm font-medium text-abys-ink">
            {observationTime ?? t(locale, "forecast.missingInResponse")}
          </dd>
          <dd className="mt-0.5 text-[11px] text-abys-muted">
            {observationTime
              ? t(locale, "forecast.lastObservationTime")
              : t(locale, "forecast.lastObservationMissing")}
          </dd>
        </div>
        <div className="rounded-lg bg-white/70 px-3 py-2">
          <dt className="text-[10px] text-abys-muted">
            {t(locale, "forecast.uncertaintyRange")}
          </dt>
          <dd className="mt-0.5 text-sm font-medium text-abys-ink">
            {firstPoint && hasRange
              ? `${fmt(firstPoint.p10, locale)} – ${fmt(firstPoint.p90, locale)}`
              : t(locale, "forecast.missingInResponse")}
          </dd>
          <dd className="mt-0.5 text-[11px] text-abys-muted">
            {firstPoint && hasRange
              ? t(locale, "forecast.firstPeriodP10P90")
              : t(locale, "forecast.p10P90Missing")}
          </dd>
        </div>
      </dl>
      {!forecast && (
        <p className="mt-3 rounded-lg bg-white/60 px-3 py-2 text-xs text-abys-muted">
          {t(locale, "forecast.insufficientEvidenceBody")}
        </p>
      )}
      <div className="mt-4 pt-3 border-t border-abys-cream-border">
        <p className="text-[10px] text-abys-muted font-semibold mb-1">
          {t(locale, "forecast.assumptionsHeading")}
        </p>
        {assumptions.length > 0 ? (
          <ul className="space-y-0.5 text-xs text-abys-muted">
            {assumptions.map((assumption, index) => (
              <li key={index}>• {localizeServerText(assumption, locale)}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-abys-muted">{t(locale, "forecast.noAssumptions")}</p>
        )}
      </div>
    </section>
  );
}

/** Basit tarih serisi grafiği — geçmiş + tahmin aralığı. */
function SeriesChart({ history, points }: { history: number[]; points: ForecastPoint[] }) {
  const locale = useLocale();
  const all = [
    ...history,
    ...points.flatMap((p) => [p.p10, p.p90]),
  ];
  if (all.length === 0) return null;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max > min ? max - min : 1;
  const width = 640;
  const height = 160;
  const pad = 8;
  const total = history.length + points.length;
  const x = (i: number) => pad + ((width - pad * 2) * i) / Math.max(1, total - 1);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  const histPath = history.map((v, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(v)}`).join(" ");
  const offset = history.length;
  const forecastLine = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(offset + i)},${y(p.value)}`).join(" ");
  const band =
    points.length > 0
      ? [
          ...points.map((p, i) => `${i === 0 ? "M" : "L"}${x(offset + i)},${y(p.p90)}`),
          ...[...points].reverse().map((p, i) => `L${x(offset + points.length - 1 - i)},${y(p.p10)}`),
          "Z",
        ].join(" ")
      : "";

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-40" role="img" aria-label={t(locale, "forecast.chartAria")}>
      {band && <path d={band} className="fill-abys-accent/15" />}
      <path d={histPath} fill="none" className="stroke-abys-navy" strokeWidth={2} />
      {points.length > 0 && (
        <path d={forecastLine} fill="none" className="stroke-abys-accent" strokeWidth={2} strokeDasharray="6 4" />
      )}
    </svg>
  );
}

export default function ForecastPage() {
  const locale = useLocale();
  const [labels, setLabels] = useState<LabelRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedScope, setSelectedScope] = useState<string | null>(null);
  const [data, setData] = useState<ForecastData | null>(null);
  const [alerts, setAlerts] = useState<AnomalySummary[] | null>(null);
  // Başarısız yükleme "erken uyarı yok" gibi gösterilmez.
  const [alertsFailed, setAlertsFailed] = useState(false);
  const [alertsReloadKey, setAlertsReloadKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [signalBusy, setSignalBusy] = useState(false);
  const [signalMessage, setSignalMessage] = useState("");
  const [signalError, setSignalError] = useState("");
  const pickRef = useRef<(label: string) => Promise<void>>(async () => {});
  useEffect(() => {
    pickRef.current = pick;
  });

  useEffect(() => {
    const effectLocale = readLocale();
    let cancelled = false;
    fetch("/api/forecast", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            res.status === 403
              ? t(effectLocale, "forecast.forbidden")
              : formatMessage(effectLocale, "forecast.kpiListLoadFailedHttp", {
                  status: res.status,
                })
          );
        }
        const body = (await res.json()) as { labels: LabelRow[] };
        if (cancelled) return;
        setLabels(body.labels);
        // Boş ekran yerine en kritik tahmin edilebilir KPI varsayılan seçilir;
        // kullanıcı başka seriyi tıklayarak değiştirebilir.
        const preferred = pickDefaultForecastLabel(body.labels);
        if (preferred) void pickRef.current(preferred.label);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            clientErrorMessage(err, t(effectLocale, "forecast.loadFailed"))
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      setAlerts(null);
      setAlertsFailed(false);
      const result = await loadAnomalies(fetch, controller.signal);
      if (controller.signal.aborted || (!result.ok && result.aborted)) return;
      if (result.ok) setAlerts(result.results);
      else setAlertsFailed(true);
    })();
    return () => controller.abort();
  }, [alertsReloadKey]);

  async function persistSignals() {
    setSignalBusy(true);
    setSignalMessage("");
    setSignalError("");
    try {
      const res = await fetch("/api/anomalies", { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(
          body.error ??
            formatMessage(locale, "forecast.signalsFailedHttp", { status: res.status })
        );
      }
      setSignalMessage(
        formatMessage(locale, "forecast.signalsGenerated", {
          generated: body.generated ?? 0,
          existing: body.existing ?? 0,
          cases: body.decisionCases?.generated ?? 0,
        })
      );
    } catch (err) {
      setSignalError(
        clientErrorMessage(err, t(locale, "forecast.signalsFailed"))
      );
    } finally {
      setSignalBusy(false);
    }
  }

  async function pick(label: string, scope: string | null = null) {
    setSelected(label);
    setSelectedScope(scope);
    setLoading(true);
    setError("");
    try {
      const scopeQuery = scope ? `&scope=${encodeURIComponent(scope)}` : "";
      const res = await fetch(`/api/forecast?label=${encodeURIComponent(label)}&horizon=3${scopeQuery}`, {
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(
          body.error ??
            formatMessage(locale, "forecast.forecastLoadFailedHttp", { status: res.status })
        );
      }
      setData(body as ForecastData);
    } catch (err) {
      setError(clientErrorMessage(err, t(locale, "forecast.forecastLoadFailed")));
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <PageHeader
        desc={t(locale, "forecast.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-6xl space-y-6">
        {error && (
          <p role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            {error}
          </p>
        )}

        {labels === null && !error && (
          <p className="text-sm text-abys-muted">{t(locale, "forecast.loading")}</p>
        )}

        {labels && labels.length === 0 && (
          <p className="text-sm text-abys-muted">
            {t(locale, "forecast.noSeries")}{" "}
            <Link href="/dashboard/kpi" className="text-abys-accent hover:underline">
              {t(locale, "forecast.kpiDataLink")}
            </Link>{" "}
            {t(locale, "forecast.noSeriesHelp")}
          </p>
        )}

        {labels && labels.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {labels.map((l) => (
              <button
                key={l.label}
                onClick={() => pick(l.label)}
                className={`text-sm rounded-full px-4 py-2 border transition-colors ${
                  selected === l.label
                    ? "bg-abys-navy text-white border-abys-navy"
                    : "border-abys-ink/15 text-abys-ink hover:bg-white/60"
                }`}
              >
                {l.label}
                <span className="ml-2 text-[11px] opacity-70">
                  {l.ambiguous
                    ? formatMessage(locale, "forecast.sourcesCount", { count: l.sources?.length ?? 0 })
                    : formatMessage(locale, "forecast.seriesNumeric", { count: l.numericPoints })}
                </span>
              </button>
            ))}
          </div>
        )}

        {anomaliesView(alerts, alertsFailed) === "failed" && (
          <div role="alert" className="rounded-xl border border-abys-critical/30 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            <p>{t(locale, "forecast.anomaliesLoadFailed")}</p>
            <button
              type="button"
              onClick={() => setAlertsReloadKey((k) => k + 1)}
              className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60"
            >
              {t(locale, "forecast.retry")}
            </button>
          </div>
        )}
        {anomaliesView(alerts, alertsFailed) === "alerts" && alerts && (
          <div className="rounded-xl border border-abys-critical/30 bg-abys-critical-soft px-4 py-3">
            <p className="text-xs text-abys-critical font-semibold mb-1">
              {t(locale, "forecast.earlyWarning")
                .replace("{count}", String(alerts.length))
                }
            </p>
            <ul className="space-y-0.5">
              {alerts.map((a) => {
                const last = a.anomalies[a.anomalies.length - 1];
                return (
                  <li key={a.label} className="text-xs text-abys-ink">
                    <span className="font-medium">{a.label}</span> ·{" "}
                    {formatMessage(locale, "forecast.anomalyScore", { score: fmt(last.score, locale) })} (
                    {last.direction === "above"
                      ? t(locale, "forecast.above")
                      : t(locale, "forecast.below")}) ·{" "}
                    {last.timestamp ? new Date(last.timestamp).toLocaleDateString(locale) : "—"}
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] text-abys-muted mt-1">
              {t(locale, "forecast.medianMadNote")}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                onClick={() => void persistSignals()}
                disabled={signalBusy}
                className="text-xs rounded-full border border-abys-critical px-3 py-1 text-abys-critical hover:bg-white/50 disabled:opacity-40"
              >
                {signalBusy
                  ? t(locale, "forecast.persistingSignals")
                  : t(locale, "forecast.persistSignals")}
              </button>
              {signalMessage && (
                <span className="text-[11px] text-abys-muted">{signalMessage}</span>
              )}
              {signalError && (
                <span className="text-[11px] text-abys-critical">{signalError}</span>
              )}
            </div>
          </div>
        )}

        {loading && (
          <p className="text-sm text-abys-muted" role="status">
            {t(locale, "forecast.calculating")}
          </p>
        )}

        {data && !loading && (
          <div className="space-y-4">
            <ForecastEvidencePanel data={data} />

            <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <p className="text-sm font-medium text-abys-ink">{data.label}</p>
                {data.forecast && (
                  <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-abys-muted">
                    {formatMessage(locale, "forecast.evidenceMae", {
                      evidence: EVIDENCE_LABEL[data.forecast.evidence]
                        ? t(locale, EVIDENCE_LABEL[data.forecast.evidence])
                        : t(locale, "forecast.evidenceUnknown"),
                      mae: fmt(data.forecast.selectedMae, locale),
                    })}
                  </span>
                )}
              </div>

              {data.series && data.series.sources.filter((source) => source.kind === "connector").length > 1 && (
                <div className="mb-3" data-testid="series-scope">
                  <p className="text-[11px] text-abys-muted mb-1">{t(locale, "forecast.sourceScope")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      ...(data.series.mergeContract
                        ? [{ scope: null as string | null, text: t(locale, "forecast.sourceMerged") }]
                        : []),
                      ...data.series.sources.map((source) => ({
                        scope: source.scope as string | null,
                        text: `${source.kind === "org" ? t(locale, "forecast.sourceOrg") : source.sourceLabel} · ${source.numericPoints}`,
                      })),
                    ].map((option) => (
                      <button
                        key={option.scope ?? "default"}
                        onClick={() => pick(data.label, option.scope)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                          selectedScope === option.scope
                            ? "bg-abys-navy text-white border-abys-navy"
                            : "border-abys-ink/15 text-abys-ink hover:bg-white/60"
                        }`}
                      >
                        {option.text}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {data.series?.ambiguous ? (
                <p className="text-sm text-abys-muted" data-testid="ambiguous-sources">
                  {t(locale, "forecast.ambiguousSources")}
                </p>
              ) : data.insufficientData || !data.forecast ? (
                <p className="text-sm text-abys-muted">
                  {formatMessage(locale, "forecast.insufficientData", {
                    min: data.minRequired,
                    current: data.provenance.numericPoints,
                  })}{" "}
                  <Link href="/dashboard/kpi" className="text-abys-accent hover:underline">
                    {t(locale, "forecast.addMissingHistory")}
                  </Link>
                </p>
              ) : (
                <>
                  <SeriesChart
                    history={data.history.values}
                    points={data.adjustedPoints ?? data.forecast.points}
                  />
                  {data.intervalAdjustment?.status === "applied" && (
                    <p className="text-[11px] text-abys-warning mt-1" data-testid="interval-adjustment">
                      {formatMessage(locale, "forecast.intervalAdjusted", {
                        factor: data.intervalAdjustment.factor,
                      })}{" "}
                      {data.intervalAdjustment.note}
                    </p>
                  )}
                  <p className="text-xs text-abys-muted mt-1">
                    {t(locale, "forecast.selectedModel")}:{" "}
                    <span className="text-abys-ink">{MODEL_LABEL[data.forecast.model] ? t(locale, MODEL_LABEL[data.forecast.model]) : data.forecast.model}</span>
                    {data.forecast.model === "ses" && ` (α=${data.forecast.backtest.find((b) => b.model === "ses")?.params.alpha ?? "-"})`}
                  </p>
                  <BaselineNote comparison={data.forecast.comparison} evaluated={data.intervalAdjustment?.evaluated ?? 0} locale={locale} />

                  <div className="grid grid-cols-3 gap-3 mt-4">
                    {(data.adjustedPoints ?? data.forecast.points).map((p) => (
                      <div key={p.step} className="rounded-lg bg-white/70 px-3 py-2">
                        <p className="text-[11px] text-abys-muted">
                          {formatMessage(locale, "forecast.period", { step: p.step })}
                        </p>
                        <p className="font-mono text-lg text-abys-navy">{fmt(p.value, locale)}</p>
                        <p className="text-[11px] text-abys-muted">
                          P10–P90: {fmt(p.p10, locale)} – {fmt(p.p90, locale)}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {data.forecast && <ForecastSnapshotPanel label={data.label} scope={selectedScope} />}

            {data.forecast && (
              <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <p className="text-sm font-semibold text-abys-navy mb-2">
                  {t(locale, "forecast.modelComparisonHeading")}
                </p>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-abys-muted">
                      <th className="py-1 font-medium">{t(locale, "forecast.tableModel")}</th>
                      <th className="py-1 font-medium">{t(locale, "forecast.tableMae")}</th>
                      <th className="py-1 font-medium">{t(locale, "forecast.tableRmse")}</th>
                      <th className="py-1 font-medium">{t(locale, "forecast.tableMape")}</th>
                      <th className="py-1 font-medium">{t(locale, "forecast.tablePoints")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.forecast.backtest.map((b) => (
                      <tr key={b.model} className={b.model === data.forecast?.model ? "text-abys-navy font-medium" : "text-abys-ink"}>
                        <td className="py-1">
                          {MODEL_LABEL[b.model] ? t(locale, MODEL_LABEL[b.model]) : b.model}
                        </td>
                        <td className="py-1 font-mono">{fmt(b.mae, locale)}</td>
                        <td className="py-1 font-mono">{fmt(b.rmse, locale)}</td>
                        <td className="py-1 font-mono">{b.mape === null ? "—" : `${Math.round(b.mape * 100)}%`}</td>
                        <td className="py-1 font-mono">{b.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-[11px] text-abys-muted mt-3">{data.forecast.note}</p>
              </div>
            )}

            <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 text-xs text-abys-muted space-y-1">
              <p className="text-[11px] font-semibold">
                {t(locale, "forecast.provenanceHeading")}
              </p>
              <p>{formatMessage(locale, "forecast.engine", { engine: data.provenance.engine })}</p>
              <p>
                {formatMessage(locale, "forecast.observations", {
                  used: data.provenance.numericPoints,
                  excluded: data.provenance.excludedPoints,
                })}
              </p>
            </div>
          </div>
        )}

        <CostPressurePanel locale={locale} />
      </div>
    </div>
  );
}

interface SnapshotRow {
  id: string;
  model: string;
  p10: number;
  p50: number;
  p90: number;
  createdAt: string;
  createdBy: string;
  evaluation: {
    status: "pending" | "evaluated" | "scope_mismatch";
    actual: number | null;
    insideRange: boolean | null;
    absError: number | null;
  };
  sourceScope?: {
    seriesScope: string | null;
    check: string;
    actualSource: { scope: string; sourceLabel: string } | null;
    detail: string | null;
  };
}

interface SnapshotSummary {
  total: number;
  evaluated: number;
  pending: number;
  scopeMismatch?: number;
  hits: number;
  misses: number;
  hitRate: number | null;
  meanAbsError: number | null;
}

function ForecastSnapshotPanel({ label, scope }: { label: string; scope: string | null }) {
  const locale = useLocale();
  const [snapshots, setSnapshots] = useState<SnapshotRow[]>([]);
  const [summary, setSummary] = useState<SnapshotSummary | null>(null);
  const [retention, setRetention] = useState<{
    total: number;
    archiveCount: number;
    policy: { maxAgeDays: number; maxPerLabel: number };
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  async function load() {
    const res = await fetch(`/api/forecast/snapshots?label=${encodeURIComponent(label)}`, { cache: "no-store" });
    if (!res.ok) throw new Error(t(locale, "forecast.loadFailed"));
    const body: unknown = await res.json();
    if (!body || typeof body !== "object" || !("snapshots" in body) || !Array.isArray(body.snapshots) || !("summary" in body) || !body.summary) {
      throw new Error(t(locale, "forecast.loadFailed"));
    }
    setSnapshots(body.snapshots as SnapshotRow[]);
    setSummary(body.summary as SnapshotSummary);
    setError("");
  }

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/forecast/snapshots?label=${encodeURIComponent(label)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(t(locale, "forecast.loadFailed"));
        const body: unknown = await res.json();
        if (!body || typeof body !== "object" || !("snapshots" in body) || !Array.isArray(body.snapshots) || !("summary" in body) || !body.summary) {
          throw new Error(t(locale, "forecast.loadFailed"));
        }
        return body as { snapshots: SnapshotRow[]; summary: SnapshotSummary };
      })
      .then((body) => {
        if (cancelled) return;
        setSnapshots(body.snapshots);
        setSummary(body.summary);
        setError("");
      })
      .catch(() => {
        if (!cancelled) setError(t(locale, "forecast.loadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [label, locale]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/forecast/snapshots/retention", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Retention policy unavailable");
        const body: unknown = await res.json();
        if (!body || typeof body !== "object" || !("policy" in body) || !body.policy) throw new Error("Invalid retention response");
        return body as { total?: number; archiveCount?: number; policy: { maxAgeDays: number; maxPerLabel: number } };
      })
      .then((body) => {
        if (cancelled) return;
        setRetention({
          total: body.total ?? 0,
          archiveCount: body.archiveCount ?? 0,
          policy: body.policy,
        });
      })
      .catch(() => {
        if (!cancelled) setError(t(locale, "forecast.loadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNote("");
    try {
      const res = await fetch("/api/forecast/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scope ? { label, scope } : { label }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? t(locale, "forecast.snapshotSaveFailed"));
      }
      setNote(t(locale, "forecast.snapshotSaved"));
      await load();
    } catch (err) {
      setError(clientErrorMessage(err, t(locale, "forecast.snapshotSaveFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-sm font-semibold text-abys-navy">
          {t(locale, "forecast.calibrationHeading")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {summary && summary.total > 0 && (
            <ExportLink
              href={`/api/forecast/snapshots/export?label=${encodeURIComponent(label)}`}
              label={t(locale, "forecast.exportCsv")}
            />
          )}
          <button
            onClick={save}
            disabled={busy}
            className="text-xs rounded-full border border-abys-navy/25 text-abys-navy px-3 py-1.5 hover:bg-white/60 disabled:opacity-50"
          >
            {busy ? t(locale, "forecast.saving") : t(locale, "forecast.saveSnapshot")}
          </button>
        </div>
      </div>
      <p className="text-[11px] text-abys-muted">
        {t(locale, "forecast.calibrationDescription")}
      </p>
      {error && <p className="mt-2 text-xs text-abys-critical">{error}</p>}
      {note && <p className="mt-2 text-xs text-abys-healthy">{note}</p>}
      {summary && summary.total > 0 && (
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2">
            <p className="text-abys-muted">{t(locale, "forecast.measured")}</p>
            <p className="mt-1 font-semibold text-abys-ink">
              {summary.evaluated}/{summary.total}
            </p>
            <p className="text-[11px] text-abys-muted">
              {formatMessage(locale, "forecast.pendingCount", { count: summary.pending })}
            </p>
            {(summary.scopeMismatch ?? 0) > 0 && (
              <p className="text-[11px] text-abys-critical" data-testid="snapshot-scope-mismatch-count">
                {formatMessage(locale, "forecast.scopeMismatchCount", { count: summary.scopeMismatch ?? 0 })}
              </p>
            )}
          </div>
          <div className="rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2">
            <p className="text-abys-muted">{t(locale, "forecast.rangeHit")}</p>
            <p className="mt-1 font-semibold text-abys-ink">
              {summary.hitRate === null ? "—" : `%${Math.round(summary.hitRate * 100)}`}
            </p>
            <p className="text-[11px] text-abys-muted">
              {formatMessage(locale, "forecast.hitsMisses", {
                hits: summary.hits,
                misses: summary.misses,
              })}
            </p>
          </div>
          <div className="rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2">
            <p className="text-abys-muted">{t(locale, "forecast.meanAbsError")}</p>
            <p className="mt-1 font-semibold text-abys-ink">
              {summary.meanAbsError === null ? "—" : fmt(summary.meanAbsError, locale)}
            </p>
          </div>
          <div className="rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2">
            <p className="text-abys-muted">{t(locale, "forecast.lastRecord")}</p>
            <p className="mt-1 font-semibold text-abys-ink">
              {snapshots[0] ? new Date(snapshots[0].createdAt).toLocaleDateString(locale) : "—"}
            </p>
          </div>
        </div>
      )}
      {snapshots.length > 0 && (
        <ul className="mt-3 space-y-1 text-[11px] list-none p-0 m-0">
          {snapshots.slice(0, 5).map((snap) => (
            <li key={snap.id} className="flex flex-wrap items-center gap-2 text-abys-muted">
              <span className="text-abys-ink">
                {new Date(snap.createdAt).toLocaleDateString(locale)}
              </span>
              <span>
                P10–P90 {fmt(snap.p10, locale)} – {fmt(snap.p90, locale)}
              </span>
              {snap.evaluation.status === "evaluated" ? (
                <span className={snap.evaluation.insideRange ? "text-abys-healthy" : "text-abys-critical"}>
                  {formatMessage(locale, "forecast.actual", {
                    value: fmt(snap.evaluation.actual ?? 0, locale),
                  })}{" "}
                  ·{" "}
                  {snap.evaluation.insideRange
                    ? t(locale, "forecast.insideRange")
                    : t(locale, "forecast.outsideRange")}
                  {snap.evaluation.absError !== null &&
                    ` · ${formatMessage(locale, "forecast.absError", {
                      value: fmt(snap.evaluation.absError, locale),
                    })}`}
                </span>
              ) : snap.evaluation.status === "scope_mismatch" ? (
                <span className="text-abys-critical" title={snap.sourceScope?.detail ?? undefined}>
                  {snap.sourceScope?.actualSource
                    ? formatMessage(locale, "forecast.scopeMismatchOtherSource", {
                        source: snap.sourceScope.actualSource.sourceLabel,
                      })
                    : snap.sourceScope?.check === "merge_contract_changed"
                      ? t(locale, "forecast.scopeMismatchContract")
                      : t(locale, "forecast.scopeMismatchLegacy")}
                </span>
              ) : (
                <span>{t(locale, "forecast.evaluationPending")}</span>
              )}
              {snap.sourceScope?.seriesScope && snap.sourceScope.seriesScope !== "org" && (
                <span>
                  {formatMessage(locale, "forecast.snapshotScope", {
                    scope:
                      snap.sourceScope.seriesScope === "merged"
                        ? t(locale, "forecast.sourceMerged")
                        : snap.sourceScope.seriesScope.slice(0, 18),
                  })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {summary && summary.total === 0 && (
        <p className="mt-2 text-xs text-abys-muted">{t(locale, "forecast.noSnapshots")}</p>
      )}
      {retention && (
        <p className="mt-2 text-[11px] text-abys-muted">
          {formatMessage(locale, "forecast.retentionPolicy", {
            maxAgeDays: retention.policy.maxAgeDays,
            maxPerLabel: retention.policy.maxPerLabel,
            total: retention.total,
            archive:
              retention.archiveCount === 0
                ? t(locale, "forecast.noArchiveCandidates")
                : formatMessage(locale, "forecast.archiveCandidates", {
                    count: retention.archiveCount,
                  }),
          })}
        </p>
      )}
    </div>
  );
}
