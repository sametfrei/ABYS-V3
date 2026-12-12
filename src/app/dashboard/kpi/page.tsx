"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import { KpiAggregateProvenance } from "@/components/KpiAggregateProvenance";
import { definitionsAfterLoad, definitionsView, listView, loadKpiDefinitions, loadKpiLabels, loadKpiPoints } from "@/lib/kpi-view-state";
import { KpiDenominatorConfigPanel } from "@/components/KpiDenominatorConfigPanel";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { kpiApprovalControl } from "@/lib/four-eyes";
import { PageHeader } from "@/components/PageHeader";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";

interface LabelRow {
  label: string;
  numericPoints: number;
  totalPoints: number;
}

interface Point {
  id: string;
  label: string;
  value: number;
  observedAt: string;
}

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

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface Definition {
  id: string;
  name: string;
  source: string;
  governanceState: string;
  formulaText: string | null;
  /** Yalnızca değiştirilmemiş paket kaynaklı tanımlarda (sunucudan). */
  nameEn?: string;
  formulaTextEn?: string;
  unit: string | null;
  target: number | null;
  warnThreshold: number | null;
  criticalThreshold: number | null;
  /** Sunucu işareti: son revizyonu oturum sahibi yazdı (dört göz bilgilendirmesi). */
  latestRevisionByCurrentUser?: boolean;
}

interface GovernanceCapabilities { canValidate: boolean; canApprove: boolean; fourEyesKpiApproval?: boolean; }
const NO_GOVERNANCE_CAPABILITIES: GovernanceCapabilities = { canValidate: false, canApprove: false };

interface DefinitionDraft {
  name: string;
  formulaText: string;
  unit: string;
  target: string;
  warnThreshold: string;
  criticalThreshold: string;
  updateFrequency: string;
}

const EMPTY_DRAFT: DefinitionDraft = {
  name: "",
  formulaText: "",
  unit: "",
  target: "",
  warnThreshold: "",
  criticalThreshold: "",
  updateFrequency: "",
};

const GOVERNANCE_STATES = ["discovered", "mapped", "calculable", "validated", "approved"] as const;

function stateLabel(locale: Locale, state: string): string {
  return (GOVERNANCE_STATES as readonly string[]).includes(state)
    ? t(locale, `kpi.state.${state}` as ShellKey)
    : state;
}

