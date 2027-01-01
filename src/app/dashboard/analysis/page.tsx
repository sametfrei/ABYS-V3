"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import { useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { SafetyAlert, SafetyDefectNote, SafetyNote } from "@/components/AiSafety";
import { TextCalculations } from "@/components/TextCalculations";
import { detectSafetyHazards, type SafetyHazard } from "@/lib/safety-hazards";
import { modelCalculationLine, type ModelCalculations } from "@/lib/model-calculations";
import { calculateFromText, calculationLine, type TextCalculation } from "@/lib/text-calculations";
import type { AbysProfile } from "@/lib/profile";
import type { RoleId } from "@/lib/roles";
import type { SectorId } from "@/lib/sectors";
import { useSession } from "@/lib/use-session";
import { getRole } from "@/lib/roles";
import { getSector } from "@/lib/sectors";
import { SECTOR_CALCULATORS, calculatorFieldIssue, type CalculatorDef, type CalculatorField } from "@/lib/calculators";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";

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

type Tab = "ai" | "calculator";

export default function AnalysisPage() {
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>("ai");
  const session = useSession();
  // Sunucu oturumu, local onboarding profilinden önce gelir. AI analiz
  // sekmesi için session'dan güvenli bir görünüm profili türetilir.
  const sessionProfile: AbysProfile | null = session
    ? {
        companyName: session.orgName,
        sectorId: (getSector(session.sectorId)?.id ?? "other") as SectorId,
        roleId: (getRole(session.role)?.id ?? "ceo") as RoleId,
      }
    : null;
  const effectiveProfile = sessionProfile;
  if (session === undefined || session === null) return null;

  if (!effectiveProfile) {
    return <p className="px-4 sm:px-6 lg:px-10 py-10 text-sm text-abys-muted">
        {t(locale, "analysis.noProfile")}
      </p>;
  }

  return (
    <div>
      <PageHeader
        desc={t(locale, "analysis.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10">
        <div className="flex gap-1 border-b border-abys-ink/10 mb-8">
          <TabButton id="ai" active={tab} onClick={setTab} label={t(locale, "analysis.tab.ai")} />
          <TabButton
            id="calculator"
            active={tab}
            onClick={setTab}
            label={t(locale, "analysis.tab.calculator")}
          />
        </div>

        <div className="pb-16 max-w-2xl">
          {tab === "ai" && <AiAnalysisTab profile={effectiveProfile} />}
          {tab === "calculator" && <CalculatorTab profile={effectiveProfile} />}
        </div>
      </div>
    </div>
  );
}

function TabButton({
  id,
  active,
  onClick,
  label,
}: {
  id: Tab;
  active: Tab;
  onClick: (t: Tab) => void;
  label: string;
}) {
  return (
    <button
      onClick={() => onClick(id)}
      className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
        active === id ? "border-abys-accent text-abys-navy" : "border-transparent text-abys-muted hover:text-abys-ink"
      }`}
    >
      {label}
    </button>
  );
}

function AiAnalysisTab({ profile }: { profile: AbysProfile | null }) {
  const locale = useLocale();
  const [scenario, setScenario] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    status: string;
    problem: string;
    action: string;
    numbersToCheck?: string[];
    safetyHazards?: SafetyHazard[];
    safetyDefect?: boolean;
    calculations?: TextCalculation[];
    modelCalculations?: ModelCalculations;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const role = profile ? getRole(profile.roleId) : null;
  const calculations = calculateFromText(scenario);
  // Kullanıcı yazarken görünür; cevap gelince o cevabın girdisindeki tehlike de korunur.
  const hazards = [...new Set([...detectSafetyHazards(scenario), ...(result?.safetyHazards ?? [])])];

  async function submit() {
    if (!profile || !scenario.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setSaved(false);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId: profile.roleId, scenario, locale }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t(locale, "analysis.unknownError"));
      setResult(data);
    } catch (err) {
      setError(clientErrorMessage(err, t(locale, "analysis.unknownError")));
    } finally {
      setLoading(false);
    }
  }

  async function saveAsReport() {
    // Yanıt gelmeden ikinci tıklama ikinci raporu oluşturmasın.
    if (!result || !profile || saving || saved) return;
    setSaving(true);
    setError("");
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: result.status,
        reportType: "analysis",
        content: [
          `${t(locale, "analysis.result.status")}: ${result.status}`,
          `${t(locale, "analysis.result.problem")}: ${result.problem}`,
          `${t(locale, "analysis.result.action")}: ${result.action}`,
          ...(result.calculations?.length
            ? [`${t(locale, "calc.title")}: ${result.calculations.map((c) => calculationLine(c, locale)).join(" ")}`]
            : []),
          ...(result.modelCalculations?.items.length
            ? [`${t(locale, "calc.modelTitle")}: ${result.modelCalculations.items.map((c) => modelCalculationLine(c, locale)).join("; ")}. ${t(locale, "calc.modelNote")}`]
            : []),
          ...(result.safetyHazards?.length ? [t(locale, "aiSafety.alertTitle")] : []),
          ...(result.safetyDefect ? [t(locale, "aiSafety.defect")] : []),
          t(locale, "aiSafety.note"),
          t(locale, "aiSafety.checkNumbers"),
          ...(result.numbersToCheck?.length
            ? [t(locale, "aiSafety.missingNumbers", { numbers: result.numbersToCheck.join(" · ") })]
            : []),
        ].join("\n"),
      }),
    }).catch(() => null);
    setSaving(false);
    if (response?.ok) {
      setSaved(true);
      return;
    }
    const body = response ? ((await response.json().catch(() => ({}))) as { error?: string }) : {};
    setError(body.error ?? t(locale, "analysis.saveReportFailed"));
  }

  if (!role) return null;

  return (
    <div>
      <p className="text-sm font-semibold text-abys-navy mb-1">
        {role.label.toUpperCase()}
      </p>
      <p className="text-sm text-abys-muted mb-5">{role.focus}</p>

      <textarea
        value={scenario}
        onChange={(e) => setScenario(e.target.value)}
        placeholder={role.placeholder}
        rows={6}
        maxLength={4000}
        className="w-full rounded-xl border border-abys-cream-border bg-abys-cream px-4 py-3.5 text-sm text-abys-ink placeholder:text-abys-muted focus:outline-none focus:ring-2 focus:ring-abys-accent mb-4"
      />

      {hazards.length > 0 && (
        <div className="mb-4">
          <SafetyAlert hazards={hazards} locale={locale} />
          {result?.safetyDefect && <SafetyDefectNote locale={locale} />}
        </div>
      )}
      {(calculations.length > 0 || (result?.modelCalculations?.items.length ?? 0) > 0) && (
        <div className="mb-4">
          <TextCalculations calculations={calculations} model={result?.modelCalculations} locale={locale} />
        </div>
      )}

      <button
        onClick={submit}
        disabled={loading || !scenario.trim()}
        className="rounded-full bg-abys-navy text-white text-sm font-medium px-5 py-2.5 hover:bg-abys-ink dark:hover:bg-abys-accent transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {loading ? t(locale, "analysis.analyzing") : t(locale, "analysis.analyze")}
      </button>

      {error && (
        <p className="mt-4 text-sm text-abys-critical bg-abys-critical-soft rounded-lg p-3">{error}</p>
      )}

      {result && (
        <div className="mt-6 space-y-3">
          <ResultRow label={t(locale, "analysis.result.status")} value={result.status} />
          <ResultRow label={t(locale, "analysis.result.problem")} value={result.problem} />
          <ResultRow label={t(locale, "analysis.result.action")} value={result.action} accent />
          <SafetyNote numbers={result.numbersToCheck} locale={locale} />

          <button
            onClick={() => void saveAsReport()}
            disabled={saved || saving}
            className="text-sm rounded-full border border-abys-ink/15 px-4 py-2 hover:bg-white/60 transition-colors disabled:opacity-50"
          >
            {saved ? t(locale, "analysis.savedReport") : t(locale, "analysis.saveReport")}
          </button>
        </div>
      )}
    </div>
  );
}

function ResultRow({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${accent ? "border-abys-accent bg-abys-accent-soft" : "border-abys-cream-border bg-abys-cream"}`}>
      <p className="text-[10px] text-abys-muted font-semibold mb-1">{label.toUpperCase()}</p>
      <p className="text-abys-ink leading-relaxed">{value}</p>
    </div>
  );
}

