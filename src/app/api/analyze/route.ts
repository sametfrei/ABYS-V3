import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { markAiDraft } from "@/lib/ai/provenance";
import { numbersMissingFromSource } from "@/lib/ai/number-claims";
import { assessSafety, isMinorDefect } from "@/lib/ai/assess-safety";
import { DEFECT_RULE } from "@/lib/ai/safety-prompt";
import { fixedSafetyBriefing } from "@/lib/safety-steps";
import { assessCalculations } from "@/lib/ai/assess-calculations";
import { modelCalculationsForPrompt } from "@/lib/model-calculations";
import { calculateFromText, calculationsForPrompt } from "@/lib/text-calculations";
import { getLoggedProvider, getGatedAnonymousProvider } from "@/lib/ai/instrumented";
import { getRole } from "@/lib/roles";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { enforceAiRate } from "@/lib/ai/rate";
import { localizedError, localizedErrorWith, permissionDenied, rateLimitText, publicErrorText } from "@/lib/api-i18n";
import { checkAnonymousRate } from "@/lib/rate-limit";
import { isPublicDemoEnabled } from "@/lib/public-demo";
import { parseBody } from "@/lib/validation";
import { SESSION_COOKIE } from "@/lib/auth/core";

const MAX_SCENARIO_LEN = 4000;

/**
 * POST /api/analyze gövdesi. `org_id` ve bilinmeyen alanlar zod tarafından
 * sessizce atılır (kurum kimliği yalnızca oturumdan gelir). Metin alanları
 * şemada trim edilir; boşluktan ibaret senaryo 400 döner.
 */
const analyzeBodySchema = z.object({
  roleId: z.unknown(),
  scenario: z.unknown(),
  locale: z.enum(["tr", "en"]).optional(),
});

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
  } else if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  if (session) {
    // Oturumlu AI çağrıları kurum başına dakikalık sınıra tabidir (maliyet/kota koruması).
    const limited = await enforceAiRate(session.orgId, "analyze");
    if (limited) return limited;
  }
  const parsed = await parseBody(req, analyzeBodySchema);
  if (!parsed.ok) return parsed.response;

  if (typeof parsed.data.roleId !== "string") {
    return localizedError(req, "api.analyze.invalidRole", 400);
  }
  if (typeof parsed.data.scenario !== "string") {
    return localizedError(req, "api.analyze.scenarioRequired", 400);
  }
  const role = getRole(parsed.data.roleId);
  if (!role) {
    return localizedError(req, "api.analyze.invalidRole", 400);
  }
  const scenario = parsed.data.scenario.trim();
  if (scenario.length === 0) {
    return localizedError(req, "api.analyze.scenarioRequired", 400);
  }
  if (scenario.length > MAX_SCENARIO_LEN) {
    return localizedErrorWith(req, "api.analyze.scenarioTooLong", 400, { max: MAX_SCENARIO_LEN });
  }

  try {
    const provider = session
      ? await getLoggedProvider({ orgId: session.orgId, actor: session.displayName })
      : await getGatedAnonymousProvider();
    // Hesabı kod yapar; model hazır değeri görür ve yalnızca açıklar.
    const calculations = calculateFromText(scenario);
    const safetyHazards = await assessSafety(provider, scenario);
    const safetyDefect = await isMinorDefect(provider, scenario, safetyHazards);
    if (safetyHazards.length > 0 && !safetyDefect) {
      // Can güvenliğinde metni model yazmaz; AI taslağı işareti de konmaz.
      const fixed = fixedSafetyBriefing(scenario, safetyHazards, parsed.data.locale ?? "tr");
      return NextResponse.json({ ...fixed, numbersToCheck: [], safetyHazards, calculations: [] });
    }
    const modelCalculations = await assessCalculations(provider, scenario, calculations);
    const source = [scenario, safetyDefect ? DEFECT_RULE : "", calculationsForPrompt(calculations), modelCalculationsForPrompt(modelCalculations)]
      .filter(Boolean).join("\n\n");
    const briefing = await provider.generateBriefing({
      roleLabel: role.label,
      roleFocus: role.focus,
      scenario: source,
      locale: parsed.data.locale ?? "tr",
    });
    // WP8: senaryo brifingi kayıtlı veriye dayanmaz; AI taslağı olarak işaretlenir.
    // Sayı ve can güvenliği uyarıları modelden değil, sunucunun kendi kontrolünden gelir.
    const checked = {
      ...briefing,
      numbersToCheck: numbersMissingFromSource([briefing.status, briefing.problem, briefing.action], [source], {
        locale: parsed.data.locale ?? "tr",
        sourceLocale: parsed.data.locale ?? "tr",
      }),
      safetyHazards: [],
      ...(safetyDefect ? { safetyDefect } : {}),
      calculations,
      modelCalculations,
    };
    return NextResponse.json(markAiDraft(checked, provider.id));
  } catch (err) {
    return NextResponse.json({ error: await publicErrorText(err, "api.err.aiProviderFailed") }, { status: 502 });
  }
}
