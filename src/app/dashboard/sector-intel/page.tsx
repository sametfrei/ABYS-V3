"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale, type ShellKey } from "@/lib/i18n";
import { searchSectorCatalog } from "@/lib/sector-intel/search";
import { loadSectorCatalog, loadSectorView, sectorViewState, type SectorLoadStatus } from "@/lib/sector-intel-load";

type Evidence = "verified" | "inference" | "hypothesis";
interface CatalogItem {
  code: string;
  section: string;
  level: "section" | "division" | "focus";
  nameTr: string;
  nameEn: string;
  searchAliases?: string[];
  scope: string | null;
  problemCount: number;
  evidence: Record<Evidence, number>;
}
interface Focus { naceCode: string; scale: string; operatingModel: string; priorities: string[] }
interface Finding { id: string; text: string; evidence: Evidence; sourceIds?: string[]; toolIds?: string[] }
interface Problem extends Finding { category: string; impact: string; cause: string; toolIds: string[]; action: string; successKpi: string }
interface Outlook extends Finding { horizon: 6 | 12 | 24; theme: string }
interface Source { id: string; name: string; publisher: string; url: string; publishedAt: string; dataPeriod: string; geography: string; tier: number; proves: string; confidence: string; note?: string; freshness: "current" | "aging" | "stale"; linkCheck: { status: "ok" | "blocked"; checkedAt: string } }
interface Column { key: string; label: string; required: boolean; description: string; type: string }
interface Tool { id: string; name: string; problem: string; method: string; successKpi: string; columns: Column[]; sample: Record<string, unknown>[]; connected?: { entities: string[]; description: string } | null }
interface Baseline { runId: string; toolId: string; caseId: string; caseTitle: string; decidedAt: string }
interface SectorView {
  node: { code: string; nameTr: string; nameEn: string; level: string; naceRefs?: string[] };
  scope: "specific" | "shared" | "section";
  scopeFrom: { code: string; nameTr: string } | null;
  children: { code: string; nameTr: string; level: string }[];
  dossier: {
    summary: string;
    problems: Problem[];
    questions: Finding[];
    unmetNeeds: Finding[];
    opportunities: Finding[];
    risks: Finding[];
    outlook: Outlook[];
    kpis: { name: string; formula: string; why: string }[];
    costDrivers: string[];
    processes?: string[];
    decisions: string[];
  };
  evidence: Record<Evidence, number>;
  sources: Source[];
  tools: Tool[];
}
interface ToolResult {
  ok: boolean;
  issues: string[];
  rowsUsed: number;
  rowsRejected: number;
  metrics: { key: string; label: string; value: number | string | null; unit?: string }[];
  findings: { severity: "critical" | "warning" | "info"; title: string; detail: string; evidence: string[] }[];
  recommendation: { title: string; detail: string; ownerRole: string; dueInDays: number; successKpi: string; target: string | null } | null;
  table: { columns: string[]; rows: (string | number | null)[][] };
  financialImpact: { label: string; value: number; unit: string } | null;
  method: string;
}
interface Run { id: string; toolId: string; dataSource: "sample" | "upload"; sourceName: string | null; result: ToolResult; caseId: string | null }

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}
const tx = (locale: Locale, key: string, params?: Record<string, string | number>) => t(locale, key as ShellKey, params);

const EV_STYLE: Record<Evidence, string> = {
  verified: "bg-abys-healthy/10 text-abys-healthy border-abys-healthy/30",
  inference: "bg-abys-accent-soft text-abys-accent border-abys-accent/30",
  hypothesis: "bg-amber-50 text-amber-800 border-amber-300",
};
const SEV_STYLE = {
  critical: "border-abys-critical/40 bg-abys-critical-soft text-abys-critical",
  warning: "border-abys-warning/40 bg-abys-warning-soft text-abys-warning",
  info: "border-abys-cream-border bg-white/70 text-abys-muted",
} as const;

