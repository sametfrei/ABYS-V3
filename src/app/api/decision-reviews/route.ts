import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { parseBody } from "@/lib/validation";
import { reviewDateProblem, utcDay } from "@/lib/decision-review";
import {
  DecisionReviewNotFoundError,
  listDecisionReviews,
  scheduleDecisionReview,
} from "@/lib/db/repos/decision-reviews";

const putSchema = z
  .object({
    decisionId: z.string().trim().min(1).max(300),
    reviewDate: z.string().max(10).nullable(),
  })
  .strict();

/**
 * GET — kurumun bekleyen karar gözden geçirmeleri (gecikmiş / yaklaşan / ileride) ve
 * planlama yapabilen kullanıcılar için gözden geçirmesi olmayan kararlar. org_id oturumdan.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");
  const canSchedule = hasPermission(session.role, "record_decision");
  const { today, reviews, candidates } = await listDecisionReviews(session.orgId);
  return NextResponse.json({ today, reviews, candidates: canSchedule ? candidates : [], canSchedule });
}

/**
 * PUT — bir karar için gözden geçirme tarihi atar (`reviewDate` YYYY-MM-DD) veya kaldırır (`null`).
 * Karar kaydetme yetkisi (`record_decision`) gerekir; değişiklik denetim kaydına yazılır.
 */
export async function PUT(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "record_decision")) return await permissionDenied("record_decision");
  const parsed = await parseBody(req, putSchema, { maxBytes: 2 * 1024 });
  if (!parsed.ok) return parsed.response;
  const { decisionId, reviewDate } = parsed.data;
  if (reviewDate !== null) {
    const problem = reviewDateProblem(reviewDate, utcDay(new Date()));
    if (problem === "invalid") return localizedError(req, "api.err.reviewDateInvalid", 400);
    if (problem === "past") return localizedError(req, "api.err.reviewDatePast", 400);
    if (problem === "too_far") return localizedError(req, "api.err.reviewDateTooFar", 400);
  }
  try {
    const result = await scheduleDecisionReview({
      orgId: session.orgId,
      decisionId,
      reviewDate,
      actorId: session.userId,
      actorName: session.displayName,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof DecisionReviewNotFoundError) return localizedError(req, "api.err.decisionNotFound", 404);
    throw err;
  }
}
