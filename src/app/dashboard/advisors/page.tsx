"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { PageHeader } from "@/components/PageHeader";
import { useSession } from "@/lib/use-session";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";
import {
  advisorsAfterLoad,
  advisorsErrorMessage,
  advisorsLoadStart,
  loadAdvisors,
  loadTimeline,
  timelineAfterLoad,
  timelineLoadStart,
  type AdvisorMetrics,
  type AdvisorsError,
  type AdvisorsState,
  type TimelineEntry,
  type TimelineState,
} from "@/lib/advisors-load";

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

function errorText(locale: Locale, error: AdvisorsError, scope: "list" | "timeline"): string {
  const message = advisorsErrorMessage(error, scope);
  if ("text" in message) return message.text;
  return formatMessage(locale, message.key as ShellKey, message.values ?? {});
}

function formatMinutes(locale: Locale, m: number | null): string {
  if (m === null) return "—";
  if (m < 60) return formatMessage(locale, "advisors.minutes", { value: m });
  const h = Math.floor(m / 60);
  const rem = Math.round(m % 60);
  return formatMessage(locale, "advisors.hoursMinutes", { hours: h, minutes: rem });
}

function formatTime(locale: Locale, iso: string): string {
  return new Date(iso).toLocaleString(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdvisorsPage() {
  const locale = useLocale();
  const session = useSession();
  // Metrikler doğrulanarak yüklenir: hata veya bozuk yanıt "danışman yok" olarak gösterilmez.
  const [state, setState] = useState<AdvisorsState>(advisorsLoadStart);
  const [reloadKey, setReloadKey] = useState(0);
  const { advisors } = state;
  // Zaman çizelgesi: açık danışmana bağlı tek durum; her açılış/yeniden deneme önceki isteği iptal eder.
  const [timelineState, setTimelineState] = useState<TimelineState | null>(null);
  const timelineRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    void (async () => {
      // İlk açılış ve yeniden deneme: eski danışman kartları gösterilmez.
      setState(advisorsLoadStart());
      const result = await loadAdvisors(fetch, controller.signal);
      if (controller.signal.aborted || (!result.ok && result.aborted)) return;
      setState(advisorsAfterLoad(result));
    })();
    return () => controller.abort();
  }, [session, reloadKey]);

  const closeTimeline = useCallback(() => {
    timelineRequest.current?.abort();
    timelineRequest.current = null;
    setTimelineState(null);
  }, []);

  // Oturum değişince veya sayfa kapanınca açık zaman çizelgesi isteği iptal edilir, modal kapanır.
  useEffect(() => closeTimeline, [session, closeTimeline]);

  function openTimeline(advisorRef: string) {
    timelineRequest.current?.abort();
    const controller = new AbortController();
    timelineRequest.current = controller;
    setTimelineState(timelineLoadStart(advisorRef));
    void loadTimeline(advisorRef, fetch, controller.signal).then((result) => {
      // Geç gelen yanıt (başka danışman açıldı, modal kapandı, yeniden denendi) yok sayılır.
      if (controller.signal.aborted || timelineRequest.current !== controller) return;
      timelineRequest.current = null;
      setTimelineState((current) => timelineAfterLoad(current, advisorRef, result));
    });
  }

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "advisors.eyebrow")}
        title={t(locale, "advisors.title")}
        accent={t(locale, "advisors.titleAccent")}
        desc={t(locale, "advisors.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16">
        {session === null && (
          <p className="text-sm text-abys-critical bg-abys-critical-soft rounded-lg p-3 mb-6 max-w-xl">
            {t(locale, "advisors.sessionRequired")}
          </p>
        )}

        {session && state.status === "failed" && state.error && (
          <div
            role="alert"
            className="text-sm text-abys-critical bg-abys-critical-soft rounded-lg p-3 mb-6 max-w-xl"
          >
            <p>{errorText(locale, state.error, "list")}</p>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60 transition-colors"
            >
              {t(locale, "advisors.retry")}
            </button>
          </div>
        )}

        {session && state.status === "loading" && (
          <p className="text-sm text-abys-muted" role="status">{t(locale, "advisors.loading")}</p>
        )}

        {session && state.status === "ready" && advisors !== null && advisors.length === 0 && (
          <p className="text-sm text-abys-muted max-w-xl">
            {t(locale, "advisors.empty")}
          </p>
        )}

        {session && state.status === "ready" && advisors !== null && advisors.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {advisors.map((a) => (
              <AdvisorCard key={a.advisorRef} metrics={a} onOpenTimeline={() => openTimeline(a.advisorRef)} />
            ))}
          </div>
        )}
      </div>

      {timelineState && (
        <TimelineModal
          advisorRef={timelineState.advisorRef}
          entries={timelineState.timeline}
          loading={timelineState.status === "loading"}
          error={timelineState.error ? errorText(locale, timelineState.error, "timeline") : null}
          onRetry={() => openTimeline(timelineState.advisorRef)}
          onClose={closeTimeline}
        />
      )}
    </div>
  );
}