function EvidenceBadge({ locale, finding, sources }: { locale: Locale; finding: Finding; sources: Map<string, Source> }) {
  const refs = (finding.sourceIds ?? []).map((id) => sources.get(id)).filter((s): s is Source => Boolean(s));
  return (
    <span className="inline-flex flex-wrap items-center gap-1 align-middle">
      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${EV_STYLE[finding.evidence]}`} title={finding.evidence === "verified" ? "" : tx(locale, "si.noSource")}>
        {tx(locale, `si.ev.${finding.evidence}`)}
      </span>
      {refs.map((s) => (
        <a key={s.id} href={s.url} target="_blank" rel="noreferrer noopener" className="text-[10px] text-abys-accent hover:underline">
          {s.publisher} {s.publishedAt.slice(0, 4)}
        </a>
      ))}
    </span>
  );
}

function FindingList({ title, items, locale, sources }: { title: string; items: Finding[]; locale: Locale; sources: Map<string, Source> }) {
  if (items.length === 0) return null;
  return (
    <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
      <h2 className="mb-3 text-xs font-semibold tracking-widest text-abys-muted">{title}</h2>
      <ul className="m-0 list-none space-y-2 p-0">
        {items.map((f) => (
          <li key={f.id} className="text-sm leading-relaxed text-abys-ink">
            {f.text} <EvidenceBadge locale={locale} finding={f} sources={sources} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
}

function ToolPanel({ tool, naceCode, problemId, locale, onClose, onRun, baselines = [] }: { tool: Tool; naceCode: string; problemId: string | null; locale: Locale; onClose: () => void; onRun: () => void; baselines?: Baseline[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [canCase, setCanCase] = useState(false);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [measured, setMeasured] = useState<{ baselineRunId: string; note: string; result: string } | null>(null);

  async function measure(baseline: Baseline) {
    if (!run) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/sector-intel/runs/${baseline.runId}/outcome`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ followUpRunId: run.id }) });
      const body = (await res.json()) as { note?: string; result?: string; error?: string };
      if (!res.ok || !body.note) throw new Error(body.error ?? tx(locale, "si.tool.failed"));
      setMeasured({ baselineRunId: baseline.runId, note: body.note, result: body.result ?? "" });
      onRun();
    } catch (err) {
      setError(clientErrorMessage(err, tx(locale, "si.tool.failed")));
    } finally {
      setBusy(false);
    }
  }

  async function execute(file?: File, source: "sample" | "connected" = "sample") {
    setBusy(true);
    setError("");
    setCaseId(null);
    setMeasured(null);
    try {
      let res: Response;
      if (file) {
        const form = new FormData();
        form.set("file", file);
        form.set("naceCode", naceCode);
        if (problemId) form.set("problemId", problemId);
        res = await fetch(`/api/sector-intel/tools/${tool.id}/run`, { method: "POST", body: form });
      } else {
        res = await fetch(`/api/sector-intel/tools/${tool.id}/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source, naceCode, problemId }),
        });
      }
      const body = (await res.json()) as { run?: Run; canCreateCase?: boolean; error?: string };
      if (!body.run) throw new Error(body.error ?? tx(locale, "si.tool.failed"));
      setRun(body.run);
      setCanCase(Boolean(body.canCreateCase));
      onRun();
    } catch (err) {
      setError(clientErrorMessage(err, tx(locale, "si.tool.failed")));
    } finally {
      setBusy(false);
    }
  }

  async function createCase() {
    if (!run) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/sector-intel/runs/${run.id}/case`, { method: "POST" });
      const body = (await res.json()) as { caseId?: string; error?: string };
      if (!res.ok || !body.caseId) throw new Error(body.error ?? tx(locale, "si.tool.failed"));
      setCaseId(body.caseId);
      onRun();
    } catch (err) {
      setError(clientErrorMessage(err, tx(locale, "si.tool.failed")));
    } finally {
      setBusy(false);
    }
  }

  const sampleHref = useMemo(() => `data:text/csv;charset=utf-8,${encodeURIComponent(toCsv(tool.sample))}`, [tool.sample]);
  const result = run?.result;

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-abys-accent/30 bg-white/80 p-4" data-tool={tool.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-abys-navy">{tool.name}</p>
          <p className="text-xs text-abys-muted">{tool.problem}</p>
        </div>
        <button onClick={onClose} className="text-xs text-abys-muted hover:text-abys-navy">{tx(locale, "si.tool.close")}</button>
      </div>
      <details className="text-xs text-abys-muted">
        <summary className="cursor-pointer">{tx(locale, "si.tool.required")} · {tx(locale, "si.tool.method")}</summary>
        <ul className="mt-2 list-disc space-y-0.5 pl-5">
          {tool.columns.map((c) => (
            <li key={c.key}>
              <code className="text-abys-ink">{c.key}</code> — {c.label}
              {!c.required && ` (${tx(locale, "si.tool.optional")})`}
              {c.description && ` · ${c.description}`}
            </li>
          ))}
        </ul>
        <p className="mt-2 leading-relaxed">{tool.method}</p>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} onClick={() => void execute()} className="rounded-full bg-abys-navy px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
          {busy ? tx(locale, "si.tool.running") : tx(locale, "si.tool.runSample")}
        </button>
        <label className={`cursor-pointer rounded-full border border-abys-accent/40 px-4 py-1.5 text-xs font-semibold text-abys-accent hover:bg-abys-accent-soft ${busy ? "pointer-events-none opacity-40" : ""}`}>
          {tx(locale, "si.tool.upload")}
          <input type="file" accept=".csv,.tsv,.xlsx,.xls,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void execute(f); e.target.value = ""; }} />
        </label>
        {tool.connected && (
          <button disabled={busy} onClick={() => void execute(undefined, "connected")} title={tx(locale, "si.tool.connectedHint", { need: tool.connected.description })} className="rounded-full border border-abys-navy/40 px-4 py-1.5 text-xs font-semibold text-abys-navy hover:bg-abys-cream disabled:opacity-40" data-testid="si-run-connected">
            {tx(locale, "si.tool.runConnected")}
          </button>
        )}
        <a href={sampleHref} download={`${tool.id}-ornek.csv`} className="text-xs text-abys-accent hover:underline">{tx(locale, "si.tool.downloadSample")}</a>
      </div>
      {error && <p role="alert" className="rounded-lg border border-abys-critical/40 bg-abys-critical-soft px-3 py-2 text-xs text-abys-critical">{error}</p>}
      {run && result && (
        <div className="space-y-3" data-run-source={run.dataSource}>
          <p className={`rounded-lg border px-3 py-2 text-xs font-semibold ${run.dataSource === "sample" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-abys-healthy/30 bg-abys-healthy/10 text-abys-healthy"}`}>
            {run.dataSource === "sample"
              ? tx(locale, "si.tool.sampleBanner")
              : tx(locale, "si.tool.uploadBanner", { name: run.sourceName ?? "", used: result.rowsUsed, rejected: result.rowsRejected })}
          </p>
          {!result.ok && <p className="text-xs text-abys-critical">{tx(locale, "si.tool.failed")}: {result.issues.join(" · ")}</p>}
          {result.ok && (
            <>
              {result.issues.length > 0 && <p className="text-xs text-abys-muted">{result.issues.join(" · ")}</p>}
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {result.metrics.map((m) => (
                  <div key={m.key} className="rounded-lg border border-abys-cream-border bg-abys-cream px-3 py-2">
                    <dt className="text-[11px] text-abys-muted">{m.label}</dt>
                    <dd className="font-mono text-sm text-abys-navy">{m.value === null ? "—" : typeof m.value === "number" ? m.value.toLocaleString(locale === "tr" ? "tr-TR" : "en-GB") : m.value}{m.unit && m.value !== null ? ` ${m.unit}` : ""}</dd>
                  </div>
                ))}
              </dl>
              <ul className="m-0 list-none space-y-2 p-0">
                {result.findings.map((f, i) => (
                  <li key={i} className={`rounded-lg border px-3 py-2 text-xs ${SEV_STYLE[f.severity]}`}>
                    <p className="font-semibold">{f.title}</p>
                    <p className="mt-0.5">{f.detail}</p>
                    {f.evidence.length > 0 && <ul className="mt-1 list-disc pl-4 text-abys-ink/80">{f.evidence.map((e, j) => <li key={j}>{e}</li>)}</ul>}
                  </li>
                ))}
              </ul>
              {result.table.rows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-abys-muted">{result.table.columns.map((c) => <th key={c} className="py-1 pr-3 font-medium">{c}</th>)}</tr></thead>
                    <tbody>{result.table.rows.map((r, i) => <tr key={i} className="border-t border-abys-cream-border text-abys-ink">{r.map((v, j) => <td key={j} className="py-1 pr-3">{v === null ? "—" : typeof v === "number" ? v.toLocaleString(locale === "tr" ? "tr-TR" : "en-GB") : v}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
              {result.recommendation && (
                <div className="rounded-lg border border-abys-navy/20 bg-abys-cream p-3 text-xs">
                  <p className="mb-1 font-semibold tracking-widest text-abys-muted">{tx(locale, "si.tool.recommendation")}</p>
                  <p className="text-sm font-semibold text-abys-navy">{result.recommendation.title}</p>
                  <p className="mt-1 text-abys-ink">{result.recommendation.detail}</p>
                  <p className="mt-2 text-abys-muted">
                    {tx(locale, "si.tool.owner")}: {result.recommendation.ownerRole} · {tx(locale, "si.tool.due", { n: result.recommendation.dueInDays })} · {tx(locale, "si.tool.successKpi")}: {result.recommendation.successKpi}
                    {result.recommendation.target && ` · ${tx(locale, "si.tool.target")}: ${result.recommendation.target}`}
                  </p>
                  {result.financialImpact && (
                    <p className="mt-1 text-abys-muted">{tx(locale, "si.tool.impact")}: {result.financialImpact.label} — <span className="font-mono text-abys-navy">{result.financialImpact.value.toLocaleString(locale === "tr" ? "tr-TR" : "en-GB")} {result.financialImpact.unit}</span></p>
                  )}
                  {canCase && !caseId && (
                    <button disabled={busy} onClick={() => void createCase()} className="mt-3 rounded-full bg-abys-navy px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{tx(locale, "si.tool.createCase")}</button>
                  )}
                  {caseId && (
                    <p role="status" className="mt-3 text-abys-healthy">
                      {tx(locale, "si.tool.caseCreated")} <Link href="/dashboard/decisions" className="font-semibold text-abys-accent hover:underline">{tx(locale, "si.tool.openDecisions")}</Link>
                    </p>
                  )}
                </div>
              )}
              {run.dataSource !== "sample" && baselines.filter((b) => b.toolId === tool.id && b.runId !== run.id).length > 0 && (
                <div className="rounded-lg border border-abys-accent/30 bg-white p-3 text-xs" data-testid="si-measure">
                  <p className="mb-1 font-semibold tracking-widest text-abys-muted">{tx(locale, "si.tool.measureTitle")}</p>
                  <p className="text-abys-muted">{tx(locale, "si.tool.measureHint")}</p>
                  {measured ? (
                    <p role="status" className="mt-2 text-abys-ink"><strong>{tx(locale, "si.tool.measured")}:</strong> {measured.note}</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {baselines.filter((b) => b.toolId === tool.id && b.runId !== run.id).map((b) => (
                        <button key={b.runId} disabled={busy} onClick={() => void measure(b)} className="rounded-full border border-abys-navy/40 px-3 py-1 text-xs text-abys-navy hover:bg-abys-cream disabled:opacity-40">
                          {tx(locale, "si.tool.measure", { title: b.caseTitle })}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Wizard({ locale, catalog, initialCode, onSaved }: { locale: Locale; catalog: CatalogItem[]; initialCode: string | null; onSaved: (f: Focus) => void }) {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<string | null>(initialCode ? catalog.find((c) => c.code === initialCode)?.section ?? null : null);
  const [code, setCode] = useState<string | null>(initialCode);
  const [scale, setScale] = useState("small");
  const [model, setModel] = useState("b2b");
  const [view, setView] = useState<SectorView | null>(null);
  // Kod değişince önceki sektörün görünümü gösterilmez; hata boş veri sayılmaz.
  const [viewStatus, setViewStatus] = useState<SectorLoadStatus>(initialCode ? "loading" : "idle");
  const [viewReloadKey, setViewReloadKey] = useState(0);
  const [priorities, setPriorities] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sections = catalog.filter((c) => c.level === "section");
  const matches = searchSectorCatalog(query, catalog, 12);

  useEffect(() => {
    if (!code) return;
    const controller = new AbortController();
    void (async () => {
      setView(null);
      setPriorities([]);
      setViewStatus("loading");
      const result = await loadSectorView<SectorView>(code, fetch, controller.signal);
      if (controller.signal.aborted) return;
      setView(result.ok ? result.value : null);
      setViewStatus(result.ok ? "ready" : "failed");
    })();
    return () => controller.abort();
  }, [code, viewReloadKey]);

  async function save() {
    if (!code) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/sector-intel/focus", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ naceCode: code, scale, operatingModel: model, priorities }) });
      const body = (await res.json()) as { focus?: Focus; error?: string };
      if (!res.ok || !body.focus) throw new Error(body.error ?? tx(locale, "si.loadFailed"));
      onSaved(body.focus);
    } catch (err) {
      setError(clientErrorMessage(err, tx(locale, "si.loadFailed")));
    } finally {
      setBusy(false);
    }
  }

  const pick = (c: CatalogItem) => { setSection(c.section); setCode(c.code); setQuery(""); };
  const children = section ? catalog.filter((c) => c.section === section && c.level !== "section") : [];

  return (
    <div className="space-y-5" data-testid="si-wizard">
      <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
        <h2 className="text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.step1")}</h2>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx(locale, "si.searchPlaceholder")} aria-label={tx(locale, "si.searchPlaceholder")} className="w-full rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 text-sm" />
        {query.trim() && matches.length === 0 && (
          <p role="status" className="text-xs text-abys-muted">{tx(locale, "si.searchNoResults")}</p>
        )}
        {matches.length > 0 && (
          <ul className="m-0 grid list-none gap-1 p-0 sm:grid-cols-2">
            {matches.map((c) => (
              <li key={c.code}><button onClick={() => pick(c)} className="w-full rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 text-left text-sm hover:border-abys-accent"><span className="font-mono text-xs text-abys-muted">{c.code}</span> {locale === "tr" ? c.nameTr : c.nameEn}</button></li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-1.5">
          {sections.map((s) => (
            <button key={s.code} onClick={() => { setSection(s.code); setCode(s.code); }} className={`rounded-full border px-3 py-1 text-xs ${section === s.code ? "border-abys-navy bg-abys-navy text-white" : "border-abys-cream-border bg-white/70 text-abys-ink hover:border-abys-accent"}`}>
              {s.code} · {locale === "tr" ? s.nameTr : s.nameEn}
            </button>
          ))}
        </div>
        {children.length > 0 && (
          <label className="block text-xs text-abys-muted">
            {tx(locale, "si.subsector")}
            <select value={code ?? ""} onChange={(e) => setCode(e.target.value)} className="mt-1 block w-full max-w-full rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 text-sm text-abys-ink">
              <option value={section ?? ""}>{tx(locale, "si.wholeSection")}</option>
              {children.map((c) => <option key={c.code} value={c.code}>{c.level === "focus" ? "★ " : `${c.code} · `}{locale === "tr" ? c.nameTr : c.nameEn}</option>)}
            </select>
          </label>
        )}
      </section>

      {code && (
        <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 grid gap-3 sm:grid-cols-2">
          <h2 className="text-xs font-semibold tracking-widest text-abys-muted sm:col-span-2">{tx(locale, "si.step2")}</h2>
          <label className="text-xs text-abys-muted">{tx(locale, "si.scale")}
            <select value={scale} onChange={(e) => setScale(e.target.value)} className="mt-1 block w-full rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 text-sm text-abys-ink">
              {["micro", "small", "medium", "large"].map((v) => <option key={v} value={v}>{tx(locale, `si.scale.${v}`)}</option>)}
            </select>
          </label>
          <label className="text-xs text-abys-muted">{tx(locale, "si.model")}
            <select value={model} onChange={(e) => setModel(e.target.value)} className="mt-1 block w-full rounded-lg border border-abys-cream-border bg-white/80 px-3 py-2 text-sm text-abys-ink">
              {["b2b", "b2c", "mixed", "public"].map((v) => <option key={v} value={v}>{tx(locale, `si.model.${v}`)}</option>)}
            </select>
          </label>
        </section>
      )}

      {sectorViewState(viewStatus, view !== null) === "loading" && (
        <p role="status" className="text-sm text-abys-muted">{tx(locale, "si.loading")}</p>
      )}
      {sectorViewState(viewStatus, view !== null) === "failed" && (
        <div role="alert" className="rounded-lg bg-abys-critical-soft p-3 text-sm text-abys-critical">
          <p>{tx(locale, "si.loadFailed")}</p>
          <button type="button" onClick={() => setViewReloadKey((k) => k + 1)} className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60">{tx(locale, "si.retry")}</button>
        </div>
      )}
      {sectorViewState(viewStatus, view !== null) === "ready" && view && (
        <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
          <h2 className="text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.step3")}</h2>
          <p className="text-sm text-abys-ink">{view.dossier.summary}</p>
          <p className="text-xs text-abys-muted">{tx(locale, "si.pickPriorities")}</p>
          <ul className="m-0 list-none space-y-2 p-0">
            {view.dossier.problems.map((p) => {
              const checked = priorities.includes(p.id);
              return (
                <li key={p.id}>
                  <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${checked ? "border-abys-navy bg-white" : "border-abys-cream-border bg-white/60"}`}>
                    <input type="checkbox" checked={checked} disabled={!checked && priorities.length >= 3} onChange={() => setPriorities((cur) => (checked ? cur.filter((x) => x !== p.id) : [...cur, p.id]))} className="mt-1" />
                    <span>{p.text} <span className={`ml-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${EV_STYLE[p.evidence]}`}>{tx(locale, `si.ev.${p.evidence}`)}</span></span>
                  </label>
                </li>
              );
            })}
          </ul>
          {error && <p role="alert" className="text-xs text-abys-critical">{error}</p>}
          <button disabled={busy} onClick={() => void save()} className="rounded-full bg-abys-navy px-6 py-2 text-sm font-semibold text-white disabled:opacity-40">{busy ? tx(locale, "si.saving") : tx(locale, "si.save")}</button>
        </section>
      )}
    </div>
  );
}

export default function SectorIntelPage() {
  const locale = useLocale();
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [browseCode, setBrowseCode] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<SectorView | null>(null);
  const [openTool, setOpenTool] = useState<{ problemId: string | null; toolId: string } | null>(null);
  const [recent, setRecent] = useState<{ id: string; toolId: string; dataSource: string; ok: boolean; caseId: string | null; createdAt: string }[]>([]);
  const [baselines, setBaselines] = useState<Baseline[]>([]);
  // Katalog ve sektör görünümü hataları ayrı tutulur; boş veri gibi gösterilmez.
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [catalogReloadKey, setCatalogReloadKey] = useState(0);
  const [viewStatus, setViewStatus] = useState<SectorLoadStatus>("idle");
  const [viewReloadKey, setViewReloadKey] = useState(0);

  const loadCatalog = useCallback(async () => {
    const res = await fetch("/api/sector-intel", { cache: "no-store" });
    if (!res.ok) throw new Error(tx(readLocale(), "si.loadFailed"));
    const body = (await res.json()) as { catalog: CatalogItem[]; focus: Focus | null; recentRuns: typeof recent; measurableBaselines?: Baseline[] };
    return body;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      setCatalogFailed(false);
      const result = await loadSectorCatalog<CatalogItem, Focus, (typeof recent)[number], Baseline>(fetch, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setCatalogFailed(true);
        return;
      }
      setCatalog(result.value.catalog);
      setFocus(result.value.focus);
      setRecent(result.value.recentRuns);
      setBaselines(result.value.measurableBaselines);
    })();
    return () => controller.abort();
  }, [catalogReloadKey]);

  const activeCode = browseCode ?? focus?.naceCode ?? null;
  useEffect(() => {
    if (!activeCode) return;
    const controller = new AbortController();
    void (async () => {
      // Sektör değişince önceki sektörün görünümü yeni yanıt gelene kadar gösterilmez.
      setView(null);
      setViewStatus("loading");
      const result = await loadSectorView<SectorView>(activeCode, fetch, controller.signal);
      if (controller.signal.aborted) return;
      setView(result.ok ? result.value : null);
      setViewStatus(result.ok ? "ready" : "failed");
    })();
    return () => controller.abort();
  }, [activeCode, viewReloadKey]);

  const refreshRecent = () => { loadCatalog().then((b) => { setRecent(b.recentRuns); setBaselines(b.measurableBaselines ?? []); }).catch(() => {}); };
  const sources = useMemo(() => new Map((view?.sources ?? []).map((s) => [s.id, s])), [view]);
  const toolById = useMemo(() => new Map((view?.tools ?? []).map((tl) => [tl.id, tl])), [view]);

  const problems = useMemo(() => {
    if (!view) return [];
    const pri = browseCode ? [] : focus?.priorities ?? [];
    return [...view.dossier.problems].sort((a, b) => Number(pri.includes(b.id)) - Number(pri.includes(a.id))).slice(0, 5);
  }, [view, focus, browseCode]);

  // 30 Seconds to Clarity: en fazla üç kaynaklı bulgu (önce riskler, sonra fırsatlar ve
  // kaynaklı sorunlar) ve tek birincil aksiyon — öncelikli sorunun ilk çözüm aracı.
  const clarity = view
    ? [...view.dossier.risks, ...view.dossier.opportunities, ...view.dossier.problems].filter((f) => f.evidence === "verified").slice(0, 3)
    : [];
  let primary: { problem: Problem; toolId: string } | null = null;
  for (const p of problems) {
    const toolId = p.toolIds.find((id) => toolById.has(id));
    if (toolId) {
      primary = { problem: p, toolId };
      break;
    }
  }
  const startPrimary = (target: { problem: Problem; toolId: string }) => {
    setOpenTool({ problemId: target.problem.id, toolId: target.toolId });
    setTimeout(() => document.querySelector(`[data-problem="${target.problem.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const showWizard = catalog !== null && (editing || (!focus && !browseCode));

  return (
    <div>
      <PageHeader eyebrow={tx(locale, "si.eyebrow")} title={tx(locale, "si.title")} accent={tx(locale, "si.titleAccent")} desc={tx(locale, "si.subtitle")} />
      <div className="max-w-5xl space-y-5 px-4 pb-16 sm:px-6 lg:px-10">
        {catalogFailed && (
          <div role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            <p>{tx(locale, "si.loadFailed")}</p>
            <button type="button" onClick={() => setCatalogReloadKey((k) => k + 1)} className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60">{tx(locale, "si.retry")}</button>
          </div>
        )}
        {catalog === null && !catalogFailed && <p role="status" className="text-sm text-abys-muted">{tx(locale, "si.loading")}</p>}

        {showWizard && catalog && (
          <Wizard locale={locale} catalog={catalog} initialCode={focus?.naceCode ?? null} onSaved={(f) => { setFocus(f); setEditing(false); setBrowseCode(null); }} />
        )}

        {!showWizard && activeCode && sectorViewState(viewStatus, view !== null) === "loading" && (
          <p role="status" className="text-sm text-abys-muted">{tx(locale, "si.loading")}</p>
        )}
        {!showWizard && activeCode && sectorViewState(viewStatus, view !== null) === "failed" && (
          <div role="alert" className="rounded-xl border border-abys-critical/40 bg-abys-critical-soft px-4 py-3 text-sm text-abys-critical">
            <p>{tx(locale, "si.loadFailed")}</p>
            <button type="button" onClick={() => setViewReloadKey((k) => k + 1)} className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60">{tx(locale, "si.retry")}</button>
          </div>
        )}
        {!showWizard && sectorViewState(viewStatus, view !== null) === "ready" && view && (
          <>
            <section className="rounded-2xl border border-abys-cream-border bg-abys-cream/60 p-5 space-y-3" data-testid="si-overview">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-abys-muted">{view.node.level === "focus" ? `${tx(locale, "si.focusArea")} · NACE ${(view.node.naceRefs ?? []).join(", ")}` : `NACE ${view.node.code}`}</p>
                  <h2 className="font-serif text-2xl text-abys-navy">{locale === "tr" ? view.node.nameTr : view.node.nameEn}</h2>
                </div>
                <div className="flex min-w-0 max-w-full flex-wrap gap-2 text-xs">
                  {browseCode && focus && <button onClick={() => setBrowseCode(null)} className="rounded-full border px-3 py-1">{tx(locale, "si.backToMine")}</button>}
                  <button onClick={() => setEditing(true)} className="rounded-full border px-3 py-1">{focus ? tx(locale, "si.change") : tx(locale, "si.save")}</button>
                  {catalog && (
                    <select value="" onChange={(e) => { if (e.target.value) { setBrowseCode(e.target.value); setOpenTool(null); } }} aria-label={tx(locale, "si.browse")} className="w-full max-w-full rounded-full border bg-white/80 px-3 py-1 sm:w-64">
                      <option value="">{tx(locale, "si.browse")}</option>
                      {catalog.map((c) => <option key={c.code} value={c.code}>{c.level === "section" ? "" : c.level === "focus" ? "   ★ " : "   "}{c.code} · {locale === "tr" ? c.nameTr : c.nameEn}</option>)}
                    </select>
                  )}
                </div>
              </div>
              {view.scope !== "specific" && view.scopeFrom && (
                <p className="text-xs text-amber-800">{tx(locale, view.scope === "section" ? "si.scopeSection" : "si.scopeShared", { name: view.scopeFrom.nameTr })}</p>
              )}
              <p className="text-sm leading-relaxed text-abys-ink">{view.dossier.summary}</p>
              <p className="text-xs text-abys-muted">{tx(locale, "si.evidenceSummary", view.evidence)}</p>
            </section>

            {view.dossier.problems.length === 0 && (
              <p data-testid="si-out-of-scope" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{tx(locale, "si.outOfScope")}</p>
            )}

            {view.dossier.problems.length > 0 && (
              <section className="rounded-xl border border-abys-navy/30 bg-white/70 p-5 space-y-3" data-testid="si-clarity">
                <h2 className="text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.clarityTitle")}</h2>
                {clarity.length > 0 && (
                  <ol className="m-0 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-abys-ink">
                    {clarity.map((f) => <li key={f.id}>{f.text} <EvidenceBadge locale={locale} finding={f} sources={sources} /></li>)}
                  </ol>
                )}
                {primary && (
                  <div className="space-y-1">
                    <button onClick={() => startPrimary(primary)} className="rounded-full bg-abys-navy px-4 py-2 text-left text-sm font-medium text-white hover:opacity-90" data-testid="si-primary-action">
                      {tx(locale, "si.clarityAction", { problem: primary.problem.text })}
                    </button>
                    <p className="text-xs text-abys-muted">{tx(locale, "si.clarityHint")}</p>
                  </div>
                )}
              </section>
            )}

            {view.dossier.problems.length > 0 && (
              <section className="space-y-3" aria-label={tx(locale, "si.topProblems")}>
                <h2 className="text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.topProblems")}</h2>
                {problems.map((p) => {
                  const isPriority = !browseCode && focus?.priorities.includes(p.id);
                  return (
                    <article key={p.id} className={`rounded-xl border bg-abys-cream p-4 ${isPriority ? "border-abys-navy" : "border-abys-cream-border"}`} data-problem={p.id}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-abys-navy">{p.text}</h3>
                        {isPriority && <span className="rounded-full bg-abys-navy px-2 py-0.5 text-[10px] font-semibold text-white">{tx(locale, "si.yourPriority")}</span>}
                      </div>
                      <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                        <div><dt className="inline font-semibold text-abys-muted">{tx(locale, "si.chain.evidence")}: </dt><dd className="inline"><EvidenceBadge locale={locale} finding={p} sources={sources} /></dd></div>
                        <div><dt className="inline font-semibold text-abys-muted">{tx(locale, "si.chain.impact")}: </dt><dd className="inline text-abys-ink">{p.impact}</dd></div>
                        <div><dt className="inline font-semibold text-abys-muted">{tx(locale, "si.chain.cause")}: </dt><dd className="inline text-abys-ink">{p.cause}</dd></div>
                        <div><dt className="inline font-semibold text-abys-muted">{tx(locale, "si.chain.action")}: </dt><dd className="inline text-abys-ink">{p.action}</dd></div>
                        <div className="sm:col-span-2"><dt className="inline font-semibold text-abys-muted">{tx(locale, "si.chain.kpi")}: </dt><dd className="inline text-abys-ink">{p.successKpi}</dd></div>
                      </dl>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-abys-muted">{tx(locale, "si.chain.solution")}:</span>
                        {p.toolIds.length === 0 && <span className="text-xs text-abys-muted">{tx(locale, "si.noTool")}</span>}
                        {p.toolIds.map((id) => {
                          const tool = toolById.get(id);
                          if (!tool) return null;
                          const open = openTool?.problemId === p.id && openTool.toolId === id;
                          return (
                            <button key={id} onClick={() => setOpenTool(open ? null : { problemId: p.id, toolId: id })} className={`rounded-full border px-3 py-1 text-xs ${open ? "border-abys-navy bg-abys-navy text-white" : "border-abys-accent/40 text-abys-accent hover:bg-abys-accent-soft"}`}>
                              {tx(locale, "si.analyze")}: {tool.name}
                            </button>
                          );
                        })}
                      </div>
                      {openTool?.problemId === p.id && toolById.get(openTool.toolId) && (
                        <ToolPanel key={openTool.toolId} tool={toolById.get(openTool.toolId)!} naceCode={view.node.code} problemId={p.id} locale={locale} onClose={() => setOpenTool(null)} onRun={refreshRecent} baselines={baselines} />
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
              <h2 className="mb-3 text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.questions")}</h2>
              <ul className="m-0 list-none space-y-2 p-0">
                {view.dossier.questions.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center gap-2 text-sm text-abys-ink">
                    <span>{q.text}</span>
                    {(q.toolIds ?? []).map((id) => toolById.get(id) && (
                      <button key={id} onClick={() => setOpenTool({ problemId: null, toolId: id })} className="rounded-full border border-abys-accent/40 px-2 py-0.5 text-[11px] text-abys-accent hover:bg-abys-accent-soft">{tx(locale, "si.analyze")} →</button>
                    ))}
                  </li>
                ))}
              </ul>
              {openTool && openTool.problemId === null && toolById.get(openTool.toolId) && (
                <ToolPanel key={`q-${openTool.toolId}`} tool={toolById.get(openTool.toolId)!} naceCode={view.node.code} problemId={null} locale={locale} onClose={() => setOpenTool(null)} onRun={refreshRecent} baselines={baselines} />
              )}
            </section>

            <div className="grid gap-5 lg:grid-cols-2">
              <FindingList title={tx(locale, "si.needs")} items={view.dossier.unmetNeeds} locale={locale} sources={sources} />
              <FindingList title={tx(locale, "si.opportunities")} items={view.dossier.opportunities} locale={locale} sources={sources} />
              <FindingList title={tx(locale, "si.risks")} items={view.dossier.risks} locale={locale} sources={sources} />
              {view.dossier.outlook.length > 0 && (
                <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                  <h2 className="mb-3 text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.outlook")}</h2>
                  <ul className="m-0 list-none space-y-2 p-0">
                    {[...view.dossier.outlook].sort((a, b) => a.horizon - b.horizon).map((o) => (
                      <li key={o.id} className="text-sm text-abys-ink"><span className="mr-2 font-mono text-xs text-abys-muted">{tx(locale, "si.months", { n: o.horizon })}</span>{o.text} <EvidenceBadge locale={locale} finding={o} sources={sources} /></li>
                    ))}
                  </ul>
                </section>
              )}
            </div>

            {view.dossier.kpis.length > 0 && (
              <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5 space-y-3">
                <h2 className="text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.kpis")}</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <tbody>{view.dossier.kpis.map((k) => <tr key={k.name} className="border-t border-abys-cream-border"><td className="py-1.5 pr-3 font-semibold text-abys-navy">{k.name}</td><td className="py-1.5 pr-3 font-mono text-abys-ink">{k.formula}</td><td className="py-1.5 text-abys-muted">{k.why}</td></tr>)}</tbody>
                  </table>
                </div>
                {(view.dossier.processes?.length ?? 0) > 0 && (
                  <p className="text-xs text-abys-muted" data-testid="si-processes"><strong>{tx(locale, "si.processes")}:</strong> {view.dossier.processes!.join(" → ")}</p>
                )}
                <p className="text-xs text-abys-muted"><strong>{tx(locale, "si.costDrivers")}:</strong> {view.dossier.costDrivers.join(" · ")}</p>
                <p className="text-xs text-abys-muted"><strong>{tx(locale, "si.decisions")}:</strong> {view.dossier.decisions.join(" · ")}</p>
              </section>
            )}

            {view.sources.length > 0 && (
              <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5" data-testid="si-sources">
                <h2 className="mb-3 text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.sources")}</h2>
                <ul className="m-0 list-none space-y-3 p-0">
                  {view.sources.map((s) => (
                    <li key={s.id} className="text-xs">
                      <a href={s.url} target="_blank" rel="noreferrer noopener" className="font-semibold text-abys-accent hover:underline">{s.publisher} — {s.name}</a>
                      <p className="text-abys-muted">
                        {tx(locale, "si.tier", { n: s.tier })} · {s.publishedAt} · {tx(locale, "si.data")}: {s.dataPeriod} · {s.geography} ·{" "}
                        <span className={s.freshness === "stale" ? "text-abys-critical" : s.freshness === "aging" ? "text-amber-800" : "text-abys-healthy"}>{tx(locale, `si.fresh.${s.freshness}`)}</span>
                      </p>
                      <p className="text-abys-ink">{tx(locale, "si.proves")}: {s.proves}</p>
                      {s.note && <p className="text-abys-muted">{s.note}</p>}
                      <p className={s.linkCheck.status === "ok" ? "text-abys-muted" : "text-amber-800"}>
                        {tx(locale, s.linkCheck.status === "ok" ? "si.link.ok" : "si.link.blocked", { date: s.linkCheck.checkedAt })}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {recent.length > 0 && (
              <section className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
                <h2 className="mb-2 text-xs font-semibold tracking-widest text-abys-muted">{tx(locale, "si.recent")}</h2>
                <ul className="m-0 list-none space-y-1 p-0 text-xs text-abys-ink">
                  {recent.map((r) => (
                    <li key={r.id}>{new Date(r.createdAt).toLocaleString(locale === "tr" ? "tr-TR" : "en-GB")} · {r.toolId} · {tx(locale, r.dataSource === "sample" ? "si.recentSample" : r.dataSource === "connected" ? "si.recentConnected" : "si.recentUpload")}{r.caseId ? ` · ${tx(locale, "si.recentCase")}` : ""}</li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
