"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import { CaseAssignmentPanel } from "@/components/CaseAssignmentPanel";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { SafetyAlert, SafetyDefectNote, SafetyNote } from "@/components/AiSafety";
import { TextCalculations } from "@/components/TextCalculations";
import { detectSafetyHazards } from "@/lib/safety-hazards";
import { calculateFromText } from "@/lib/text-calculations";
import { DecisionIntelligencePanel } from "@/components/DecisionIntelligencePanel";
import { useSession } from "@/lib/use-session";
import { getSector, type Sector } from "@/lib/sectors";
import { SEVERITY_META } from "@/lib/signals";
import { newId } from "@/lib/entities";
import { parseExpectedImpact } from "@/lib/expected-impact";
import {
  type DecisionCase,
  type ActionOption,
  type DecisionChoice,
  type CaseOwnerSummary,
  casesAssignedToMe,
  RELIABILITY_META,
} from "@/lib/decisions";
import { constraintsToPrompt, type Constraint } from "@/lib/constraints";
import { getScenarios } from "@/lib/scenarios";
import type { AiDecisionCase } from "@/lib/ai/provider";
import { casesLoadState, defaultShowAnalyzer, loadDecisionCases, showNoOpenCases, type CasesLoadStatus } from "@/lib/decision-cases-load";
import { postJsonStreamed } from "@/lib/ndjson-client";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";
import { localizeServerText } from "@/lib/server-text-i18n";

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

function reliabilityText(locale: Locale, code: string): string {
  const key = `decisions.reliability.${code}` as ShellKey;
  const label = t(locale, key);
  return label === key ? code : label;
}

function relationText(locale: Locale, code: string): string {
  const key = `decisions.relation.${code}` as ShellKey;
  const label = t(locale, key);
  return label === key ? code : label;
}

function causalMethodText(locale: Locale, code: string): string {
  const key = `decisions.causalMethod.${code}` as ShellKey;
  const label = t(locale, key);
  return label === key ? code : label;
}

function levelText(locale: Locale, code: string): string {
  const key = `decisions.level.${code}` as ShellKey;
  const label = t(locale, key);
  return label === key ? code : label;
}

function severityText(locale: Locale, code: string): string {
  const key = `decisions.severity.${code}` as ShellKey;
  const label = t(locale, key);
  return label === key ? code : label;
}

/** Başarılı karar kaydının kullanıcıya geri bildirimi için özeti. */
interface DecisionSaved {
  title: string;
  choice: DecisionChoice;
  /** Sunucu gerçekten bir sorumlu aksiyon oluşturduysa true (yanıttaki actionId). */
  actionCreated: boolean;
}

interface CalibrationSummary {
  status: "measured" | "partial" | "insufficient_evidence";
  totalWithOutcome: number;
  threshold: number;
  buckets: Array<{
    key: string;
    label: string;
    min: number;
    max: number;
    statedConfidence: number;
    withOutcome: number;
    improvedRate: number | null;
    status: "measured" | "insufficient_evidence";
    direction: "overconfident" | "aligned" | "underconfident" | null;
    adjustedConfidence: number | null;
    samplesNeeded: number;
  }>;
}

