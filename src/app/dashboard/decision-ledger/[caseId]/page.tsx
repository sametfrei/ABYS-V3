"use client";

import Link from "next/link";
import { use, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { PageHeader } from "@/components/PageHeader";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";
import type { DecisionTrace } from "@/lib/trace/assemble";
import { KPI_OUTCOME_METHOD_TR } from "@/lib/kpi-outcome-measurement";
import { fmtNum, localizeServerText } from "@/lib/server-text-i18n";

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

function fmtDate(value: string | null, locale: Locale): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString(locale);
}

/**
 * Yalnızca tarih taşıyan gözlemler (UTC gece yarısı) saat dilimine kaydırılıp
 * "03:00" gibi sahte bir saatle gösterilmez; tarih olarak gösterilir.
 */
function fmtObserved(value: string | null, locale: Locale): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const dateOnly =
    d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  return dateOnly ? d.toLocaleDateString(locale, { timeZone: "UTC" }) : d.toLocaleString(locale);
}

/** Yüzde etiketi: TR "%-51,9", EN "-51.9%". */
function pctLabel(value: number, locale: Locale): string {
  const v = fmtPct(value, locale);
  return locale === "tr" ? `%${v}` : `${v}%`;
}

function fmtPct(value: number, locale: Locale): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 1, signDisplay: "exceptZero" });
}

const DATASET_LABEL_KEYS: Record<string, ShellKey> = {
  "Manuel KPI girişi": "trace.f.manualDataset",
  "KPI dosya yüklemesi": "trace.f.fileDataset",
};

function lookup(locale: Locale, prefix: string, value: string | null): string {
  if (!value) return "—";
  const key = `${prefix}.${value}` as ShellKey;
  const text = t(locale, key);
  return text === key ? value : text;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-abys-muted">{label}</dt>
      <dd className="text-xs text-abys-ink break-words m-0">{children}</dd>
    </div>
  );
}

function Step({
  title,
  missingText,
  children,
}: {
  title: string;
  missingText: string | null;
  children?: ReactNode;
}) {
  return (
    <li className="rounded-xl border border-abys-cream-border bg-white/50 px-4 py-3">
      <h2 className="text-sm font-semibold text-abys-ink m-0">{title}</h2>
      {missingText ? (
        <p className="mt-1 text-xs text-abys-muted" role="note">
          {missingText}
        </p>
      ) : (
        <div className="mt-2">{children}</div>
      )}
    </li>
  );
}

