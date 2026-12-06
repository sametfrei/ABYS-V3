import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { deleteSavedReport } from "@/lib/db/repos/reports";
import { permissionDenied, apiErrorText } from "@/lib/api-i18n";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "manage_reports")) {
    return await permissionDenied("manage_reports");
  }
  const { id } = await params;
  const deleted = await deleteSavedReport({
    orgId: session.orgId, reportId: id, actorId: session.userId, actorName: session.displayName,
  });
  return deleted
    ? NextResponse.json({ deleted: true })
    : NextResponse.json({ error: await apiErrorText("api.err.reportNotFound") }, { status: 404 });
}
