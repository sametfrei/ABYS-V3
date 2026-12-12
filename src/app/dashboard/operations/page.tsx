"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type ShellKey } from "@/lib/i18n";
import type { ComponentState, OperationsStatus } from "@/lib/operations/status";

type Locale = "tr" | "en";

/** Sayfa metinleri i18n.ts içindeki `ops.*` anahtarlarından gelir. */
function opsCopy(locale: Locale) {
  const k = (key: string) => t(locale, `ops.${key}` as ShellKey);
  return {
    eyebrow: k("eyebrow"),
    title: k("title"),
    subtitle: k("subtitle"),
    governance: k("governance"),
    principle: k("principle"),
    architecture: k("architecture"),
    statusTitle: k("statusTitle"),
    statusSub: k("statusSub"),
    refresh: k("refresh"),
    loading: k("loading"),
    loadError: k("loadError"),
    httpError: (status: number) => t(locale, "ops.httpError", { status }),
    checkedAt: k("checkedAt"),
    database: k("database"),
    ai: k("ai"),
    connectors: k("connectors"),
    dataQuality: k("dataQuality"),
    pipeline: k("pipeline"),
    pipelineCounts: k("pipelineCounts"),
    lastFailure: k("lastFailure"),
    lastActivity: k("lastActivity"),
    none: k("none"),
    policy: k("policy"),
    model: k("model"),
    credential: k("credential"),
    credentialSet: k("credentialSet"),
    credentialMissing: k("credentialMissing"),
    reachable: k("reachable"),
    unreachable: k("unreachable"),
    runs24h: k("runs24h"),
    validRuns: k("validRuns"),
    failedRuns: k("failedRuns"),
    lastRealRun: k("lastRealRun"),
    neverVerified: k("neverVerified"),
    testAi: k("testAi"),
    testing: k("testing"),
    testOk: k("testOk"),
    testFail: k("testFail"),
    connectorCount: k("connectorCount"),
    failing: k("failing"),
    overdue: k("overdue"),
    lastSuccess: k("lastSuccess"),
    pending: k("pending"),
    oldestPending: k("oldestPending"),
    areas: k("areas"),
    open: k("open"),
    flow: Array.from({ length: 6 }, (_, i) => k(`flow.${i}`)),
    states: {
      ok: k("states.ok"),
      degraded: k("states.degraded"),
      down: k("states.down"),
      not_configured: k("states.not_configured"),
      no_data: k("states.no_data"),
    } as Record<ComponentState, string>,
    links: {
      connectors: k("links.connectors"),
      quality: k("links.quality"),
      audit: k("links.audit"),
      executive: k("links.executive"),
    },
  };
}

const LINKS = [
  { key: "connectors", href: "/dashboard/connectors" },
  { key: "quality", href: "/dashboard/data-quality" },
  { key: "audit", href: "/dashboard/audit" },
  { key: "executive", href: "/dashboard" },
] as const;

const STATE_STYLE: Record<ComponentState, string> = {
  ok: "bg-abys-healthy/10 text-abys-healthy",
  degraded: "bg-amber-100 text-amber-800",
  down: "bg-red-100 text-red-700",
  not_configured: "bg-abys-cream text-abys-muted",
  no_data: "bg-abys-cream text-abys-muted",
};

