"use client";

import { useCallback, useEffect, useState } from "react";
import { clientErrorMessage } from "@/lib/client-error-message";
import { t, type Locale, type ShellKey } from "@/lib/i18n";

interface Impact {
  productId: string;
  name: string | null;
  avgPrice: number;
  costAtSale: number;
  replacementCost: number;
  coverDays: number;
  monthlyGrossProfitChange: number;
  priceToKeepMargin: number;
}

interface ExternalSignal {
  seriesKey: string;
  label: string;
  unit: string;
  latest: { period: string; value: number };
  monthlyChangePct: number | null;
  threeMonthChangePct: number | null;
  matchedInputs: string[];
  direction: "up" | "down" | "flat";
  stale: boolean;
  source: { name: string; uri: string; attribution: string };
}

interface Response {
  external?: { signals: ExternalSignal[]; inputsConfigured: boolean } | null;
  source?: { name: string };
  dataAgeDays?: number;
  result: null | {
    windowDays: number;
    productsAnalyzed: number;
    exclusions: Record<string, number>;
    monthlyRevenue: number;
    currentMarginPct: number;
    steadyStateMarginPct: number;
    timeline: { month: number; grossMarginPct: number; marginChangePts: number }[];
    topImpacts: Impact[];
  };
}

function fill(locale: Locale, key: ShellKey, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((text, [k, v]) => text.replace(`{${k}}`, String(v)), t(locale, key));
}

