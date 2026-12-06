"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale } from "@/lib/i18n";
import { daysBetween, reviewTimingKey, utcDay } from "@/lib/decision-review";

interface Assignment {
  assigneeId: string;
  assigneeName: string;
  decideBy: string | null;
  assignedBy: string | null;
}

interface AssignmentResponse {
  caseStatus: string;
  assignment: Assignment | null;
  canAssign: boolean;
  viewerIsAssignee: boolean;
  assignees: Array<{ id: string; name: string; role: string }>;
}

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

async function readError(res: Response, locale: Locale): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data?.error === "string" && data.error) return data.error;
  } catch {
    // JSON değilse yedek metin.
  }
  return t(locale, "assignment.failed", { status: res.status });
}

/** Açık vakanın karar sahibi ve karar son tarihi (görüntüleme + yetkiliye düzenleme). */
export function CaseAssignmentPanel({ caseId, onSaved }: { caseId: string; onSaved?: () => void }) {
  const locale = useLocale();
  const [data, setData] = useState<AssignmentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ assigneeId: "", decideBy: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const url = `/api/decision-cases/${encodeURIComponent(caseId)}/assignment`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        setHidden(true);
        return;
      }
      if (!res.ok) {
        setLoadError(await readError(res, locale));
        return;
      }
      const body = (await res.json()) as AssignmentResponse;
      setData(body);
      setForm({ assigneeId: body.assignment?.assigneeId ?? "", decideBy: body.assignment?.decideBy ?? "" });
      setLoadError("");
    } catch {
      setLoadError(t(locale, "assignment.network"));
    } finally {
      setLoading(false);
    }
  }, [url, locale]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function save(assigneeId: string | null, decideBy: string | null) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigneeId, decideBy }),
      });
      if (!res.ok) {
        setError(await readError(res, locale));
        return;
      }
      const body = (await res.json()) as { changed: boolean; assignment: Assignment | null };
      // Bildirim, panel yeni veriyle yenilendikten sonra gösterilir (eski durumla çelişmesin).
      await load();
      setNotice(t(locale, !body.changed ? "assignment.unchanged" : body.assignment ? "assignment.saved" : "assignment.cleared"));
      if (body.changed) onSaved?.();
    } catch {
      setError(t(locale, "assignment.network"));
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;
  const today = utcDay(new Date());
  const current = data?.assignment ?? null;
  const timing = current?.decideBy ? reviewTimingKey(daysBetween(today, current.decideBy)) : null;
  const dirty = !!data && (form.assigneeId !== (current?.assigneeId ?? "") || form.decideBy !== (current?.decideBy ?? ""));

  return (
    <section aria-label={t(locale, "assignment.title")} data-testid="case-assignment" className="rounded-lg border border-abys-cream-border bg-white/50 px-4 py-3 text-sm">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-abys-muted mb-1">{t(locale, "assignment.title")}</h4>
      {loading ? (
        <p role="status" className="text-xs text-abys-muted">{t(locale, "assignment.loading")}</p>
      ) : !data ? (
        <p role="alert" className="text-xs text-abys-critical">{loadError || t(locale, "assignment.network")}</p>
      ) : (
        <>
          {current ? (
            <p className="text-abys-ink">
              {t(locale, "assignment.owner", { name: current.assigneeName })}
              {data.viewerIsAssignee && <span className="ml-2 rounded-full bg-abys-navy/10 px-2 py-0.5 text-[11px] text-abys-navy">{t(locale, "assignment.you")}</span>}
              {current.decideBy && timing && (
                <span className="block text-xs text-abys-muted">
                  {t(locale, "assignment.decideBy", { date: new Date(`${current.decideBy}T00:00:00.000Z`).toLocaleDateString(locale, { timeZone: "UTC" }) })} ·{" "}
                  <span className={timing.key === "reviews.daysOverdue" ? "text-abys-critical" : ""}>{t(locale, timing.key, { days: timing.days })}</span>
                </span>
              )}
              {current.assignedBy && <span className="block text-xs text-abys-muted">{t(locale, "assignment.assignedBy", { name: current.assignedBy })}</span>}
            </p>
          ) : (
            <p className="text-xs text-abys-muted">{data.caseStatus === "open" ? t(locale, "assignment.none") : t(locale, "assignment.closed")}</p>
          )}

          {data.canAssign && (
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void save(form.assigneeId || null, form.assigneeId && form.decideBy ? form.decideBy : null);
              }}
            >
              <label className="flex flex-col text-xs text-abys-muted">
                {t(locale, "assignment.assignee")}
                <select value={form.assigneeId} onChange={(e) => setForm({ assigneeId: e.target.value, decideBy: e.target.value ? form.decideBy : "" })} className="mt-1 rounded border px-2 py-1 text-xs text-abys-ink">
                  <option value="">{t(locale, "assignment.nobody")}</option>
                  {data.assignees.map((user) => (
                    <option key={user.id} value={user.id}>{user.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col text-xs text-abys-muted">
                {t(locale, "assignment.deadline")}
                <input type="date" min={today} disabled={!form.assigneeId} value={form.decideBy} onChange={(e) => setForm({ ...form, decideBy: e.target.value })} className="mt-1 rounded border px-2 py-1 text-xs text-abys-ink disabled:opacity-50" />
              </label>
              <button type="submit" disabled={busy || !dirty} className="rounded-full bg-abys-navy text-white px-3 py-1.5 text-xs disabled:opacity-50">
                {busy ? t(locale, "assignment.saving") : t(locale, "assignment.save")}
              </button>
            </form>
          )}
          {!data.canAssign && data.caseStatus === "open" && <p className="mt-1 text-xs text-abys-muted">{t(locale, "assignment.readOnly")}</p>}
          {error && <p role="alert" className="mt-2 text-xs text-abys-critical">{error}</p>}
          {notice && <p role="status" className="mt-2 text-xs text-abys-healthy">{notice}</p>}
        </>
      )}
    </section>
  );
}
