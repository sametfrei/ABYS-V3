"use client";

import { SafetyAlert, SafetyDefectNote } from "@/components/AiSafety";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ForecastPreview } from "@/components/ForecastPreview";
import { DailyBriefingCard } from "@/components/DailyBriefingCard";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";
import { useSession } from "@/lib/use-session";
import { formatScore, severityKey } from "@/app/dashboard/risk/view-model";
import { kpiSignalTitle } from "@/lib/signal-title";
import {
  canFollowNotice,
  deriveDataNotices,
  loadCommandCenter,
  nextTabIndexForKey,
  selectCriticalIntelligence,
  selectDecisionCenter,
  selectExecutiveOverview,
  selectRiskCenter,
  type Brief,
  type CalibrationSummary,
  type CommandData,
  type CommandCenterFailureReason,
  type DataNotice,
} from "@/lib/command-center/model";
import { localizeServerText } from "@/lib/server-text-i18n";

/**
 * Yönetim Komuta Merkezi (Faz 4). Dört modül de tek bir org-izolasyonlu
 * `/api/command-center` yanıtından beslenir; her modül yalnızca kendi
 * sorumluluğundaki veriyi seçer:
 *
 * - Yönetici Özeti: sektör bağlamlı günlük brifing + en kritik vaka brifingi + öngörü önizlemesi
 * - Kritik İstihbarat: kritik/uyarı sinyalleri
 * - Karar Merkezi: açık kararlar + kötüleşmeyen ölçülmüş sonuçlar
 * - Risk Merkezi: risk dağılımı + geciken aksiyonlar + kötüleşen sonuçlar
 */

type ModuleId = "overview" | "critical" | "decision" | "risk";

const MODULES: { id: ModuleId; key: ShellKey; hint: ShellKey }[] = [
  { id: "overview", key: "commandCenter.moduleOverview", hint: "commandCenter.moduleOverviewHint" },
  { id: "critical", key: "commandCenter.moduleCritical", hint: "commandCenter.moduleCriticalHint" },
  { id: "decision", key: "commandCenter.moduleDecision", hint: "commandCenter.moduleDecisionHint" },
  { id: "risk", key: "commandCenter.moduleRisk", hint: "commandCenter.moduleRiskHint" },
];

const SEV_COLOR: Record<string, string> = {
  critical: "var(--abys-critical)",
  warning: "var(--abys-warning)",
  info: "var(--abys-accent)",
  healthy: "var(--abys-healthy)",
};

const SEV_LABEL: Record<string, ShellKey> = {
  critical: "commandCenter.severityCritical",
  warning: "commandCenter.severityWarning",
  info: "commandCenter.severityInfo",
};

const OUTCOME_LABEL: Record<string, ShellKey> = {
  improved: "commandCenter.outcomeImproved",
  unchanged: "commandCenter.outcomeUnchanged",
  worsened: "commandCenter.outcomeWorsened",
};

const ERROR_KEY: Record<CommandCenterFailureReason, ShellKey> = {
  timeout: "commandCenter.errorTimeout",
  http: "commandCenter.errorHttp",
  invalid: "commandCenter.errorInvalid",
  network: "commandCenter.errorNetwork",
};

type DataState =
  | { status: "loading" }
  | { status: "ready"; data: CommandData }
  | { status: "error"; reason: CommandCenterFailureReason };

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

const NOTICE_STYLE: Record<DataNotice["severity"], string> = {
  critical: "border-abys-critical/30 bg-abys-critical-soft text-abys-critical",
  warning: "border-abys-warning/30 bg-abys-warning-soft text-abys-warning",
  info: "border-abys-cream-border bg-white/70 text-abys-muted",
};

