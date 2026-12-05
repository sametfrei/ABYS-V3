import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { updateSignalStatus, updateSignalTriagePlan, type SignalTriageStatus } from "@/lib/db/repos/data";

const STATUSES: SignalTriageStatus[] = ["open", "handled", "snoozed", "escalated"];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasPermission(session.role, "triage_signals")) {
    return NextResponse.json({ error: permissionError("triage_signals") }, { status: 403 });
  }
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const hasAssignee = Object.prototype.hasOwnProperty.call(body, "assigneeId");
  const hasDueAt = Object.prototype.hasOwnProperty.call(body, "dueAt");
  if (hasAssignee || hasDueAt) {
    if (!hasAssignee || !hasDueAt) {
      return NextResponse.json({ error: "Signal owner and SLA deadline must be updated together." }, { status: 400 });
    }
    if (body.assigneeId !== null && (typeof body.assigneeId !== "string" || !body.assigneeId.trim())) {
      return NextResponse.json({ error: "Invalid signal owner." }, { status: 400 });
    }
    if (body.dueAt !== null && (typeof body.dueAt !== "string" || !Number.isFinite(new Date(body.dueAt).getTime()))) {
      return NextResponse.json({ error: "Invalid signal SLA deadline." }, { status: 400 });
    }
    if ((body.assigneeId === null) !== (body.dueAt === null)) {
      return NextResponse.json({ error: "Signal owner and SLA deadline must be cleared together." }, { status: 400 });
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
        : NextResponse.json({ error: "Signal not found." }, { status: 404 });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Signal plan update failed." }, { status: 422 });
    }
  }
  if (!STATUSES.includes(body.status)) {
    return NextResponse.json({ error: "Invalid signal status." }, { status: 400 });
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
    : NextResponse.json({ error: "Signal not found." }, { status: 404 });
}