function fmtTime(value: string | null, locale: Locale, none: string): string {
  if (!value) return none;
  return new Date(value).toLocaleString(locale === "tr" ? "tr-TR" : "en-GB", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function StateBadge({ state, label }: { state: ComponentState; label: string }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${STATE_STYLE[state]}`}>{label}</span>
  );
}

function Row({
  title,
  state,
  stateLabel,
  children,
}: {
  title: string;
  state: ComponentState;
  stateLabel: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-abys-ink">{title}</p>
        <div className="mt-1 space-y-0.5 text-xs text-abys-muted">{children}</div>
      </div>
      <StateBadge state={state} label={stateLabel} />
    </div>
  );
}

type TestResult = { ok: boolean; text: string } | null;

export default function OperationsPage() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE) as Locale;
  const c = opsCopy(locale);
  const [status, setStatus] = useState<OperationsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/operations/status", { cache: "no-store" });
      if (!res.ok) throw new Error(opsCopy(readLocale() as Locale).httpError(res.status));
      setStatus((await res.json()) as OperationsStatus);
    } catch (err) {
      setError(clientErrorMessage(err, t(readLocale() as Locale, "ops.loadFailed")));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Sayfa açılışında gerçek durumu bir kez çek.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function runAiTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/operations/ai-test", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        provider?: string;
        latencyMs?: number;
        issue?: string;
        issueCode?: string | null;
        issueParams?: Record<string, string>;
        error?: string;
        state?: string;
      };
      if (res.ok && body.ok) {
        setTestResult({ ok: true, text: `${c.testOk}: ${body.provider} · ${body.latencyMs} ms` });
      } else {
        setTestResult({
          ok: false,
          text: `${c.testFail}: ${
            body.issueCode
              ? t(locale, `ops.issue.${body.issueCode}` as ShellKey, body.issueParams)
              : (body.issue ?? body.error ?? body.state ?? c.httpError(res.status))
          }`,
        });
      }
    } catch (err) {
      setTestResult({ ok: false, text: `${clientErrorMessage(err, c.testFail)}` });
    } finally {
      setTesting(false);
      void load();
    }
  }

  const ai = status?.ai;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10">
      <div>
        <p className="text-[10px] font-semibold tracking-[.24em] text-abys-accent">{c.eyebrow}</p>
        <h1 className="mt-2 font-serif text-3xl text-abys-navy">{c.title}</h1>
        <p className="mt-2 max-w-2xl text-sm text-abys-muted">{c.subtitle}</p>
      </div>

      <section className="mt-7 rounded-2xl border border-abys-cream-border bg-white/70 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl text-abys-navy">{c.statusTitle}</h2>
            <p className="mt-1 text-xs text-abys-muted">{c.statusSub}</p>
          </div>
          <div className="flex items-center gap-3">
            {status && (
              <span className="text-[11px] text-abys-muted">
                {c.checkedAt}: {fmtTime(status.checkedAt, locale, c.none)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="rounded-lg border border-abys-cream-border px-3 py-1.5 text-xs text-abys-navy hover:border-abys-accent/40 disabled:opacity-50"
            >
              {c.refresh}
            </button>
          </div>
        </div>

        {loading && !status && <p className="mt-4 text-xs text-abys-muted">{c.loading}</p>}
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {c.loadError}: {error}
          </p>
        )}

        {status && ai && (
          <div className="mt-3 divide-y divide-abys-cream-border">
            <Row title={c.database} state={status.database.state} stateLabel={c.states[status.database.state]}>
              <p>{status.database.latencyMs !== null ? `${status.database.latencyMs} ms` : status.database.error}</p>
            </Row>

            <Row title={c.ai} state={ai.state} stateLabel={c.states[ai.state]}>
              <p>
                {c.policy}: <span className="font-mono">{ai.policy}</span>
              </p>
              {ai.providers.map((provider) => (
                <p key={provider.id}>
                  {c.model}: <span className="font-mono">{provider.id}/{provider.model}</span>
                  {provider.credentialConfigured !== null && (
                    <>
                      {" · "}
                      {c.credential}: {provider.credentialConfigured ? c.credentialSet : c.credentialMissing}
                    </>
                  )}
                  {provider.id === "ollama" && ai.reachable != null && (
                    <>
                      {" · "}
                      {ai.reachable ? c.reachable : c.unreachable}
                    </>
                  )}
                </p>
              ))}
              {ai.issue && (
                <p className="text-amber-800">
                  {ai.issueCode
                    ? t(locale, `ops.issue.${ai.issueCode}` as ShellKey, ai.issueParams)
                    : ai.issue}
                </p>
              )}
              <p>
                {c.runs24h}: {ai.runs.total} ({ai.runs.valid} {c.validRuns}, {ai.runs.invalid} {c.failedRuns})
              </p>
              {ai.runs.usage && ai.runs.total > 0 && (
                <p>
                  {t(locale, "ops.usage24h", {
                    prompt: ai.runs.usage.promptTokens ?? "—",
                    completion: ai.runs.usage.completionTokens ?? "—",
                    reasoning: ai.runs.usage.reasoningTokens ?? "—",
                    credits: ai.runs.usage.creditsCharged ?? t(locale, "ops.notReported"),
                  })}
                  {ai.runs.usage.lastCreditsRemaining !== null &&
                    ` · ${t(locale, "ops.creditsRemaining", { value: ai.runs.usage.lastCreditsRemaining })}`}
                  {ai.runs.usage.lastRespondedModel &&
                    ` · ${t(locale, "ops.respondedModel", { value: ai.runs.usage.lastRespondedModel })}`}
                </p>
              )}
              <p>
                {c.lastRealRun}:{" "}
                {ai.runs.lastValidRealProviderAt
                  ? fmtTime(ai.runs.lastValidRealProviderAt, locale, c.none)
                  : c.neverVerified}
              </p>
              {!ai.deterministicOnly && ai.configured && (
                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={() => void runAiTest()}
                    disabled={testing}
                    className="rounded-lg bg-abys-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {testing ? c.testing : c.testAi}
                  </button>
                  {testResult && (
                    <p role="status" className={`mt-1.5 ${testResult.ok ? "text-abys-healthy" : "text-red-700"}`}>
                      {testResult.text}
                    </p>
                  )}
                </div>
              )}
            </Row>

            <Row
              title={c.connectors}
              state={status.connectors.state}
              stateLabel={c.states[status.connectors.state]}
            >
              <p>
                {c.connectorCount}: {status.connectors.summary.connectorCount} ·{" "}
                {status.connectors.summary.failingCount} {c.failing} · {status.connectors.summary.overdueCount}{" "}
                {c.overdue}
              </p>
              <p>
                {c.lastSuccess}: {fmtTime(status.connectors.summary.lastSuccessAt, locale, c.none)}
              </p>
              {status.connectors.scheduler && (
                <p className={status.connectors.scheduler.mode === "none" && status.connectors.summary.scheduledCount > 0 ? "text-amber-800" : undefined}>
                  {t(locale, `ops.scheduler.${status.connectors.scheduler.mode}` as ShellKey, {
                    seconds: status.connectors.scheduler.intervalSeconds ?? "",
                    scheduled: status.connectors.summary.scheduledCount,
                  })}
                </p>
              )}
            </Row>

            <Row
              title={c.dataQuality}
              state={status.dataQuality.state}
              stateLabel={c.states[status.dataQuality.state]}
            >
              <p>
                {status.dataQuality.pending} {c.pending}
                {status.dataQuality.oldestPendingAt &&
                  ` · ${c.oldestPending}: ${fmtTime(status.dataQuality.oldestPendingAt, locale, c.none)}`}
              </p>
            </Row>

            <Row title={c.pipeline} state={status.pipeline.state} stateLabel={c.states[status.pipeline.state]}>
              <p>
                {c.pipelineCounts
                  .replace("{days}", String(status.pipeline.windowDays))
                  .replace("{ok}", String(status.pipeline.success))
                  .replace("{skipped}", String(status.pipeline.skipped))
                  .replace("{failed}", String(status.pipeline.failed))}
              </p>
              {status.pipeline.lastFailedAt && (
                <p className="text-amber-800">
                  {c.lastFailure}: {status.pipeline.lastFailedStage ?? "unknown"} ·{" "}
                  {fmtTime(status.pipeline.lastFailedAt, locale, c.none)}
                </p>
              )}
            </Row>

            <div className="py-3 text-xs text-abys-muted">
              {c.lastActivity}: {fmtTime(status.lastActivityAt, locale, c.none)}
            </div>
          </div>
        )}
      </section>

      <section className="mt-6 rounded-2xl border border-abys-cream-border bg-white/70 p-5">
        <p className="text-[10px] font-semibold tracking-[.2em] text-abys-accent">{c.architecture}</p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {c.flow.map((item, i) => (
            <div
              key={item}
              className="rounded-xl bg-abys-navy px-3 py-4 text-center text-xs font-semibold tracking-wide text-white"
            >
              <span className="block text-[9px] text-white/50">0{i + 1}</span>
              {item}
            </div>
          ))}
        </div>
        <p className="mt-4 text-[10px] font-semibold tracking-[.2em] text-abys-accent">{c.governance}</p>
        <p className="mt-1 font-serif text-lg text-abys-navy">{c.principle}</p>
      </section>

      <section className="mt-6">
        <h2 className="font-serif text-xl text-abys-navy">{c.areas}</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {LINKS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className="rounded-xl border border-abys-cream-border bg-white/70 p-4 text-sm text-abys-navy transition hover:border-abys-accent/40"
            >
              {c.links[item.key]} <span className="text-abys-accent">→</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
