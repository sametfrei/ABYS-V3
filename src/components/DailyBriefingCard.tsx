"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { t, type Locale, type ShellKey } from "@/lib/i18n";

/**
 * Günlük yönetici brifingi kartı (30 Seconds to Clarity).
 * Varsayılan görünüm kayıt tabanlıdır (model çağrılmaz); "AI ile özetle"
 * aynı kanıtlarla aktif sağlayıcıdan özet ister. Her ifade şirket verisi,
 * sektör bağlamı veya veri yetersizliği olarak ayrı etiketlenir.
 */

type Slot = "status" | "risk" | "impact" | "focus" | "followup";
type Basis = "organization" | "sector" | "data_gap";
type Label = "fact" | "inference" | "hypothesis" | "recommendation";

interface BriefingStatementView {
  slot: Slot;
  basis: Basis;
  label: Label;
  text: string;
  sources: { ref: string; source: string; kind: string; evidenceLevel?: string }[];
}

export interface ExecutiveBriefingView {
  locale: Locale;
  synthesis: "records" | "llm";
  provider?: string;
  note?: "provider_unsupported" | "llm_unavailable" | "llm_output_rejected" | "ai_gate";
  dataAvailability: { operational: boolean; sectorContext: boolean };
  sector: {
    naceCode: string | null;
    naceOfficial?: boolean;
    naceName: string | null;
    scale: "micro" | "small" | "medium" | "large" | null;
    operatingModel: "b2b" | "b2c" | "mixed" | "public" | null;
    pack: { id: string; label: string | null; version: number } | null;
    fallbackSector: string | null;
  };
  notices: { kind: "pack_version_mismatch"; confirmedVersion: number; catalogVersion: number | null }[];
  statements: BriefingStatementView[];
}

type State =
  | { status: "loading" }
  | { status: "ready"; data: ExecutiveBriefingView }
  | { status: "error" };

const BASIS_STYLE: Record<Basis, string> = {
  organization: "border-abys-navy/20 bg-abys-navy/5 text-abys-navy",
  sector: "border-abys-accent/30 bg-abys-accent/10 text-abys-accent",
  data_gap: "border-abys-warning/30 bg-abys-warning-soft text-abys-warning",
};

function format(locale: Locale, key: ShellKey, values: Record<string, string | number>): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    t(locale, key)
  );
}

function isView(value: unknown): value is ExecutiveBriefingView {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<ExecutiveBriefingView>;
  return Array.isArray(v.statements) && Boolean(v.dataAvailability) && Boolean(v.sector) && Array.isArray(v.notices);
}

async function fetchBriefing(mode: "records" | "ai", locale: Locale, signal: AbortSignal): Promise<ExecutiveBriefingView> {
  const res = await fetch("/api/briefing", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode, locale }),
    signal,
  });
  if (!res.ok) throw new Error(String(res.status));
  const json = (await res.json()) as { executive?: unknown };
  if (!isView(json.executive)) throw new Error("invalid");
  return json.executive;
}

export function DailyBriefingCard({ locale }: { locale: Locale }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [mode, setMode] = useState<"records" | "ai">("records");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    fetchBriefing(mode, locale, controller.signal)
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data });
      })
      .catch(() => {
        if (!cancelled && !controller.signal.aborted) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [mode, locale, attempt]);

  const switchMode = (next: "records" | "ai") => {
    setState({ status: "loading" });
    if (next === mode) setAttempt((value) => value + 1);
    else setMode(next);
  };

  return (
    <section
      aria-labelledby="daily-brief-heading"
      aria-busy={state.status === "loading"}
      className="rounded-xl border border-abys-accent/25 bg-white/70 p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 id="daily-brief-heading" className="text-[11px] font-semibold tracking-widest text-abys-accent">
          {t(locale, "dailyBrief.heading")}
        </h3>
        <button
          type="button"
          onClick={() => switchMode(mode === "ai" ? "records" : "ai")}
          disabled={state.status === "loading"}
          className="rounded-full border border-abys-cream-border bg-white/80 px-3 py-1 text-[11px] font-medium text-abys-navy transition-colors hover:bg-white disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-abys-accent/40"
        >
          {t(locale, mode === "ai" ? "dailyBrief.recordsButton" : "dailyBrief.aiButton")}
        </button>
      </div>

      {state.status === "loading" && (
        <p role="status" className="text-sm text-abys-muted">
          {t(locale, "dailyBrief.loading")}
        </p>
      )}

      {state.status === "error" && (
        <div role="alert" className="rounded-lg border border-abys-critical/30 bg-abys-critical-soft px-3 py-2 text-sm text-abys-critical">
          <p>{t(locale, "dailyBrief.error")}</p>
          <button type="button" onClick={() => switchMode(mode)} className="mt-1 font-semibold underline underline-offset-2">
            {t(locale, "dailyBrief.retry")}
          </button>
        </div>
      )}

      {state.status === "ready" && <BriefingBody data={state.data} locale={locale} />}
    </section>
  );
}

