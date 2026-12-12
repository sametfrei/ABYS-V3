"use client";

import { clientErrorMessage } from "@/lib/client-error-message";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_LOCALE,
  readLocale,
  subscribeLocale,
  t,
  type Locale,
  type ShellKey,
} from "@/lib/i18n";

export interface GovernancePolicyView {
  fourEyesExecution: boolean;
  fourEyesKpiApproval: boolean;
  updatedByName: string | null;
  updatedAt: string | null;
}

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

function format(locale: Locale, key: ShellKey, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), t(locale, key));
}

/** Sunucu hata metnini (yerelleştirilmiş) tercih eder; yoksa HTTP durumlu yedek. */
async function readError(res: Response, locale: Locale): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data?.error === "string" && data.error) return data.error;
  } catch {
    // JSON değilse yedek metin.
  }
  return format(locale, "settings.governance.failed", { status: res.status });
}

/**
 * Kurum onay yönetişimi (dört göz). Herkes görür; yalnız `canEdit` (manage_users)
 * değiştirebilir. Kural sunucuda onay transaction'ında uygulanır.
 */
export function GovernancePolicySettings() {
  const locale = useLocale();
  const [policy, setPolicy] = useState<GovernancePolicyView | null>(null);
  const [draft, setDraft] = useState<{ fourEyesExecution: boolean; fourEyesKpiApproval: boolean } | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/governance/policy", { cache: "no-store" });
        if (res.status === 401 || res.status === 403) {
          if (!cancelled) setHidden(true);
          return;
        }
        if (!res.ok) throw new Error(await readError(res, locale));
        const data = (await res.json()) as { policy: GovernancePolicyView; canEdit: boolean };
        if (cancelled) return;
        setPolicy(data.policy);
        setDraft({ fourEyesExecution: data.policy.fourEyesExecution, fourEyesKpiApproval: data.policy.fourEyesKpiApproval });
        setCanEdit(data.canEdit === true);
        setError("");
      } catch (err) {
        if (!cancelled) setError(clientErrorMessage(err, t(locale, "settings.governance.network")));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [locale]);

  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/governance/policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!res.ok) {
        setError(await readError(res, locale));
        return;
      }
      const data = (await res.json()) as { policy: GovernancePolicyView; changed: boolean };
      setPolicy(data.policy);
      setDraft({ fourEyesExecution: data.policy.fourEyesExecution, fourEyesKpiApproval: data.policy.fourEyesKpiApproval });
      setNotice(t(locale, data.changed ? "settings.governance.saved" : "settings.governance.unchanged"));
    } catch {
      setError(t(locale, "settings.governance.network"));
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;

  const dirty =
    !!policy && !!draft &&
    (policy.fourEyesExecution !== draft.fourEyesExecution || policy.fourEyesKpiApproval !== draft.fourEyesKpiApproval);

  const rows: Array<{ field: "fourEyesExecution" | "fourEyesKpiApproval"; label: ShellKey }> = [
    { field: "fourEyesExecution", label: "settings.governance.execution" },
    { field: "fourEyesKpiApproval", label: "settings.governance.kpi" },
  ];

  return (
    <section className="px-4 sm:px-6 lg:px-10 pb-16 max-w-2xl" aria-labelledby="governance-heading">
      <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
        <h2 id="governance-heading" className="font-serif text-lg text-abys-navy mb-1">
          {t(locale, "settings.governance.title")}
        </h2>
        <p className="text-xs text-abys-muted mb-4">{t(locale, "settings.governance.subtitle")}</p>

        {loading ? (
          <p className="text-sm text-abys-muted" role="status">{t(locale, "settings.governance.loading")}</p>
        ) : !draft ? (
          <p role="alert" className="text-sm text-abys-critical">{error || t(locale, "settings.governance.network")}</p>
        ) : (
          <>
            <ul className="space-y-2 list-none p-0 m-0">
              {rows.map(({ field, label }) => (
                <li key={field} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-abys-cream-border bg-white/50 px-3 py-2.5 text-sm">
                  <span id={`governance-${field}`} className="text-abys-ink">{t(locale, label)}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft[field]}
                    aria-labelledby={`governance-${field}`}
                    disabled={!canEdit || busy}
                    onClick={() => setDraft({ ...draft, [field]: !draft[field] })}
                    className={`rounded-full px-3 py-1 text-xs border focus:outline-none focus:ring-2 focus:ring-abys-accent disabled:opacity-60 ${draft[field] ? "bg-abys-navy text-white border-abys-navy" : "border-abys-ink/15 text-abys-ink"}`}
                  >
                    {t(locale, draft[field] ? "settings.governance.on" : "settings.governance.off")}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-abys-muted">
              {policy?.updatedAt && policy.updatedByName
                ? format(locale, "settings.governance.lastChanged", {
                    name: policy.updatedByName,
                    date: new Date(policy.updatedAt).toLocaleString(locale),
                  })
                : t(locale, "settings.governance.neverChanged")}
            </p>
            {canEdit ? (
              <>
                <p className="mt-1 text-xs text-abys-muted">{t(locale, "settings.governance.approverHint")}</p>
                <button
                  type="button"
                  onClick={save}
                  disabled={busy || !dirty}
                  className="mt-3 rounded-full bg-abys-navy text-white px-4 py-2 text-xs hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-abys-accent disabled:opacity-50"
                >
                  {busy ? t(locale, "settings.governance.saving") : t(locale, "settings.governance.save")}
                </button>
              </>
            ) : (
              <p className="mt-1 text-xs text-abys-muted">{t(locale, "settings.governance.readOnly")}</p>
            )}
            {error && <p role="alert" className="mt-2 text-sm text-abys-critical">{error}</p>}
            {notice && <p role="status" className="mt-2 text-sm text-abys-healthy">{notice}</p>}
          </>
        )}
      </div>
    </section>
  );
}
