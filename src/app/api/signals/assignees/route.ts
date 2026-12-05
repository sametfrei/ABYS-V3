import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { listSignalAssignees } from "@/lib/db/repos/data";

export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasPermission(session.role, "triage_signals")) {
    return NextResponse.json({ error: permissionError("triage_signals") }, { status: 403 });
  }
  return NextResponse.json({ assignees: await listSignalAssignees(session.orgId) });
}