function BriefingBody({ data, locale }: { data: ExecutiveBriefingView; locale: Locale }) {
  const sector = data.sector;
  const chips: string[] = [];
  if (sector.naceCode && sector.naceName) {
    chips.push(
      sector.naceOfficial === false
        ? sector.naceName
        : format(locale, "dailyBrief.sectorNace", { code: sector.naceCode, name: sector.naceName })
    );
  }
  else if (sector.fallbackSector) chips.push(sector.fallbackSector);
  if (sector.scale) chips.push(t(locale, `dailyBrief.scale.${sector.scale}` as ShellKey));
  if (sector.operatingModel) chips.push(t(locale, `dailyBrief.model.${sector.operatingModel}` as ShellKey));
  if (sector.pack) chips.push(format(locale, "dailyBrief.sectorPack", { label: sector.pack.label ?? sector.pack.id, version: sector.pack.version }));

  return (
    <div className="space-y-3">
      {chips.length > 0 && (
        <ul aria-label={t(locale, "dailyBrief.basis.sector")} className="flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <li key={chip} className="rounded-full border border-abys-accent/25 bg-abys-accent/5 px-2.5 py-0.5 text-[11px] text-abys-accent">
              {chip}
            </li>
          ))}
        </ul>
      )}

      {!data.dataAvailability.operational && (
        <p className="rounded-lg border border-abys-warning/30 bg-abys-warning-soft px-3 py-2 text-xs leading-relaxed text-abys-warning">
          {t(locale, "dailyBrief.noOperationalData")}{" "}
          <Link href="/dashboard/kpi" className="font-semibold underline underline-offset-2">→</Link>
        </p>
      )}
      {!data.dataAvailability.sectorContext && (
        <p className="rounded-lg border border-abys-cream-border bg-white/70 px-3 py-2 text-xs text-abys-muted">
          {t(locale, "dailyBrief.noSectorContext")}{" "}
          <Link href="/dashboard/sector-intel" className="font-semibold text-abys-accent underline underline-offset-2">→</Link>
        </p>
      )}
      {data.notices.map((notice) => (
        <p key={notice.kind} role="note" className="rounded-lg border border-abys-warning/30 bg-abys-warning-soft px-3 py-2 text-xs text-abys-warning">
          {format(locale, "dailyBrief.packMismatch", {
            confirmed: notice.confirmedVersion,
            catalog: notice.catalogVersion ?? "?",
          })}
        </p>
      ))}

      <ol className="space-y-2.5 text-sm">
        {data.statements.map((statement) => (
          <li key={statement.slot} className="flex flex-col gap-1 sm:flex-row sm:gap-3">
            <span className="w-32 shrink-0 pt-0.5 text-xs text-abys-muted">
              {t(locale, `dailyBrief.slot.${statement.slot}` as ShellKey)}
            </span>
            <div className="flex-1">
              <p className={statement.slot === "followup" ? "font-medium text-abys-navy" : "text-abys-ink"}>{statement.text}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className={`rounded border px-1.5 py-px text-[10px] font-medium ${BASIS_STYLE[statement.basis]}`}>
                  {t(locale, `dailyBrief.basis.${statement.basis}` as ShellKey)}
                </span>
                <span className="rounded border border-abys-cream-border px-1.5 py-px text-[10px] text-abys-muted">
                  {t(locale, `dailyBrief.label.${statement.label}` as ShellKey)}
                </span>
                {statement.sources.length > 0 && (
                  <details className="text-[10px] text-abys-muted">
                    <summary className="cursor-pointer select-none">
                      {t(locale, "dailyBrief.sources")} ({statement.sources.map((source) => source.ref).join(", ")})
                    </summary>
                    <ul className="mt-1 space-y-0.5">
                      {statement.sources.map((source) => (
                        <li key={source.ref}>
                          {source.ref} · {source.source}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-abys-cream-border pt-2 text-[11px] text-abys-muted">
        <span>
          {data.synthesis === "llm"
            ? format(locale, "dailyBrief.synthesisLlm", { provider: data.provider ?? "AI" })
            : t(locale, "dailyBrief.synthesisRecords")}
        </span>
        <span>{t(locale, "dailyBrief.separation")}</span>
      </div>
      {data.note && (
        <p role="status" className="text-[11px] text-abys-muted">
          {t(locale, `dailyBrief.note.${data.note}` as ShellKey)}
        </p>
      )}
    </div>
  );
}
