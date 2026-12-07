import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { getOrgDataModeInputs } from "@/lib/db/repos/runtime-info";
import { activePolicy } from "@/lib/ai/provider";
import { localizedErrorFromCookies } from "@/lib/api-i18n";
import {
  aiModeForPolicy,
  classifyDataMode,
  dbBackendFromEnv,
  type RuntimeInfo,
} from "@/lib/runtime-mode";

export const dynamic = "force-dynamic";

/**
 * GET /api/runtime-info — oturum kurumunun gerçek veri modu ve etkin AI modu.
 * Kurum her zaman oturumdan gelir. Anahtar, adres veya bağlantı ayrıntısı
 * döndürülmez; yalnızca mod etiketleri ve etkin bağlantı sayısı.
 */
export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);

  const inputs = await getOrgDataModeInputs(session.orgId);
  const info: RuntimeInfo = {
    dataMode: classifyDataMode(inputs),
    enabledConnectors: inputs.enabledConnectors,
    aiMode: aiModeForPolicy(activePolicy()),
    dbBackend: dbBackendFromEnv(process.env),
  };
  return NextResponse.json(info, { headers: { "Cache-Control": "no-store" } });
}
