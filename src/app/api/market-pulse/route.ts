import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { localizedErrorFromCookies } from "@/lib/api-i18n";
import { getMarketPulse } from "@/lib/market-pulse";

/**
 * GET — dış piyasa/hava özeti. Dış servislere istek tetiklediği için
 * oturum zorunludur (anonim istemci sunucuyu dış çağrı aracı olarak kullanamaz).
 */
export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  const data = await getMarketPulse();
  return NextResponse.json(data);
}
