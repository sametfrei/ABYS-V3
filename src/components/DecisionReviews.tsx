"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type Locale, type ShellKey } from "@/lib/i18n";
import { reviewTimingKey, type ReviewBucket } from "@/lib/decision-review";

interface PendingReview {
  decisionId: string;
  title: string;
  decidedAt: string;
  reviewDate: string;
  scheduledBy: string | null;
  bucket: ReviewBucket;
  daysUntil: number;
}

interface Candidate {
  decisionId: string;
  title: string;
  decidedAt: string;
}

interface ReviewsResponse {
  today: string;
  reviews: PendingReview[];
  candidates: Candidate[];
  canSchedule: boolean;
}

const BUCKETS: Array<{ bucket: ReviewBucket; label: ShellKey; tone: string }> = [
  { bucket: "overdue", label: "reviews.overdue", tone: "text-abys-critical" },
  { bucket: "due_soon", label: "reviews.dueSoon", tone: "text-abys-warning" },
  { bucket: "upcoming", label: "reviews.upcoming", tone: "text-abys-muted" },
];

function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
}

function formatDay(day: string, locale: Locale): string {
  return new Date(`${day}T00:00:00.000Z`).toLocaleDateString(locale, { timeZone: "UTC", dateStyle: "medium" });
}

async function readError(res: Response, locale: Locale): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data?.error === "string" && data.error) return data.error;
  } catch {
    // JSON değilse yedek metin.
  }
  return t(locale, "reviews.failed", { status: res.status });
}

/**
 * Karar sonrası gözden geçirme takvimi: gecikmiş / 7 gün içinde / ileride kovaları,
 * planlama, tarih değiştirme ve kaldırma. Tamamlanma, sonuç kaydıyla olur (sunucu).
 */
