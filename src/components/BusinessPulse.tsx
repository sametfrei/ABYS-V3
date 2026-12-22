"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { clientErrorMessage } from "@/lib/client-error-message";
import { toCsv } from "@/lib/csv-export";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale, type ShellKey } from "@/lib/i18n";
import { FINDING_KINDS, findingSentence, money, type BusinessPulse, type Finding, type FindingKind, type PeriodSummary } from "@/lib/intelligence/business-pulse";
import type { Followup } from "@/lib/db/repos/business-pulse";

export interface PulseResponse {
  source: { name: string; hasProducts: boolean; hasStock: boolean } | null;
  pulse: BusinessPulse | null;
  followups: Followup[];
  canFollow: boolean;
}

const useLocale = () => useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
const showDay = (locale: Locale, day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale === "en" ? "en-GB" : "tr-TR", { timeZone: "UTC", day: "numeric", month: "long" });
const kindKey = (kind: FindingKind) => `profit.kind.${kind}` as ShellKey;

function usePulse(locale: Locale) {
  const [data, setData] = useState<PulseResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/business-pulse", { cache: "no-store" });
      if (!res.ok) throw new Error(t(locale, "profit.failed"));
      setData((await res.json()) as PulseResponse);
      setError(null);
    } catch (err) {
      setError(clientErrorMessage(err, t(locale, "profit.failed")));
    }
  }, [locale]);
  useEffect(() => {
    // İlk yükleme; durum yalnızca yanıt geldikten sonra değişir.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);
  return { data, error, load };
}

function Change({ value, hint, locale }: { value: number | null; hint: string; locale: Locale }) {
  if (value === null) return null;
  const tone = value > 0 ? "text-abys-healthy" : value < 0 ? "text-abys-critical" : "text-abys-muted";
  const pct = Math.abs(value).toLocaleString(locale === "en" ? "en-US" : "tr-TR");
  return (
    <p className="text-[11px] text-abys-muted">
      <span className={`font-semibold ${tone}`}>{value > 0 ? "▲" : value < 0 ? "▼" : "•"} {locale === "en" ? `${pct}%` : `%${pct}`}</span> {hint}
    </p>
  );
}

function Periods({ pulse, locale }: { pulse: BusinessPulse; locale: Locale }) {
  const cells: [ShellKey, PeriodSummary, ShellKey, string][] = [
    ["profit.period.day", pulse.day, "profit.vs.day", showDay(locale, pulse.asOf)],
    ["profit.period.week", pulse.week, "profit.vs.period", ""],
    ["profit.period.month", pulse.month, "profit.vs.period", ""],
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {cells.map(([key, p, vs, extra]) => (
        <div key={key} className="rounded-xl border border-abys-cream-border bg-white/60 px-4 py-3">
          <p className="text-[11px] uppercase tracking-wide text-abys-muted">{t(locale, key)}{extra ? ` · ${extra}` : ""}</p>
          <p className="mt-0.5 font-serif text-2xl text-abys-navy">{money(p.revenue, locale)} <span className="text-xs font-sans text-abys-muted">{t(locale, "profit.revenue")}</span></p>
          <Change value={p.revenueChangePct} hint={t(locale, vs)} locale={locale} />
          {p.marginPct !== null && (
            <p className="mt-1 text-xs text-abys-ink">{t(locale, "profit.gross", { amount: money(p.profit, locale), margin: p.marginPct.toLocaleString(locale === "en" ? "en-US" : "tr-TR") })}</p>
          )}
        </div>
      ))}
    </div>
  );
}

function Notices({ data, pulse, locale }: { data: PulseResponse; pulse: BusinessPulse; locale: Locale }) {
  const notes: string[] = [];
  if (pulse.dataAgeDays > 3) notes.push(t(locale, "profit.stale", { days: pulse.dataAgeDays, date: showDay(locale, pulse.asOf) }));
  if (data.source && !data.source.hasProducts) notes.push(t(locale, "profit.noProducts"));
  if (data.source && !data.source.hasStock) notes.push(t(locale, "profit.noStock"));
  if (pulse.month.revenue > 0 && pulse.costCoveragePct < 95) notes.push(t(locale, "profit.coverage", { pct: pulse.costCoveragePct }));
  if (notes.length === 0) return null;
  return <ul className="list-none space-y-1 p-0">{notes.map((n) => <li key={n} className="rounded-lg bg-abys-warning-soft px-3 py-2 text-xs text-abys-warning">{n}</li>)}</ul>;
}

/** Ana ekran özeti. Satış verisi olmayan kurumda hiç yer kaplamaz. */
export function BusinessPulseCard() {
  const locale = useLocale();
  const { data, error, load } = usePulse(locale);
  if (error) {
    return (
      <p role="alert" className="mb-6 rounded-xl border border-abys-cream-border bg-abys-cream px-4 py-3 text-sm text-abys-critical">
        {error} <button type="button" onClick={() => void load()} className="ml-2 underline">{t(locale, "profit.retry")}</button>
      </p>
    );
  }
  const pulse = data?.pulse;
  if (!data || !pulse) return null;
  return (
    <section aria-labelledby="pulse-heading" data-testid="business-pulse" className="mb-6 space-y-4 rounded-2xl border border-abys-cream-border bg-abys-cream p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="pulse-heading" className="text-xs font-semibold tracking-widest text-abys-muted">{t(locale, "profit.home.title").toLocaleUpperCase(locale)}</h2>
        <Link href="/dashboard/profit" className="text-xs text-abys-navy underline">{t(locale, "profit.home.open")}</Link>
      </div>
      <Notices data={data} pulse={pulse} locale={locale} />
      <Periods pulse={pulse} locale={locale} />
      {pulse.today && <p className="text-xs text-abys-muted">{t(locale, "profit.period.today", { amount: money(pulse.today.revenue, locale) })}</p>}
      {pulse.headlines.length === 0 ? (
        <p className="text-sm text-abys-muted">{t(locale, "profit.home.clear")}</p>
      ) : (
        <ol className="list-none space-y-1.5 p-0">
          {pulse.headlines.map((f) => (
            <li key={`${f.kind}:${f.productId}`} className="flex flex-wrap items-baseline gap-2 text-sm text-abys-ink">
              <KindBadge kind={f.kind} locale={locale} />
              <span className="min-w-0 flex-1">{findingSentence(f, locale)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const URGENT: FindingKind[] = ["below_cost", "stockout"];
function KindBadge({ kind, locale }: { kind: FindingKind; locale: Locale }) {
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${URGENT.includes(kind) ? "bg-abys-critical-soft text-abys-critical" : "bg-abys-warning-soft text-abys-warning"}`}>
      {t(locale, kindKey(kind))}
    </span>
  );
}

function measurementText(locale: Locale, f: Followup): string {
  const m = f.measurement;
  if (!m) return t(locale, "profit.follow.unmeasurable");
  if (m.state === "waiting") return t(locale, "profit.follow.waiting", { days: m.days });
  if (m.gain === null) return t(locale, "profit.follow.unmeasurable");
  const amount = `${m.gain > 0 ? "+" : ""}${money(m.gain, locale)}`;
  return t(locale, f.kind === "dead_stock" ? "profit.follow.released" : "profit.follow.gain", { days: m.days, amount });
}

function Followups({ data, locale, onClose, busy }: { data: PulseResponse; locale: Locale; onClose: (id: string) => void; busy: string | null }) {
  // Bağlı para ile brüt kâr farkı aynı şey değildir: toplama yalnızca kâr farkları girer.
  const measured = data.followups.filter((f) => f.kind !== "dead_stock" && f.measurement?.gain !== null && f.measurement?.gain !== undefined);
  const sum = measured.reduce((s, f) => s + (f.measurement?.gain ?? 0), 0);
  return (
    <section aria-labelledby="follow-heading" className="space-y-3 rounded-2xl border border-abys-cream-border bg-abys-cream p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="follow-heading" className="text-xs font-semibold tracking-widest text-abys-muted">{t(locale, "profit.follow.title").toLocaleUpperCase(locale)}</h2>
        {measured.length > 0 && <p className="font-serif text-lg text-abys-navy" data-testid="followup-sum">{t(locale, "profit.follow.sum", { amount: `${sum > 0 ? "+" : ""}${money(sum, locale)}` })}</p>}
      </div>
      {data.followups.length === 0 ? (
        <p className="text-sm text-abys-muted">{t(locale, "profit.follow.empty")}</p>
      ) : (
        <>
          <p className="text-[11px] text-abys-muted">{t(locale, "profit.follow.intro")}</p>
          <ul className="list-none space-y-2 p-0">
            {data.followups.map((f) => (
              <li key={f.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-abys-cream-border bg-white/60 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-abys-ink"><KindBadge kind={f.kind} locale={locale} /> {f.productName}</p>
                  <p className="mt-1 text-sm font-medium text-abys-navy">{measurementText(locale, f)}</p>
                  <p className="mt-0.5 text-xs text-abys-muted">
                    {t(locale, "profit.follow.started", { date: new Date(f.createdAt).toLocaleDateString(locale), name: f.createdBy })}
                    {f.baseline.price !== null && f.measurement?.priceNow != null && f.kind !== "dead_stock"
                      ? ` · ${t(locale, "profit.follow.price", { before: money(f.baseline.price, locale), after: money(f.measurement.priceNow, locale) })}` : ""}
                    {f.measurement?.resolved && !f.closedAt ? ` · ${t(locale, "profit.follow.resolved")}` : ""}
                  </p>
                </div>
                {f.closedAt ? (
                  <span className="text-xs text-abys-muted">{t(locale, "profit.follow.closed")}</span>
                ) : data.canFollow ? (
                  <button type="button" disabled={busy !== null} onClick={() => onClose(f.id)} className="rounded-full border px-3 py-1 text-xs disabled:opacity-50">{t(locale, "profit.follow.close")}</button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function summaryText(pulse: BusinessPulse, locale: Locale): string {
  const line = (key: ShellKey, p: PeriodSummary) =>
    `${t(locale, key)}: ${money(p.revenue, locale)} ${t(locale, "profit.revenue")}${p.marginPct === null ? "" : `, ${t(locale, "profit.gross", { amount: money(p.profit, locale), margin: p.marginPct })}`}`;
  return [
    `ABYS · ${showDay(locale, pulse.asOf)}`,
    line("profit.period.day", pulse.day),
    line("profit.period.week", pulse.week),
    line("profit.period.month", pulse.month),
    ...pulse.headlines.map((f) => `• ${findingSentence(f, locale)}`),
  ].join("\n");
}

function downloadFindings(pulse: BusinessPulse, kind: FindingKind, locale: Locale) {
  const en = locale === "en";
  const header = en
    ? ["Product code", "Product", "Category", "Avg price", "Cost at sale", "Current cost", "Suggested price", "Stock", "Days left", "Suggested order", "Last sale", "Impact (TRY)"]
    : ["Ürün kodu", "Ürün", "Kategori", "Ort. satış fiyatı", "Satıştaki maliyet", "Güncel alış", "Önerilen fiyat", "Stok", "Kalan gün", "Önerilen sipariş", "Son satış", "Etki (TL)"];
  const rows = pulse.findings[kind].map((f) => [f.productId, f.name, f.category, f.price, f.costAtSale, f.unitCost, f.suggestedPrice, f.stock, f.coverDays, f.suggestedOrder, f.lastSale, f.impact]);
  const url = URL.createObjectURL(new Blob([toCsv([header, ...rows], en ? "en" : "tr")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `abys-${kind.replace("_", "-")}-${pulse.asOf}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function FindingRow({ f, locale, following, canFollow, busy, onFollow }: { f: Finding; locale: Locale; following: boolean; canFollow: boolean; busy: boolean; onFollow: () => void }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-abys-ink">{findingSentence(f, locale)}</p>
        <p className="mt-0.5 text-xs text-abys-muted">
          {[f.category, f.cause ? t(locale, `profit.cause.${f.cause}` as ShellKey) : null, f.stockSuspect ? t(locale, "profit.suspect") : null].filter(Boolean).join(" · ")}
        </p>
      </div>
      {following ? (
        <span className="text-xs text-abys-healthy">✓ {t(locale, "profit.following")}</span>
      ) : canFollow ? (
        <button type="button" disabled={busy} onClick={onFollow} aria-label={`${t(locale, "profit.follow")}: ${f.name}`} className="rounded-full border px-3 py-1 text-xs text-abys-navy disabled:opacity-50">{t(locale, "profit.follow")}</button>
      ) : null}
    </li>
  );
}

export function ProfitCenter() {
  const locale = useLocale();
  const { data, error, load } = usePulse(locale);
  const [tab, setTab] = useState<FindingKind | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copy, setCopy] = useState<"idle" | "ok" | "failed">("idle");

  const send = async (key: string, method: "POST" | "PATCH", body: unknown) => {
    setBusy(key);
    setActionError(null);
    try {
      const res = await fetch("/api/business-pulse", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? t(locale, "profit.followFailed"));
      await load();
    } catch (err) {
      setActionError(clientErrorMessage(err, t(locale, "profit.followFailed")));
    } finally {
      setBusy(null);
    }
  };

  if (error) return <p role="alert" className="text-sm text-abys-critical">{error} <button type="button" onClick={() => void load()} className="ml-2 underline">{t(locale, "profit.retry")}</button></p>;
  if (!data) return <p role="status" className="text-sm text-abys-muted">{t(locale, "profit.loading")}</p>;
  const pulse = data.pulse;
  if (!pulse) return <p className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 text-sm text-abys-muted">{t(locale, data.source ? "profit.noClosedDay" : "profit.noData")}</p>;

  // Seçim yapılmadıysa ilk dolu başlık açılır.
  const active = tab ?? FINDING_KINDS.find((k) => pulse.totals[k].count > 0) ?? "below_cost";
  const open = new Set(data.followups.filter((f) => !f.closedAt).map((f) => `${f.kind}:${f.productId}`));
  const list = pulse.findings[active];
  return (
    <div className="space-y-6">
      <Notices data={data} pulse={pulse} locale={locale} />
      <Periods pulse={pulse} locale={locale} />
      <div className="flex flex-wrap items-center gap-3 text-xs text-abys-muted">
        {pulse.today && <span>{t(locale, "profit.period.today", { amount: money(pulse.today.revenue, locale) })}</span>}
        <button type="button" className="ml-auto rounded-full border px-3 py-1 text-abys-navy" onClick={() => {
          Promise.resolve(navigator.clipboard?.writeText(summaryText(pulse, locale)) ?? Promise.reject(new Error("clipboard"))).then(() => setCopy("ok"), () => setCopy("failed"));
        }}>
          {t(locale, copy === "ok" ? "profit.copied" : copy === "failed" ? "profit.copyFailed" : "profit.copy")}
        </button>
      </div>
      {actionError && <p role="alert" className="text-sm text-abys-critical">{actionError}</p>}
      <Followups data={data} locale={locale} busy={busy} onClose={(id) => void send(id, "PATCH", { id })} />

      <section className="space-y-3">
        <div role="group" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FINDING_KINDS.map((kind) => (
            <button key={kind} type="button" aria-pressed={active === kind} onClick={() => setTab(kind)}
              className={`rounded-xl border px-3 py-2 text-left ${active === kind ? "border-abys-navy bg-white" : "border-abys-cream-border bg-abys-cream"}`}>
              <span className="block text-xs text-abys-ink">{t(locale, kindKey(kind))} ({pulse.totals[kind].count})</span>
              <span className="block font-serif text-lg text-abys-navy">{money(pulse.totals[kind].impact, locale)}</span>
              <span className="block text-[11px] text-abys-muted">{t(locale, `profit.total.${kind}` as ShellKey)}</span>
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 text-sm text-abys-muted">{t(locale, "profit.empty")}</p>
        ) : (
          <>
            <ul data-testid="finding-list" className="list-none divide-y divide-abys-cream-border rounded-xl border border-abys-cream-border bg-abys-cream p-0">
              {list.map((f) => {
                const key = `${f.kind}:${f.productId}`;
                return <FindingRow key={key} f={f} locale={locale} following={open.has(key)} canFollow={data.canFollow} busy={busy !== null} onFollow={() => void send(key, "POST", { kind: f.kind, productId: f.productId })} />;
              })}
            </ul>
            <div className="flex flex-wrap items-center gap-3 text-xs text-abys-muted">
              {pulse.totals[active].count > list.length && <span>{t(locale, "profit.shown", { shown: list.length, total: pulse.totals[active].count })}</span>}
              <button type="button" onClick={() => downloadFindings(pulse, active, locale)} className="ml-auto text-abys-navy underline">{t(locale, "profit.csv")}</button>
            </div>
          </>
        )}
      </section>

      <section className="rounded-2xl border border-abys-cream-border bg-abys-cream p-5">
        <h2 className="text-xs font-semibold tracking-widest text-abys-muted">{t(locale, "profit.top").toLocaleUpperCase(locale)}</h2>
        <ol className="mt-3 list-none space-y-1.5 p-0">
          {pulse.topProducts.map((p, i) => (
            <li key={p.productId} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 text-abys-ink">{i + 1}. {p.name}</span>
              <span className="text-abys-muted">
                <span className="font-medium text-abys-navy">{money(p.revenue, locale)}</span> · {t(locale, "profit.top.line", { units: p.units.toLocaleString(locale === "en" ? "en-US" : "tr-TR"), profit: p.profit === null ? "—" : money(p.profit, locale) })}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
