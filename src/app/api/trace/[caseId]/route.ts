import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { localizedError } from "@/lib/api-i18n";
import { getDecisionTrace } from "@/lib/trace/read";

/**
 * GET /api/trace/[caseId] — veri → sinyal → tahmin → vaka → karar → aksiyon →
 * sonuç → kalibrasyon zinciri. org_id yalnızca oturumdan gelir; başka kurumun
 * vakası 404. Yol parametresi karar kaydı kimliği de olabilir (karar defteri).
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ caseId: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return NextResponse.json({ error: permissionError("view_decisions") }, { status: 403 });
  }
  const { caseId } = await ctx.params;
  const trace = await getDecisionTrace(session.orgId, caseId);
  if (!trace) return localizedError(req, "api.cases.notFound", 404);
  return NextResponse.json({ trace });
}
