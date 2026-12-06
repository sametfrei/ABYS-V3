import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { parseBody } from "@/lib/validation";
import { reviewDateProblem, utcDay } from "@/lib/decision-review";
import {
  assignCase,
  CaseAssignmentError,
  getCaseAssignment,
  listAssignableUsers,
} from "@/lib/db/repos/case-assignment";

const putSchema = z
  .object({
    assigneeId: z.string().trim().min(1).max(300).nullable(),
    decideBy: z.string().max(10).nullable(),
  })
  .strict();

type Params = { params: Promise<{ id: string }> };

/** GET — vakanın karar sahibi/son tarihi; atama yapabilenlere aday karar vericiler. */
export async function GET(req: NextRequest, { params }: Params) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");
  const { id } = await params;
  const current = await getCaseAssignment(session.orgId, id);
  if (!current) return localizedError(req, "api.err.caseNotFound", 404);
  const canAssign = hasPermission(session.role, "record_decision") && current.caseStatus === "open";
  return NextResponse.json({
    ...current,
    canAssign,
    viewerIsAssignee: current.assignment?.assigneeId === session.userId,
    assignees: canAssign ? await listAssignableUsers(session.orgId) : [],
  });
}

/** PUT — karar sahibi ve isteğe bağlı son tarih atar / kaldırır (`record_decision`). */
export async function PUT(req: NextRequest, { params }: Params) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "record_decision")) return await permissionDenied("record_decision");
  const parsed = await parseBody(req, putSchema, { maxBytes: 2 * 1024 });
  if (!parsed.ok) return parsed.response;
  const { assigneeId, decideBy } = parsed.data;
  if (decideBy !== null) {
    if (assigneeId === null) return localizedError(req, "api.err.decideByNeedsAssignee", 400);
    const problem = reviewDateProblem(decideBy, utcDay(new Date()));
    if (problem === "invalid") return localizedError(req, "api.err.decideByInvalid", 400);
    if (problem === "past") return localizedError(req, "api.err.decideByPast", 400);
    if (problem === "too_far") return localizedError(req, "api.err.decideByTooFar", 400);
  }
  const { id } = await params;
  try {
    const result = await assignCase({ orgId: session.orgId, caseId: id, assigneeId, decideBy, actorId: session.userId, actorName: session.displayName });
    return NextResponse.json({ ...result, viewerIsAssignee: result.assignment?.assigneeId === session.userId });
  } catch (err) {
    if (err instanceof CaseAssignmentError) {
      if (err.reason === "not_found") return localizedError(req, "api.err.caseNotFound", 404);
      if (err.reason === "not_open") return localizedError(req, "api.err.caseNotOpen", 409);
      return localizedError(req, "api.err.invalidAssignee", 400);
    }
    throw err;
  }
}
