"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t } from "@/lib/i18n";

interface Focus { naceCode: string; priorities: string[] }
interface View {
  node: { nameTr: string; nameEn: string };
  dossier: { problems: { id: string; text: string }[] };
}

/**
 * Yönetim Merkezi'nde sektör giriş kartı. Sektör odağı yoksa kullanıcıyı ilk
 * kullanım akışına (sektör → ölçek/model → öncelikli sorun) yönlendirir; varsa
 * öncelikli sorunu ve analize giden tek aksiyonu gösterir. Yetkisi olmayan
 * rollerde (403) ve hata durumunda hiç görünmez.
 */
export function SectorFocusCard({ hideWhenEmpty = false }: { hideWhenEmpty?: boolean }) {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  type CardState = { status: "loading" } | { status: "hidden" } | { status: "empty" } | { status: "focus"; name: string; problem: string | null; measurable: number };
  const [state, setState] = useState<CardState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/sector-intel", { cache: "no-store" });
      if (!res.ok) return { status: "hidden" as const };
      const body = (await res.json()) as { focus: Focus | null; measurableBaselines?: unknown[] };
      if (!body.focus) return { status: "empty" as const };
      const vr = await fetch(`/api/sector-intel/${encodeURIComponent(body.focus.naceCode)}`, { cache: "no-store" });
      if (!vr.ok) return { status: "hidden" as const };
      const view = (await vr.json()) as View;
      const pri = body.focus.priorities;
      const problem = view.dossier.problems.find((p) => pri.includes(p.id)) ?? view.dossier.problems[0] ?? null;
      return { status: "focus" as const, name: locale === "tr" ? view.node.nameTr : view.node.nameEn, problem: problem?.text ?? null, measurable: body.measurableBaselines?.length ?? 0 };
    })()
      .then((next) => { if (!cancelled) setState(next); })
      .catch(() => { if (!cancelled) setState({ status: "hidden" }); });
    return () => { cancelled = true; };
  }, [locale]);

  if (state.status === "loading" || state.status === "hidden") return null;
  if (hideWhenEmpty && state.status === "empty") return null;

  return (
    <section className="mb-6 rounded-2xl border border-abys-navy/25 bg-abys-cream/70 p-5" data-testid="sector-focus-card">
      <p className="text-sm font-semibold text-abys-navy">{t(locale, "dash.sector.title")}</p>
      {state.status === "empty" ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-sm text-abys-ink">{t(locale, "dash.sector.empty")}</p>
          <Link href="/dashboard/sector-intel" className="rounded-full bg-abys-navy px-4 py-2 text-sm font-medium text-white hover:opacity-90">
            {t(locale, "dash.sector.start")}
          </Link>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-serif text-lg text-abys-navy">{state.name}</p>
            {state.problem && (
              <p className="text-sm text-abys-ink">
                <span className="text-abys-muted">{t(locale, "dash.sector.priority")}: </span>
                {state.problem}
              </p>
            )}
            {state.measurable > 0 && (
              <p className="mt-1 text-xs text-abys-muted" data-testid="sector-measurable">{t(locale, "dash.sector.measurable", { n: state.measurable })}</p>
            )}
          </div>
          <Link href="/dashboard/sector-intel" className="rounded-full bg-abys-navy px-4 py-2 text-sm font-medium text-white hover:opacity-90">
            {t(locale, "dash.sector.continue")}
          </Link>
        </div>
      )}
    </section>
  );
}
