"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/PageHeader";
import { SalesReport } from "@/components/SalesReport";
import { getRole } from "@/lib/roles";
import { useSession } from "@/lib/use-session";
import { loadSavedReports, type SavedReportView } from "@/lib/reports/load-saved";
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

export default function ReportsPage() {
  const locale = useLocale();
  const session = useSession();
  const [reports, setReports] = useState<SavedReportView[]>([]);
  // Başarısız yükleme boş liste gibi gösterilmez (yanıltıcı "rapor yok").
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [printTarget, setPrintTarget] = useState<SavedReportView | null>(null);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (!session?.orgId) return;
    const controller = new AbortController();
    void loadSavedReports(fetch, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        setReports(result.reports);
        setStatus("ready");
      } else {
        setStatus("error");
      }
    });
    return () => controller.abort();
  }, [session?.orgId, reloadKey]);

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
    if (!window.confirm(t(locale, "reports.deleteConfirm"))) return;
    setActionError("");
    const response = await fetch(`/api/reports/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (response?.ok) {
      setReports((current) => current.filter((report) => report.id !== id));
      return;
    }
    const body = response ? ((await response.json().catch(() => ({}))) as { error?: string }) : {};
    setActionError(body.error ?? t(locale, "reports.deleteFailed"));
  }

  return (
    <div>
      <div className="no-print">
        <PageHeader
          desc={t(locale, "reports.subtitle")}
        />
      </div>
      <div className="px-4 sm:px-6 lg:px-10 pb-12 max-w-6xl print:p-0 print:max-w-none"><SalesReport /></div>
      <div className="no-print">
        <div className="px-4 sm:px-6 lg:px-10 pb-16 max-w-6xl space-y-12">
           <p className="text-sm text-abys-muted">{t(locale, "reports.kpi.serverSourceHint")}</p>
           {actionError && (
             <p role="alert" className="text-sm text-abys-critical bg-abys-critical-soft rounded-lg p-3">{actionError}</p>
           )}

           <div>
            <p className="text-sm font-semibold text-abys-navy mb-4">
              {t(locale, "reports.dailyHeading")}
            </p>
            <div className="space-y-3" aria-busy={status === "loading"}>
              {status === "loading" && (
                <p className="text-sm text-abys-muted" role="status">
                  {t(locale, "reports.loading")}
                </p>
              )}
              {status === "error" && (
                <div className="rounded-lg bg-abys-critical-soft p-3 text-sm text-abys-critical" role="alert">
                  <p>{t(locale, "reports.loadFailed")}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setStatus("loading");
                      setReloadKey((k) => k + 1);
                    }}
                    className="mt-2 text-xs rounded-full border border-abys-ink/15 px-3 py-1.5 text-abys-ink hover:bg-white/60 transition-colors"
                  >
                    {t(locale, "reports.retry")}
                  </button>
                </div>
              )}
              {status === "ready" && reports.length === 0 && (
                <p className="text-sm text-abys-muted">
                  {t(locale, "reports.empty")}
                </p>
              )}
              {status === "ready" && reports.map((r) => {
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
          <p className="text-xs text-gray-500 font-semibold mb-2">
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
