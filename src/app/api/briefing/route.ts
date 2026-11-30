import { NextRequest, NextResponse } from "next/server";
import { getActiveProvider } from "@/lib/ai/provider";
import { getLoggedProvider } from "@/lib/ai/instrumented";
import { getSector } from "@/lib/sectors";
import { getRole } from "@/lib/roles";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { enforceAiRate } from "@/lib/ai/rate";
import { checkAnonymousRate } from "@/lib/rate-limit";
import { isPublicDemoEnabled } from "@/lib/public-demo";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { localizedError } from "@/lib/api-i18n";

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
        { error: rate.message },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } }
      );
    }
  } else if (!hasPermission(session.role, "view_decisions")) {
    return NextResponse.json({ error: permissionError("view_decisions") }, { status: 403 });
  }
  if (session) {
    // Oturumlu AI çağrıları kurum başına dakikalık sınıra tabidir (maliyet/kota koruması).
    const limited = enforceAiRate(session.orgId, "briefing");
    if (limited) return limited;
  }
  let body: { companyName?: string; sectorId?: string; roleId?: string; realFindings?: string };
  try {
    body = await req.json();
  } catch {
    return localizedError(req, "api.common.invalidBody", 400);
  }

  // Yanlış tipli alanlar TypeError -> 500 yerine 400 üretmeli.
  const sector = getSector(
    session?.sectorId ?? (typeof body.sectorId === "string" ? body.sectorId : undefined)
  );
  const role = getRole(
    session?.role ?? (typeof body.roleId === "string" ? body.roleId : undefined)
  ) ?? (session ? {
    id: session.role,
    label: session.role,
    tagline: "",
    description: "",
    placeholder: "",
    focus: "Kurum kayıtları ve yönetim öncelikleri",
  } : undefined);
  const companyName =
    session?.orgName ??
    (typeof body.companyName === "string" ? body.companyName.trim() : undefined);

  if (!sector || !role || !companyName) {
    return localizedError(req, "api.briefing.missingProfile", 400);
  }

  try {
    const provider = session
      ? await getLoggedProvider({ orgId: session.orgId, actor: session.displayName })
      : await getActiveProvider();
    const briefing = await provider.generateDailyBriefing({
      companyName,
      sectorLabel: sector.label,
      roleLabel: role.label,
      roleFocus: role.focus,
      riskCategoryLabels: sector.riskCategories.map((r) => r.label),
      realFindings:
        typeof body.realFindings === "string" ? body.realFindings : undefined,
    });
    return NextResponse.json({ briefing });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
