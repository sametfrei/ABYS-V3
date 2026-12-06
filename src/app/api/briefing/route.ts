import { NextRequest, NextResponse } from "next/server";
import { getLoggedProvider, getGatedAnonymousProvider } from "@/lib/ai/instrumented";
import { getSector } from "@/lib/sectors";
import { getPack } from "@/lib/industry/packs";
import { getRole } from "@/lib/roles";
import { cookies } from "next/headers";
import { getSession, type SessionInfo } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { enforceAiRate } from "@/lib/ai/rate";
import { checkAnonymousRate } from "@/lib/rate-limit";
import { isPublicDemoEnabled } from "@/lib/public-demo";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { localizedError, requestLocale, permissionDenied, rateLimitText, apiErrorText } from "@/lib/api-i18n";
import { AiGateError } from "@/lib/ai/gate";
import { buildExecutiveBriefingContext } from "@/lib/ai/executive-briefing-context";
import {
  composeExecutiveBriefingDraft,
  finalizeExecutiveBriefing,
  isOfficialNaceCode,
  type BriefingLocale,
  type FinalizedExecutiveBriefing,
} from "@/lib/ai/executive-briefing";

/**
 * Günlük yönetici brifingi.
 *
 * Oturumlu istek (ürün akışı): bağlam tamamen sunucuda kurulur — kurumun
 * kayıtları/motor çıktıları (kind=organization) ve Ask ABYS ile ortak onaylı
 * sektör bağlamı. İstemciden gelen "bulgu" metni yok sayılır; org_id oturumdan
 * gelir. `mode: "records"` (varsayılan) model çağırmaz; `mode: "ai"` aktif
 * sağlayıcıyla kanıta bağlı taslak üretir ve sunucu politikası uygulanır.
 *
 * Oturumsuz istek: yalnızca ABYS_PUBLIC_DEMO=1 iken eski serbest metin akışı.
 */

type BriefingNote = "provider_unsupported" | "llm_unavailable" | "llm_output_rejected" | "ai_gate";

export async function POST(req: NextRequest) {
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
    return anonymousBriefing(req);
  }
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }

  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text.trim()) {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return localizedError(req, "api.common.invalidBody", 400);
      }
      body = parsed as Record<string, unknown>;
    }
  } catch {
    return localizedError(req, "api.common.invalidBody", 400);
  }
  if (body.mode !== undefined && body.mode !== "records" && body.mode !== "ai") {
    return localizedError(req, "api.common.invalidBody", 400);
  }
  const mode = body.mode === "ai" ? "ai" : "records";
  const locale: BriefingLocale =
    body.locale === "en" || body.locale === "tr" ? body.locale : requestLocale(req) === "en" ? "en" : "tr";

  if (mode === "ai") {
    // Oturumlu AI çağrıları kurum başına dakikalık sınıra tabidir (maliyet/kota koruması).
    const limited = await enforceAiRate(session.orgId, "briefing");
    if (limited) return limited;
  }

  return sessionBriefing(session, mode, locale);
}

