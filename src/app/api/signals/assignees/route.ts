import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { listSignalAssignees } from "@/lib/db/repos/data";
import { permissionDenied, apiErrorText } from "@/lib/api-i18n";

export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "triage_signals")) {
    return await permissionDenied("triage_signals");
  }
  return NextResponse.json({ assignees: await listSignalAssignees(session.orgId) });
}
