"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t } from "@/lib/i18n";

interface Item {
  id: string;
  headline: string;
  evidenceLabel: string;
  confidence: number;
  whyRelevant: string;
  reviewStatus: "candidate" | "accepted";
  source: { name: string; observationUri: string; attributionText: string };
}

/**
 * "30 Seconds to Clarity": en fazla 5 dış gelişme. Yalnızca SAKLANAN gözlemleri okur (dış API çağrısı yok).
 * Yetki yoksa veya hata olursa görünmez; ABYS dış veri olmadan çalışmaya devam eder.
 */
export function ExternalHighlightsCard({ hideWhenEmpty = false }: { hideWhenEmpty?: boolean }) {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const [state, setState] = useState<{ status: "loading" | "hidden" } | { status: "ready"; items: Item[] }>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/external-intel/highlights?limit=5", { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as { items: Item[] }) : null))
      .then((body) => { if (!cancelled) setState(body ? { status: "ready", items: body.items } : { status: "hidden" }); })
      .catch(() => { if (!cancelled) setState({ status: "hidden" }); });
    return () => { cancelled = true; };
  }, []);

  if (state.status !== "ready" || (hideWhenEmpty && state.items.length === 0)) return null;

  return (
    <section className="my-6 rounded-2xl border border-abys-cream-border bg-abys-cream/70 p-5" data-testid="external-highlights-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-abys-navy">{t(locale, "dash.external.title")}</p>
        <Link href="/dashboard/external-sources" className="text-sm font-medium text-abys-accent hover:underline">{t(locale, "dash.external.open")}</Link>
      </div>
      {state.items.length === 0 ? (
        <p className="mt-2 text-sm text-abys-muted">{t(locale, "dash.external.empty")}</p>
      ) : (
        <ol className="m-0 mt-3 list-none space-y-3 p-0">
          {state.items.map((i) => (
            <li key={i.id} className="rounded-xl border border-abys-cream-border bg-white/60 px-4 py-3">
              <p className="text-sm font-medium text-abys-ink break-words">{i.headline}</p>
              <p className="mt-1 text-xs text-abys-muted">
                {i.evidenceLabel} · %{Math.round(i.confidence * 100)} · {i.reviewStatus === "accepted" ? "✓" : "?"} · {i.source.name}
              </p>
              <p className="mt-1 text-xs text-abys-ink/80">{i.whyRelevant}</p>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-xs text-abys-muted">{t(locale, "dash.external.disclaimer")}</p>
    </section>
  );
}