function CalculatorTab({ profile }: { profile: AbysProfile | null }) {
  const locale = useLocale();
  const sector = profile ? getSector(profile.sectorId) : null;
  if (!sector) return null;
  const defs = SECTOR_CALCULATORS[sector.id];

  return (
    <div className="space-y-8">
      <p className="text-xs text-abys-muted">
        {formatMessage(locale, "analysis.calculator.intro", { sector: sector.label })}
      </p>
      {defs.map((def) => (
        <SectorCalculator key={def.id} def={def} />
      ))}
    </div>
  );
}

function CalcCard({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
      <p className="text-sm font-semibold text-abys-navy mb-1">{title}</p>
      {desc && <p className="text-xs text-abys-muted mb-4">{desc}</p>}
      {children}
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Yalnızca kısıtlı (constraint) alanlarda: eksik/geçersiz değer uyarısı. */
  hint?: string | null;
}) {
  return (
    <div>
      <label className="block text-xs text-abys-muted mb-1">{label}</label>
      <input
        type="number"
        value={value}
        aria-label={label}
        aria-invalid={hint ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-abys-accent"
      />
      {hint && <p className="text-[10px] text-abys-warning mt-0.5">{hint}</p>}
    </div>
  );
}

function fieldHint(field: CalculatorField, raw: string, locale: Locale): string | null {
  if (!field.constraint) return null;
  const issue = calculatorFieldIssue(field, raw);
  if (issue === "missing") return t(locale, "analysis.calc.fieldRequired");
  if (issue === "invalid") {
    return t(locale, field.constraint === "positive" ? "analysis.calc.fieldPositive" : "analysis.calc.fieldNonNegative");
  }
  return null;
}

function SectorCalculator({ def }: { def: CalculatorDef }) {
  const locale = useLocale();
  const initial = Object.fromEntries(def.fields.map((f) => [f.key, f.defaultValue?.toString() ?? ""]));
  const [values, setValues] = useState<Record<string, string>>(initial);

  const parsed: Record<string, number> = {};
  let allFilled = true;
  for (const f of def.fields) {
    const n = parseFloat(values[f.key]);
    parsed[f.key] = n;
    if (Number.isNaN(n)) allFilled = false;
    // Kısıtlı alanlarda (payda > 0 vb.) geçersiz değerle sonuç üretilmez.
    if (f.constraint && calculatorFieldIssue(f, values[f.key]) !== null) allFilled = false;
  }

  const results = allFilled ? def.compute(parsed) : null;

  return (
    <CalcCard title={def.title} desc={def.desc}>
      <div className="grid grid-cols-2 gap-3 mb-4">
        {def.fields.map((f) => (
          <NumberField
            key={f.key}
            label={f.label}
            value={values[f.key]}
            onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
            hint={fieldHint(f, values[f.key], locale)}
          />
        ))}
      </div>
      {results && results.length === 0 && (
        <p className="text-xs text-abys-warning">{t(locale, "analysis.calc.noResult")}</p>
      )}
      {results && results.length > 0 && (
        <div className="space-y-1.5">
          {results.map((r) => (
            <p key={r.label} className="text-sm text-abys-ink">
              {r.label}:{" "}
              <span
                className={`font-mono font-semibold ${
                  r.tone === "bad" ? "text-abys-critical" : r.tone === "good" ? "text-abys-healthy" : "text-abys-navy"
                }`}
              >
                {r.value}
              </span>
            </p>
          ))}
        </div>
      )}
    </CalcCard>
  );
}