/** Satış fiyatı aynı kalırsa brüt marjın aylık seyri; ERP ürün/stok/satış kayıtlarından. */
export function CostPressurePanel({ locale }: { locale: Locale }) {
  const [category, setCategory] = useState("");
  const [pct, setPct] = useState("");
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const nf = useCallback(
    (n: number, digits = 1) => n.toLocaleString(locale === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: digits }),
    [locale]
  );

  const request = useCallback(
    async (shock: { category: string; pct: number } | null): Promise<Response> => {
      const q = new URLSearchParams();
      if (shock) q.append("shock", `${shock.category.trim() || "*"}:${shock.pct}`);
      const res = await fetch(`/api/cost-pressure?${q.toString()}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error((body as { error?: string } | null)?.error ?? t(locale, "costPressure.failed"));
      return body as Response;
    },
    [locale]
  );
  const settle = useCallback(
    (p: Promise<Response>) =>
      p
        .then((body) => setData(body), (err) => setError(clientErrorMessage(err, t(locale, "costPressure.failed"))))
        .finally(() => setLoading(false)),
    [locale]
  );
  const load = (shock: { category: string; pct: number } | null) => {
    setLoading(true);
    setError(null);
    void settle(request(shock));
  };

  useEffect(() => {
    void settle(request(null));
  }, [request, settle]);

  const r = data?.result ?? null;
  const excluded = r ? Object.values(r.exclusions).reduce((a, b) => a + b, 0) : 0;
  const pctValue = Number(pct.replace(",", "."));
  const canRun = !loading && (pct.trim() === "" || (Number.isFinite(pctValue) && pctValue > -100 && pctValue <= 500));

  return (
    <section aria-labelledby="cost-pressure-heading" className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-4">
      <div>
        <h2 id="cost-pressure-heading" className="text-sm font-semibold text-abys-navy">
          {t(locale, "costPressure.heading")}
        </h2>
        <p className="mt-1 text-xs text-abys-muted">{t(locale, "costPressure.intro")}</p>
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canRun) return;
          void load(pct.trim() === "" ? null : { category, pct: pctValue });
        }}
      >
        <span className="w-full text-[11px] text-abys-muted">{t(locale, "costPressure.scenario")}</span>
        <label className="text-[11px] text-abys-muted flex flex-col">
          {t(locale, "costPressure.category")}
          <input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={80}
            className="mt-0.5 rounded border border-abys-cream-border bg-white px-2 py-1 text-sm text-abys-ink" />
        </label>
        <label className="text-[11px] text-abys-muted flex flex-col">
          {t(locale, "costPressure.pct")}
          <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" placeholder="30"
            className="mt-0.5 w-24 rounded border border-abys-cream-border bg-white px-2 py-1 text-sm text-abys-ink" />
        </label>
        <button type="submit" disabled={!canRun}
          className="rounded bg-abys-accent px-3 py-1.5 text-sm text-white disabled:opacity-50">
          {loading ? t(locale, "costPressure.loading") : t(locale, "costPressure.run")}
        </button>
      </form>

      {data?.external && data.external.signals.length > 0 && (
        <div className="border border-abys-cream-border rounded p-3 space-y-2" data-testid="external-cost-signals">
          <h3 className="text-xs font-semibold text-abys-navy">{t(locale, "costPressure.extHeading")}</h3>
          <p className="text-[11px] text-abys-muted">{t(locale, "costPressure.extIntro")}</p>
          {!data.external.inputsConfigured && <p className="text-[11px] text-abys-muted">{t(locale, "costPressure.extNoInputs")}</p>}
          <ul className="space-y-1">
            {data.external.signals.map((s) => {
              const pctText = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}%${nf(v)}`);
              const tone = s.direction === "up" ? "text-abys-critical" : s.direction === "down" ? "text-abys-healthy" : "text-abys-muted";
              return (
                <li key={s.seriesKey} className="text-xs flex flex-wrap gap-x-3 gap-y-0.5 items-baseline">
                  <span className="font-medium">{s.label}</span>
                  <span className="text-abys-muted">{nf(s.latest.value, 2)} {s.unit} ({s.latest.period})</span>
                  <span className={tone}>{t(locale, "costPressure.extMonthly")}: {pctText(s.monthlyChangePct)}</span>
                  <span className={tone}>{t(locale, "costPressure.extThreeMonth")}: {pctText(s.threeMonthChangePct)}</span>
                  {s.matchedInputs.length > 0 && (
                    <span className="text-[10px] px-1 rounded bg-abys-warning-soft text-abys-warning">{t(locale, "costPressure.extInput")}</span>
                  )}
                  {s.stale && <span className="text-[10px] text-abys-muted">{t(locale, "costPressure.extStale")}</span>}
                  <a href={s.source.uri} target="_blank" rel="noopener noreferrer" className="text-[10px] text-abys-muted underline">
                    {t(locale, "costPressure.extSource")}: {s.source.name}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {error && <p role="alert" className="text-xs text-abys-critical">{error}</p>}
      {data && !r && !error && <p className="text-xs text-abys-muted">{t(locale, "costPressure.noSales")}</p>}

      {r && (
        <>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {([
              ["costPressure.current", `%${nf(r.currentMarginPct)}`],
              ["costPressure.steady", `%${nf(r.steadyStateMarginPct)}`],
              ["costPressure.revenue", nf(r.monthlyRevenue, 0)],
            ] as [ShellKey, string][]).map(([k, v]) => (
              <div key={k} className="rounded-lg bg-white/70 px-3 py-2">
                <dt className="text-[10px] text-abys-muted">{t(locale, k)}</dt>
                <dd className="mt-0.5 text-lg font-medium text-abys-ink">{v}</dd>
              </div>
            ))}
          </dl>

          <ol className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {r.timeline.map((m) => (
              <li key={m.month} className="rounded bg-white/70 px-2 py-1.5 text-center">
                <div className="text-[10px] text-abys-muted">{fill(locale, "costPressure.month", { n: m.month })}</div>
                <div className="text-sm font-medium text-abys-ink">%{nf(m.grossMarginPct)}</div>
                <div className={`text-[10px] ${m.marginChangePts < 0 ? "text-abys-critical" : "text-abys-muted"}`}>
                  {fill(locale, "costPressure.points", { pts: (m.marginChangePts > 0 ? "+" : "") + nf(m.marginChangePts) })}
                </div>
              </li>
            ))}
          </ol>

          <div>
            <h3 className="text-xs font-semibold text-abys-navy mb-1">{t(locale, "costPressure.topImpacts")}</h3>
            {r.topImpacts.length === 0 ? (
              <p className="text-xs text-abys-muted">{t(locale, "costPressure.noImpacts")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-abys-muted">
                    <tr>
                      {(["colProduct", "colPrice", "colCostNow", "colCostNew", "colCover", "colImpact", "colKeepPrice"] as const).map((c) => (
                        <th key={c} className={`whitespace-nowrap py-1.5 pl-3 font-medium first:pl-0 ${c === "colProduct" ? "text-left" : "text-right"}`}>{t(locale, `costPressure.${c}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.topImpacts.map((p) => (
                      <tr key={p.productId} className="border-t border-abys-cream-border">
                        <td className="py-1.5 text-abys-ink">{p.name ?? p.productId}</td>
                        <td className="py-1.5 pl-3 text-right tabular-nums">{nf(p.avgPrice, 2)}</td>
                        <td className="py-1.5 pl-3 text-right tabular-nums">{nf(p.costAtSale, 2)}</td>
                        <td className="py-1.5 pl-3 text-right tabular-nums">{nf(p.replacementCost, 2)}</td>
                        <td className="py-1.5 pl-3 text-right tabular-nums">{nf(p.coverDays, 0)}</td>
                        <td className="py-1.5 pl-3 text-right tabular-nums text-abys-critical">{nf(p.monthlyGrossProfitChange, 0)}</td>
                        <td className="py-1.5 pl-3 text-right tabular-nums">{Number.isFinite(p.priceToKeepMargin) ? nf(p.priceToKeepMargin, 2) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="text-[11px] text-abys-muted space-y-0.5">
            <p>
              {fill(locale, "costPressure.meta", {
                source: data?.source?.name ?? "—",
                products: r.productsAnalyzed,
                days: data?.dataAgeDays ?? "—",
              })}
            </p>
            {excluded > 0 && <p>{fill(locale, "costPressure.excluded", { n: excluded })}</p>}
            <p className="font-semibold pt-1">{t(locale, "costPressure.assumptionsHeading")}</p>
            <p>{fill(locale, "costPressure.assumeWindow", { days: r.windowDays })}</p>
            <p>{t(locale, "costPressure.assumeFifo")}</p>
            <p>{t(locale, "costPressure.assumeCost")}</p>
            <p>{t(locale, "costPressure.assumePrice")}</p>
          </div>
        </>
      )}
    </section>
  );
}