/** Boş → undefined; sayı değilse null (hata). */
function optionalNumber(raw: string): number | undefined | null {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

interface UploadResponse {
  error?: string;
  mapping?: { dateColumn: string; format: string };
  summary?: { entries: number; labels: string[]; newEntries: number; alreadyPresent: number };
  errors?: { row: number; column: string; message: string }[];
  written?: number;
}

function KpiUploadPanel({ locale, onImported }: { locale: Locale; onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [numberFormat, setNumberFormat] = useState<"auto" | "tr" | "en">("auto");
  const [result, setResult] = useState<UploadResponse | null>(null);
  const [mappingJson, setMappingJson] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");

  async function send(mode: "preview" | "commit") {
    if (!file) return;
    setBusy(true);
    setDone("");
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("mode", mode);
      if (mappingJson) form.set("mapping", mappingJson);
      const res = await fetch("/api/datasets/upload", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as UploadResponse & { mapping?: Record<string, unknown> };
      if (mode === "preview" && body.mapping) {
        setMappingJson(JSON.stringify({ ...body.mapping, numberFormat }));
      }
      setResult(res.ok ? body : { ...body, error: body.error ?? t(locale, "kpiUpload.failed") });
      if (res.ok && mode === "commit") {
        setDone(formatMessage(locale, "kpiUpload.imported", { written: body.written ?? 0 }));
        onImported();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
      <h2 className="text-xs tracking-widest text-abys-muted font-semibold">{t(locale, "kpiUpload.heading")}</h2>
      <p className="text-sm text-abys-muted">{t(locale, "kpiUpload.help")}</p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input
          type="file"
          accept=".csv,.tsv,.txt,.xlsx,.xls"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
            setMappingJson("");
            setDone("");
          }}
        />
        <label className="flex items-center gap-2">
          {t(locale, "kpiUpload.numberFormat")}
          <select
            value={numberFormat}
            onChange={(e) => {
              setNumberFormat(e.target.value as "auto" | "tr" | "en");
              setMappingJson("");
            }}
            className="rounded border px-2 py-1"
          >
            <option value="auto">{t(locale, "kpiUpload.fmtAuto")}</option>
            <option value="tr">{t(locale, "kpiUpload.fmtTr")}</option>
            <option value="en">{t(locale, "kpiUpload.fmtEn")}</option>
          </select>
        </label>
        <button disabled={!file || busy} onClick={() => void send("preview")} className="rounded-full border px-3 py-1 text-xs disabled:opacity-40">
          {t(locale, "kpiUpload.preview")}
        </button>
        <button disabled={!file || busy || !mappingJson} onClick={() => void send("commit")} className="rounded-full border px-3 py-1 text-xs disabled:opacity-40">
          {t(locale, "kpiUpload.commit")}
        </button>
      </div>
      {result?.error && <p role="alert" className="text-sm text-abys-critical">{result.error}</p>}
      {result?.mapping && (
        <p className="text-xs text-abys-muted">
          {formatMessage(locale, "kpiUpload.mapping", {
            date: result.mapping.dateColumn,
            // Biçim kodu (long/wide) kullanıcıya kendi dilinde gösterilir.
            format:
              result.mapping.format === "long" || result.mapping.format === "wide"
                ? t(locale, result.mapping.format === "long" ? "kpiUpload.formatLong" : "kpiUpload.formatWide")
                : result.mapping.format,
          })}
        </p>
      )}
      {result?.summary && (
        <p className="text-sm">
          {formatMessage(locale, "kpiUpload.summary", {
            entries: result.summary.entries,
            labels: result.summary.labels.length,
            fresh: result.summary.newEntries,
            existing: result.summary.alreadyPresent,
          })}
        </p>
      )}
      {result?.errors && result.errors.length > 0 && (
        <ul className="text-xs text-abys-critical space-y-1">
          {result.errors.slice(0, 20).map((e, i) => (
            <li key={i}>{formatMessage(locale, "kpiUpload.rowError", { row: e.row, column: e.column, message: e.message })}</li>
          ))}
        </ul>
      )}
      {done && <p role="status" className="text-sm text-abys-healthy">{done}</p>}
    </section>
  );
}

export default function KpiDataPage() {
  const locale = useLocale();
  const [labels, setLabels] = useState<LabelRow[] | null>(null);
  const [definitions, setDefinitions] = useState<Definition[]>([]);
  // Başarısız yüklemeler "boş" veya sonsuz "yükleniyor" olarak gösterilmez.
  const [labelsFailed, setLabelsFailed] = useState(false);
  const [definitionsFailed, setDefinitionsFailed] = useState(false);
  // İlk istek bitene kadar "tanım yok" gösterilmez.
  const [definitionsLoading, setDefinitionsLoading] = useState(true);
  const [pointsFailed, setPointsFailed] = useState(false);
  const [governanceCapabilities, setGovernanceCapabilities] = useState<GovernanceCapabilities>({ canValidate: false, canApprove: false });
  const [metric, setMetric] = useState("");
  const [value, setValue] = useState("");
  const [observedAt, setObservedAt] = useState(todayLocal());
  const [bulk, setBulk] = useState("");
  const [points, setPoints] = useState<Point[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<DefinitionDraft>(EMPTY_DRAFT);

  function applyDefinitions(next: { definitions: Definition[]; capabilities: GovernanceCapabilities; failed: boolean }) {
    setDefinitions(next.definitions);
    setGovernanceCapabilities(next.capabilities);
    setDefinitionsFailed(next.failed);
  }

  async function reloadLabels() {
    const result = await loadKpiLabels<LabelRow>();
    if (result.ok) {
      setLabels(result.value);
      setLabelsFailed(false);
    } else {
      setLabelsFailed(true);
    }
  }

  useEffect(() => {
    let cancelled = false;
    // Komuta Merkezi'nin "tanımsız KPI" bildirimi ?define=<metrik> ile gelir.
    const requested = new URLSearchParams(window.location.search).get("define")?.trim();
    (async () => {
      // Metrik listesi ve tanımlar bağımsız yüklenir: birinin hatası diğerini
      // "başarılı/boş" göstermez.
      const [labelsResult, defsResult] = await Promise.all([
        loadKpiLabels<LabelRow>(),
        loadKpiDefinitions<Definition, GovernanceCapabilities>(),
      ]);
      if (cancelled) return;
      if (labelsResult.ok) {
        setLabels(labelsResult.value);
        setLabelsFailed(false);
      } else {
        setLabelsFailed(true);
      }
      applyDefinitions(definitionsAfterLoad(defsResult, NO_GOVERNANCE_CAPABILITIES));
      setDefinitionsLoading(false);
      if (requested) {
        setDraft({ ...EMPTY_DRAFT, name: requested.slice(0, 300) });
        setTimeout(() => document.getElementById("kpi-define")?.scrollIntoView({ block: "start" }), 0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadPoints(label: string) {
    if (!label) {
      setPoints(null);
      return;
    }
    // Yeni metrik yüklenirken önceki metriğin noktaları gösterilmez.
    setPoints(null);
    setPointsFailed(false);
    const result = await loadKpiPoints<Point>(label);
    if (result.ok) {
      setPoints(result.value);
    } else {
      // Başarısız yükleme "bu metrik için nokta yok" olarak gösterilmez.
      setPointsFailed(true);
    }
  }

  async function save(entries: { value: number; observedAt: string }[]) {
    const activeLocale = readLocale();
    const label = metric.trim();
    if (!label || entries.length === 0) {
      setError(t(activeLocale, "kpi.needMetricAndValue"));
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/kpi-values", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, entries }),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(
          body.error ??
            formatMessage(activeLocale, "kpi.saveFailedHttp", { status: res.status })
        );
      setMessage(formatMessage(activeLocale, "kpi.savedPoints", { count: body.written, label }));
      setValue("");
      setBulk("");
      await reloadLabels();
      await loadPoints(label);
    } catch (err) {
      setError(clientErrorMessage(err, t(activeLocale, "kpi.saveFailed")));
    } finally {
      setBusy(false);
    }
  }

  function parseBulk(): { value: number; observedAt: string }[] {
    const entries: { value: number; observedAt: string }[] = [];
    for (const line of bulk.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [datePart, valuePart] = trimmed.split(/[;, \t]+/);
      const n = Number((valuePart ?? "").replace(",", "."));
      const at = Date.parse(datePart ?? "");
      if (!Number.isFinite(n) || !Number.isFinite(at)) continue;
      entries.push({ value: n, observedAt: new Date(at).toISOString() });
    }
    return entries;
  }

  async function removePoint(id: string) {
    const activeLocale = readLocale();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/kpi-values", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(body.error ?? t(activeLocale, "kpi.deleteFailed"));
      await loadPoints(metric.trim());
      await reloadLabels();
    } catch (err) {
      setError(clientErrorMessage(err, t(activeLocale, "kpi.deleteFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function validateDefinition(id: string) {
    setError("");
    const res = await fetch(`/api/kpi-definitions/${encodeURIComponent(id)}/validate`, { method: "POST" }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) { setError(body.error ?? t(locale, "kpi.govValidateFailed")); return; }
    setDefinitions((current) => current.map((item) => item.id === id ? { ...item, governanceState: "validated" } : item));
  }

  async function approveDefinition(id: string) {
    setError("");
    const res = await fetch(`/api/kpi-definitions/${encodeURIComponent(id)}/approve`, { method: "POST" }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) { setError(body.error ?? t(locale, "kpi.govApproveFailed")); return; }
    setDefinitions((current) => current.map((item) => item.id === id ? { ...item, governanceState: "approved" } : item));
  }

  async function reloadDefinitions() {
    setDefinitionsLoading(true);
    try {
      applyDefinitions(definitionsAfterLoad(await loadKpiDefinitions<Definition, GovernanceCapabilities>(), NO_GOVERNANCE_CAPABILITIES));
    } finally {
      setDefinitionsLoading(false);
    }
  }

  async function createDefinition() {
    const activeLocale = readLocale();
    const name = draft.name.trim();
    if (!name) {
      setError(t(activeLocale, "kpi.defineNeedName"));
      return;
    }
    const target = optionalNumber(draft.target);
    const warnThreshold = optionalNumber(draft.warnThreshold);
    const criticalThreshold = optionalNumber(draft.criticalThreshold);
    if (target === null || warnThreshold === null || criticalThreshold === null) {
      setError(t(activeLocale, "kpi.defineNumeric"));
      return;
    }
    const text = (value: string) => value.trim() || undefined;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/kpi-definitions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          formulaText: text(draft.formulaText),
          unit: text(draft.unit),
          updateFrequency: text(draft.updateFrequency),
          target,
          warnThreshold,
          criticalThreshold,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? t(activeLocale, "kpi.defineFailed"));
      setMessage(formatMessage(activeLocale, "kpi.defineSaved", { name }));
      setDraft(EMPTY_DRAFT);
      await reloadDefinitions();
    } catch (err) {
      setError(clientErrorMessage(err, t(activeLocale, "kpi.defineFailed")));
    } finally {
      setBusy(false);
    }
  }

  const definedNames = new Set(definitions.map((item) => item.name));
  const undefinedLabels = (labels ?? []).filter((item) => !definedNames.has(item.label));
  const inputClass = "text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2";

  return (
    <div>
      <PageHeader
        eyebrow={t(locale, "kpi.eyebrow")}
        title={t(locale, "kpi.title")}
        accent={t(locale, "kpi.titleAccent")}
        desc={t(locale, "kpi.subtitle")}
      />

      <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-4xl space-y-6">
        {error && (
          <p role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="rounded-xl border border-abys-healthy/40 bg-abys-healthy-soft px-4 py-3 text-sm text-abys-healthy">
            {message}
          </p>
        )}
        <KpiUploadPanel locale={locale} onImported={() => void reloadLabels()} />
        <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
          <h2 className="text-xs tracking-widest text-abys-muted font-semibold">{t(locale, "kpi.govHeading")}</h2>
          <p className="text-sm text-abys-muted">{t(locale, "kpi.govHelp")}</p>
          {definitionsView(definitionsLoading, definitionsFailed, definitions.length) === "loading" && (
            <p role="status" className="text-sm text-abys-muted">{t(locale, "kpi.loading")}</p>
          )}
          {definitionsView(definitionsLoading, definitionsFailed, definitions.length) === "failed" && (
            <div role="alert" className="text-sm text-abys-critical">
              <p>{t(locale, "kpi.loadFailed")}</p>
              <button type="button" onClick={() => void reloadDefinitions()} className="mt-1 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60">{t(locale, "kpi.retry")}</button>
            </div>
          )}
          {definitionsView(definitionsLoading, definitionsFailed, definitions.length) === "empty" && <p className="text-sm text-abys-muted">{t(locale, "kpi.govEmpty")}</p>}
          {definitionsView(definitionsLoading, definitionsFailed, definitions.length) === "list" && definitions.map((item) => (
            <div key={item.id} data-governance-state={item.governanceState} className="flex flex-wrap items-center justify-between gap-3 border-t border-abys-cream-border pt-3 text-sm">
              <div className="min-w-0">
                {/* Kayıtlı ad tanımın kimliğidir (eşleme/seri etiketi); yalnızca paket
                    kaynaklı ve değiştirilmemiş tanımlarda EN gösterim adı eklenir. */}
                {locale === "en" && item.nameEn ? (
                  <>
                    <strong data-testid="kpi-definition-name">{item.nameEn}</strong>{" "}
                    <span className="text-xs text-abys-muted">({item.name})</span>
                  </>
                ) : (
                  <strong data-testid="kpi-definition-name">{item.name}</strong>
                )}
                <div className="text-xs text-abys-muted">
                  {item.source} · {stateLabel(locale, item.governanceState)} · {t(locale, "kpi.govFormula")}: {(locale === "en" && item.formulaTextEn) || item.formulaText || "—"} · {t(locale, "kpi.govUnit")}: {item.unit ?? "—"} · {t(locale, "kpi.govTarget")}: {item.target ?? "—"} · {t(locale, "kpi.govWarn")}: {item.warnThreshold ?? "—"} · {t(locale, "kpi.govCritical")}: {item.criticalThreshold ?? "—"}
                </div>
              </div>
              {governanceCapabilities.canValidate && (item.governanceState === "calculable" || item.governanceState === "mapped") && (
                <button disabled={!item.formulaText} onClick={() => void validateDefinition(item.id)} className="rounded-full border px-3 py-1 text-xs disabled:opacity-40">
                  {t(locale, "kpi.govValidate")}
                </button>
              )}
              {kpiApprovalControl(governanceCapabilities, item) === "available" && (
                <button onClick={() => void approveDefinition(item.id)} className="rounded-full border px-3 py-1 text-xs">
                  {t(locale, "kpi.govApprove")}
                </button>
              )}
              {kpiApprovalControl(governanceCapabilities, item) === "blocked_own_revision" && (
                <p role="note" className="max-w-xs text-xs text-abys-muted">{t(locale, "kpi.govFourEyesOwnRevision")}</p>
              )}
            </div>
          ))}
        </section>

        <KpiDenominatorConfigPanel locale={locale} />

        {undefinedLabels.length > 0 && (
          <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-2">
            <h2 className="text-xs tracking-widest text-abys-muted font-semibold">{t(locale, "kpi.undefinedHeading")}</h2>
            <p className="text-sm text-abys-muted">{t(locale, "kpi.undefinedHelp")}</p>
            <ul className="space-y-1 list-none p-0 m-0">
              {undefinedLabels.slice(0, 20).map((item) => (
                <li key={item.label} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-abys-ink break-all">{item.label}</span>
                  <button
                    onClick={() => {
                      setDraft({ ...EMPTY_DRAFT, name: item.label });
                      document.getElementById("kpi-define")?.scrollIntoView({ block: "start" });
                    }}
                    className="rounded-full border border-abys-accent/40 text-abys-accent px-3 py-1 text-xs hover:bg-abys-accent-soft"
                  >
                    {t(locale, "kpi.defineAction")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="kpi-define" className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3 scroll-mt-4">
          <h2 className="text-xs tracking-widest text-abys-muted font-semibold">{t(locale, "kpi.defineHeading")}</h2>
          <p className="text-sm text-abys-muted">{t(locale, "kpi.defineHelp")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              list="kpi-undefined-names"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder={t(locale, "kpi.defineName")}
              aria-label={t(locale, "kpi.defineName")}
              maxLength={300}
              className={`${inputClass} sm:col-span-2`}
            />
            <datalist id="kpi-undefined-names">
              {undefinedLabels.map((item) => <option key={item.label} value={item.label} />)}
            </datalist>
            <input
              value={draft.formulaText}
              onChange={(e) => setDraft({ ...draft, formulaText: e.target.value })}
              placeholder={t(locale, "kpi.defineFormula")}
              aria-label={t(locale, "kpi.defineFormula")}
              className={`${inputClass} sm:col-span-2`}
            />
            <input
              value={draft.unit}
              onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
              placeholder={t(locale, "kpi.defineUnit")}
              aria-label={t(locale, "kpi.defineUnit")}
              className={inputClass}
            />
            <input
              value={draft.updateFrequency}
              onChange={(e) => setDraft({ ...draft, updateFrequency: e.target.value })}
              placeholder={t(locale, "kpi.defineFrequency")}
              aria-label={t(locale, "kpi.defineFrequency")}
              className={inputClass}
            />
            <input
              value={draft.target}
              onChange={(e) => setDraft({ ...draft, target: e.target.value })}
              placeholder={t(locale, "kpi.defineTarget")}
              aria-label={t(locale, "kpi.defineTarget")}
              inputMode="decimal"
              className={inputClass}
            />
            <input
              value={draft.warnThreshold}
              onChange={(e) => setDraft({ ...draft, warnThreshold: e.target.value })}
              placeholder={t(locale, "kpi.defineWarn")}
              aria-label={t(locale, "kpi.defineWarn")}
              inputMode="decimal"
              className={inputClass}
            />
            <input
              value={draft.criticalThreshold}
              onChange={(e) => setDraft({ ...draft, criticalThreshold: e.target.value })}
              placeholder={t(locale, "kpi.defineCritical")}
              aria-label={t(locale, "kpi.defineCritical")}
              inputMode="decimal"
              className={inputClass}
            />
          </div>
          <p className="text-xs text-abys-muted">{t(locale, "kpi.defineProvenance")}</p>
          <button
            onClick={() => void createDefinition()}
            disabled={busy}
            className="text-sm rounded-full bg-abys-navy text-white px-5 py-2 hover:opacity-90 disabled:opacity-40"
          >
            {t(locale, "kpi.defineSubmit")}
          </button>
        </section>

        <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
          <p className="text-xs tracking-widest text-abys-muted font-semibold">{t(locale, "kpi.newValue")}</p>
          <div className="flex flex-wrap gap-2">
            <input
              list="kpi-names"
              value={metric}
              onChange={(e) => {
                setMetric(e.target.value);
                void loadPoints(e.target.value);
              }}
              placeholder={t(locale, "kpi.metricPlaceholder")}
              className="flex-1 min-w-[220px] text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
            />
            <datalist id="kpi-names">
              {[...new Set([...definitions.map((item) => item.name), ...(labels ?? []).map((l) => l.label)])].map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <input
              type="datetime-local"
              value={observedAt}
              onChange={(e) => setObservedAt(e.target.value)}
              className="text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
              aria-label={t(locale, "kpi.observedAtAria")}
            />
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t(locale, "kpi.valuePlaceholder")}
              inputMode="decimal"
              className="w-32 text-sm rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
            />
            <button
              onClick={() => {
                const n = Number(value.replace(",", "."));
                if (!Number.isFinite(n)) {
                  setError(t(locale, "kpi.numericValue"));
                  return;
                }
                const at = Date.parse(observedAt);
                if (!Number.isFinite(at)) {
                  setError(t(locale, "kpi.invalidDate"));
                  return;
                }
                void save([{ value: n, observedAt: new Date(at).toISOString() }]);
              }}
              disabled={busy}
              className="text-sm rounded-full bg-abys-navy text-white px-5 py-2 hover:opacity-90 disabled:opacity-40"
            >
              {busy ? t(locale, "kpi.saving") : t(locale, "kpi.save")}
            </button>
          </div>

          <details className="pt-1">
            <summary className="text-xs text-abys-muted cursor-pointer">{t(locale, "kpi.bulkSummary")}</summary>
            <textarea
              value={bulk}
              onChange={(e) => setBulk(e.target.value)}
              rows={5}
              placeholder={"2026-01-05,120000\n2026-01-12,134500"}
              className="mt-2 w-full text-sm font-mono rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2"
            />
            <button
              onClick={() => {
                const entries = parseBulk();
                if (entries.length === 0) {
                  setError(t(locale, "kpi.bulkNoValidRows"));
                  return;
                }
                void save(entries);
              }}
              disabled={busy}
              className="mt-2 text-xs rounded-full border border-abys-accent/40 text-abys-accent px-3 py-1 hover:bg-abys-accent-soft disabled:opacity-40"
            >
              {t(locale, "kpi.bulkSave")}
            </button>
          </details>
        </div>

        <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs tracking-widest text-abys-muted font-semibold">{t(locale, "kpi.metricsHeading")}</p>
            <Link href="/dashboard/forecast" className="text-[11px] text-abys-accent hover:underline">
              {t(locale, "kpi.goForecast")}
            </Link>
          </div>
          {listView(labels, labelsFailed) === "failed" ? (
            <div role="alert" className="text-sm text-abys-critical">
              <p>{t(locale, "kpi.loadFailed")}</p>
              <button type="button" onClick={() => void reloadLabels()} className="mt-1 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60">{t(locale, "kpi.retry")}</button>
            </div>
          ) : labels === null ? (
            <p className="text-sm text-abys-muted">{t(locale, "kpi.loading")}</p>
          ) : labels.length === 0 ? (
            <p className="text-sm text-abys-muted">{t(locale, "kpi.emptyLabels")}</p>
          ) : (
            <ul className="space-y-1 list-none p-0 m-0">
              {labels.map((l) => (
                <li key={l.label} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <button
                    onClick={() => {
                      setMetric(l.label);
                      void loadPoints(l.label);
                    }}
                    className={`text-left ${metric === l.label ? "text-abys-navy font-medium" : "text-abys-ink hover:text-abys-navy"}`}
                  >
                    {l.label}
                  </button>
                  <span className="text-xs text-abys-muted">
                    {formatMessage(locale, "kpi.pointCounts", {
                      numeric: l.numericPoints.toLocaleString(locale),
                      total: l.totalPoints.toLocaleString(locale),
                    })}{" "}
                    ·{" "}
                    <Link href={`/dashboard/forecast`} className="text-abys-accent hover:underline">
                      {t(locale, "kpi.forecast")}
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {metric.trim() && (points || pointsFailed) && (
          <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
            <p className="text-xs tracking-widest text-abys-muted font-semibold mb-2">
              {formatMessage(locale, "kpi.latestPoints", { label: metric.trim() })}
            </p>
            {pointsFailed || !points ? (
              <div role="alert" className="text-sm text-abys-critical">
                <p>{t(locale, "kpi.loadFailed")}</p>
                <button type="button" onClick={() => void loadPoints(metric.trim())} className="mt-1 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60">{t(locale, "kpi.retry")}</button>
              </div>
            ) : points.length === 0 ? (
              <p className="text-sm text-abys-muted">{t(locale, "kpi.emptyPoints")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-abys-muted">
                    <th className="py-1 font-medium">{t(locale, "kpi.colTime")}</th>
                    <th className="py-1 font-medium">{t(locale, "kpi.colValue")}</th>
                    <th className="py-1 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {points.slice(-25).reverse().map((p) => (
                    <tr key={p.id} className="text-abys-ink">
                      <td className="py-1">{new Date(p.observedAt).toLocaleString(locale)}</td>
                      <td className="py-1 font-mono">{p.value.toLocaleString(locale)}</td>
                      <td className="py-1 text-right">
                        <button
                          onClick={() => removePoint(p.id)}
                          disabled={busy}
                          className="text-xs text-abys-muted hover:text-abys-critical disabled:opacity-30"
                        >
                          {t(locale, "kpi.delete")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {metric.trim() && <KpiAggregateProvenance label={metric.trim()} locale={locale} />}
      </div>
    </div>
  );
}
