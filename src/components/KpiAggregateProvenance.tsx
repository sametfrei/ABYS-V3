"use client";

import { useEffect, useState } from "react";
import { t, type Locale, type ShellKey } from "@/lib/i18n";

/**
 * Seçili KPI için dönemsel toplulaştırma kökeni. Varsayılan görünüm sade:
 * dönem, veri kalitesi, değer ve kayıt sayısı. Yöntem, pay/payda, saat
 * dilimi ve kaynak kayıtlar yalnızca "Teknik köken" açıldığında görünür.
 */

interface Observation {
  id: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  timezone: string;
  status: "complete" | "partial" | "not_calculable";
  value: number | null;
  unit: string;
  currency: string | null;
  method: string;
  formula: string;
  recordsUsed: number;
  recordsExcluded: number;
  recordsOutsidePopulation: number;
  reasons: string[];
  detail: {
    sourceRecordCount?: number;
    sourceRecordIds?: string[];
    sourceRecordsHash?: string;
    exclusions?: Record<string, number>;
    contract?: { numerator?: string; denominator?: string; timeField?: string };
  };
}

const STATUS_STYLE: Record<Observation["status"], string> = {
  complete: "border-abys-navy/20 bg-abys-navy/5 text-abys-navy",
  partial: "border-abys-warning/30 bg-abys-warning-soft text-abys-warning",
  not_calculable: "border-abys-critical/30 bg-abys-critical-soft text-abys-critical",
};

function format(locale: Locale, key: ShellKey, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), t(locale, key));
}

function reasonText(locale: Locale, reason: string): string {
  const key = `kpiAgg.reason.${reason}` as ShellKey;
  const text = t(locale, key);
  return text === key ? reason : text;
}

export function KpiAggregateProvenance({ label, locale }: { label: string; locale: Locale }) {
  const [rows, setRows] = useState<Observation[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/kpi-aggregates?label=${encodeURIComponent(label)}`, { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { observations: [] }))
      .then((body: { observations?: Observation[] }) => setRows(body.observations ?? []))
      .catch(() => {
        if (!controller.signal.aborted) setRows([]);
      });
    return () => controller.abort();
  }, [label]);

  if (!rows || rows.length === 0) return null;

  return (
    <section aria-labelledby="kpi-agg-heading" className="rounded-xl border border-abys-cream-border bg-white/70 p-5">
      <h3 id="kpi-agg-heading" className="text-xs tracking-widest text-abys-muted font-semibold mb-1">
        {t(locale, "kpiAgg.heading")}
      </h3>
      <p className="mb-3 text-xs text-abys-muted">{t(locale, "kpiAgg.intro")}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-abys-muted">
            <th className="py-1 font-medium">{t(locale, "kpiAgg.colPeriod")}</th>
            <th className="py-1 font-medium">{t(locale, "kpiAgg.colStatus")}</th>
            <th className="py-1 font-medium">{t(locale, "kpiAgg.colValue")}</th>
            <th className="py-1 font-medium">{t(locale, "kpiAgg.colRecords")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 12).map((row) => (
            <tr key={row.id} className="align-top text-abys-ink">
              <td className="py-1.5 font-mono text-xs">{row.periodKey}</td>
              <td className="py-1.5">
                <span className={`rounded border px-1.5 py-px text-[10px] font-medium ${STATUS_STYLE[row.status]}`}>
                  {t(locale, `kpiAgg.status.${row.status}` as ShellKey)}
                </span>
                {row.reasons.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-abys-muted">
                    {row.reasons.map((reason) => reasonText(locale, reason)).join(" · ")}
                  </p>
                )}
              </td>
              <td className="py-1.5 font-mono">
                {row.value === null
                  ? "—"
                  : `${row.value.toLocaleString(locale, { maximumFractionDigits: 2 })} ${row.currency ?? row.unit}`}
              </td>
              <td className="py-1.5 text-xs text-abys-muted">
                {format(locale, "kpiAgg.records", { used: row.recordsUsed, excluded: row.recordsExcluded })}
                <details className="mt-1">
                  <summary className="cursor-pointer select-none">{t(locale, "kpiAgg.details")}</summary>
                  <dl className="mt-1 space-y-0.5 text-[11px]">
                    <div>
                      <dt className="inline font-medium">{t(locale, "kpiAgg.method")}: </dt>
                      <dd className="inline">{row.method} — {row.formula}</dd>
                    </div>
                    {row.detail.contract?.numerator && (
                      <div>
                        <dt className="inline font-medium">{t(locale, "kpiAgg.numerator")}: </dt>
                        <dd className="inline">{row.detail.contract.numerator}</dd>
                      </div>
                    )}
                    {row.detail.contract?.denominator && (
                      <div>
                        <dt className="inline font-medium">{t(locale, "kpiAgg.denominator")}: </dt>
                        <dd className="inline">{row.detail.contract.denominator}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="inline font-medium">{t(locale, "kpiAgg.window")}: </dt>
                      <dd className="inline">
                        {row.periodStart} → {row.periodEnd} ({row.timezone})
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-medium">{t(locale, "kpiAgg.sources")}: </dt>
                      <dd className="inline break-all">
                        {row.detail.sourceRecordCount ?? 0} · {(row.detail.sourceRecordIds ?? []).slice(0, 10).join(", ")}
                        {row.detail.sourceRecordsHash ? ` · sha256 ${row.detail.sourceRecordsHash.slice(0, 12)}…` : ""}
                      </dd>
                    </div>
                  </dl>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
