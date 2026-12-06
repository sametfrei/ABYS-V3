import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { buildPriorityQueue } from "@/lib/db/repos/priorities";

/**
 * GET — oturum sahibinin kurumu için kural tabanlı öncelik kuyruğu (AI değil).
 * org_id ve rol yalnızca oturumdan; onay kalemleri role göre süzülür.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");
  const queue = await buildPriorityQueue({ orgId: session.orgId, userId: session.userId, role: session.role });
  return NextResponse.json(queue, { headers: { "Cache-Control": "no-store" } });
}
