import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { updateSignalStatus, updateSignalTriagePlan, type SignalTriageStatus } from "@/lib/db/repos/data";
import { permissionDenied, apiErrorText, publicErrorText } from "@/lib/api-i18n";

const STATUSES: SignalTriageStatus[] = ["open", "handled", "snoozed", "escalated"];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "triage_signals")) {
    return await permissionDenied("triage_signals");
  }
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const hasAssignee = Object.prototype.hasOwnProperty.call(body, "assigneeId");
  const hasDueAt = Object.prototype.hasOwnProperty.call(body, "dueAt");
  if (hasAssignee || hasDueAt) {
    if (!hasAssignee || !hasDueAt) {
      return NextResponse.json({ error: await apiErrorText("api.err.signalOwnerSlaTogether") }, { status: 400 });
    }
    if (body.assigneeId !== null && (typeof body.assigneeId !== "string" || !body.assigneeId.trim())) {
      return NextResponse.json({ error: await apiErrorText("api.err.signalOwnerInvalid") }, { status: 400 });
    }
    if (body.dueAt !== null && (typeof body.dueAt !== "string" || !Number.isFinite(new Date(body.dueAt).getTime()))) {
      return NextResponse.json({ error: await apiErrorText("api.err.signalSlaInvalid") }, { status: 400 });
    }
    if ((body.assigneeId === null) !== (body.dueAt === null)) {
      return NextResponse.json({ error: await apiErrorText("api.err.signalOwnerSlaClearTogether") }, { status: 400 });
    }
    try {
      const plan = await updateSignalTriagePlan({
        orgId: session.orgId,
        signalId: id,
        assigneeId: body.assigneeId,
        dueAt: body.dueAt,
        actorId: session.userId,
        actorName: session.displayName,
      });
      return plan
        ? NextResponse.json({ updated: true, triage: plan.triage })
        : NextResponse.json({ error: await apiErrorText("api.err.signalNotFound") }, { status: 404 });
    } catch (error) {
      return NextResponse.json({ error: await publicErrorText(error, "api.err.signalUpdateFailed") }, { status: 422 });
    }
  }
  if (!STATUSES.includes(body.status)) {
    return NextResponse.json({ error: await apiErrorText("api.err.signalStatusInvalid") }, { status: 400 });
  }
  const updated = await updateSignalStatus({
    orgId: session.orgId,
    signalId: id,
    status: body.status,
    actorId: session.userId,
    actorName: session.displayName,
  });
  return updated
    ? NextResponse.json({ updated: true, status: body.status })
    : NextResponse.json({ error: await apiErrorText("api.err.signalNotFound") }, { status: 404 });
}
