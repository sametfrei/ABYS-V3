import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { reviewExternalContext } from "@/lib/db/repos/external-context";
import { permissionDenied, apiErrorText, publicErrorText } from "@/lib/api-i18n";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "approve_external_context")) {
    return await permissionDenied("approve_external_context");
  }
  const { id } = await params;
  try {
    const body = await req.json();
    if (body.decision !== "accepted" && body.decision !== "rejected") {
      return NextResponse.json({ error: await apiErrorText("api.err.reviewDecisionInvalid") }, { status: 400 });
    }
    const reviewed = await reviewExternalContext({
      orgId: session.orgId,
      observationId: id,
      reviewerId: session.userId,
      reviewerName: session.displayName,
      role: session.role,
      decision: body.decision,
      note: typeof body.note === "string" ? body.note : null,
    });
    return reviewed
      ? NextResponse.json({ reviewed: true })
      : NextResponse.json({ error: await apiErrorText("api.err.observationNotFound") }, { status: 404 });
  } catch (error) {
    return NextResponse.json({ error: await publicErrorText(error, "api.err.externalContextReviewFailed") }, { status: 422 });
  }
}
