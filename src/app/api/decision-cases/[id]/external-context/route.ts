import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { linkExternalContextToCase, listLinkedExternalContext } from "@/lib/db/repos/external-context";
import { permissionDenied, apiErrorText, publicErrorText } from "@/lib/api-i18n";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  const { id } = await params;
  return NextResponse.json({ observations: await listLinkedExternalContext(session.orgId, id) });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "record_decision")) {
    return await permissionDenied("record_decision");
  }
  const { id } = await params;
  try {
    const body = await req.json();
    const linked = await linkExternalContextToCase({
      orgId: session.orgId,
      caseId: id,
      observationId: String(body.observationId ?? ""),
      actorId: session.userId,
      actorName: session.displayName,
      role: session.role,
      reason: String(body.reason ?? ""),
    });
    return linked
      ? NextResponse.json({ linked: true })
      : NextResponse.json({ error: await apiErrorText("api.err.observationNotAccepted") }, { status: 409 });
  } catch (error) {
    return NextResponse.json({ error: await publicErrorText(error, "api.err.externalContextLinkFailed") }, { status: 422 });
  }
}