function AdvisorCard({ metrics, onOpenTimeline }: { metrics: AdvisorMetrics; onOpenTimeline: () => void }) {
  const locale = useLocale();
  const known = metrics.activeMinutes + metrics.gapMinutes;
  const activePct = known > 0 ? Math.round((metrics.activeMinutes / known) * 100) : 0;

  return (
    <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-semibold text-abys-navy">{metrics.advisorRef}</p>
        <button
          onClick={onOpenTimeline}
          className="text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 hover:bg-white/60 transition-colors"
        >
          {t(locale, "advisors.openTimeline")}
        </button>
      </div>

      <div className="mb-1">
        <div className="flex justify-between text-[11px] text-abys-muted mb-1">
          <span>{formatMessage(locale, "advisors.active", { pct: activePct })}</span>
          <span>{formatMessage(locale, "advisors.gap", { pct: 100 - activePct })}</span>
        </div>
        <div className="h-2 rounded-full bg-abys-ink/10 overflow-hidden flex">
          <div className="h-full bg-abys-healthy" style={{ width: `${activePct}%` }} />
          <div className="h-full bg-abys-ink/20" style={{ width: `${100 - activePct}%` }} />
        </div>
      </div>
      <p className="text-[11px] text-abys-muted/70 mb-3">
        {metrics.unknownMinutes === null
          ? t(locale, "advisors.unknownNoSession")
          : formatMessage(locale, "advisors.unknownOffSession", {
              duration: formatMinutes(locale, metrics.unknownMinutes),
            })}
      </p>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <Metric
          label={t(locale, "advisors.metric.firstResponse")}
          value={formatMinutes(locale, metrics.avgFirstResponseMinutes)}
        />
        <Metric
          label={t(locale, "advisors.metric.noteAfterCall")}
          value={formatMinutes(locale, metrics.avgNoteAfterCallMinutes)}
        />
        <Metric
          label={t(locale, "advisors.metric.saleCycle")}
          value={formatMinutes(locale, metrics.avgSaleCycleMinutes)}
        />
        <Metric
          label={t(locale, "advisors.metric.abandoned")}
          value={String(metrics.abandonedCount)}
          warn={metrics.abandonedCount > 0}
        />
      </div>

      <p className="text-[11px] text-abys-muted mt-3">
        {formatMessage(locale, "advisors.footer", {
          events: metrics.eventCount,
          threshold: metrics.idleThresholdMinutes,
        })}
      </p>
      <p className="text-[11px] text-abys-muted/70 mt-1">
        {t(locale, "advisors.note")}
      </p>
    </div>
  );
}

function Metric({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <p className="text-[11px] text-abys-muted mb-0.5">{label}</p>
      <p className={`font-medium ${warn ? "text-abys-warning" : "text-abys-navy"}`}>{value}</p>
    </div>
  );
}

function TimelineModal({
  advisorRef,
  entries,
  loading,
  error,
  onRetry,
  onClose,
}: {
  advisorRef: string;
  entries: TimelineEntry[] | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  const locale = useLocale();
  const titleId = useId();
  // Odak yönetimi: açılışta içeri, Tab tuzağı, Escape ile kapatma, kapanışta açan öğeye dönüş.
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, onClose);
  return (
    // Arka plan yalnız fareyle kapatma kolaylığıdır; klavyede Escape ve kapat düğmesi aynı işi görür.
    <div
      role="presentation"
      className="fixed inset-0 bg-abys-ink/40 flex items-center justify-center z-50 p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="bg-white rounded-2xl max-w-lg w-full max-h-[80vh] overflow-y-auto p-6"
      >
        <div className="flex items-center justify-between mb-4">
          <p id={titleId} className="text-sm font-semibold text-abys-navy">
            {formatMessage(locale, "advisors.modalTitle", { advisor: advisorRef })}
          </p>
          <button type="button" onClick={onClose} className="text-xs text-abys-muted hover:text-abys-ink">
            {t(locale, "advisors.close")}
          </button>
        </div>

        {loading && (
          <p className="text-sm text-abys-muted" role="status">
            {t(locale, "advisors.loading")}
          </p>
        )}
        {!loading && error && (
          <div role="alert" className="text-sm text-abys-critical bg-abys-critical-soft rounded-lg p-3">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => {
                // Düğme yükleme durumunda kaybolur; odak diyalogda kalsın (Tab tuzağı ve Escape sürer).
                dialogRef.current?.focus();
                onRetry();
              }}
              className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60 transition-colors"
            >
              {t(locale, "advisors.timelineRetry")}
            </button>
          </div>
        )}
        {!loading && !error && entries !== null && entries.length === 0 && (
          <p className="text-sm text-abys-muted">{t(locale, "advisors.modalEmpty")}</p>
        )}
        {!loading && !error && entries !== null && entries.length > 0 && (
          <div className="space-y-1.5">
            {entries.map((e, i) => (
              <div key={i}>
                {e.isIdleGap && e.gapMinutesBefore !== null && (
                  <div className="text-[11px] text-abys-muted bg-abys-ink/5 rounded-lg px-3 py-1.5 my-1.5">
                    {formatMessage(locale, "advisors.gapLine", { minutes: e.gapMinutesBefore })}
                  </div>
                )}
                <div className="flex items-center gap-3 text-sm">
                  <span className="text-abys-muted text-xs font-mono w-24 shrink-0">
                    {formatTime(locale, e.at)}
                  </span>
                  <span className="text-abys-navy font-medium">{e.eventType}</span>
                  {e.subjectRef && <span className="text-abys-muted text-xs">· {e.subjectRef}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
