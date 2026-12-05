import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { localizedError } from "@/lib/api-i18n";
import { listKpiAggregateObservations } from "@/lib/db/repos/kpi-aggregation";

/**
 * GET /api/kpi-aggregates?label=... — ham kayıtlardan dönemsel olarak
 * toplulaştırılan KPI gözlemlerinin kökeni: dönem, saat dilimi, durum
 * (tam/kısmi/hesaplanamadı), kullanılan/dışlanan kayıt sayısı, gerekçe,
 * yöntem ve kaynak kayıt kimlikleri. org_id yalnızca oturumdan gelir.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return NextResponse.json({ error: permissionError("view_decisions") }, { status: 403 });
  }
  const label = req.nextUrl.searchParams.get("label") ?? undefined;
  if (label !== undefined && (label.trim() === "" || label.length > 120)) {
    return localizedError(req, "api.kpi.labelTooLong", 400);
  }
  const observations = await listKpiAggregateObservations(session.orgId, { label, limit: 60 });
  return NextResponse.json({ observations });
}
