"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale, type ShellKey } from "@/lib/i18n";
import { findingSentence } from "@/lib/intelligence/business-pulse";
import { kpiSignalTitle } from "@/lib/signal-title";
import type { PriorityFactor, PriorityItem, PriorityKind } from "@/lib/priorities";

interface QueueResponse {
  method: string;
  generatedAt: string;
  items: PriorityItem[];
  total: number;
  counts: Partial<Record<PriorityKind, number>>;
  infoSignals?: number;
}

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

const KIND_TONE: Record<PriorityKind, string> = {
  action_overdue: "bg-abys-critical-soft text-abys-critical",
  action_blocked: "bg-abys-critical-soft text-abys-critical",
  review_overdue: "bg-abys-critical-soft text-abys-critical",
  business_finding: "bg-abys-warning-soft text-abys-warning",
  decision_case: "bg-abys-warning-soft text-abys-warning",
  signal: "bg-abys-warning-soft text-abys-warning",
  execution_approval: "bg-abys-navy/10 text-abys-navy",
  kpi_approval: "bg-abys-navy/10 text-abys-navy",
  action_due_soon: "bg-white text-abys-ink border border-abys-cream-border",
  review_due_soon: "bg-white text-abys-ink border border-abys-cream-border",
};

const SUMMARY: Array<{ key: ShellKey; kinds: PriorityKind[] }> = [
  { key: "priorities.sum.findings", kinds: ["business_finding"] },
  { key: "priorities.sum.actions", kinds: ["action_overdue", "action_due_soon", "action_blocked"] },
  { key: "priorities.sum.cases", kinds: ["decision_case"] },
  { key: "priorities.sum.signals", kinds: ["signal"] },
  { key: "priorities.sum.reviews", kinds: ["review_overdue", "review_due_soon"] },
  { key: "priorities.sum.approvals", kinds: ["execution_approval", "kpi_approval"] },
];

const RULES: ShellKey[] = [
  "priorities.rule.findings",
  "priorities.rule.actions",
  "priorities.rule.blocked",
  "priorities.rule.cases",
  "priorities.rule.ownership",
  "priorities.rule.signals",
  "priorities.rule.reviews",
  "priorities.rule.approvals",
  "priorities.rule.cap",
];

function factorText(locale: Locale, factor: PriorityFactor): string {
  return `${t(locale, `priorities.factor.${factor.code}` as ShellKey, { value: factor.value ?? 0 })} +${factor.points}`;
}

function itemTitle(locale: Locale, item: PriorityItem): string {
  if (item.finding) return findingSentence(item.finding, locale);
  return item.kpi ? kpiSignalTitle(locale, item.kpi) : item.title;
}

export default function PrioritiesPage() {
  const locale = useLocale();
  const [data, setData] = useState<QueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"forbidden" | "unauthorized" | "failed" | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/priorities", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) return setError("unauthorized");
        if (res.status === 403) return setError("forbidden");
        if (!res.ok) return setError("failed");
        setData((await res.json()) as QueueResponse);
      } catch {
        if (!cancelled) setError("failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "priorities.eyebrow")}
        title={t(locale, "priorities.title")}
        accent={t(locale, "priorities.titleAccent")}
        desc={t(locale, "priorities.subtitle")}
      />
      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-4xl">
        <p className="mb-4 text-xs text-abys-muted" data-testid="priorities-method">
          {t(locale, "priorities.method")}
        </p>
        {loading ? (
          <p role="status" className="text-sm text-abys-muted">{t(locale, "priorities.loading")}</p>
        ) : error ? (
          <p role="alert" className="text-sm text-abys-critical">{t(locale, `priorities.error.${error}` as ShellKey)}</p>
        ) : !data ? null : (
          <>
            <ul className="mb-6 grid grid-cols-2 sm:grid-cols-6 gap-2 list-none p-0" aria-label={t(locale, "priorities.summary")}>
              {SUMMARY.map(({ key, kinds }) => (
                <li key={key} className="rounded-xl border border-abys-cream-border bg-abys-cream px-3 py-2">
                  <p className="text-[11px] uppercase tracking-wide text-abys-muted">{t(locale, key)}</p>
                  <p className="font-serif text-xl text-abys-navy">{kinds.reduce((sum, kind) => sum + (data.counts[kind] ?? 0), 0)}</p>
                </li>
              ))}
            </ul>

            {data.items.length === 0 ? (
              <p className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 text-sm text-abys-muted">{t(locale, "priorities.empty")}</p>
            ) : (
              <ol className="space-y-2 list-none p-0" data-testid="priorities-list">
                {data.items.map((item, index) => (
                  <li key={item.id} data-kind={item.kind} className="rounded-xl border border-abys-cream-border bg-abys-cream px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-abys-muted">
                          <span className="mr-2 font-semibold text-abys-navy">#{index + 1}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] ${KIND_TONE[item.kind]}`}>{t(locale, `priorities.kind.${item.kind}` as ShellKey)}</span>
                        </p>
                        <p className="mt-1 text-sm text-abys-ink">{itemTitle(locale, item)}</p>
                        <p className="mt-1 text-xs text-abys-muted">
                          <span className="font-medium">{t(locale, "priorities.why")}</span> {item.factors.map((factor) => factorText(locale, factor)).join(" · ")}
                        </p>
                        {item.rawScore > item.score && (
                          <p className="mt-0.5 text-xs text-abys-muted" data-testid="priority-scaled">{t(locale, "priorities.scaled", { raw: item.rawScore, score: item.score })}</p>
                        )}
                        {(item.dueAt || item.owner) && (
                          <p className="mt-0.5 text-xs text-abys-muted">
                            {item.dueAt ? t(locale, "priorities.due", { date: new Date(item.dueAt).toLocaleDateString(locale, { timeZone: "UTC" }) }) : ""}
                            {item.dueAt && item.owner ? " · " : ""}
                            {item.owner ? t(locale, "priorities.owner", { name: item.owner }) : ""}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <span className="font-serif text-2xl text-abys-navy" aria-label={t(locale, "priorities.scoreLabel", { score: item.score })}>{item.score}</span>
                        <Link href={item.href} className="rounded-full border px-3 py-1 text-xs">{t(locale, "priorities.open")}</Link>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {(data.infoSignals ?? 0) > 0 && (
              <p className="mt-3 text-xs text-abys-muted" data-testid="priorities-info-signals">
                <Link href="/dashboard/alerts" className="hover:underline">{t(locale, "priorities.infoSignals", { count: data.infoSignals ?? 0 })}</Link>
              </p>
            )}
            {data.total > data.items.length && (
              <p className="mt-3 text-xs text-abys-muted">{t(locale, "priorities.truncated", { shown: data.items.length, total: data.total })}</p>
            )}
            <details className="mt-6 rounded-xl border border-abys-cream-border bg-white/50 p-4 text-xs text-abys-muted">
              <summary className="cursor-pointer text-abys-navy">{t(locale, "priorities.howTitle")}</summary>
              <ul className="mt-2 list-disc pl-5 space-y-1">
                {RULES.map((rule) => <li key={rule}>{t(locale, rule)}</li>)}
              </ul>
              <p className="mt-2">{t(locale, "priorities.generatedAt", { date: new Date(data.generatedAt).toLocaleString(locale) })}</p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
