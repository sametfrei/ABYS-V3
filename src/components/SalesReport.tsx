"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { clientErrorMessage } from "@/lib/client-error-message";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale, type ShellKey } from "@/lib/i18n";
import { addDays, businessDay, money } from "@/lib/intelligence/business-pulse";
import { REPORT_GROUPS, type compareLive, type GroupRow, type ReportGroup, type ReportRow, type SalesReport as Report } from "@/lib/reports/sales-report";

interface Loaded { available: { first: string; last: string } | null; report: Report | null; canCompare: boolean }
interface Live {
  readAt: string;
  comparison: ReturnType<typeof compareLive>;
  erp: { gross: number; returns: number; withoutProduct: number; receipts: number; cancelledReceipts: number };
}

const CARD = "rounded-2xl border border-abys-cream-border bg-abys-cream p-5";
const BUTTON = "rounded-full border border-abys-ink/15 px-3 py-1.5 text-xs hover:bg-white/60 disabled:opacity-50";
const FIRST_ROWS = 15;
const tag = (locale: Locale) => (locale === "en" ? "en-GB" : "tr-TR");
const day = (locale: Locale, d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(tag(locale), { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
const amount = (locale: Locale, v: number | null) => (v === null ? "—" : money(v, locale));
const percent = (locale: Locale, v: number | null) => (v === null ? "—" : locale === "en" ? `${v.toLocaleString("en-US")}%` : `${v < 0 ? "-" : ""}%${Math.abs(v).toLocaleString("tr-TR")}`);

function presets(today: string): [ShellKey, string, string][] {
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  return [
    ["salesReport.preset.week", addDays(today, -7), addDays(today, -1)],
    ["salesReport.preset.month", monthStart, today],
    ["salesReport.preset.lastMonth", `${lastMonthEnd.slice(0, 7)}-01`, lastMonthEnd],
    ["salesReport.preset.quarter", addDays(today, -90), addDays(today, -1)],
  ];
}

function Table({ head, rows, id }: { head: string[]; rows: string[][]; id: string }) {
  return (
    <div className="overflow-x-auto" data-testid={id}>
      <table className="w-full text-sm text-abys-ink">
        <thead><tr className="text-xs text-abys-muted">{head.map((h, i) => <th key={h} scope="col" className={`whitespace-nowrap px-2 pb-1 font-medium ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={`${r[0]}-${n}`} className="border-t border-abys-cream-border">
              {r.map((c, i) => i === 0 ? <th key={i} scope="row" className="px-2 py-1.5 text-left font-normal">{c}</th> : <td key={i} className="whitespace-nowrap px-2 text-right tabular-nums">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const label = (locale: Locale, r: ReportRow, group: ReportGroup) =>
  group === "day" ? day(locale, r.from) : group === "month" && r.from.endsWith("-01") ? new Date(`${r.from}T00:00:00Z`).toLocaleDateString(tag(locale), { timeZone: "UTC", month: "long", year: "numeric" }) : `${day(locale, r.from)} – ${day(locale, r.to)}`;

/** Ekran ve yazdırma (PDF) aynı içeriği kullanır; yazdırmada satırlar kısaltılmaz. */
function Body({ report, locale, all }: { report: Report; locale: Locale; all: boolean }) {
  const L = (key: ShellKey, values?: Record<string, string | number>) => t(locale, key, values);
  const { total, previous } = report;
  const change = (v: number | null) => (previous && v !== null ? `${v > 0 ? "▲" : v < 0 ? "▼" : "•"} ${percent(locale, Math.abs(v))} ${L(previous.openDayExcluded ? "salesReport.vsPreviousClosed" : "salesReport.vsPrevious")}` : "");
  const figures: [ShellKey, string, string][] = [
    ["salesReport.gross", amount(locale, total.gross), total.gross === null ? L("salesReport.noSplit", { days: report.daysWithoutReturnsSplit }) : ""],
    ["salesReport.returns", amount(locale, total.returns), ""],
    ["salesReport.net", amount(locale, total.net), change(previous?.netChangePct ?? null)],
    ["salesReport.cost", total.grossProfit === null ? "—" : amount(locale, total.cost), report.costCoveragePct !== null && report.costCoveragePct < 100 ? L("salesReport.coverage", { pct: report.costCoveragePct }) : ""],
    ["salesReport.grossProfit", amount(locale, total.grossProfit), [total.marginPct === null ? "" : `${L("salesReport.margin")} ${percent(locale, total.marginPct)}`, change(previous?.profitChangePct ?? null)].filter(Boolean).join(" · ")],
    ["salesReport.netProfit", "—", L("salesReport.netProfitMissing")],
  ];
  const periodRows = report.rows.map((r) => [label(locale, r, report.group), amount(locale, r.gross), amount(locale, r.returns), amount(locale, r.net), amount(locale, r.grossProfit), percent(locale, r.marginPct)]);
  const itemRows = (list: GroupRow[]) => list.map((g) => [g.name ?? L("profit.noCategory"), amount(locale, g.net), percent(locale, g.sharePct), amount(locale, g.grossProfit), percent(locale, g.marginPct)]);
  const itemHead = [L("salesReport.net"), L("profit.col.share"), L("salesReport.grossProfit"), L("salesReport.margin")];
  const cut = <T,>(rows: T[]) => (all ? rows : rows.slice(0, FIRST_ROWS));
  const r = report.reconciliation;
  return (
    <div className="space-y-6">
      <dl className="grid gap-px overflow-hidden rounded-xl border border-abys-cream-border bg-abys-cream-border sm:grid-cols-2 lg:grid-cols-3">
        {figures.map(([key, value, note]) => (
          <div key={key} className="bg-abys-cream px-5 py-4" data-testid={key}>
            <dt className="text-xs text-abys-muted">{L(key)}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums text-abys-navy">{value}</dd>
            {note && <dd className="mt-0.5 text-xs text-abys-muted">{note}</dd>}
          </div>
        ))}
      </dl>
      <p className="text-xs text-abys-muted">
        {L("profit.vatNote")} {report.daysWithoutSales > 0 && L("salesReport.emptyDays", { days: report.daysWithoutSales })}{" "}
        {r && (r.mismatches.length === 0 ? L("salesReport.reconciled", { days: r.days }) : L("profit.mismatch", { count: r.days - r.matched, days: r.days }))}
      </p>
      <Table id="report-periods" head={[L("salesReport.period"), L("salesReport.gross"), L("salesReport.returns"), L("salesReport.net"), L("salesReport.grossProfit"), L("salesReport.margin")]} rows={cut(periodRows)} />
      {report.categories.length > 1 && <Table id="report-categories" head={[L("profit.col.category"), ...itemHead]} rows={cut(itemRows(report.categories))} />}
      {report.products.length > 0 && <Table id="report-products" head={[L("profit.col.product"), ...itemHead]} rows={cut(itemRows(report.products))} />}
    </div>
  );
}

export function SalesReport() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const L = (key: ShellKey, values?: Record<string, string | number>) => t(locale, key, values);
  const [today] = useState(() => businessDay(new Date()));
  const [range, setRange] = useState(() => { const [, from, to] = presets(businessDay(new Date()))[1]; return { from, to }; });
  const [group, setGroup] = useState<ReportGroup>("day");
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [all, setAll] = useState(false);
  const [printing, setPrinting] = useState(false);
  const query = `/api/sales-report?from=${range.from}&to=${range.to}&group=${group}`;

  const read = useCallback(async <T,>(url: string, signal?: AbortSignal): Promise<T> => {
    const res = await fetch(url, { cache: "no-store", signal });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok || !body) throw new Error(body?.error ?? t(locale, "salesReport.failed"));
    return body;
  }, [locale]);

  useEffect(() => {
    const controller = new AbortController();
    read<Loaded>(query, controller.signal).then(
      (body) => { setData(body); setError(null); },
      (err) => { if (!controller.signal.aborted) setError(clientErrorMessage(err, t(locale, "salesReport.failed"))); }
    );
    return () => controller.abort();
  }, [query, read, locale]);

  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done);
    const timer = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(timer); window.removeEventListener("afterprint", done); };
  }, [printing]);

  const change = (next: Partial<typeof range>) => { setRange((r) => ({ ...r, ...next })); setLive(null); setLiveError(null); };
  const compare = async () => {
    setComparing(true);
    setLiveError(null);
    try {
      setLive(await read<Live>(`${query}&live=1`));
    } catch (err) {
      setLiveError(clientErrorMessage(err, t(locale, "salesReport.failed")));
    } finally {
      setComparing(false);
    }
  };
  // Satış kaydı olmayan kurumda (başka sektör, bağlantı yok) bölüm yer kaplamaz.
  if (data && !data.available) return null;
  const report = data?.report ?? null;
  const field = "rounded-lg border border-abys-cream-border bg-white/60 px-2 py-1 text-sm";
  return (
    <>
      <section aria-labelledby="sales-report-heading" className={`no-print ${CARD} space-y-5`} data-testid="sales-report">
        <h2 id="sales-report-heading" className="text-sm font-semibold text-abys-navy">{L("salesReport.title")}</h2>
        <div className="flex flex-wrap items-end gap-3 text-xs text-abys-muted">
          <label className="grid gap-1">{L("salesReport.from")}<input type="date" className={field} value={range.from} max={range.to} onChange={(e) => e.target.value && change({ from: e.target.value })} /></label>
          <label className="grid gap-1">{L("salesReport.to")}<input type="date" className={field} value={range.to} min={range.from} max={today} onChange={(e) => e.target.value && change({ to: e.target.value })} /></label>
          <label className="grid gap-1">{L("salesReport.group")}
            <select className={field} value={group} onChange={(e) => setGroup(e.target.value as ReportGroup)}>
              {REPORT_GROUPS.map((g) => <option key={g} value={g}>{L(`salesReport.group.${g}` as ShellKey)}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            {presets(today).map(([key, from, to]) => <button key={key} type="button" aria-pressed={range.from === from && range.to === to} className={`${BUTTON} ${range.from === from && range.to === to ? "bg-white font-semibold" : ""}`} onClick={() => change({ from, to })}>{L(key)}</button>)}
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-abys-critical">{error}</p>}
        {!report && !error && <p role="status" className="text-sm text-abys-muted">{L("salesReport.loading")}</p>}
        {report && (
          <>
            <Body report={report} locale={locale} all={all} />
            <div className="flex flex-wrap items-center gap-2 border-t border-abys-cream-border pt-4 text-abys-ink">
              {!all && Math.max(report.rows.length, report.products.length, report.categories.length) > FIRST_ROWS && <button type="button" className={BUTTON} onClick={() => setAll(true)}>{L("salesReport.showAll")}</button>}
              <a className={BUTTON} href={`${query}&format=xlsx`} download>{L("salesReport.excel")}</a>
              <button type="button" className={BUTTON} onClick={() => setPrinting(true)}>{L("reports.downloadPdf")}</button>
              {data?.canCompare && <button type="button" className={BUTTON} disabled={comparing} onClick={() => void compare()}>{L(comparing ? "salesReport.comparing" : "salesReport.compare")}</button>}
            </div>
          </>
        )}
        {liveError && <p role="alert" className="text-sm text-abys-critical">{liveError}</p>}
        {live && (
          <div className="space-y-2 text-sm" data-testid="live-comparison">
            <p className={live.comparison.mismatches.length === 0 ? "text-abys-healthy" : "text-abys-warning"}>
              {live.comparison.mismatches.length === 0
                ? L("salesReport.live.same", { days: live.comparison.days, amount: money(live.comparison.erpTotal, locale) })
                : L("salesReport.live.different", { count: live.comparison.days - live.comparison.matched, days: live.comparison.days, erp: money(live.comparison.erpTotal, locale), abys: money(live.comparison.abysTotal, locale) })}
            </p>
            <p className="text-xs text-abys-muted">
              {L("salesReport.live.detail", { receipts: live.erp.receipts.toLocaleString(tag(locale)), cancelled: live.erp.cancelledReceipts.toLocaleString(tag(locale)) })}
              {live.erp.withoutProduct !== 0 && ` ${L("salesReport.live.withoutProduct", { amount: money(live.erp.withoutProduct, locale) })}`}
            </p>
            {live.comparison.mismatches.length > 0 && <Table id="live-mismatches" head={[L("profit.col.date"), "ERP12", "ABYS"]} rows={live.comparison.mismatches.map((m) => [day(locale, m.date), money(m.erp, locale), money(m.abys, locale)])} />}
          </div>
        )}
      </section>
      {printing && report && (
        <div className="print-area">
          <p className="mb-2 text-xs font-semibold text-gray-500">{L("reports.printHeader")}</p>
          <h1 className="mb-1 font-serif text-2xl">{L("salesReport.title")}</h1>
          <p className="mb-6 text-sm text-gray-500">{day(locale, report.from)} – {day(locale, report.to)}</p>
          <Body report={report} locale={locale} all />
        </div>
      )}
    </>
  );
}
