import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { localizedError, requestLocale } from "@/lib/api-i18n";
import { t, type ShellKey } from "@/lib/i18n";
import { DEFAULT_AGGREGATION_GRANULARITY } from "@/lib/aggregation/period";
import { getConfirmedBusinessProfile } from "@/lib/db/repos/business-context";
import {
  approveStockDenominatorConfig,
  listConfigurableKpiStatuses,
  revokeStockDenominatorConfig,
  StockConfigError,
} from "@/lib/db/repos/kpi-denominator-config";

/**
 * Kesit paydalı KPI'lar için kurum tanımlı payda yapılandırması.
 *
 * GET  — kurumun onaylı paketindeki yapılandırılabilir KPI'lar, güncel tanım
 *        parmak izi ve yapılandırma durumu (eksik/bayat/geçerli).
 * POST — `{ action: "approve", config }` veya `{ action: "revoke", contractKey }`.
 *        Yalnızca `approve_kpi_definition` yetkisi; her işlem hash zincirli
 *        denetim kaydıdır. org_id yalnızca oturumdan gelir.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return NextResponse.json({ error: permissionError("view_decisions") }, { status: 403 });
  }
  const profile = await getConfirmedBusinessProfile(session.orgId);
  const items = await listConfigurableKpiStatuses(session.orgId, profile?.industryPackId ?? null);
  return NextResponse.json({ packId: profile?.industryPackId ?? null, granularity: DEFAULT_AGGREGATION_GRANULARITY, items });
}

export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "approve_kpi_definition")) {
    return NextResponse.json({ error: permissionError("approve_kpi_definition") }, { status: 403 });
  }
  let body: { action?: unknown; config?: unknown; contractKey?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: t(requestLocale(req), "kpiDenominator.invalidBody"), code: "invalid_schema" }, { status: 400 });
  }
  const actor = { id: session.userId, name: session.displayName, role: session.role };
  try {
    if (body.action === "approve") {
      const profile = await getConfirmedBusinessProfile(session.orgId);
      const result = await approveStockDenominatorConfig({
        orgId: session.orgId,
        activePackId: profile?.industryPackId ?? null,
        actor,
        raw: body.config,
      });
      return NextResponse.json(result, { status: 201 });
    }
    if (body.action === "revoke" && typeof body.contractKey === "string") {
      const result = await revokeStockDenominatorConfig({ orgId: session.orgId, actor, contractKey: body.contractKey });
      return NextResponse.json(result);
    }
    return NextResponse.json({ error: t(requestLocale(req), "kpiDenominator.invalidAction"), code: "invalid_schema" }, { status: 400 });
  } catch (error) {
    if (error instanceof StockConfigError) {
      return NextResponse.json(
        { error: t(requestLocale(req), `kpiDenominator.issue.${error.code}` as ShellKey), code: error.code },
        { status: 422 }
      );
    }
    throw error;
  }
}
