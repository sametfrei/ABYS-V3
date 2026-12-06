import { getDb, migrate } from "@/lib/db/client";
import { recordAuditEventInTransaction } from "@/lib/db/repos/audit";
import { daysBetween, reviewBucket, utcDay, type ReviewBucket } from "@/lib/decision-review";

/**
 * Karar sonrası gözden geçirme takvimi.
 *
 * Bir karara gözden geçirme tarihi (`decision_records.review_date`) atanır; planlama
 * zamanından sonra o karar için bir sonuç (`outcomes`) kaydedilene kadar gözden geçirme
 * "bekliyor" sayılır ve tarihine göre gecikmiş / yaklaşan / ileride kovasına düşer.
 * Tüm sorgular kurum (org_id) kapsamlıdır; her değişiklik denetim kaydına yazılır.
 */

export interface PendingReview {
  decisionId: string;
  title: string;
  choice: string;
  decidedBy: string;
  decidedAt: string;
  reviewDate: string;
  scheduledBy: string | null;
  scheduledAt: string | null;
  bucket: ReviewBucket;
  daysUntil: number;
}

export interface ReviewCandidate {
  decisionId: string;
  title: string;
  decidedAt: string;
}

export class DecisionReviewNotFoundError extends Error {
  constructor() {
    super("Karar bulunamadı.");
    this.name = "DecisionReviewNotFoundError";
  }
}

function iso(value: string | Date | null): string | null {
  return value ? new Date(value).toISOString() : null;
}

/** Bekleyen tanımı: tarih atanmış ve planlamadan sonra kaydedilmiş sonuç yok. */
const PENDING_CONDITION = `d.review_date IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM outcomes o
   WHERE o.org_id = d.org_id AND o.decision_id = d.id
     AND o.created_at >= COALESCE(d.review_scheduled_at, d.created_at)
)`;

export async function listDecisionReviews(
  orgId: string,
  now: Date = new Date()
): Promise<{ today: string; reviews: PendingReview[]; candidates: ReviewCandidate[] }> {
  await migrate();
  const today = utcDay(now);
  const db = getDb();
  const pending = await db.query<{
    id: string;
    title: string | null;
    choice: string;
    decided_by: string;
    created_at: string | Date;
    review_date: string | Date;
    review_scheduled_by: string | null;
    review_scheduled_at: string | Date | null;
  }>(
    `SELECT d.id, c.title, d.choice, d.decided_by, d.created_at, d.review_date, d.review_scheduled_by, d.review_scheduled_at
       FROM decision_records d
       LEFT JOIN decision_cases c ON c.id = d.case_id AND c.org_id = d.org_id
      WHERE d.org_id = $1 AND ${PENDING_CONDITION}
      ORDER BY d.review_date ASC, d.created_at ASC
      LIMIT 200`,
    [orgId]
  );
  const candidates = await db.query<{ id: string; title: string | null; created_at: string | Date }>(
    `SELECT d.id, c.title, d.created_at
       FROM decision_records d
       LEFT JOIN decision_cases c ON c.id = d.case_id AND c.org_id = d.org_id
      WHERE d.org_id = $1 AND NOT (${PENDING_CONDITION})
      ORDER BY d.created_at DESC
      LIMIT 100`,
    [orgId]
  );
  const reviews = pending.rows.map((row): PendingReview => {
    const reviewDate = utcDay(new Date(row.review_date));
    const bucket = reviewBucket(reviewDate, today);
    return {
      decisionId: row.id,
      title: row.title ?? row.id,
      choice: row.choice,
      decidedBy: row.decided_by,
      decidedAt: iso(row.created_at)!,
      reviewDate,
      scheduledBy: row.review_scheduled_by,
      scheduledAt: iso(row.review_scheduled_at),
      bucket,
      daysUntil: daysBetween(today, reviewDate),
    };
  });
  return {
    today,
    reviews,
    candidates: candidates.rows.map((row) => ({ decisionId: row.id, title: row.title ?? row.id, decidedAt: iso(row.created_at)! })),
  };
}

/**
 * Gözden geçirme tarihini atar (`reviewDate` YYYY-MM-DD) veya kaldırır (`null`).
 * Karar başka kurumdaysa veya yoksa `DecisionReviewNotFoundError`. Değişiklik yoksa denetim yazılmaz.
 */
export async function scheduleDecisionReview(params: {
  orgId: string;
  decisionId: string;
  reviewDate: string | null;
  actorId: string;
  actorName: string;
}): Promise<{ changed: boolean; reviewDate: string | null }> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const current = await tx.query<{ review_date: string | Date | null; review_scheduled_at: string | Date | null }>(
      "SELECT review_date, review_scheduled_at FROM decision_records WHERE id = $1 AND org_id = $2 FOR UPDATE",
      [params.decisionId, params.orgId]
    );
    const row = current.rows[0];
    if (!row) throw new DecisionReviewNotFoundError();
    const before = row.review_date ? utcDay(new Date(row.review_date)) : null;
    if (before === params.reviewDate) return { changed: false, reviewDate: before };

    if (params.reviewDate === null) {
      await tx.query(
        "UPDATE decision_records SET review_date = NULL, review_scheduled_at = NULL, review_scheduled_by = NULL WHERE id = $1 AND org_id = $2",
        [params.decisionId, params.orgId]
      );
    } else {
      // Tarih ileri/geri alınırsa planlama zamanı korunur (aynı gözden geçirme); ilk atamada şimdi.
      await tx.query(
        `UPDATE decision_records
            SET review_date = $3::timestamptz,
                review_scheduled_at = CASE WHEN review_date IS NULL OR review_scheduled_at IS NULL THEN now() ELSE review_scheduled_at END,
                review_scheduled_by = $4
          WHERE id = $1 AND org_id = $2`,
        // Takvim günü UTC gece yarısı olarak saklanır (oturum saat diliminden bağımsız).
        [params.decisionId, params.orgId, `${params.reviewDate}T00:00:00.000Z`, params.actorName]
      );
    }
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actorName,
      type: params.reviewDate === null ? "decision_review_cleared" : "decision_review_scheduled",
      summary:
        params.reviewDate === null
          ? `Karar gözden geçirmesi kaldırıldı (${params.decisionId})`
          : `Karar gözden geçirmesi planlandı: ${params.reviewDate} (${params.decisionId})`,
      detail: JSON.stringify({ actorId: params.actorId, decisionId: params.decisionId, before, after: params.reviewDate }),
    });
    return { changed: true, reviewDate: params.reviewDate };
  });
}