export default function DecisionsPage() {
  const locale = useLocale();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const [analyzerOverride, setAnalyzerOverride] = useState<boolean | null>(null);
  // Decision records are always server-owned and tenant-scoped. No localStorage fallback.
  const session = useSession();
  const sector = session ? getSector(session.sectorId) ?? getSector("other") ?? null : null;
  const [serverCases, setServerCases] = useState<DecisionCase[] | null>(null);
  const [calibration, setCalibration] = useState<CalibrationSummary | null>(null);
  // Başarısız yükleme "Açık karar vakası yok" gibi gösterilmez.
  const [casesStatus, setCasesStatus] = useState<CasesLoadStatus>("loading");
  const [serverReloadKey, setServerReloadKey] = useState(0);
  const [savedNotice, setSavedNotice] = useState<DecisionSaved | null>(null);
  useEffect(() => {
    if (!session || !sector) return;
    let cancelled = false;
    // Vakalar kurum düzeyinde listelenir: onaylı iş profili sektörü hizaladığında
    // (ör. "other" → "food") önceki sektörde açılan vakalar kaybolmaz; her vaka
    // açıldığı sektörü korur.
    type CaseRow = { id: string; sectorId?: string; decisionId?: string; status: string; case: AiDecisionCase; owner?: CaseOwnerSummary | null };
    void (async () => {
      // Oturum/sektör değişiminde veya yeniden yüklemede önceki vakalar ve
      // kalibrasyon yeni yanıt gelene kadar gösterilmez.
      setServerCases(null);
      setCalibration(null);
      setCasesStatus("loading");
      const next = casesLoadState(await loadDecisionCases<CaseRow, CalibrationSummary>(fetch));
      if (cancelled) return;
      setServerCases(
        next.rows === null
          ? null
          : next.rows.map((row) => ({
              ...toDecisionCase(row.sectorId ?? sector.id, row.case),
              id: row.id,
              decisionId: row.decisionId,
              status: row.status as DecisionCase["status"],
              owner: row.owner ?? null,
            }))
      );
      setCalibration(next.calibration);
      setCasesStatus(next.status);
    })();
    return () => {
      cancelled = true;
    };
  }, [session, sector, serverReloadKey]);

  const cases = session ? serverCases ?? [] : [];
  const showAnalyzer = analyzerOverride ?? defaultShowAnalyzer(casesStatus, cases.length);
  const setShowAnalyzer = (v: boolean) => setAnalyzerOverride(v);

  if (!sector) return null;

  const roleId = session?.role ?? "ceo";
  const openCases = cases.filter((c) => c.status === "open");
  const mineCases = casesAssignedToMe(openCases);
  const listedOpenCases = mineOnly ? mineCases : openCases;
  const decidedCases = cases.filter((c) => c.status === "decided");

  return (
    <div>
      <PageHeader
        desc={t(locale, "decisions.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16 space-y-6 max-w-6xl">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowAnalyzer(!showAnalyzer)}
            className="text-sm rounded-lg bg-abys-navy text-white px-4 py-2.5 hover:opacity-90 transition-opacity"
          >
            {showAnalyzer ? t(locale, "decisions.closeAnalyzer") : t(locale, "decisions.openAnalyzer")}
          </button>
          {openCases.length > 0 && (
            <span className="text-sm text-abys-muted">
              {formatMessage(locale, "decisions.caseCounts", {
                open: openCases.length,
                decided: decidedCases.length,
              })}
            </span>
          )}
          {session && openCases.length > 0 && (
            <button
              type="button"
              aria-pressed={mineOnly}
              onClick={() => setMineOnly(!mineOnly)}
              data-testid="mine-filter"
              className={
                mineOnly
                  ? "ml-auto text-xs rounded-full bg-abys-navy text-white px-3 py-1.5"
                  : "ml-auto text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 hover:bg-white/60"
              }
            >
              {formatMessage(locale, "decisions.mineFilter", { count: mineCases.length })}
            </button>
          )}
        </div>

        {savedNotice && (
          <div
            role="status"
            data-testid="decision-saved-notice"
            className="flex flex-wrap items-start gap-3 rounded-xl border border-abys-healthy/40 bg-abys-healthy-soft px-4 py-3"
          >
            <div className="flex-1 min-w-0 text-sm text-abys-ink">
              <p className="font-medium">
                {formatMessage(locale, "decisions.savedNotice", {
                  title: localizeServerText(savedNotice.title, locale),
                })}
              </p>
              <p className="text-abys-muted mt-0.5">
                {t(
                  locale,
                  savedNotice.actionCreated
                    ? "decisions.savedNoticeAction"
                    : savedNotice.choice === "rejected"
                      ? "decisions.savedNoticeRejected"
                      : "decisions.savedNoticeRecorded"
                )}
              </p>
            </div>
            {savedNotice.actionCreated && (
              <Link href="/dashboard/actions" className="text-sm text-abys-accent hover:underline shrink-0">
                {t(locale, "decisions.savedNoticeActionsLink")}
              </Link>
            )}
            <button
              onClick={() => setSavedNotice(null)}
              aria-label={t(locale, "decisions.savedNoticeDismiss")}
              className="text-sm text-abys-muted hover:text-abys-ink shrink-0"
            >
              ×
            </button>
          </div>
        )}

        {showAnalyzer && (
          <Analyzer
            sector={sector}
            onDone={() => {
              setShowAnalyzer(false);
              setServerReloadKey((key) => key + 1);
              setSelectedId(null);
            }}
          />
        )}

        {casesStatus === "loading" && (
          <p className="text-sm text-abys-muted" role="status">{t(locale, "decisions.casesLoading")}</p>
        )}
        {casesStatus === "error" && (
          <div className="rounded-lg bg-abys-critical-soft p-3 text-sm text-abys-critical" role="alert">
            <p>{t(locale, "decisions.casesLoadFailed")}</p>
            <button
              type="button"
              onClick={() => {
                setCasesStatus("loading");
                setServerReloadKey((key) => key + 1);
              }}
              className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60 transition-colors"
            >
              {t(locale, "decisions.casesRetry")}
            </button>
          </div>
        )}
        {showNoOpenCases(casesStatus, openCases.length, showAnalyzer) && (
          <p className="text-sm text-abys-muted">
            {t(locale, "decisions.noOpenCases")}
          </p>
        )}
        {mineOnly && openCases.length > 0 && mineCases.length === 0 && (
          <p className="text-sm text-abys-muted" data-testid="mine-empty">{t(locale, "decisions.mineEmpty")}</p>
        )}

        <div className="space-y-3">
          {listedOpenCases.map((c) => (
            <CaseCard
              key={c.id}
              c={c}
              expanded={selectedId === c.id}
              roleId={roleId}
              onToggle={() => setSelectedId(selectedId === c.id ? null : c.id)}
              onDecided={(result) => {
                setServerReloadKey((k) => k + 1);
                setSelectedId(null);
                // Kart kapanınca sayfa boş bir alanda kalmasın: bildirim görünür
                // yapılır ve kullanıcı oraya taşınır.
                setSavedNotice(result);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              serverMode={!!session}
              calibration={calibration}
              onAssignmentChanged={() => setServerReloadKey((k) => k + 1)}
            />
          ))}
        </div>

        {decidedCases.length > 0 && (
          <div>
            <p className="text-sm font-semibold text-abys-navy mb-3 mt-8">
              {t(locale, "decisions.decidedHeading")}
            </p>
            <div className="space-y-2">
              {decidedCases.map((c) => {
                const meta = SEVERITY_META[c.severity] ?? SEVERITY_META.info;
                return (
                  <div
                    key={c.id}
                    data-testid="decided-case-row"
                    className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 rounded-xl border border-abys-cream-border bg-abys-cream/50 px-4 sm:px-5 py-3 opacity-70"
                  >
                    <span
                      className="text-[10px] font-semibold rounded-full px-2 py-1 shrink-0"
                      style={{ color: meta.color, background: meta.soft }}
                    >
                      {severityText(locale, c.severity)}
                    </span>
                    <p className="text-sm text-abys-ink order-last basis-full sm:order-none sm:basis-auto sm:flex-1 min-w-0">
                      {localizeServerText(c.title, locale)}
                    </p>
                    <span className="text-xs text-abys-muted shrink-0 ml-auto sm:ml-0">
                      {t(locale, "decisions.decidedBadge")}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Analiz paneli ---------------- */

function Analyzer({ sector, onDone }: { sector: Sector; onDone: () => void }) {
  const locale = useLocale();
  const scenarios = useMemo(() => getScenarios(sector.id), [sector.id]);
  const [data, setData] = useState("");
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [showConstraints, setShowConstraints] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    const trimmed = data.trim();
    if (!trimmed) {
      setError(t(readLocale(), "decisions.analyzer.noData"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const json = await postJsonStreamed<{ cases?: AiDecisionCase[]; providerId?: string }>(
        "/api/decision-cases",
        {
          sectorId: sector.id,
          data: trimmed,
          constraints: constraintsToPrompt(constraints),
        }
      );
      if (!Array.isArray(json.cases)) throw new Error(t(readLocale(), "decisions.unknownError"));
      // The API persists cases and audit events within the authenticated tenant.
      onDone();
    } catch (err) {
      setError(clientErrorMessage(err, t(readLocale(), "decisions.unknownError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-6 space-y-4">
      <div>
        <p className="text-sm font-semibold text-abys-navy mb-2">
          {t(locale, "decisions.analyzer.dataHeading")}
        </p>
        {scenarios.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {scenarios.map((sc) => (
              <button
                key={sc.id}
                onClick={() => setData(sc.data)}
                title={sc.description}
                className="text-xs rounded-full px-3 py-1.5 border border-abys-ink/15 text-abys-ink hover:bg-white/60 transition-colors"
              >
                {sc.label}
              </button>
            ))}
          </div>
        )}
        <textarea
          value={data}
          onChange={(e) => setData(e.target.value)}
          rows={8}
          placeholder={t(locale, "decisions.analyzer.dataPlaceholder")}
          className="w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-abys-accent font-mono"
        />
        <div className="mt-2 space-y-2">
          <SafetyAlert hazards={detectSafetyHazards(data)} locale={locale} />
          <TextCalculations calculations={calculateFromText(data)} locale={locale} />
        </div>
      </div>

      <div>
        <button
          onClick={() => setShowConstraints((v) => !v)}
          className="text-sm font-semibold text-abys-navy flex items-center gap-1"
        >
          {formatMessage(locale, "decisions.analyzer.constraintsHeading", {
            count: constraints.length,
          })}{" "}
          {showConstraints ? "−" : "+"}
        </button>
        <p className="text-xs text-abys-muted mt-1">
          {t(locale, "decisions.analyzer.constraintsHint")}
        </p>
        {showConstraints && (
          <div className="mt-3 space-y-2">
            {constraints.map((c, i) => (
              <div key={c.id} className="flex gap-2">
                <input
                  value={c.label}
                  onChange={(e) =>
                    setConstraints((cs) => cs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                  }
                  className="w-1/3 text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
                />
                <input
                  value={c.value}
                  onChange={(e) =>
                    setConstraints((cs) => cs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))
                  }
                  className="flex-1 text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
                />
                <button
                  onClick={() => setConstraints((cs) => cs.filter((_, j) => j !== i))}
                  className="text-xs text-abys-muted hover:text-abys-critical px-1"
                  title={t(locale, "decisions.analyzer.deleteConstraint")}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              onClick={() =>
                setConstraints((cs) => [
                  ...cs,
                  { id: newId(), label: t(readLocale(), "decisions.analyzer.newConstraint"), value: "" },
                ])
              }
              className="text-xs rounded-full px-3 py-1.5 border border-abys-ink/15 text-abys-ink hover:bg-white/60"
            >
              {t(locale, "decisions.analyzer.addConstraint")}
            </button>
          </div>
        )}
      </div>

      {error && <p className="text-sm text-abys-critical">{error}</p>}

      <div className="flex items-center gap-3">
        <button
          onClick={run}
          disabled={busy}
          className="text-sm rounded-lg bg-abys-navy text-white px-5 py-2.5 disabled:opacity-50 hover:opacity-90 transition-opacity"
        >
          {busy ? t(locale, "decisions.analyzer.running") : t(locale, "decisions.analyzer.run")}
        </button>
        {busy && (
          <span className="text-xs text-abys-muted animate-pulse">
            {t(locale, "decisions.analyzer.busyHint")}
          </span>
        )}
      </div>
    </div>
  );
}

function toDecisionCase(sectorId: string, ai: AiDecisionCase): DecisionCase {
  const options: ActionOption[] = (ai.options ?? [])
    .map((o, i) => ({ ...o, id: `opt-${i}-${o.rank}` }))
    .sort((a, b) => Number(b.feasible) - Number(a.feasible) || a.rank - b.rank);

  const recommended =
    options.find((o) => o.feasible && o.rank === ai.recommendedOptionRank) ??
    options.find((o) => o.feasible) ??
    options[0];

  return {
    id: newId(),
    createdAt: new Date().toISOString(),
    sectorId,
    categoryId: ai.categoryId,
    categoryLabel: ai.categoryLabel,
    severity: ai.severity,
    title: ai.title,
    businessImpact: ai.businessImpact,
    confidence: Math.max(0, Math.min(100, Math.round(ai.confidence))),
    confidenceRationale: ai.confidenceRationale,
    evidence: ai.evidence ?? [],
    assumptions: ai.assumptions ?? [],
    historicalComparison: ai.historicalComparison,
    // Eski/eksik kayıt sayfayı çökertmesin: boş karşı-olgu.
    counterfactual: ai.counterfactual ?? { narrative: "", projectedImpact: "", timeHorizon: "" },
    options,
    recommendedOptionId: recommended?.id ?? "",
    numbersToCheck: ai.numbersToCheck,
    safetyHazards: ai.safetyHazards,
    safetyDefect: ai.safetyDefect,
    calculations: ai.calculations,
    modelCalculations: ai.modelCalculations,
    status: "open",
  };
}

/* ---------------- Vaka kartı ---------------- */

function CaseCard({
  c,
  expanded,
  roleId,
  onToggle,
  onDecided,
  serverMode,
  calibration,
  onAssignmentChanged,
}: {
  c: DecisionCase;
  expanded: boolean;
  roleId: string;
  onToggle: () => void;
  onDecided: (result: DecisionSaved) => void;
  serverMode: boolean;
  calibration: CalibrationSummary | null;
  onAssignmentChanged?: () => void;
}) {
  const locale = useLocale();
  const meta = SEVERITY_META[c.severity] ?? SEVERITY_META.info;
  const recommended = c.options.find((o) => o.id === c.recommendedOptionId);
  const recommendedTitle = recommended?.title.replace(/^Önerilen:\s*/u, "");
  // CEO ilk ekranda sadece özet görür; operasyon rolleri kanıtı açık görür.
  const detailByDefault = roleId === "operations" || roleId === "product";

  return (
    <div className="rounded-xl border border-abys-cream-border bg-abys-cream overflow-hidden">
      {(c.safetyHazards?.length ?? 0) > 0 && (
        <div className="px-5 pt-4">
          <SafetyAlert hazards={c.safetyHazards} locale={locale} />
        </div>
      )}
      {c.safetyDefect && (
        <div className="px-5 pt-4">
          <SafetyDefectNote locale={locale} />
        </div>
      )}
      {/* 3 saniye ekranı */}
      <button onClick={onToggle} className="w-full text-left px-5 py-4">
        {/* Mobilde metin rozet/güven arasına sıkışmasın: kendi satırına iner. */}
        <div className="flex flex-wrap sm:flex-nowrap items-start gap-3" data-testid="case-card-header">
          <span
            className="text-[10px] font-semibold rounded-full px-2 py-1 mt-0.5 shrink-0"
            style={{ color: meta.color, background: meta.soft }}
          >
            {severityText(locale, c.severity)}
          </span>
          <div className="order-last basis-full sm:order-none sm:basis-auto sm:flex-1 min-w-0">
            <p className="text-sm font-medium text-abys-ink">{localizeServerText(c.title, locale)}</p>
            <p className="text-xs text-abys-muted mt-1">{localizeServerText(c.businessImpact, locale)}</p>
            {c.owner && (
              <p className="text-xs mt-1" data-testid="case-owner">
                <span className={c.owner.assignedToMe ? "font-medium text-abys-navy" : "text-abys-muted"}>
                  {c.owner.assignedToMe
                    ? t(locale, "decisions.ownerMe")
                    : formatMessage(locale, "decisions.ownerName", { name: c.owner.name })}
                </span>
                {c.owner.decideBy && (
                  <span className="text-abys-muted">
                    {" · "}
                    {formatMessage(locale, "decisions.ownerDecideBy", { date: c.owner.decideBy })}
                  </span>
                )}
              </p>
            )}
            {recommended && !c.safetyHazards?.length && (
              <p className="text-xs mt-2">
                <span className="text-abys-muted">{t(locale, "decisions.recommended")}{" "}</span>
                <span className="text-abys-navy font-medium">{localizeServerText(recommendedTitle, locale)}</span>
              </p>
            )}
          </div>
          <div className="ml-auto sm:ml-0 shrink-0 text-right">
            {!c.safetyHazards?.length && <ConfidenceBadge value={c.confidence} />}
            <p className="text-xs text-abys-muted mt-1">
              {expanded ? t(locale, "decisions.collapse") : t(locale, "decisions.expand")}
            </p>
          </div>
        </div>
      </button>

      {/* Alan yalnızca yapay zekâ önerisinde vardır; kurallarla üretilen KPI vakasında not çıkmaz. */}
      {c.numbersToCheck && (
        <div className="px-5 pb-4 space-y-2">
          <TextCalculations calculations={c.calculations} model={c.modelCalculations} locale={locale} />
          <SafetyNote numbers={c.numbersToCheck} locale={locale} />
        </div>
      )}

      {expanded && (
        <div className="border-t border-abys-ink/10 px-5 py-5 space-y-6">
          {serverMode && <CaseAssignmentPanel caseId={c.id} onSaved={onAssignmentChanged} />}
          {serverMode && (
            <div className="flex justify-end -mb-2">
              <TraceButton caseId={c.id} />
            </div>
          )}
          {!c.safetyHazards?.length && <ConfidencePanel c={c} calibration={calibration} />}
          <EvidencePanel c={c} defaultOpen={detailByDefault} />
          {!c.safetyHazards?.length && <CounterfactualPanel c={c} />}
          {serverMode && !c.safetyHazards?.length && <DecisionIntelligencePanel caseId={c.id} />}
          <CausalPanel c={c} serverMode={serverMode} />
          <OptionsPanel c={c} onDecided={onDecided} />
        </div>
      )}
    </div>
  );
}

function ConfidenceBadge({ value }: { value: number }) {
  const locale = useLocale();
  const color =
    value >= 75 ? "var(--abys-healthy)" : value >= 50 ? "var(--abys-warning)" : "var(--abys-critical)";
  return (
    <div className="inline-flex items-center gap-1.5">
      <div className="w-16 h-1.5 rounded-full bg-abys-ink/10 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${value}%`, background: color }} />
      </div>
      <span className="text-xs font-semibold" style={{ color }}>
        {formatMessage(locale, "decisions.percent", { value })}
      </span>
    </div>
  );
}

function ConfidencePanel({
  c,
  calibration,
}: {
  c: DecisionCase;
  calibration: CalibrationSummary | null;
}) {
  const locale = useLocale();
  const bucket = calibration?.buckets.find(
    (item) => c.confidence >= item.min && c.confidence <= item.max
  );
  return (
    <div>
      <p className="text-sm font-semibold text-abys-navy mb-2">
        {t(locale, "decisions.confidenceHeading")}
      </p>
      <div className="flex items-center gap-3 mb-1.5">
        <ConfidenceBadge value={c.confidence} />
      </div>
      <p className="text-sm text-abys-ink">{localizeServerText(c.confidenceRationale, locale)}</p>
      {calibration && (
        <p className="mt-2 text-xs text-abys-muted" data-testid="calibration-hint">
          {bucket && bucket.status === "measured" && bucket.direction && bucket.improvedRate !== null ? (
            <>
              {formatMessage(locale, "decisions.calibration.measured", {
                outcomes: bucket.withOutcome,
              })}{" "}
              <span className="text-abys-ink font-medium">
                {formatMessage(locale, "decisions.calibration.rate", {
                  value: (bucket.improvedRate * 100).toLocaleString(locale, {
                    maximumFractionDigits: 1,
                  }),
                })}
              </span>{" "}
              · {t(locale, `decisions.calibration.${bucket.direction}` as ShellKey)}
              {bucket.adjustedConfidence !== null && (
                <>
                  {" "}
                  {formatMessage(locale, "decisions.calibration.adjusted", {
                    value: bucket.adjustedConfidence,
                  })}
                </>
              )}
            </>
          ) : (
            <>
              {t(locale, "decisions.calibration.insufficient")}
              {bucket
                ? formatMessage(locale, "decisions.calibration.bucketInfo", {
                    outcomes: bucket.withOutcome,
                    threshold: calibration.threshold,
                  })
                : ""}
            </>
          )}
        </p>
      )}
    </div>
  );
}

function EvidencePanel({ c, defaultOpen }: { c: DecisionCase; defaultOpen: boolean }) {
  const locale = useLocale();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-sm font-semibold text-abys-navy mb-2 flex items-center gap-1"
      >
        {formatMessage(locale, "decisions.evidenceHeading", { count: c.evidence.length })}{" "}
        {open ? "−" : "+"}
      </button>
      {open && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            {c.evidence.map((e, i) => {
              const rmeta = RELIABILITY_META[e.reliability] ?? RELIABILITY_META.unknown;
              return (
                <div key={i} className="flex items-start gap-2.5 text-sm bg-white/60 rounded-lg px-3 py-2">
                  <span
                    className="text-[10px] font-semibold rounded-full px-2 py-0.5 mt-0.5 shrink-0 border"
                    style={{ color: rmeta.color, borderColor: rmeta.color }}
                  >
                    {reliabilityText(locale, e.reliability ?? "unknown")}
                  </span>
                  <div className="min-w-0">
                    <p className="text-abys-ink">{localizeServerText(e.fact, locale)}</p>
                    <p className="text-xs text-abys-muted mt-0.5">
                      {formatMessage(locale, "decisions.evidenceSource", { source: localizeServerText(e.source, locale) })}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {c.assumptions.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-abys-navy mb-1">
                {t(locale, "decisions.assumptionsHeading")}
              </p>
              <ul className="text-sm text-abys-ink list-disc list-inside space-y-0.5">
                {c.assumptions.map((a, i) => (
                  <li key={i}>{localizeServerText(a, locale)}</li>
                ))}
              </ul>
            </div>
          )}

          {c.historicalComparison && (
            <div>
              <p className="text-sm font-semibold text-abys-navy mb-1">
                {t(locale, "decisions.historicalHeading")}
              </p>
              <p className="text-sm text-abys-ink">{localizeServerText(c.historicalComparison, locale)}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CounterfactualPanel({ c }: { c: DecisionCase }) {
  const locale = useLocale();
  return (
    <div className="rounded-lg border border-abys-critical/25 bg-abys-critical/5 px-4 py-3.5">
      <p className="text-xs font-semibold mb-2" style={{ color: "var(--abys-critical)" }}>
        {t(locale, "decisions.counterfactualHeading")}
      </p>
      <p className="text-sm text-abys-ink mb-2">{localizeServerText(c.counterfactual.narrative, locale)}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-abys-muted">
        <span>
          <span className="font-semibold">{t(locale, "decisions.projectedImpact")}</span>{" "}
          {localizeServerText(c.counterfactual.projectedImpact, locale)}
        </span>
        <span>
          <span className="font-semibold">{t(locale, "decisions.timeHorizon")}</span>{" "}
          {localizeServerText(c.counterfactual.timeHorizon, locale)}
        </span>
      </div>
    </div>
  );
}

/* ---------------- Kök neden zinciri ---------------- */

const RELATION_STATUSES = [
  "observed_correlation",
  "inferred",
  "expert_confirmed",
  "data_confirmed",
  "disputed",
] as const;
type RelationStatus = (typeof RELATION_STATUSES)[number];

// Görünen etiketler `relationText` / `causalMethodText` ile TR/EN sözlükten gelir
// (`decisions.relation.*`, `decisions.causalMethod.*`); burada yalnızca renk ve kod listesi tutulur.
const RELATION_META: Record<RelationStatus, { color: string; soft: string }> = {
  observed_correlation: { color: "var(--abys-muted)", soft: "rgba(107,115,134,0.12)" },
  inferred: { color: "var(--abys-warning)", soft: "var(--abys-warning-soft)" },
  expert_confirmed: { color: "var(--abys-info)", soft: "var(--abys-info-soft)" },
  data_confirmed: { color: "var(--abys-healthy)", soft: "var(--abys-healthy-soft)" },
  disputed: { color: "var(--abys-critical)", soft: "var(--abys-critical-soft)" },
};

const CAUSAL_METHODS = [
  "randomized_controlled_trial",
  "quasi_experimental",
  "difference_in_differences",
  "instrumental_variable",
  "regression_adjustment",
  "observational",
  "expert_judgment",
] as const;

interface CausalCandidate {
  fromLabel: string;
  toLabel: string;
  associationRatePct: number;
  sampleSize: number;
  matchedEffects: number;
  averageLagDays: number;
  dataQuality: "high" | "medium" | "low";
  uncertainty: "medium" | "high";
  note: string;
}

interface CausalLink {
  id: string;
  fromLabel: string;
  toLabel: string;
  relationStatus: RelationStatus;
  confidence: number;
  note: string | null;
  method: string | null;
  sampleSize: number | null;
  dataQuality: "high" | "medium" | "low" | null;
  uncertainty: "low" | "medium" | "high" | null;
}

// Sunucu oturumu yoksa gizlenir — kök neden zinciri org izolasyonlu sunucu verisidir.
function CausalPanel({ c, serverMode }: { c: DecisionCase; serverMode: boolean }) {
  const locale = useLocale();
  const [links, setLinks] = useState<CausalLink[] | null>(null);
  const [candidates, setCandidates] = useState<CausalCandidate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState<RelationStatus>("observed_correlation");
  const [confidence, setConfidence] = useState(60);
  const [note, setNote] = useState("");
  const [method, setMethod] = useState("");
  const [sampleSize, setSampleSize] = useState("");
  const [dataQuality, setDataQuality] = useState("");
  const [uncertainty, setUncertainty] = useState("");
  const [busy, setBusy] = useState(false);

  function load() {
    Promise.all([
      fetch(`/api/causal?caseId=${c.id}`),
      fetch(`/api/causal/suggestions?caseId=${c.id}`),
    ])
      .then(async ([linksResponse, suggestionsResponse]) => {
        if (!linksResponse.ok || !suggestionsResponse.ok) {
          const failed = !linksResponse.ok ? linksResponse : suggestionsResponse;
          throw new Error((await failed.json().catch(() => null))?.error ?? t(readLocale(), "decisions.causal.loadFailed"));
        }
        const [linksBody, suggestionsBody] = await Promise.all([linksResponse.json(), suggestionsResponse.json()]);
        setLinks(linksBody.links as CausalLink[]);
        setCandidates(suggestionsBody.candidates as CausalCandidate[]);
      })
      .catch((err) => setError(clientErrorMessage(err, t(readLocale(), "decisions.causal.loadFailed"))));
  }

  useEffect(() => {
    if (!serverMode) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverMode, c.id]);

  if (!serverMode) return null;

  async function addLink() {
    if (!from.trim() || !to.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/causal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId: c.id,
          fromLabel: from.trim(),
          toLabel: to.trim(),
          relationStatus: status,
          confidence,
          note: note.trim() || undefined,
          method: method || undefined,
          sampleSize: sampleSize.trim() === "" ? undefined : Number(sampleSize),
          dataQuality: dataQuality || undefined,
          uncertainty: uncertainty || undefined,
        }),
      });
      if (!res.ok)
        throw new Error(
          (await res.json().catch(() => null))?.error ?? t(readLocale(), "decisions.causal.addFailed")
        );
      setFrom("");
      setTo("");
      setNote("");
      setStatus("observed_correlation");
      setConfidence(60);
      setMethod("");
      setSampleSize("");
      setDataQuality("");
      setUncertainty("");
      setShowForm(false);
      load();
    } catch (err) {
      setError(clientErrorMessage(err, t(readLocale(), "decisions.unknownError")));
    } finally {
      setBusy(false);
    }
  }

  async function addSuggestion(candidate: CausalCandidate) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/causal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId: c.id,
          fromLabel: candidate.fromLabel,
          toLabel: candidate.toLabel,
          relationStatus: "observed_correlation",
          confidence: candidate.associationRatePct,
          note: candidate.note,
          method: "observational",
          sampleSize: candidate.sampleSize,
          dataQuality: candidate.dataQuality,
          uncertainty: candidate.uncertainty,
        }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? t(readLocale(), "decisions.causal.addFailed"));
      load();
    } catch (err) {
      setError(clientErrorMessage(err, t(readLocale(), "decisions.causal.addFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(linkId: string, next: RelationStatus) {
    setError(null);
    try {
      const res = await fetch("/api/causal", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linkId, relationStatus: next }),
      });
      if (!res.ok)
        throw new Error(
          (await res.json().catch(() => null))?.error ?? t(readLocale(), "decisions.stateUpdateFailed")
        );
      load();
    } catch (err) {
      setError(clientErrorMessage(err, t(readLocale(), "decisions.unknownError")));
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-semibold text-abys-navy">
          {t(locale, "decisions.causal.heading")}{" "}
          {links ? formatMessage(locale, "decisions.causal.count", { count: links.length }) : ""}
        </p>
        <button onClick={() => setShowForm((v) => !v)} className="text-xs text-abys-muted hover:text-abys-ink">
          {showForm ? t(locale, "decisions.cancel") : t(locale, "decisions.causal.addLink")}
        </button>
      </div>

      {error && <p className="text-xs mb-2" style={{ color: "var(--abys-critical)" }}>{error}</p>}

      {candidates.length > 0 && (
        <div className="rounded-lg border border-abys-accent/30 bg-abys-accent-soft/30 p-3 mb-3 space-y-2">
          <div>
            <p className="text-xs font-semibold text-abys-navy">{t(locale, "decisions.causal.suggestionsHeading")}</p>
            <p className="text-[11px] text-abys-muted">{t(locale, "decisions.causal.suggestionsDisclaimer")}</p>
          </div>
          {candidates.map((candidate) => (
            <div key={`${candidate.fromLabel}:${candidate.toLabel}`} className="flex items-start gap-2 border-t border-abys-ink/10 pt-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-abys-ink">{candidate.fromLabel} <span className="text-abys-muted">→</span> {candidate.toLabel}</p>
                <p className="text-[11px] text-abys-muted">{candidate.matchedEffects}/{candidate.sampleSize} · {formatMessage(locale, "decisions.causal.associationRate", { rate: candidate.associationRatePct })} · {formatMessage(locale, "decisions.causal.lagDays", { days: candidate.averageLagDays })} · {formatMessage(locale, "decisions.causal.dataQuality", { level: levelText(locale, candidate.dataQuality) })}</p>
              </div>
              <button disabled={busy} onClick={() => void addSuggestion(candidate)} className="shrink-0 text-[11px] rounded-full border border-abys-ink/20 px-2.5 py-1 disabled:opacity-40">{t(locale, "decisions.causal.addSuggestion")}</button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-1.5 mb-3">
        {links && links.length === 0 && !showForm && (
          <p className="text-sm text-abys-muted">{t(locale, "decisions.causal.empty")}</p>
        )}
        {links?.map((l) => {
          const meta = RELATION_META[l.relationStatus];
          return (
            <div key={l.id} className="flex items-start gap-2.5 text-sm bg-white/60 rounded-lg px-3 py-2">
              <div className="flex-1 min-w-0">
                <p className="text-abys-ink">
                  {l.fromLabel} <span className="text-abys-muted">→</span> {l.toLabel}
                </p>
                {l.note && <p className="text-xs text-abys-muted mt-0.5">{l.note}</p>}
                {(l.method || l.sampleSize !== null || l.dataQuality || l.uncertainty) && (
                  <p className="text-[11px] text-abys-muted mt-0.5">
                    {l.method ? causalMethodText(locale, l.method) : t(locale, "decisions.causal.methodUnset")}
                    {l.sampleSize !== null && <> · n={l.sampleSize}</>}
                    {l.dataQuality && (
                      <> · {formatMessage(locale, "decisions.causal.dataQuality", { level: levelText(locale, l.dataQuality) })}</>
                    )}
                    {l.uncertainty && (
                      <> · {formatMessage(locale, "decisions.causal.uncertainty", { level: levelText(locale, l.uncertainty) })}</>
                    )}
                  </p>
                )}
              </div>
              <div className="shrink-0 flex flex-col items-end gap-1">
                <span
                  className="text-[10px] font-semibold rounded-full px-2 py-0.5"
                  style={{ color: meta.color, background: meta.soft }}
                >
                  {relationText(locale, l.relationStatus)}
                </span>
                <span className="text-xs text-abys-muted">
                  {formatMessage(locale, l.relationStatus === "observed_correlation" ? "decisions.causal.associationRate" : "decisions.percent", { rate: l.confidence, value: l.confidence })}
                </span>
                <select
                  value={l.relationStatus}
                  onChange={(e) => changeStatus(l.id, e.target.value as RelationStatus)}
                  className="text-[10px] rounded border border-abys-cream-border bg-white/70 px-1 py-0.5"
                >
                  {RELATION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {relationText(locale, s)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          );
        })}
      </div>

      {showForm && (
        <div className="space-y-2 rounded-lg border border-abys-cream-border bg-white/50 p-3">
          <div className="flex gap-2">
            <input
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder={t(locale, "decisions.causal.fromPlaceholder")}
              className="flex-1 text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
            />
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={t(locale, "decisions.causal.toPlaceholder")}
              className="flex-1 text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
            />
          </div>
          <div className="flex gap-2 items-center">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as RelationStatus)}
              className="text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2"
            >
              {RELATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {relationText(locale, s)}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={100}
              value={confidence}
              onChange={(e) => setConfidence(Math.max(0, Math.min(100, Number(e.target.value))))}
              className="w-20 text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2"
            />
            <span className="text-xs text-abys-muted">{t(locale, "decisions.causal.confidenceUnit")}</span>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              aria-label={t(locale, "decisions.causal.methodAria")}
              className="text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2"
            >
              <option value="">{t(locale, "decisions.causal.methodUnset")}</option>
              {CAUSAL_METHODS.map((value) => (
                <option key={value} value={value}>
                  {causalMethodText(locale, value)}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              value={sampleSize}
              onChange={(e) => setSampleSize(e.target.value)}
              placeholder="n"
              aria-label={t(locale, "decisions.causal.sampleAria")}
              className="w-24 text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2"
            />
            <select
              value={dataQuality}
              onChange={(e) => setDataQuality(e.target.value)}
              aria-label={t(locale, "decisions.causal.dataQualityAria")}
              className="text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2"
            >
              <option value="">{t(locale, "decisions.causal.dataQuality")}</option>
              <option value="high">{t(locale, "decisions.level.high")}</option>
              <option value="medium">{t(locale, "decisions.level.medium")}</option>
              <option value="low">{t(locale, "decisions.level.low")}</option>
            </select>
            <select
              value={uncertainty}
              onChange={(e) => setUncertainty(e.target.value)}
              aria-label={t(locale, "decisions.causal.uncertaintyAria")}
              className="text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2"
            >
              <option value="">{t(locale, "decisions.causal.uncertainty")}</option>
              <option value="low">{t(locale, "decisions.level.low")}</option>
              <option value="medium">{t(locale, "decisions.level.medium")}</option>
              <option value="high">{t(locale, "decisions.level.high")}</option>
            </select>
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t(locale, "decisions.causal.notePlaceholder")}
            className="w-full text-xs rounded-lg border border-abys-cream-border bg-white/70 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
          />
          <button
            onClick={addLink}
            disabled={busy || !from.trim() || !to.trim()}
            className="text-xs rounded-lg bg-abys-navy text-white px-3 py-1.5 disabled:opacity-40 hover:opacity-90"
          >
            {t(locale, "decisions.causal.addButton")}
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Kanıta tıkla: izlenebilirlik modalı ---------------- */

function TraceButton({ caseId }: { caseId: string }) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="text-xs rounded-full px-3 py-1.5 border border-abys-ink/15 text-abys-muted hover:text-abys-ink hover:bg-white/60 transition-colors"
      >
        {t(locale, "decisions.trace.button")}
      </button>
      {open && <TraceModal caseId={caseId} onClose={() => setOpen(false)} />}
    </>
  );
}

interface TraceData {
  case: {
    id: string;
    title: string;
    severity: string;
    status: string;
    confidence: number;
    confidenceRationale: string;
    assumptions: string[];
    historicalComparison: string;
    evidence: { source: string; fact: string; reliability: string }[];
    createdAt: string;
  };
  producedBy: {
    provider: string;
    model: string | null;
    policy: string | null;
    latency_ms: number;
    output_valid: boolean;
    created_at: string;
  } | null;
  decisions: {
    id: string;
    choice: string;
    decided_by: string;
    payload: { reason?: string; chosenAction?: string };
    outcome: { result?: string; note?: string; lesson?: string } | null;
    created_at: string;
  }[];
  actions: {
    id: string;
    decision_id: string;
    title: string;
    owner: string;
    status: string;
    progress_note: string | null;
  }[];
  audit: { type: string; actor: string; summary: string; created_at: string }[];
}

function fmtDateTime(locale: Locale, iso: string): string {
  try {
    return new Date(iso).toLocaleString(locale);
  } catch {
    return iso;
  }
}

function TraceModal({ caseId, onClose }: { caseId: string; onClose: () => void }) {
  const locale = useLocale();
  const [data, setData] = useState<TraceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = !data && !error;
  const titleId = useId();
  // Odak yönetimi: açılışta içeri, Tab tuzağı, Escape ile kapatma, kapanışta açan öğeye dönüş.
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, onClose);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/trace?caseId=${caseId}`)
      .then(async (r) => {
        if (!r.ok)
          throw new Error(
            (await r.json().catch(() => null))?.error ?? t(readLocale(), "decisions.trace.loadFailed")
          );
        return (await r.json()) as TraceData;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled)
          setError(clientErrorMessage(err, t(readLocale(), "decisions.unknownError")));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId]);

  return (
    // Arka plan yalnız fareyle kapatma kolaylığıdır; klavyede Escape ve kapat düğmesi aynı işi görür.
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-8"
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
        className="w-full max-w-2xl max-h-full overflow-y-auto rounded-xl bg-white shadow-xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-abys-cream-border sticky top-0 bg-white">
          <p id={titleId} className="text-sm font-semibold text-abys-ink">{t(locale, "decisions.trace.title")}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, "decisions.trace.close")}
            className="text-abys-muted hover:text-abys-ink text-lg leading-none"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>

        <div className="px-6 py-5 space-y-6">
          {loading && <p className="text-sm text-abys-muted">{t(locale, "decisions.loading")}</p>}
          {error && <p className="text-sm" style={{ color: "var(--abys-critical)" }}>{error}</p>}

          {data && (
            <>
              <TraceSection title={t(locale, "decisions.trace.modelRun")}>
                {data.producedBy ? (
                  <div className="text-sm text-abys-ink space-y-1">
                    <p>
                      <span className="text-abys-muted">{t(locale, "decisions.trace.provider")}{" "}</span>
                      {data.producedBy.provider}
                      {data.producedBy.model ? ` (${data.producedBy.model})` : ""}
                    </p>
                    <p>
                      <span className="text-abys-muted">{t(locale, "decisions.trace.policy")}{" "}</span>
                      {data.producedBy.policy ?? "—"}
                    </p>
                    <p>
                      <span className="text-abys-muted">{t(locale, "decisions.trace.duration")}{" "}</span>
                      {data.producedBy.latency_ms} ms
                    </p>
                    <p>
                      <span className="text-abys-muted">{t(locale, "decisions.trace.outputValid")}{" "}</span>
                      {data.producedBy.output_valid
                        ? t(locale, "decisions.yes")
                        : t(locale, "decisions.no")}
                    </p>
                    <p className="text-xs text-abys-muted">
                      {fmtDateTime(locale, data.producedBy.created_at)}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-abys-muted">{t(locale, "decisions.trace.noRecord")}</p>
                )}
              </TraceSection>

              <TraceSection
                title={formatMessage(locale, "decisions.evidenceHeading", {
                  count: data.case.evidence.length,
                })}
              >
                {data.case.evidence.length === 0 ? (
                  <p className="text-sm text-abys-muted">{t(locale, "decisions.trace.noRecord")}</p>
                ) : (
                  <div className="space-y-1.5">
                    {data.case.evidence.map((e, i) => {
                      const rmeta = RELIABILITY_META[e.reliability as keyof typeof RELIABILITY_META] ?? RELIABILITY_META.unknown;
                      return (
                        <div key={i} className="flex items-start gap-2.5 text-sm bg-abys-cream/60 rounded-lg px-3 py-2">
                          <span
                            className="text-[10px] font-semibold rounded-full px-2 py-0.5 mt-0.5 shrink-0 border"
                            style={{ color: rmeta.color, borderColor: rmeta.color }}
                          >
                            {reliabilityText(locale, e.reliability ?? "unknown")}
                          </span>
                          <div className="min-w-0">
                            <p className="text-abys-ink">{localizeServerText(e.fact, locale)}</p>
                            <p className="text-xs text-abys-muted mt-0.5">
                              {formatMessage(locale, "decisions.evidenceSource", { source: localizeServerText(e.source, locale) })}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </TraceSection>

              <TraceSection title={t(locale, "decisions.confidenceHeading")}>
                <div className="text-sm text-abys-ink space-y-1.5">
                  {data.case.confidence !== null && <ConfidenceBadge value={data.case.confidence} />}
                  <p>{data.case.confidenceRationale || "—"}</p>
                </div>
              </TraceSection>

              <TraceSection title={t(locale, "decisions.trace.derived")}>
                {data.decisions.length === 0 && data.actions.length === 0 ? (
                  <p className="text-sm text-abys-muted">{t(locale, "decisions.trace.noRecord")}</p>
                ) : (
                  <div className="space-y-3">
                    {data.decisions.map((d) => (
                      <div key={d.id} className="text-sm bg-abys-cream/60 rounded-lg px-3 py-2">
                        <p className="text-abys-ink">
                          <span className="font-semibold">{t(locale, "decisions.trace.decision")}{" "}</span>
                          {d.choice} — {d.payload?.chosenAction ?? "—"}
                        </p>
                        <p className="text-xs text-abys-muted mt-0.5">
                          {d.decided_by} · {fmtDateTime(locale, d.created_at)}
                        </p>
                        {d.payload?.reason && (
                          <p className="text-xs text-abys-ink mt-1">
                            {formatMessage(locale, "decisions.trace.reason", { reason: d.payload.reason })}
                          </p>
                        )}
                        {d.outcome && (
                          <p className="text-xs text-abys-ink mt-1">
                            {t(locale, "decisions.trace.outcome")} {d.outcome.result ?? "—"}
                            {d.outcome.note ? ` — ${localizeServerText(d.outcome.note, locale)}` : ""}
                          </p>
                        )}
                      </div>
                    ))}
                    {data.actions.map((a) => (
                      <div key={a.id} className="text-sm bg-abys-cream/60 rounded-lg px-3 py-2">
                        <p className="text-abys-ink">
                          <span className="font-semibold">{t(locale, "decisions.trace.action")}{" "}</span>
                          {a.title}
                        </p>
                        <p className="text-xs text-abys-muted mt-0.5">
                          {a.owner} · {a.status}
                        </p>
                        {a.progress_note && <p className="text-xs text-abys-ink mt-1">{a.progress_note}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </TraceSection>

              <TraceSection title={t(locale, "decisions.trace.auditEvents")}>
                {data.audit.length === 0 ? (
                  <p className="text-sm text-abys-muted">{t(locale, "decisions.trace.noRecord")}</p>
                ) : (
                  <div className="space-y-1">
                    {data.audit.map((ev, i) => (
                      <p key={i} className="text-xs text-abys-ink">
                        <span className="text-abys-muted">{fmtDateTime(locale, ev.created_at)}</span>{" "}
                        · <span className="font-medium">{ev.actor}</span> · {ev.summary}
                      </p>
                    ))}
                  </div>
                )}
              </TraceSection>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TraceSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-abys-navy mb-2">{title}</p>
      {children}
    </div>
  );
}

/* ---------------- Seçenekler + karar ---------------- */

function OptionsPanel({
  c,
  onDecided,
}: {
  c: DecisionCase;
  onDecided: (result: DecisionSaved) => void;
}) {
  const locale = useLocale();
  const [saveError, setSaveError] = useState("");
  const [choosing, setChoosing] = useState<{ mode: DecisionChoice; option?: ActionOption } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [impactValue, setImpactValue] = useState("");
  const [impactCurrency, setImpactCurrency] = useState("AZN");
  const [impactLow, setImpactLow] = useState("");
  const [impactHigh, setImpactHigh] = useState("");
  const [impactError, setImpactError] = useState("");

  const feasible = c.options.filter((o) => o.feasible);
  const infeasible = c.options.filter((o) => !o.feasible);
  // Can güvenliği tehlikesinde modelin sıralaması "ABYS önerisi" diye öne çıkarılmaz ve tek tuşla kabul edilmez.
  const recommendedId = c.safetyHazards?.length ? null : c.recommendedOptionId;
  const recommended = c.options.find((o) => o.id === recommendedId);

  /** Opsiyonel beklenen ekonomik etki — doldurulmuşsa doğrular, yoksa null. */
  function buildExpectedImpact() {
    setImpactError("");
    const parsed = parseExpectedImpact({
      value: impactValue,
      currency: impactCurrency,
      low: impactLow,
      high: impactHigh,
    });
    if (!parsed.ok) {
      setImpactError(
        t(
          readLocale(),
          parsed.error === "value"
            ? "decisions.impact.valueInvalid"
            : parsed.error === "currency"
              ? "decisions.impact.currencyInvalid"
              : "decisions.impact.rangeInvalid"
        )
      );
      throw new Error("invalid_impact");
    }
    return parsed.impact;
  }

  async function commit() {
    if (!choosing || busy) return;
    if (choosing.mode !== "accepted" && !reason.trim()) return;

    const chosenAction =
      choosing.mode === "rejected"
        ? t(readLocale(), "decisions.options.noAction")
        : choosing.option?.title ?? recommended?.title ?? "";

    // Sunucu modunda karar SUNUCUYA yazılır: /api/decisions kararı kaydeder,
    // kabul/değiştir kararında hesap verebilir aksiyonu yaratır ve denetime
    // işler; organizasyon kapsamı daima sunucu oturumundan alınır.
    let expectedImpact: ReturnType<typeof buildExpectedImpact> = null;
    if (choosing.mode !== "rejected") {
      try {
        expectedImpact = buildExpectedImpact();
      } catch {
        return;
      }
    }

    setBusy(true);
    setSaveError("");
    let actionCreated = false;
    try {
      const res = await fetch("/api/decisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caseId: c.id,
          sectorId: c.sectorId,
          choice: choosing.mode,
          reason: reason.trim(),
          chosenAction,
          ...(expectedImpact ? { expectedImpact } : {}),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? t(readLocale(), "decisions.options.saveFailed"));
      const saved = (await res.json().catch(() => null)) as { actionId?: string | null } | null;
      actionCreated = Boolean(saved?.actionId);
    } catch (err) {
      // Kayıt başarısızsa kullanıcı sessiz kalmaz: hata formun yanında gösterilir.
      setSaveError(err instanceof Error && err.message ? err.message : t(readLocale(), "decisions.options.saveFailed"));
      setBusy(false);
      return;
    }
    setBusy(false);
    onDecided({ title: c.title, choice: choosing.mode, actionCreated });
  }

  return (
    <div>
      <p className="text-sm font-semibold text-abys-navy mb-2">
        {t(locale, "decisions.options.feasibleHeading")}
      </p>
      <div className="space-y-2 mb-3">
        {feasible.map((o) => (
          <OptionRow
            key={o.id}
            o={o}
            recommended={o.id === recommendedId}
            selectable
            onSelect={() =>
              setChoosing({ mode: o.id === c.recommendedOptionId ? "accepted" : "modified", option: o })
            }
            selected={choosing?.option?.id === o.id}
          />
        ))}
        {feasible.length === 0 && (
          <p className="text-sm text-abys-muted">
            {t(locale, "decisions.options.noFeasible")}
          </p>
        )}
      </div>

      {infeasible.length > 0 && (
        <details className="mb-4">
          <summary className="text-xs text-abys-muted cursor-pointer">
            {formatMessage(locale, "decisions.options.infeasibleSummary", {
              count: infeasible.length,
            })}
          </summary>
          <div className="space-y-2 mt-2">
            {infeasible.map((o) => (
              <OptionRow key={o.id} o={o} recommended={false} selectable={false} selected={false} />
            ))}
          </div>
        </details>
      )}

      <div className="border-t border-abys-ink/10 pt-4">
        {!choosing && (
          <div className="flex flex-wrap gap-2">
            {recommended && (
              <button
                onClick={() => setChoosing({ mode: "accepted", option: recommended })}
                className="text-sm rounded-lg bg-abys-navy text-white px-4 py-2 hover:opacity-90"
              >
                {t(locale, "decisions.options.acceptRecommended")}
              </button>
            )}
            <button
              onClick={() => setChoosing({ mode: "rejected" })}
              className="text-sm rounded-lg border border-abys-ink/15 text-abys-ink px-4 py-2 hover:bg-white/60"
            >
              {t(locale, "decisions.options.reject")}
            </button>
            <span className="text-xs text-abys-muted self-center">
              {t(locale, "decisions.options.orPickAnother")}
            </span>
          </div>
        )}

        {choosing && (
          <div className="space-y-3">
            <p className="text-sm text-abys-ink">
              {choosing.mode === "accepted" && (
                <>
                  {t(locale, "decisions.options.willAccept")}{" "}
                  <strong>{localizeServerText(choosing.option?.title, locale)}</strong>
                </>
              )}
              {choosing.mode === "modified" && (
                <>
                  {t(locale, "decisions.options.willApplyOther")}{" "}
                  <strong>{localizeServerText(choosing.option?.title, locale)}</strong>
                </>
              )}
              {choosing.mode === "rejected" && (
                <>{t(locale, "decisions.options.willReject")}</>
              )}
            </p>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder={
                choosing.mode === "accepted"
                  ? t(locale, "decisions.options.reasonOptional")
                  : t(locale, "decisions.options.reasonRequired")
              }
              className="w-full text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-abys-accent"
            />
            {choosing.mode !== "rejected" && (
              <details className="rounded-lg border border-abys-cream-border bg-white/50 px-3 py-2">
                <summary className="cursor-pointer text-xs font-medium text-abys-ink">
                  {t(locale, "decisions.impact.toggle")}
                </summary>
                <p className="mt-1 text-[11px] text-abys-muted">{t(locale, "decisions.impact.hint")}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <input
                    inputMode="decimal"
                    value={impactValue}
                    onChange={(e) => setImpactValue(e.target.value)}
                    placeholder={t(locale, "decisions.impact.value")}
                    className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
                  />
                  <input
                    value={impactCurrency}
                    onChange={(e) => setImpactCurrency(e.target.value.toUpperCase())}
                    maxLength={3}
                    placeholder={t(locale, "decisions.impact.currency")}
                    className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
                  />
                  <input
                    inputMode="decimal"
                    value={impactLow}
                    onChange={(e) => setImpactLow(e.target.value)}
                    placeholder={t(locale, "decisions.impact.low")}
                    className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
                  />
                  <input
                    inputMode="decimal"
                    value={impactHigh}
                    onChange={(e) => setImpactHigh(e.target.value)}
                    placeholder={t(locale, "decisions.impact.high")}
                    className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
                  />
                </div>
                {impactError ? (
                  <p role="alert" className="mt-1 text-xs text-abys-critical">
                    {impactError}
                  </p>
                ) : null}
              </details>
            )}
            {saveError ? (
              <p role="alert" data-testid="decision-save-error" className="mb-2 text-xs text-abys-critical">
                {saveError}
              </p>
            ) : null}
            <div className="flex gap-2">
              <button
                onClick={commit}
                disabled={choosing.mode !== "accepted" && !reason.trim()}
                className="text-sm rounded-lg bg-abys-navy text-white px-4 py-2 disabled:opacity-40 hover:opacity-90"
              >
                {t(locale, "decisions.options.save")}
              </button>
              <button
                onClick={() => {
                  setChoosing(null);
                  setReason("");
                }}
                className="text-sm rounded-lg border border-abys-ink/15 text-abys-ink px-4 py-2 hover:bg-white/60"
              >
                {t(locale, "decisions.cancel")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function OptionRow({
  o,
  recommended,
  selectable,
  selected,
  onSelect,
}: {
  o: ActionOption;
  recommended: boolean;
  selectable: boolean;
  selected: boolean;
  onSelect?: () => void;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  return (
    <div
      className={`rounded-lg border px-4 py-3 transition-colors ${
        o.feasible
          ? recommended
            ? "border-abys-accent bg-white/70"
            : "border-abys-cream-border bg-white/50"
          : "border-abys-ink/10 bg-abys-ink/5 opacity-75"
      } ${selected ? "ring-2 ring-abys-accent" : ""}`}
    >
      <div className="flex items-start gap-3">
        {o.feasible ? (
          <span className="text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center bg-abys-navy text-white shrink-0 mt-0.5">
            {o.rank}
          </span>
        ) : (
          <span className="text-[10px] font-semibold rounded-full px-2 py-0.5 border border-abys-ink/20 text-abys-muted shrink-0 mt-0.5">
            {t(locale, "decisions.options.infeasibleBadge")}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-abys-ink">
            {localizeServerText(o.title, locale)}
            {recommended && (
              <span className="text-abys-accent text-xs ml-2">
                {t(locale, "decisions.options.recommendedBadge")}
              </span>
            )}
          </p>
          <p className="text-xs text-abys-muted mt-0.5">{localizeServerText(o.detail, locale)}</p>
          {!o.feasible && (
            <p className="text-xs mt-1.5" style={{ color: "var(--abys-critical)" }}>
              {formatMessage(locale, "decisions.options.constraint", {
                note: localizeServerText(o.feasibilityNote, locale),
              })}
            </p>
          )}
          {open && (
            <div className="mt-2 space-y-1 text-xs text-abys-ink">
              {o.feasible && o.feasibilityNote && (
                <p>
                  <span className="font-semibold text-abys-muted">
                    {t(locale, "decisions.options.feasibility")}{" "}
                  </span>
                  {localizeServerText(o.feasibilityNote, locale)}
                </p>
              )}
              <p>
                <span className="font-semibold text-abys-muted">
                  {t(locale, "decisions.options.tradeoff")}{" "}
                </span>
                {localizeServerText(o.tradeoffs, locale)}
              </p>
              <p>
                <span className="font-semibold text-abys-muted">
                  {t(locale, "decisions.options.expectedOutcome")}{" "}
                </span>
                {localizeServerText(o.expectedOutcome, locale)}
              </p>
            </div>
          )}
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <button onClick={() => setOpen((v) => !v)} className="text-xs text-abys-muted hover:text-abys-ink">
            {open ? t(locale, "decisions.options.detailHide") : t(locale, "decisions.options.detailShow")}
          </button>
          {selectable && onSelect && (
            <button
              onClick={onSelect}
              className="text-xs rounded-full px-3 py-1 border border-abys-ink/15 text-abys-ink hover:bg-abys-cream"
            >
              {t(locale, "decisions.options.select")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
