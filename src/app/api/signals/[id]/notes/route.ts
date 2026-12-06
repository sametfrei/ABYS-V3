import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { addSignalNote, listSignalNotes } from "@/lib/db/repos/data";
import { permissionDenied, apiErrorText, publicErrorText } from "@/lib/api-i18n";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  const { id } = await params;
  return NextResponse.json({ notes: await listSignalNotes(session.orgId, id) });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "triage_signals")) {
    return await permissionDenied("triage_signals");
  }
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  try {
    const noteId = await addSignalNote({
      orgId: session.orgId,
      signalId: id,
      authorId: session.userId,
      authorName: session.displayName,
      note: String(body.note ?? ""),
    });
    return noteId
      ? NextResponse.json({ noteId }, { status: 201 })
      : NextResponse.json({ error: await apiErrorText("api.err.signalNotFound") }, { status: 404 });
  } catch (error) {
    return NextResponse.json({ error: await publicErrorText(error, "api.err.signalNoteFailed") }, { status: 422 });
  }
}
