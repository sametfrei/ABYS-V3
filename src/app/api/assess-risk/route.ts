import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getLoggedProvider, getGatedAnonymousProvider } from "@/lib/ai/instrumented";
import { getSector } from "@/lib/sectors";
import { streamedJsonResponse } from "@/lib/ai/stream-route";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { enforceAiRate } from "@/lib/ai/rate";
import { checkAnonymousRate } from "@/lib/rate-limit";
import { isPublicDemoEnabled } from "@/lib/public-demo";
import { insertDataset, insertRiskSignals } from "@/lib/db/repos/data";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { localizedError, permissionDenied, rateLimitText } from "@/lib/api-i18n";
import { markUnverifiedAssessment } from "@/lib/ai/provenance";
import { verifyRiskAssessments } from "@/lib/ai/verify-risk";
import { listDefinitions } from "@/lib/db/repos/kpi-registry";
import { kpiLabelsForDefinitions } from "@/lib/ai/definition-labels";
import type { KpiLabel } from "@/lib/ai/number-claims";

export const maxDuration = 600;


/**
 * Sayı doğrulamasında KPI bağı ve birimi için kurumun KPI tanımları (oturumsuzsa yok).
 * Güncel sektör paketi KPI'larının İngilizce adı aynı KPI'nın takma adıdır.
 */
async function kpiLabels(orgId: string | undefined): Promise<KpiLabel[]> {
  if (!orgId) return [];
  return kpiLabelsForDefinitions(await listDefinitions(orgId).catch(() => []));
}

export async function POST(req: NextRequest) {
  let body: { sectorId?: string; data?: string };
  try {
    body = await req.json();
  } catch {
    return localizedError(req, "api.risk.invalidBody", 400);
  }

  // Yanlış tipli alanlar TypeError -> 500 yerine 400 üretmeli.
  const sector = typeof body.sectorId === "string" ? getSector(body.sectorId) : undefined;
  const data = typeof body.data === "string" ? body.data.trim() : undefined;

  if (!sector) {
    return localizedError(req, "api.scenarios.invalidSector", 400);
  }
  if (!data) {
    return localizedError(req, "api.risk.dataEmpty", 400);
  }
  if (data.length > 12000) {
    return localizedError(req, "api.risk.dataTooLong", 400);
  }

  // Oturum stream başlamadan okunur.
  const cookieStore = await cookies();
  const session = await getSession(cookieStore.get(SESSION_COOKIE)?.value);

  if (!session) {
    // Oturumsuz erişim varsayılan olarak kapalıdır — yalnızca ABYS_PUBLIC_DEMO=1
    // ile açık deneme akışı için geri açılır (bkz. src/lib/public-demo.ts).
    if (!isPublicDemoEnabled()) {
      return localizedError(req, "api.auth.sessionRequired", 401);
    }
    // Oturumsuz istekler IP başına sınırlıdır (AI kaynak tüketimine karşı).
    const rate = checkAnonymousRate(req, false);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: await rateLimitText(rate) },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } }
      );
    }
  } else if (!hasPermission(session.role, "ingest_data")) {
    return await permissionDenied("ingest_data");
  }
  if (session) {
    // Oturumlu AI çağrıları kurum başına dakikalık sınıra tabidir (maliyet/kota koruması).
    const limited = await enforceAiRate(session.orgId, "assess-risk");
    if (limited) return limited;
  }

  return streamedJsonResponse(async () => {
    const provider = session
      ? await getLoggedProvider({ orgId: session.orgId, actor: session.displayName })
      : await getGatedAnonymousProvider();
    const raw = await provider.assessRisk({
      sectorLabel: sector.label,
      riskCategories: sector.riskCategories,
      data,
    });
    // WP8: model çıktısı KPI/kayıt kanıtına bağlı değildir → "AI taslağı", güven sınırlı.
    // Girdide geçmeyen sayılar (model hesabı yüzde/fark/kat) kullanıcıya ve kalıcı sinyale gitmez.
    const { assessments: checked } = verifyRiskAssessments(raw, data, { labels: await kpiLabels(session?.orgId) });
    const assessments = checked.map((a) => markUnverifiedAssessment(a, provider.id));
    // Oturum varsa: ham veri (soy) + sinyaller kurum adına kalıcılaşır.
    if (session && assessments.length > 0) {
      const datasetId = await insertDataset({
        orgId: session.orgId,
        sectorId: sector.id,
        sourceLabel: "risk-analizi-girdisi",
        rawContent: data,
        ingestedBy: session.displayName,
      });
      await insertRiskSignals(session.orgId, sector.id, datasetId, assessments);
    }
    return { assessments, persisted: !!session, provenance: "ai_unverified" as const };
  });
}
