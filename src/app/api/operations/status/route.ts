import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { localizedErrorFromCookies } from "@/lib/api-i18n";
import { getOperationsStatus } from "@/lib/operations/status";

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
  return NextResponse.json(await getOperationsStatus(session.orgId), {
    headers: { "Cache-Control": "no-store" },
  });
}
