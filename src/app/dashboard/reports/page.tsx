"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { getRole } from "@/lib/roles";
import { useSession } from "@/lib/use-session";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
} from "@/lib/i18n";

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

interface SavedReportView {
  id: string;
  title: string;
  reportType: string;
  roleId: string;
  content: string;
  createdAt: string;
  createdByName: string;
}

export default function ReportsPage() {
  const locale = useLocale();
  const session = useSession();
  const [reports, setReports] = useState<SavedReportView[]>([]);
  const [printTarget, setPrintTarget] = useState<SavedReportView | null>(null);

  useEffect(() => {
    if (!session?.orgId) return;
    let cancelled = false;
    fetch("/api/reports", { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as { reports: SavedReportView[] } : { reports: [] })
      .then((body) => { if (!cancelled) setReports(body.reports); })
      .catch(() => { if (!cancelled) setReports([]); });
    return () => { cancelled = true; };
  }, [session?.orgId]);

  useEffect(() => {
    if (!printTarget) return;
    const handleAfterPrint = () => setPrintTarget(null);
    window.addEventListener("afterprint", handleAfterPrint);
    const timer = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [printTarget]);

  if (session === undefined || session === null) return null;

  async function remove(id: string) {
    const response = await fetch(`/api/reports/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (response.ok) setReports((current) => current.filter((report) => report.id !== id));
  }

  return (
    <div>
      <div className="no-print">
        <PageHeader
          eyebrow={t(locale, "reports.eyebrow")}
          title={t(locale, "reports.title")}
          accent={t(locale, "reports.titleAccent")}
          desc={t(locale, "reports.subtitle")}
        />

        <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-3xl space-y-12">
           <p className="text-sm text-abys-muted">{t(locale, "reports.kpi.serverSourceHint")}</p>

           <div>
            <p className="text-xs tracking-widest text-abys-muted font-semibold mb-4">
              {t(locale, "reports.dailyHeading")}
            </p>
            <div className="space-y-3">
              {reports.length === 0 && (
                <p className="text-sm text-abys-muted">
                  {t(locale, "reports.empty")}
                </p>
              )}
              {reports.map((r) => {
                const role = getRole(r.roleId);
                return (
                  <div
                    key={r.id}
                    className="rounded-xl border border-abys-cream-border bg-abys-cream px-5 py-4 flex items-start justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-medium text-abys-ink">{r.title}</p>
                      <p className="text-xs text-abys-muted mt-0.5">
                        {role?.label ?? r.createdByName} ·{" "}
                        {new Date(r.createdAt).toLocaleDateString(locale, {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </p>
                     </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={() => setPrintTarget(r)}
                        className="text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 hover:bg-white/60 transition-colors"
                      >
                        {t(locale, "reports.downloadPdf")}
                      </button>
                      <button
                        onClick={() => void remove(r.id)}
                        className="text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-critical hover:bg-white/60 transition-colors"
                      >
                        {t(locale, "reports.delete")}
                      </button>
                        </div>
                  </div>
                );
              })}
            </div>
          </div>
         </div>
        </div>

       {printTarget && (
        <div className="print-area p-12">
          <p className="text-xs tracking-widest text-gray-500 font-semibold mb-2">
            {t(locale, "reports.printHeader")}
          </p>
          <h1 className="text-2xl font-serif mb-1">{printTarget.title}</h1>
          <p className="text-sm text-gray-500 mb-6">
            {getRole(printTarget.roleId)?.label} ·{" "}
            {new Date(printTarget.createdAt).toLocaleDateString(locale, {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
          <pre className="whitespace-pre-wrap font-sans text-sm">{printTarget.content}</pre>
        </div>
      )}
    </div>
  );
}
