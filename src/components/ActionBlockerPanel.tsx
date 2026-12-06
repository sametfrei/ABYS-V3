"use client";

import { useState, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale } from "@/lib/i18n";

export interface ActionBlockerView {
  id: string;
  actionId: string;
  reason: string;
  needs: string | null;
  raisedBy: string;
  raisedAt: string;
}

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

/** Engelin kaç tam gündür açık olduğu. */
export function blockedDays(raisedAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(raisedAt).getTime()) / 86_400_000));
}

async function readError(res: Response, locale: Locale): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data?.error === "string" && data.error) return data.error;
  } catch {
    // JSON değilse yedek metin.
  }
  return t(locale, "blocker.failed", { status: res.status });
}

/**
 * Aksiyon kartında engel bildirimi ve çözümü. Açık engel varsa uyarı kutusu
 * (neden, ihtiyaç, bildiren, kaç gündür) ve yetkiliye çözüm formu; yoksa
 * yetkiliye "Engel bildir" formu. Sunucu tek açık engel kuralını uygular.
 */
export function ActionBlockerPanel({
  actionId,
  status,
  blocker,
  canEdit,
  onChanged,
}: {
  actionId: string;
  status: string;
  blocker: ActionBlockerView | null;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [needs, setNeeds] = useState("");
  const [resolution, setResolution] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = status === "open" || status === "in_progress";

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/actions/blockers", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(await readError(res, locale));
        return;
      }
      setOpen(false);
      setReason("");
      setNeeds("");
      setResolution("");
      onChanged();
    } catch {
      setError(t(locale, "blocker.network"));
    } finally {
      setBusy(false);
    }
  }

  if (blocker) {
    const days = blockedDays(blocker.raisedAt);
    return (
      <div role="note" data-testid="action-blocker" className="mb-3 rounded-lg border border-abys-critical/30 bg-abys-critical-soft px-3 py-2 text-xs text-abys-ink">
        <p className="font-semibold text-abys-critical">{t(locale, "blocker.blocked", { days })}</p>
        <p className="mt-1">{t(locale, "blocker.reasonLabel")} {blocker.reason}</p>
        {blocker.needs && <p className="mt-0.5">{t(locale, "blocker.needsLabel")} {blocker.needs}</p>}
        <p className="mt-0.5 text-abys-muted">
          {t(locale, "blocker.raisedBy", { name: blocker.raisedBy, date: new Date(blocker.raisedAt).toLocaleDateString(locale) })}
        </p>
        {canEdit && (
          <form
            className="mt-2 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send("PATCH", { actionId, resolution: resolution.trim() });
            }}
          >
            <label className="flex flex-1 flex-col text-abys-muted">
              {t(locale, "blocker.resolution")}
              <input value={resolution} onChange={(e) => setResolution(e.target.value)} maxLength={2000} className="mt-1 rounded border bg-white px-2 py-1 text-xs text-abys-ink" />
            </label>
            <button type="submit" disabled={busy || resolution.trim().length < 3} className="rounded-full bg-abys-navy px-3 py-1.5 text-xs text-white disabled:opacity-50">
              {busy ? t(locale, "blocker.saving") : t(locale, "blocker.resolve")}
            </button>
          </form>
        )}
        {error && <p role="alert" className="mt-2 text-abys-critical">{error}</p>}
      </div>
    );
  }

  if (!canEdit || !active) return null;
  if (!open) {
    return (
      <div className="mb-3">
        <button type="button" onClick={() => setOpen(true)} className="text-xs rounded-full border border-abys-critical/40 px-3 py-1.5 text-abys-critical hover:bg-abys-critical-soft">
          {t(locale, "blocker.raise")}
        </button>
      </div>
    );
  }
  return (
    <form
      data-testid="action-blocker-form"
      className="mb-3 space-y-2 rounded-lg border border-abys-cream-border bg-white/60 px-3 py-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void send("POST", { actionId, reason: reason.trim(), needs: needs.trim() || null });
      }}
    >
      <label className="flex flex-col text-abys-muted">
        {t(locale, "blocker.reason")}
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={2000} className="mt-1 rounded border bg-white px-2 py-1 text-xs text-abys-ink" />
      </label>
      <label className="flex flex-col text-abys-muted">
        {t(locale, "blocker.needs")}
        <input value={needs} onChange={(e) => setNeeds(e.target.value)} maxLength={500} className="mt-1 rounded border bg-white px-2 py-1 text-xs text-abys-ink" />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || reason.trim().length < 3} className="rounded-full bg-abys-critical px-3 py-1.5 text-xs text-white disabled:opacity-50">
          {busy ? t(locale, "blocker.saving") : t(locale, "blocker.submit")}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-full border px-3 py-1.5 text-xs">
          {t(locale, "blocker.cancel")}
        </button>
      </div>
      {error && <p role="alert" className="text-abys-critical">{error}</p>}
    </form>
  );
}