/** Veri/AI durumu: boş, bayat, başarısız veya eksik yapılandırma dürüstçe söylenir. */
function DataNotices({
  locale,
  notices,
  role,
}: {
  locale: Locale;
  notices: DataNotice[];
  role: string | null;
}) {
  return (
    <ul aria-label={t(locale, "commandCenter.dataStatus")} className="mt-3 space-y-1.5">
      {notices.map((notice) => {
        const text = formatMessage(locale, `commandCenter.notice.${notice.kind}` as ShellKey, {
          value: notice.value ?? "",
          subject: notice.subject ?? "",
        });
        const className = `block rounded-lg border px-3 py-2 text-xs leading-relaxed ${NOTICE_STYLE[notice.severity]}`;
        return (
          <li key={notice.kind}>
            {canFollowNotice(notice, role) ? (
              <Link href={notice.href} className={`${className} hover:underline`}>
                {text}
              </Link>
            ) : (
              <p className={className}>{text}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function severityLabel(locale: Locale, severity: string): string {
  const key = SEV_LABEL[severity];
  return key ? t(locale, key) : severity;
}

function outcomeLabel(locale: Locale, result: string): string {
  const key = OUTCOME_LABEL[result];
  return key ? t(locale, key) : result;
}

/** hideWhenEmpty: satış özeti olan ana ekranda henüz hiç karar, sinyal veya aksiyon yoksa sıfırlarla dolu bölüm gösterilmez. */
export function CommandCenter({ hideWhenEmpty = false }: { hideWhenEmpty?: boolean }) {
  const locale = useLocale();
  const session = useSession();
  const tabBase = useId();
  const [state, setState] = useState<DataState>({ status: "loading" });
  const [module, setModule] = useState<ModuleId>("overview");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    void loadCommandCenter({ signal: controller.signal })
      .then((result) => {
        if (cancelled) return;
        setState(
          result.ok
            ? { status: "ready", data: result.data }
            : { status: "error", reason: result.reason }
        );
      })
      .catch(() => {
        // loadCommandCenter normalde fırlatmaz; yine de yükleme ekranının
        // sonsuza kadar kalmaması için son savunma hattı.
        if (!cancelled) setState({ status: "error", reason: "network" });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [attempt]);

  if (state.status === "loading") {
    if (hideWhenEmpty) return null;
    return (
      <section
        aria-labelledby="command-center-heading"
        aria-busy="true"
        className="mb-10 rounded-2xl border border-abys-cream-border bg-abys-cream/60 p-6"
      >
        <h2 id="command-center-heading" className="text-sm font-semibold text-abys-navy">
          {t(locale, "commandCenter.heading")}
        </h2>
        <p role="status" className="mt-3 text-sm text-abys-muted">
          {t(locale, "commandCenter.loading")}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-20 animate-pulse rounded-xl border border-abys-cream-border bg-white/60" />
          ))}
        </div>
      </section>
    );
  }

  if (state.status === "error") {
    return (
      <section aria-labelledby="command-center-heading" className="mb-10 rounded-2xl border border-abys-cream-border bg-abys-cream/60 p-6">
        <h2 id="command-center-heading" className="text-sm font-semibold text-abys-navy">
          {t(locale, "commandCenter.heading")}
        </h2>
        <div role="alert" className="mt-3 rounded-xl border border-abys-critical/30 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
          <p>{t(locale, ERROR_KEY[state.reason])}</p>
          <button
            type="button"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((value) => value + 1);
            }}
            className="mt-2 font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-abys-accent"
          >
            {t(locale, "commandCenter.retry")}
          </button>
        </div>
      </section>
    );
  }

  const data = state.data;
  const critCount = data.signals.bySeverity.critical ?? 0;
  const warnCount = data.signals.bySeverity.warning ?? 0;
  const decisionsTotal = data.decisionsTotal ?? data.decisions.length;
  const openActions =
    data.actions.openTotal ??
    (data.actions.byStatus.open ?? 0) + (data.actions.byStatus.in_progress ?? 0);
  const improvedTotal =
    data.outcomesImprovedTotal ?? data.outcomes.filter((outcome) => outcome.result === "improved").length;
  const activeHint = MODULES.find((item) => item.id === module)?.hint;
  const notices = deriveDataNotices(data.dataStatus);
  if (
    hideWhenEmpty &&
    decisionsTotal + critCount + warnCount + openActions + improvedTotal === 0 &&
    !data.brief &&
    notices.every((notice) => notice.severity === "info")
  ) {
    return null;
  }

  return (
    <section aria-labelledby="command-center-heading" className="mb-10 rounded-2xl border border-abys-cream-border bg-abys-cream/60 p-4 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-abys-cream-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="command-center-heading" className="text-sm font-semibold text-abys-navy">
            {t(locale, "commandCenter.heading")}
          </h2>
          {activeHint && (
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-abys-muted">
              {t(locale, activeHint)}
            </p>
          )}
        </div>
        <span className="text-[11px] text-abys-muted">
          {data.lastActivityAt
            ? formatMessage(locale, "commandCenter.lastActivity", {
                time: new Date(data.lastActivityAt).toLocaleString(locale, {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              })
            : t(locale, "commandCenter.noActivity")}
        </span>
      </div>

      {/* Hangi sekme açık olursa olsun can güvenliği uyarısı en üsttedir. */}
      {(data.brief?.safetyHazards?.length ?? 0) > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-xs text-abys-ink break-words">{data.brief?.currentCondition}</p>
          <SafetyAlert hazards={data.brief?.safetyHazards} locale={locale} />
        </div>
      )}
      {data.brief?.safetyDefect && (
        <div className="mt-3">
          <p className="mb-1 text-xs text-abys-ink break-words">{data.brief.currentCondition}</p>
          <SafetyDefectNote locale={locale} />
        </div>
      )}
      {notices.length > 0 && <DataNotices locale={locale} notices={notices} role={session?.role ?? null} />}

      <div
        role="tablist"
        aria-label={t(locale, "commandCenter.modules")}
        aria-orientation="horizontal"
        className="mt-4 flex flex-wrap gap-1.5"
      >
        {MODULES.map((item) => {
          const active = module === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${tabBase}-tab-${item.id}`}
              aria-selected={active}
              aria-controls={`${tabBase}-panel`}
              tabIndex={active ? 0 : -1}
              onClick={() => setModule(item.id)}
              onKeyDown={(event) => {
                const nextIndex = nextTabIndexForKey(
                  event.key,
                  MODULES.findIndex((entry) => entry.id === module),
                  MODULES.length
                );
                if (nextIndex === null) return;
                const next = MODULES[nextIndex];
                if (!next) return;
                event.preventDefault();
                setModule(next.id);
                requestAnimationFrame(() =>
                  document.getElementById(`${tabBase}-tab-${next.id}`)?.focus()
                );
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-abys-accent/40 ${
                active
                  ? "bg-abys-navy text-white"
                  : "bg-white/60 text-abys-muted hover:bg-white hover:text-abys-navy"
              }`}
            >
              {t(locale, item.key)}
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t(locale, "commandCenter.statDecisions")} value={decisionsTotal} href="/dashboard/decisions" tone={decisionsTotal > 0 ? "warning" : "healthy"} />
        <Stat label={t(locale, "commandCenter.statSignals")} value={`${critCount} / ${warnCount}`} href="/dashboard/alerts" tone={critCount > 0 ? "critical" : warnCount > 0 ? "warning" : "healthy"} />
        <Stat label={t(locale, "commandCenter.statActions")} value={openActions} href="/dashboard/actions" tone={openActions > 0 ? "warning" : "healthy"} />
        <Stat label={t(locale, "commandCenter.statImproved")} value={improvedTotal} href="/dashboard/memory" tone="healthy" />
      </div>

      <div
        role="tabpanel"
        id={`${tabBase}-panel`}
        aria-labelledby={`${tabBase}-tab-${module}`}
        className="mt-5"
      >
        {module === "overview" && <OverviewModule data={data} locale={locale} />}
        {module === "critical" && <CriticalModule data={data} locale={locale} />}
        {module === "decision" && <DecisionModule data={data} locale={locale} />}
        {module === "risk" && <RiskModule data={data} locale={locale} />}
      </div>
    </section>
  );
}

function OverviewModule({ data, locale }: { data: CommandData; locale: Locale }) {
  const { brief, calibration } = selectExecutiveOverview(data);
  return (
    <div className="space-y-5">
      <DailyBriefingCard locale={locale} />
      {brief ? (
        <ExecutiveBrief locale={locale} brief={brief} calibration={calibration} />
      ) : (
        <EmptyPanel text={t(locale, "commandCenter.emptyBrief")} />
      )}
      <ForecastPreview locale={locale} />
    </div>
  );
}

function CriticalModule({ data, locale }: { data: CommandData; locale: Locale }) {
  const { signals, opportunities, opportunitiesTotal } = selectCriticalIntelligence(data);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block
        title={t(locale, "commandCenter.blockCriticalSignals")}
        href="/dashboard/alerts"
        empty={signals.length === 0}
        emptyText={t(locale, "commandCenter.emptyCriticalSignals")}
        viewAll={t(locale, "commandCenter.viewAll")}
      >
        <SignalRows items={signals} locale={locale} />
      </Block>
      <Block
        title={formatMessage(locale, "commandCenter.blockOpportunities", { count: opportunitiesTotal })}
        href="/dashboard/alerts"
        empty={opportunities.length === 0}
        emptyText={t(locale, "commandCenter.emptyOpportunities")}
        viewAll={t(locale, "commandCenter.viewAll")}
      >
        {opportunities.map((item) => (
          <li key={item.id} className="flex items-start gap-2 text-sm">
            <Dot color={SEV_COLOR.healthy} />
            <span className="flex-1 text-abys-ink">{item.kpi ? kpiSignalTitle(locale, item.kpi) : item.title}</span>
          </li>
        ))}
      </Block>
    </div>
  );
}

function DecisionModule({ data, locale }: { data: CommandData; locale: Locale }) {
  const { decisions, outcomes } = selectDecisionCenter(data);
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      <Block
        title={t(locale, "commandCenter.blockDecisions")}
        href="/dashboard/decisions"
        empty={decisions.length === 0}
        emptyText={t(locale, "commandCenter.emptyDecisions")}
        viewAll={t(locale, "commandCenter.viewAll")}
      >
        <DecisionRows items={decisions} locale={locale} />
      </Block>
      <Block
        title={t(locale, "commandCenter.blockDecisionOutcomes")}
        href="/dashboard/memory"
        empty={outcomes.length === 0}
        emptyText={t(locale, "commandCenter.emptyDecisionOutcomes")}
        viewAll={t(locale, "commandCenter.viewAll")}
      >
        <OutcomeRows items={outcomes} locale={locale} />
      </Block>
    </div>
  );
}

function RiskModule({ data, locale }: { data: CommandData; locale: Locale }) {
  const risk = selectRiskCenter(data);
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-abys-cream-border bg-white/60 p-4">
        <p className="text-[10px] font-semibold text-abys-muted">
          {t(locale, "commandCenter.riskDistribution")}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <RiskCount label={t(locale, "commandCenter.severityCritical")} value={risk.bySeverity.critical ?? 0} tone="critical" />
          <RiskCount label={t(locale, "commandCenter.severityWarning")} value={risk.bySeverity.warning ?? 0} tone="warning" />
          <RiskCount label={t(locale, "commandCenter.severityInfo")} value={risk.bySeverity.info ?? 0} tone="info" />
        </div>
        <p className="mt-3 text-[11px] text-abys-muted">
          {t(locale, "commandCenter.signalsTotal")}: {risk.signalsTotal}
        </p>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold text-abys-navy">{t(locale, "risk.topItems")}</p>
          <Link href="/dashboard/risk" className="text-[11px] text-abys-accent hover:underline">
            {t(locale, "risk.viewAll")}
          </Link>
        </div>
        {risk.ranked.length === 0 ? (
          <p className="text-sm text-abys-muted">{t(locale, "risk.emptyShort")}</p>
        ) : (
          <ol className="space-y-1.5 list-none p-0 m-0">
            {risk.ranked.map((item) => (
              <li key={item.kpiKey} className="flex items-center gap-2 text-sm text-abys-ink">
                <span className="text-xs text-abys-muted w-5">#{item.rank}</span>
                <span className="flex-1 truncate">{item.kpiLabel}</span>
                <span className="text-xs text-abys-muted">{t(locale, severityKey(item.severity))}</span>
                <span className="font-semibold text-abys-navy">{formatScore(item.score, locale)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Block
          title={
            risk.overdueTotal
              ? formatMessage(locale, "commandCenter.blockActionsOverdue", { count: risk.overdueTotal })
              : t(locale, "commandCenter.blockActions")
          }
          href="/dashboard/actions"
          empty={risk.overdueActions.length === 0}
          emptyText={t(locale, "commandCenter.emptyOverdue")}
          viewAll={t(locale, "commandCenter.viewAll")}
        >
          <ActionRows items={risk.overdueActions} locale={locale} showOverdue />
        </Block>
        <Block
          title={t(locale, "commandCenter.blockWorsened")}
          href="/dashboard/memory"
          empty={risk.worsenedTotal === 0}
          emptyText={t(locale, "commandCenter.emptyWorsened")}
          viewAll={t(locale, "commandCenter.viewAll")}
        >
          <OutcomeRows items={risk.worsenedOutcomes} locale={locale} />
        </Block>
      </div>
    </div>
  );
}

function DecisionRows({ items, locale }: { items: CommandData["decisions"]; locale: Locale }) {
  return (
    <>
      {items.map((decision) => (
        <li key={decision.id} className="flex items-start gap-2 text-sm">
          <Dot color={SEV_COLOR[decision.severity] ?? SEV_COLOR.info} />
          <span className="flex-1 text-abys-ink">{localizeServerText(decision.title, locale)}</span>
          {decision.confidence !== null && <span className="shrink-0 text-xs text-abys-muted">{locale === "tr" ? `%${decision.confidence}` : `${decision.confidence}%`}</span>}
        </li>
      ))}
    </>
  );
}

function SignalRows({ items, locale }: { items: CommandData["signals"]["top"]; locale: Locale }) {
  return (
    <>
      {items.map((signal) => (
        <li key={signal.id} className="flex items-start gap-2 text-sm">
          <Dot color={SEV_COLOR[signal.severity] ?? SEV_COLOR.info} />
          <span className="flex-1 text-abys-ink">{signal.kpi ? kpiSignalTitle(locale, signal.kpi) : signal.title}</span>
          <span className="shrink-0 text-xs text-abys-muted">{severityLabel(locale, signal.severity)}</span>
        </li>
      ))}
    </>
  );
}

function ActionRows({
  items,
  locale,
  showOverdue = false,
}: {
  items: CommandData["actions"]["open"];
  locale: Locale;
  showOverdue?: boolean;
}) {
  return (
    <>
      {items.map((action) => (
        <li key={action.id} className="flex items-start gap-2 text-sm">
          <Dot color={action.overdue ? SEV_COLOR.critical : action.status === "in_progress" ? SEV_COLOR.warning : SEV_COLOR.info} />
          <span className="flex-1 text-abys-ink">{action.title}</span>
          <span className="shrink-0 text-right text-xs text-abys-muted">
            {showOverdue && action.overdueDays !== null && action.overdueDays !== undefined
              ? formatMessage(locale, "commandCenter.overdueDays", { days: action.overdueDays })
              : action.owner}
          </span>
        </li>
      ))}
    </>
  );
}

function OutcomeRows({ items, locale }: { items: CommandData["outcomes"]; locale: Locale }) {
  return (
    <>
      {items.map((outcome, index) => (
        <li key={`${outcome.result}-${index}`} className="flex items-start gap-2 text-sm">
          <Dot color={outcome.result === "improved" ? SEV_COLOR.healthy : outcome.result === "worsened" ? SEV_COLOR.critical : SEV_COLOR.info} />
          <span className="flex-1 text-abys-ink">{outcome.lesson || outcome.note}</span>
          <span className="shrink-0 text-xs text-abys-muted">{outcomeLabel(locale, outcome.result)}</span>
        </li>
      ))}
    </>
  );
}

function RiskCount({ label, value, tone }: { label: string; value: number; tone: "critical" | "warning" | "info" }) {
  return (
    <div className="rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2">
      <p className="text-[10px] text-abys-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: SEV_COLOR[tone] }}>
        {value}
      </p>
    </div>
  );
}

const RELIABILITY_LABEL: Record<string, ShellKey> = {
  verified: "commandCenter.reliabilityVerified",
  estimated: "commandCenter.reliabilityEstimated",
  unknown: "commandCenter.reliabilityUnknown",
};

const CALIBRATION_NOTE: Record<string, ShellKey> = {
  overconfident: "commandCenter.calibrationNoteOverconfident",
  aligned: "commandCenter.calibrationNoteAligned",
  underconfident: "commandCenter.calibrationNoteUnderconfident",
};

function calibrationText(
  confidence: number | null,
  calibration: CalibrationSummary | null | undefined,
  locale: Locale
): string | null {
  if (!calibration || confidence === null) return null;
  const bucket = calibration.buckets.find((item) => confidence >= item.min && confidence <= item.max);
  if (!bucket) return null;
  if (bucket.status === "measured" && bucket.direction && bucket.improvedRate !== null) {
    const noteKey = CALIBRATION_NOTE[bucket.direction];
    return formatMessage(locale, "commandCenter.calibrationMeasured", {
      count: bucket.withOutcome,
      rate: (bucket.improvedRate * 100).toLocaleString(locale, { maximumFractionDigits: 1 }),
      note: noteKey ? t(locale, noteKey) : "",
    });
  }
  return formatMessage(locale, "commandCenter.calibrationInsufficient", {
    count: bucket.withOutcome,
    threshold: calibration.threshold,
  });
}

function ExecutiveBrief({
  locale,
  brief,
  calibration,
}: {
  locale: Locale;
  brief: Brief;
  calibration?: CalibrationSummary | null;
}) {
  const calibrationNote = calibrationText(brief.confidence, calibration, locale);
  return (
    <div className="rounded-xl border border-abys-accent/25 bg-white/70 p-5">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[11px] font-semibold text-abys-accent">{t(locale, "commandCenter.briefHeading")}</p>
        {brief.confidence !== null && <span className="text-xs text-abys-muted">{formatMessage(locale, "commandCenter.briefConfidence", { confidence: brief.confidence })}</span>}
      </div>
      <div className="space-y-2.5 text-sm">
        <BriefLine label={t(locale, "commandCenter.briefCurrent")} value={brief.currentCondition} />
        {brief.businessImpact && <BriefLine label={t(locale, "commandCenter.briefImpact")} value={localizeServerText(brief.businessImpact, locale)} />}
        {brief.nextDevelopment && <BriefLine label={t(locale, "commandCenter.briefNext")} value={brief.nextDevelopment} />}
        {brief.recommendedAction && <BriefLine label={t(locale, "commandCenter.briefRecommended")} value={brief.recommendedAction} accent />}
        {brief.confidenceRationale && <BriefLine label={t(locale, "commandCenter.briefRationale")} value={localizeServerText(brief.confidenceRationale, locale)} muted />}
        {calibrationNote && <BriefLine label={t(locale, "commandCenter.briefCalibration")} value={calibrationNote} muted />}
      </div>
      {brief.topEvidence.length > 0 && (
        <div className="mt-3 border-t border-abys-cream-border pt-3">
          <p className="mb-1.5 text-xs font-semibold text-abys-navy">{t(locale, "commandCenter.evidenceHeading")}</p>
          <ul className="space-y-1">
            {brief.topEvidence.map((evidence, index) => (
              <li key={index} className="flex items-start gap-2 text-xs text-abys-ink">
                <span className="shrink-0 text-abys-muted">
                  [{RELIABILITY_LABEL[evidence.reliability] ? t(locale, RELIABILITY_LABEL[evidence.reliability]) : evidence.reliability}]
                </span>
                <span>{localizeServerText(evidence.fact, locale)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Link href="/dashboard/decisions" className="mt-3 inline-block text-xs text-abys-accent hover:underline">
        {t(locale, "commandCenter.ctaReviewDecision")} →
      </Link>
    </div>
  );
}

function BriefLine({ label, value, accent, muted }: { label: string; value: string; accent?: boolean; muted?: boolean }) {
  return (
    <div className="flex gap-3">
      <span className="w-28 shrink-0 pt-0.5 text-xs text-abys-muted">{label}</span>
      <span className={`flex-1 ${accent ? "font-medium text-abys-navy" : muted ? "pt-0.5 text-xs text-abys-muted" : "text-abys-ink"}`}>{value}</span>
    </div>
  );
}

function Stat({ label, value, href, tone }: { label: string; value: string | number; href: string; tone: string }) {
  const color = SEV_COLOR[tone] ?? SEV_COLOR.info;
  return (
    <Link href={href} className="rounded-xl border border-abys-cream-border bg-white/60 px-4 py-3 transition-colors hover:bg-white">
      <p className="font-mono text-2xl" style={{ color }}>{value}</p>
      <p className="mt-1 text-[11px] leading-tight text-abys-muted">{label}</p>
    </Link>
  );
}

function Block({ title, href, empty, emptyText, viewAll, children }: { title: string; href: string; empty: boolean; emptyText: string; viewAll: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-abys-navy">{title}</p>
        <Link href={href} className="text-[11px] text-abys-accent hover:underline">{viewAll}</Link>
      </div>
      {empty ? (
        <p className="text-sm text-abys-muted">{emptyText}</p>
      ) : (
        <ul className="space-y-1.5">{children}</ul>
      )}
    </div>
  );
}

function EmptyPanel({ text }: { text: string }) {
  return (
    <p className="rounded-xl border border-dashed border-abys-cream-border bg-white/60 px-4 py-8 text-center text-sm text-abys-muted">
      {text}
    </p>
  );
}

function Dot({ color }: { color: string }) {
  return <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}
