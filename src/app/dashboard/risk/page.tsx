"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
} from "@/lib/i18n";
import type { RiskApiItem, RiskApiResponse } from "@/lib/risk/response";
import {
  RISK_API_PATH,
  RISK_LIMIT_KEYS,
  areaLabel,
  caseHref,
  evidenceHref,
  evidenceLabelKey,
  explanationText,
  formatScore,
  kindKey,
  loadStateFromStatus,
  nearestDaysToBreach,
  scoreBarPercent,
  severityColors,
  severityKey,
  sortAreas,
  uniqueKinds,
  type RiskLoadState,
} from "./view-model";
import { localizeServerText } from "@/lib/server-text-i18n";

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

export default function RiskCenterPage() {
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<RiskLoadState>({ status: "loading" });
  const [data, setData] = useState<RiskApiResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(RISK_API_PATH, { cache: "no-store" })
      .then(async (res) => {
        const next = loadStateFromStatus(res.status);
        if (next.status === "ready") {
          const body = (await res.json()) as RiskApiResponse;
          if (!cancelled) {
            setData(body);
            setState(next);
          }
          return;
        }
        if (cancelled) return;
        if (next.status === "unauthorized") router.replace("/login");
        setState(next);
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "risk.eyebrow")}
        title={t(locale, "risk.title")}
        accent={t(locale, "risk.titleAccent")}
        desc={t(locale, "risk.subtitle")}
      />
      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-3xl space-y-5">
        {state.status === "loading" && (
          <p role="status" className="text-sm text-abys-muted">{t(locale, "risk.loading")}</p>
        )}
        {state.status === "forbidden" && (
          <p role="alert" className="text-sm text-abys-critical">{t(locale, "risk.forbidden")}</p>
        )}
        {state.status === "error" && (
          <p role="alert" className="text-sm text-abys-critical">{t(locale, "risk.error")}</p>
        )}
        {state.status === "ready" && data && <RiskBody data={data} locale={locale} />}
      </div>
    </div>
  );
}