export function DecisionReviews() {
  const locale = useLocale();
  const [data, setData] = useState<ReviewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ decisionId: string; date: string } | null>(null);
  const [form, setForm] = useState({ decisionId: "", date: "" });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/decision-reviews", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setHidden(true);
        return;
      }
      if (!res.ok) {
        setLoadError(await readError(res, locale));
        return;
      }
      setData((await res.json()) as ReviewsResponse);
      setLoadError("");
    } catch {
      setLoadError(t(locale, "reviews.network"));
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    // İlk yükleme; durum güncellemeleri fetch sonrasında (asenkron) yapılır.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function save(decisionId: string, reviewDate: string | null) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/decision-reviews", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decisionId, reviewDate }),
      });
      if (!res.ok) {
        setError(await readError(res, locale));
        return;
      }
      const body = (await res.json()) as { changed: boolean };
      setEditing(null);
      setForm({ decisionId: "", date: "" });
      // Bildirim, liste yeni veriyle yenilendikten sonra gösterilir (eski kovalarla çelişmesin).
      await load();
      setNotice(t(locale, !body.changed ? "reviews.unchanged" : reviewDate === null ? "reviews.cleared" : "reviews.saved"));
    } catch {
      setError(t(locale, "reviews.network"));
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;

  return (
    <section aria-labelledby="decision-reviews-heading" className="mb-8 rounded-xl border border-abys-cream-border bg-abys-cream p-5">
      <h2 id="decision-reviews-heading" className="font-serif text-lg text-abys-navy mb-1">{t(locale, "reviews.title")}</h2>
      <p className="text-xs text-abys-muted mb-4">{t(locale, "reviews.subtitle")}</p>

      {loading ? (
        <p role="status" className="text-sm text-abys-muted">{t(locale, "reviews.loading")}</p>
      ) : !data ? (
        <p role="alert" className="text-sm text-abys-critical">{loadError || t(locale, "reviews.loadFailed")}</p>
      ) : (
        <>
          {data.reviews.length === 0 ? (
            <p className="text-sm text-abys-muted">{t(locale, "reviews.empty")}</p>
          ) : (
            BUCKETS.map(({ bucket, label, tone }) => {
              const items = data.reviews.filter((review) => review.bucket === bucket);
              if (items.length === 0) return null;
              return (
                <div key={bucket} className="mb-4">
                  <h3 className={`text-xs font-semibold uppercase tracking-wide mb-2 ${tone}`}>
                    {t(locale, label)} · {items.length}
                  </h3>
                  <ul className="space-y-2 list-none p-0 m-0">
                    {items.map((review) => {
                      const timing = reviewTimingKey(review.daysUntil);
                      const isEditing = editing?.decisionId === review.decisionId;
                      return (
                        <li key={review.decisionId} className="rounded-lg border border-abys-cream-border bg-white/50 px-3 py-2.5 text-sm">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-abys-ink">{review.title}</p>
                              <p className="text-xs text-abys-muted">
                                {t(locale, "reviews.dueOn", { date: formatDay(review.reviewDate, locale) })} ·{" "}
                                <span className={tone}>{t(locale, timing.key, { days: timing.days })}</span>
                                {review.scheduledBy ? ` · ${t(locale, "reviews.scheduledBy", { name: review.scheduledBy })}` : ""}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Link href="/dashboard/actions" className="rounded-full border px-3 py-1 text-xs">
                                {t(locale, "reviews.recordOutcome")}
                              </Link>
                              {data.canSchedule && !isEditing && (
                                <>
                                  <button type="button" disabled={busy} onClick={() => setEditing({ decisionId: review.decisionId, date: review.reviewDate < data.today ? data.today : review.reviewDate })} className="rounded-full border px-3 py-1 text-xs disabled:opacity-50">
                                    {t(locale, "reviews.reschedule")}
                                  </button>
                                  <button type="button" disabled={busy} onClick={() => void save(review.decisionId, null)} className="rounded-full border px-3 py-1 text-xs disabled:opacity-50">
                                    {t(locale, "reviews.clear")}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {isEditing && editing && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <label className="text-xs text-abys-muted" htmlFor={`review-date-${review.decisionId}`}>{t(locale, "reviews.date")}</label>
                              <input id={`review-date-${review.decisionId}`} type="date" min={data.today} value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} className="rounded border px-2 py-1 text-xs" />
                              <button type="button" disabled={busy || !editing.date} onClick={() => void save(review.decisionId, editing.date)} className="rounded-full bg-abys-navy text-white px-3 py-1 text-xs disabled:opacity-50">
                                {busy ? t(locale, "reviews.saving") : t(locale, "reviews.save")}
                              </button>
                              <button type="button" disabled={busy} onClick={() => setEditing(null)} className="rounded-full border px-3 py-1 text-xs">
                                {t(locale, "reviews.cancel")}
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}

          {data.canSchedule ? (
            <div className="mt-4 border-t border-abys-cream-border pt-4">
              <h3 className="text-sm text-abys-navy mb-2">{t(locale, "reviews.scheduleTitle")}</h3>
              {data.candidates.length === 0 ? (
                <p className="text-xs text-abys-muted">{t(locale, "reviews.noCandidates")}</p>
              ) : (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (form.decisionId && form.date) void save(form.decisionId, form.date);
                  }}
                >
                  <label className="flex flex-col text-xs text-abys-muted">
                    {t(locale, "reviews.decision")}
                    <select value={form.decisionId} onChange={(e) => setForm({ ...form, decisionId: e.target.value })} className="mt-1 max-w-xs rounded border px-2 py-1 text-xs text-abys-ink">
                      <option value="">{t(locale, "reviews.pickDecision")}</option>
                      {data.candidates.map((candidate) => (
                        <option key={candidate.decisionId} value={candidate.decisionId}>
                          {candidate.title} · {new Date(candidate.decidedAt).toLocaleDateString(locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col text-xs text-abys-muted">
                    {t(locale, "reviews.date")}
                    <input type="date" min={data.today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="mt-1 rounded border px-2 py-1 text-xs text-abys-ink" />
                  </label>
                  <button type="submit" disabled={busy || !form.decisionId || !form.date} className="rounded-full bg-abys-navy text-white px-4 py-1.5 text-xs disabled:opacity-50">
                    {busy ? t(locale, "reviews.saving") : t(locale, "reviews.schedule")}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs text-abys-muted">{t(locale, "reviews.readOnly")}</p>
          )}
          {error && <p role="alert" className="mt-2 text-sm text-abys-critical">{error}</p>}
          {notice && <p role="status" className="mt-2 text-sm text-abys-healthy">{notice}</p>}
        </>
      )}
    </section>
  );
}
