import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedErrorFromCookies, permissionDenied } from "@/lib/api-i18n";
import { loadRiskScoreInputs } from "@/lib/db/repos/forecast-signals";
import { countInfoSignals } from "@/lib/db/repos/priorities";
import { buildRiskResponse, type RiskApiResponse } from "@/lib/risk/response";

export type { RiskApiResponse };

/**
 * Birleşik risk sıralaması (VERİ → RİSK → TAHMİN → KARAR). Org oturumdan gelir;
 * skor saf/deterministiktir (`src/lib/risk/score.ts`). Veri yoksa dürüstçe boş döner.
 */
export async function GET(request: Request) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  const raw = Number(new URL(request.url).searchParams.get("limit") ?? 20);
  const limit = Number.isFinite(raw) ? Math.min(100, Math.max(1, Math.round(raw))) : 20;
  const views = await loadRiskScoreInputs(session.orgId);
  const body = buildRiskResponse(session.orgId, views, limit);
  // Boş sıralama "hiç sinyal yok" sanılmasın: bilgi düzeyindekilerin sayısı da döner.
  return NextResponse.json(body.empty ? { ...body, infoSignals: await countInfoSignals(session.orgId) } : body);
}