function RiskBody({ data, locale }: { data: RiskApiResponse; locale: Locale }) {
  if (data.empty) {
    return (
      <div className="rounded-xl border border-dashed border-abys-cream-border bg-white/60 px-4 py-8 text-center">
        <p className="text-sm font-medium text-abys-ink">{t(locale, "risk.emptyTitle")}</p>
        {(data.infoSignals ?? 0) > 0 ? (
          <Link href="/dashboard/alerts" className="mt-1 block text-xs text-abys-muted hover:underline">
            {t(locale, "risk.emptyInfo", { count: data.infoSignals ?? 0 })}
          </Link>
        ) : (
          <p className="mt-1 text-xs text-abys-muted">{t(locale, "risk.emptyBody")}</p>
        )}
        <Link href="/dashboard/kpi" className="mt-3 inline-block text-xs text-abys-accent hover:underline">
          {t(locale, "risk.emptyUpload")}
        </Link>
      </div>
    );
  }
  const areas = sortAreas(data.areas);
  return (
    <>
      <section aria-label={t(locale, "risk.areas")}>
        <h2 className="text-xs font-semibold text-abys-navy mb-2">{t(locale, "risk.areas")}</h2>
        <ul className="flex flex-wrap gap-2 list-none p-0 m-0">
          {areas.map((a) => (
            <li key={a.areaId} className="rounded-xl border border-abys-cream-border bg-white/60 px-3 py-2 min-w-32">
              <p className="text-[11px] text-abys-muted">{areaLabel(a.areaId, locale)}</p>
              <p className="text-lg font-semibold text-abys-navy">{formatScore(a.score, locale)}</p>
              <p className="text-[10px] text-abys-muted">{t(locale, "risk.areaKpis", { count: a.kpiCount })}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={t(locale, "risk.ranked")}>
        <h2 className="text-xs font-semibold text-abys-navy mb-2">
          {t(locale, "risk.ranked")}{" "}
          <span className="font-normal text-abys-muted">
            {t(locale, "risk.shownOf", { shown: data.items.length, total: data.total })}
          </span>
        </h2>
        <ol className="space-y-3 list-none p-0 m-0">
          {data.items.map((item) => (
            <RiskItemCard key={item.kpiKey} item={item} locale={locale} />
          ))}
        </ol>
      </section>

      <footer className="text-[11px] text-abys-muted space-y-1" aria-label={t(locale, "risk.limits")}>
        <p className="font-semibold">{t(locale, "risk.limits")}</p>
        <ul className="list-disc list-inside">
          {RISK_LIMIT_KEYS.map((k) => (
            <li key={k}>{t(locale, k)}</li>
          ))}
        </ul>
        <p>{t(locale, "risk.engine", { version: data.engineVersion })}</p>
      </footer>
    </>
  );
}

function RiskItemCard({ item, locale }: { item: RiskApiItem; locale: Locale }) {
  const [open, setOpen] = useState(false);
  const colors = severityColors(item.severity);
  const days = nearestDaysToBreach(item);
  const panelId = `risk-evidence-${item.rank}`;
  const caseLink = caseHref(item.decisionCaseId);
  const topConfidence = item.signals.find((s) => s.signalId === item.topSignalId)?.confidence ?? null;
  return (
    <li className="rounded-xl border border-abys-cream-border bg-abys-cream overflow-hidden">
      <div className="px-5 py-4">
        {/* Dar ekranda (390px) metin sütunu rozet ile skor arasında ~90px'e
            sıkışıyordu: mobilde metin kendi satırına iner, masaüstü aynı kalır. */}
        <div className="flex flex-wrap sm:flex-nowrap items-start gap-3" data-testid="risk-card-header">
          <span className="text-xs text-abys-muted w-5 shrink-0 mt-0.5">#{item.rank}</span>
          <span
            className="text-[10px] font-semibold tracking-wide rounded-full px-2 py-1 mt-0.5 shrink-0"
            style={{ color: colors.color, background: colors.soft }}
          >
            {t(locale, severityKey(item.severity))}
          </span>
          <div className="order-last basis-full sm:order-none sm:basis-auto sm:flex-1 min-w-0">
            <p className="text-sm font-medium text-abys-ink">{item.kpiLabel}</p>
            <p className="text-xs text-abys-muted mt-0.5">{areaLabel(item.areaId, locale)}</p>
            <p className="text-xs text-abys-ink mt-1">{explanationText(item, locale)}</p>
          </div>
          <div className="ml-auto sm:ml-0 w-24 shrink-0 text-right">
            <p className="text-[10px] text-abys-muted">{t(locale, "risk.score")}</p>
            <p className="text-lg font-semibold text-abys-navy">{formatScore(item.score, locale)}</p>
          </div>
        </div>
        <div
          className="mt-3 h-1.5 rounded-full bg-abys-ink/10"
          role="meter"
          aria-label={t(locale, "risk.score")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={scoreBarPercent(item.score)}
        >
          <div
            className="h-full rounded-full"
            style={{ width: `${scoreBarPercent(item.score)}%`, background: colors.color }}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-abys-muted">
          {uniqueKinds(item).map((k) => {
            const key = kindKey(k);
            return (
              <span key={k} className="rounded-full border border-abys-ink/15 px-2 py-0.5">
                {key ? t(locale, key) : k}
              </span>
            );
          })}
          {days !== null && <span>{t(locale, "risk.daysToBreach", { days: formatScore(days, locale) })}</span>}
          {topConfidence !== null && <span>{t(locale, "risk.confidence", { value: formatScore(topConfidence, locale) })}</span>}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="ml-auto text-abys-accent hover:underline"
          >
            {t(locale, open ? "risk.collapse" : "risk.expand")}
          </button>
        </div>
      </div>

      {open && (
        <div id={panelId} className="px-5 pb-5 border-t border-abys-ink/10 pt-4 space-y-4">
          <div>
            <p className="text-xs font-semibold text-abys-muted mb-2">{t(locale, "risk.signals")}</p>
            <ul className="space-y-2 list-none p-0 m-0">
              {item.signals.map((s) => {
                const key = kindKey(s.kind);
                const c = severityColors(s.severity);
                return (
                  <li key={s.signalId} className="rounded-lg bg-white/60 px-3 py-2 text-xs text-abys-ink">
                    <p>
                      <span className="font-semibold" style={{ color: c.color }}>
                        {t(locale, severityKey(s.severity))}
                      </span>{" "}
                      {localizeServerText(s.title, locale)}
                    </p>
                    <p className="text-[11px] text-abys-muted mt-0.5">
                      {key ? t(locale, key) : s.kind} · {t(locale, "risk.score")} {formatScore(s.score, locale)} ·{" "}
                      {t(locale, "risk.confidence", { value: formatScore(s.confidence, locale) })}
                      {s.daysToBreach !== null && ` · ${t(locale, "risk.daysToBreach", { days: formatScore(s.daysToBreach, locale) })}`}
                      {s.horizonDays !== null && ` · ${t(locale, "risk.horizon", { days: formatScore(s.horizonDays, locale) })}`}
                      {s.forecast && s.forecast.p10 !== null && s.forecast.p90 !== null &&
                        ` · ${t(locale, "risk.interval", { p10: formatScore(s.forecast.p10, locale), p90: formatScore(s.forecast.p90, locale) })}`}
                      {s.forecast && s.forecast.backtestMae !== null &&
                        ` · ${t(locale, "risk.backtest", { mae: formatScore(s.forecast.backtestMae, locale), points: String(s.forecast.backtestPoints ?? "-") })}`}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold text-abys-muted mb-2">{t(locale, "risk.evidence")}</p>
            <ul className="space-y-1 list-none p-0 m-0 text-xs">
              {item.evidenceLinks.map((l) => {
                const href = evidenceHref(l);
                const label = t(locale, evidenceLabelKey(l.type));
                return (
                  <li key={`${l.type}:${l.id}`} className="text-abys-ink break-all">
                    {href ? (
                      <Link href={href} className="text-abys-accent hover:underline">
                        {label}: {l.id}
                      </Link>
                    ) : (
                      <span>
                        {label}: <code>{l.id}</code>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <Link href="/dashboard/alerts" className="text-abys-accent hover:underline">
              {t(locale, "risk.openSignals")}
            </Link>
            {caseLink ? (
              <Link href={caseLink} className="text-abys-accent hover:underline">
                {t(locale, "risk.openCase")}
              </Link>
            ) : (
              <span className="text-abys-muted">{t(locale, "risk.noCase")}</span>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