async function sessionBriefing(session: SessionInfo, mode: "records" | "ai", locale: BriefingLocale) {
  const role = getRole(session.role);
  const context = await buildExecutiveBriefingContext({
    orgId: session.orgId,
    fallbackSectorId: session.sectorId,
    locale,
    companyName: session.orgName,
    roleLabel: role?.label ?? session.role,
    roleFocus: role?.focus ?? "Kurum kayıtları ve yönetim öncelikleri",
  });
  const { params } = context;

  let finalized: FinalizedExecutiveBriefing | null = null;
  let synthesis: "records" | "llm" = "records";
  let providerId: string | undefined;
  let note: BriefingNote | undefined;

  if (mode === "ai") {
    try {
      const provider = await getLoggedProvider({ orgId: session.orgId, actor: session.displayName });
      if (!provider.generateExecutiveBriefing) {
        note = "provider_unsupported";
      } else {
        const draft = await provider.generateExecutiveBriefing(params);
        const candidate = finalizeExecutiveBriefing(draft, params);
        // Politikadan geçen kanıtlı model ifadesi yeterli değilse kayıt tabanlı brifing gösterilir
        // (şirket verisi varken en az 2, yokken en az 1 sektör ifadesi).
        const grounded = candidate.statements.filter((item) => item.basis !== "data_gap").length;
        if (grounded >= (params.facts.organization.hasOperationalData ? 2 : 1)) {
          finalized = candidate;
          synthesis = provider.id === "deterministic" ? "records" : "llm";
          providerId = provider.id;
        } else {
          note = "llm_output_rejected";
        }
      }
    } catch (err) {
      note = err instanceof AiGateError ? "ai_gate" : "llm_unavailable";
      console.warn(`[briefing] AI brifingi kullanılamadı (${note}); kayıt tabanlı brifing gösteriliyor.`);
    }
  }

  if (!finalized) finalized = finalizeExecutiveBriefing(composeExecutiveBriefingDraft(params), params);

  const evidenceByRef = new Map(params.evidence.map((item) => [item.ref, item]));
  const statements = finalized.statements.map((statement) => ({
    slot: statement.slot,
    basis: statement.basis,
    label: statement.label,
    text: statement.text,
    sources: statement.sourceRefs.map((ref) => {
      const item = evidenceByRef.get(ref)!;
      return { ref, source: item.source, kind: item.kind, ...(item.evidenceLevel ? { evidenceLevel: item.evidenceLevel } : {}) };
    }),
  }));

  const sector = context.sector;
  const notices: { kind: "pack_version_mismatch"; confirmedVersion: number; catalogVersion: number | null }[] = [];
  if (sector.profile?.packVersionMismatch) {
    notices.push({
      kind: "pack_version_mismatch",
      confirmedVersion: sector.profile.packVersion,
      catalogVersion: sector.profile.catalogPackVersion,
    });
  }

  return NextResponse.json({
    // Geriye uyum: düz metin brifing.
    briefing: statements.map((statement) => statement.text).join(" "),
    executive: {
      locale,
      generatedAt: new Date().toISOString(),
      synthesis,
      ...(providerId ? { provider: providerId } : {}),
      ...(note ? { note } : {}),
      dataAvailability: {
        operational: params.facts.organization.hasOperationalData,
        sectorContext: Boolean(sector.focus || sector.profile || sector.fallbackSector),
      },
      sector: {
        naceCode: sector.focus?.naceCode ?? null,
        naceOfficial: sector.focus ? isOfficialNaceCode(sector.focus.naceCode) : false,
        naceName: sector.focus ? (locale === "en" ? sector.focus.naceNameEn : sector.focus.naceNameTr) : null,
        scale: sector.focus?.scale ?? null,
        operatingModel: sector.focus?.operatingModel ?? null,
        prioritiesSelected: sector.focus?.prioritiesSelected ?? false,
        pack: sector.profile
          ? {
              id: sector.profile.industryPackId,
              label:
                locale === "en"
                  ? getPack(sector.profile.industryPackId)?.labelEn ?? sector.profile.industryPackLabel
                  : sector.profile.industryPackLabel,
              version: sector.profile.packVersion,
              profileVersion: sector.profile.profileVersion,
              subsector:
                locale === "en"
                  ? getPack(sector.profile.industryPackId)?.subsectors.find(
                      (item) => item.label === sector.profile?.subsector
                    )?.labelEn ?? sector.profile.subsector
                  : sector.profile.subsector,
            }
          : null,
        fallbackSector: sector.fallbackSector?.label ?? null,
      },
      notices,
      statements,
    },
  });
}

/** Herkese açık demo (oturumsuz): eski serbest metin brifing akışı korunur. */
async function anonymousBriefing(req: NextRequest) {
  let body: { companyName?: string; sectorId?: string; roleId?: string; realFindings?: string };
  try {
    body = await req.json();
  } catch {
    return localizedError(req, "api.common.invalidBody", 400);
  }

  // Yanlış tipli alanlar TypeError -> 500 yerine 400 üretmeli.
  const sector = getSector(typeof body.sectorId === "string" ? body.sectorId : undefined);
  const role = getRole(typeof body.roleId === "string" ? body.roleId : undefined);
  const companyName = typeof body.companyName === "string" ? body.companyName.trim() : undefined;

  if (!sector || !role || !companyName) {
    return localizedError(req, "api.briefing.missingProfile", 400);
  }

  try {
    const provider = await getGatedAnonymousProvider();
    const briefing = await provider.generateDailyBriefing({
      companyName,
      sectorLabel: sector.label,
      roleLabel: role.label,
      roleFocus: role.focus,
      riskCategoryLabels: sector.riskCategories.map((r) => r.label),
      realFindings: typeof body.realFindings === "string" ? body.realFindings : undefined,
    });
    return NextResponse.json({ briefing });
  } catch (err) {
    const message = err instanceof Error ? err.message : await apiErrorText("api.err.unknown");
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
