import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { localizedErrorFromCookies } from "@/lib/api-i18n";
import { getOperationsStatus } from "@/lib/operations/status";
import { aiGateConfig, aiGateSnapshot } from "@/lib/ai/gate";
import { aiUsageLast24h } from "@/lib/db/repos/model-runs";

/**
 * GET — org kapsamlı gerçek sistem durumu: veritabanı, AI sağlayıcı
 * yapılandırması + son koşular, konnektör sağlığı, veri kalitesi karantinası.
 * Sabit/uydurma başarı durumu yoktur; anahtar değerleri asla dönmez.
 */
export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return NextResponse.json({ error: permissionError("view_decisions") }, { status: 403 });
  }
  const [status, usage] = await Promise.all([getOperationsStatus(session.orgId), aiUsageLast24h(session.orgId)]);
  const limits = aiGateConfig();
  // P0.5: kapı durumu Operasyon ekranında görünür (bütçe, eşzamanlılık, ret sayaçları).
  const aiGate = {
    ...aiGateSnapshot(),
    usage24h: usage,
    limits: {
      paidCallsEnabled: limits.paidCallsEnabled,
      maxConcurrency: limits.maxConcurrency,
      dailyCallBudget: limits.dailyCallBudget,
      dailyCreditBudget: limits.dailyCreditBudget,
      globalDailyCallBudget: limits.globalDailyCallBudget,
    },
  };
  return NextResponse.json({ ...status, aiGate }, {
    headers: { "Cache-Control": "no-store" },
  });
}