/** Karar izi: veri → sinyal → tahmin → vaka → karar → aksiyon → sonuç → kalibrasyon. Salt okunur. */
export default function DecisionTracePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = use(params);
  const locale = useLocale();
  const [trace, setTrace] = useState<DecisionTrace | null>(null);
  const [error, setError] = useState<"notFound" | "loadFailed" | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/trace/${encodeURIComponent(caseId)}`, { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) setError(res.status === 404 ? "notFound" : "loadFailed");
          return;
        }
        const body = (await res.json()) as { trace?: DecisionTrace };
        if (!cancelled) setTrace(body.trace ?? null);
      } catch {
        if (!cancelled) setError("loadFailed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [caseId]);

  const miss = (step: { status: string; reason: string | null }) =>
    step.status === "missing" && step.reason ? lookup(locale, "trace.missing", step.reason) : null;

  const s = trace?.steps;
  const plan = s?.decision.data?.measurementPlan ?? null;

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "trace.eyebrow")}
        title={t(locale, "trace.title")}
        desc={t(locale, "trace.subtitle")}
      />
      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-4xl">
        <p className="mb-4 text-xs">
          <Link href="/dashboard/decision-ledger" className="text-abys-ink underline">
            {t(locale, "trace.back")}
          </Link>
        </p>
        {error ? (
          <p className="text-sm text-abys-muted" role="alert">
            {t(locale, `trace.${error}` as ShellKey)}
          </p>
        ) : !trace || !s ? (
          <p className="text-sm text-abys-muted" role="status">
            {t(locale, "trace.loading")}
          </p>
        ) : (
          <>
            <p className="mb-3 text-xs text-abys-muted" role="status">
              {trace.missingSteps.length === 0
                ? t(locale, "trace.summaryComplete")
                : t(locale, "trace.summaryMissing").replace(
                    "{steps}",
                    trace.missingSteps.map((k) => t(locale, `trace.step.${k}` as ShellKey)).join(", ")
                  )}
            </p>
            <ol className="space-y-2 list-none p-0 m-0">
              <Step title={t(locale, "trace.step.data")} missingText={miss(s.data)}>
                <ul className="list-none p-0 m-0 space-y-1 text-xs text-abys-ink">
                  {s.data.data?.datasets.map((d) => (
                    <li key={d.id}>
                      {t(locale, "trace.f.dataset")}:{" "}
                      {DATASET_LABEL_KEYS[d.sourceLabel] ? t(locale, DATASET_LABEL_KEYS[d.sourceLabel]) : d.sourceLabel} <code>{d.id}</code> ·{" "}
                      {fmtDate(d.createdAt, locale)}
                    </li>
                  ))}
                  {s.data.data?.observations.map((o) => (
                    <li key={o.id}>
                      {t(locale, "trace.f.observation")}: {o.label} = {o.value} <code>{o.id}</code> ·{" "}
                      {fmtObserved(o.createdAt, locale)}
                    </li>
                  ))}
                </ul>
              </Step>
              <Step title={t(locale, "trace.step.signals")} missingText={miss(s.signals)}>
                <ul className="list-none p-0 m-0 space-y-1 text-xs text-abys-ink">
                  {s.signals.data?.signals.map((sg) => (
                    <li key={sg.id}>
                      {localizeServerText(sg.title, locale)} · {lookup(locale, "trace.sev", sg.severity)} · {lookup(locale, "trace.st", sg.status)} <code>{sg.id}</code>
                      {sg.observationId && (
                        <>
                          {" "}
                          · {t(locale, "trace.f.observation")} <code>{sg.observationId}</code>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </Step>
              <Step title={t(locale, "trace.step.forecast")} missingText={miss(s.forecast)}>
                {s.forecast.data && (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
                    <Field label={t(locale, "trace.f.id")}>
                      <code>{s.forecast.data.id}</code>
                    </Field>
                    <Field label={t(locale, "trace.f.model")}>{s.forecast.data.model}</Field>
                    <Field label={t(locale, "trace.f.horizon")}>{s.forecast.data.horizon}</Field>
                    <Field label={t(locale, "trace.f.range")}>
                      {fmtNum(s.forecast.data.p10, locale)} / {fmtNum(s.forecast.data.p50, locale)} / {fmtNum(s.forecast.data.p90, locale)}
                    </Field>
                    <Field label={t(locale, "trace.f.at")}>
                      {fmtDate(s.forecast.data.createdAt, locale)}
                    </Field>
                    <p className="col-span-full text-[11px] text-abys-muted m-0">
                      {t(locale, "trace.f.linkNote")}
                    </p>
                  </dl>
                )}
              </Step>
              <Step title={t(locale, "trace.step.case")} missingText={miss(s.case)}>
                {s.case.data && (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
                    <Field label={t(locale, "trace.f.id")}>
                      <code>{s.case.data.id}</code> · {localizeServerText(s.case.data.title, locale)}
                    </Field>
                    <Field label={t(locale, "trace.f.severity")}>{lookup(locale, "trace.sev", s.case.data.severity)}</Field>
                    <Field label={t(locale, "trace.f.status")}>{lookup(locale, "trace.st", s.case.data.status)}</Field>
                    <Field label={t(locale, "trace.f.rawConfidence")}>
                      {s.case.data.rawConfidence ?? t(locale, "trace.f.rawUnknown")}
                    </Field>
                    <Field label={t(locale, "trace.f.confidence")}>{s.case.data.confidence}</Field>
                    <Field label={t(locale, "trace.f.at")}>{fmtDate(s.case.data.createdAt, locale)}</Field>
                  </dl>
                )}
              </Step>
              <Step title={t(locale, "trace.step.decision")} missingText={miss(s.decision)}>
                {s.decision.data && (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
                    <Field label={t(locale, "trace.f.id")}>
                      <code>{s.decision.data.id}</code>
                    </Field>
                    <Field label={t(locale, "trace.f.choice")}>
                      {lookup(locale, "trace.choice", s.decision.data.choice)}
                    </Field>
                    <Field label={t(locale, "trace.f.decidedBy")}>{s.decision.data.decidedBy}</Field>
                    <Field label={t(locale, "trace.f.at")}>
                      {fmtDate(s.decision.data.approvedAt ?? s.decision.data.createdAt, locale)}
                    </Field>
                    {plan && (
                      <>
                        <Field label={t(locale, "trace.f.kpi")}>{plan.kpiLabel ?? "—"}</Field>
                        <Field label={t(locale, "trace.f.baseline")}>
                          {plan.baseline ? (
                            <>
                              {plan.baseline.value} · {fmtObserved(plan.baseline.observedAt, locale)}
                              {plan.baseline.observationId && (
                                <>
                                  {" "}
                                  <code>{plan.baseline.observationId}</code>
                                </>
                              )}
                            </>
                          ) : (
                            lookup(locale, "trace.missing", "plan_awaiting_baseline")
                          )}
                        </Field>
                        <Field label={t(locale, "trace.f.direction")}>
                          {lookup(locale, "trace.dir", plan.direction)}
                        </Field>
                        <Field label={t(locale, "trace.f.measureAfter")}>
                          {fmtDate(plan.measureAfter, locale)}
                        </Field>
                      </>
                    )}
                    {s.decision.data.planReason && (
                      <p className="col-span-full text-xs text-abys-muted m-0" role="note">
                        {lookup(locale, "trace.missing", s.decision.data.planReason)}
                      </p>
                    )}
                  </dl>
                )}
              </Step>
              <Step title={t(locale, "trace.step.action")} missingText={miss(s.action)}>
                {s.action.data && (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
                    <Field label={t(locale, "trace.f.id")}>
                      <code>{s.action.data.id}</code> · {localizeServerText(s.action.data.title, locale)}
                    </Field>
                    <Field label={t(locale, "trace.f.status")}>{lookup(locale, "trace.st", s.action.data.status)}</Field>
                    <Field label={t(locale, "trace.f.owner")}>{s.action.data.owner}</Field>
                    <Field label={t(locale, "trace.f.dueAt")}>{fmtDate(s.action.data.dueAt, locale)}</Field>
                  </dl>
                )}
              </Step>
              {trace.interim && (
                <Step title={t(locale, "trace.step.interim")} missingText={null}>
                  {trace.interim.status === "ready" ? (
                    <div className="space-y-2" data-testid="interim-evaluation">
                      <p className="text-[11px] text-abys-muted m-0" role="note">
                        {t(locale, "trace.interim.note", { date: fmtDate(trace.interim.measureAfter, locale) })}
                      </p>
                      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
                        <Field label={t(locale, "trace.f.phase")}>{t(locale, "trace.f.phaseInterim")}</Field>
                        <Field label={t(locale, "trace.f.result")}>
                          {lookup(locale, "trace.res", trace.interim.result)}
                        </Field>
                        <Field label={t(locale, "trace.f.before")}>
                          {trace.interim.before.value} · {fmtObserved(trace.interim.before.at, locale)}
                        </Field>
                        <Field label={t(locale, "trace.f.after")}>
                          {trace.interim.after.value} · {fmtObserved(trace.interim.after.at, locale)}
                        </Field>
                        <Field label={t(locale, "trace.f.delta")}>
                          {trace.interim.delta}
                          {trace.interim.pctChange !== null ? ` (${pctLabel(trace.interim.pctChange, locale)})` : ""}
                        </Field>
                        <Field label={t(locale, "trace.f.measureAfter")}>{fmtDate(trace.interim.measureAfter, locale)}</Field>
                      </dl>
                    </div>
                  ) : (
                    <p className="text-xs text-abys-muted m-0" role="note">
                      {trace.interim.reason === "no_follow_up_observation"
                        ? t(locale, "trace.interim.none")
                        : t(locale, "trace.interim.unavailable", { reason: trace.interim.reason })}
                    </p>
                  )}
                </Step>
              )}
              <Step title={t(locale, "trace.step.outcome")} missingText={miss(s.outcome)}>
                {s.outcome.data && (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
                    <Field label={t(locale, "trace.f.id")}>
                      <code>{s.outcome.data.outcomeId}</code>
                    </Field>
                    <Field label={t(locale, "trace.f.result")}>
                      {lookup(locale, "trace.res", s.outcome.data.result)}
                    </Field>
                    <Field label={t(locale, "trace.f.status")}>
                      {s.outcome.data.verified
                        ? t(locale, "trace.f.verified")
                        : t(locale, "trace.f.declared")}
                    </Field>
                    {s.outcome.data.before && (
                      <Field label={t(locale, "trace.f.before")}>
                        {s.outcome.data.before.value} · {fmtObserved(s.outcome.data.before.at, locale)}{" "}
                        <code>{s.outcome.data.before.datasetId}</code>
                      </Field>
                    )}
                    {s.outcome.data.after && (
                      <Field label={t(locale, "trace.f.after")}>
                        {s.outcome.data.after.value} · {fmtObserved(s.outcome.data.after.at, locale)}{" "}
                        <code>{s.outcome.data.after.datasetId}</code>
                      </Field>
                    )}
                    {s.outcome.data.delta !== null && (
                      <Field label={t(locale, "trace.f.delta")}>
                        {s.outcome.data.delta}
                        {s.outcome.data.pctChange !== null ? ` (${pctLabel(s.outcome.data.pctChange, locale)})` : ""}
                      </Field>
                    )}
                    {s.outcome.data.verified && (
                      <Field label={t(locale, "trace.f.phase")}>{t(locale, "trace.f.phaseOfficial")}</Field>
                    )}
                    {s.outcome.data.method && (
                      <Field label={t(locale, "trace.f.method")}>
                        {s.outcome.data.method === KPI_OUTCOME_METHOD_TR
                          ? t(locale, "trace.method.kpiBeforeAfter")
                          : s.outcome.data.method}
                      </Field>
                    )}
                  </dl>
                )}
              </Step>
              <Step title={t(locale, "trace.step.calibration")} missingText={miss(s.calibration)}>
                {s.calibration.data && (
                  <div className="space-y-2">
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
                      <Field label={t(locale, "trace.f.bucket")}>
                        {s.calibration.data.bucketLabel ?? "—"}
                      </Field>
                      <Field label={t(locale, "trace.f.bucketSamples")}>
                        {s.calibration.data.bucketSamples ?? "—"}
                      </Field>
                      <Field label={t(locale, "trace.f.improvedRate")}>
                        {s.calibration.data.observedImprovedRate === null
                          ? "—"
                          : `${(s.calibration.data.observedImprovedRate * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%`}
                      </Field>
                    </dl>
                    {typeof s.calibration.data.atCreation?.explanation === "string" && (
                      <p className="text-xs text-abys-ink m-0">
                        <span className="text-abys-muted">{t(locale, "trace.f.atCreation")}: </span>
                        {localizeServerText(s.calibration.data.atCreation.explanation as string, locale)}
                      </p>
                    )}
                    <p className="text-xs text-abys-muted m-0">
                      {s.calibration.data.outcomeCounted
                        ? t(locale, "trace.f.outcomeCounted")
                        : t(locale, "trace.f.outcomeNotCounted")}
                    </p>
                    {s.calibration.data.note && (
                      <p className="text-[11px] text-abys-muted m-0">{localizeServerText(s.calibration.data.note, locale)}</p>
                    )}
                  </div>
                )}
              </Step>
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
