import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { parseBody } from "@/lib/validation";
import { closeFollowup, createFollowup, listFollowups, loadBusinessPulse } from "@/lib/db/repos/business-pulse";
import { loadSourceSync } from "@/lib/db/repos/sales-facts";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { FINDING_KINDS, type FindingKind } from "@/lib/intelligence/business-pulse";

async function authorize(req: NextRequest, permission: Permission) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return { response: await localizedError(req, "api.auth.sessionRequired", 401) };
  if (!hasPermission(session.role, permission)) return { response: await permissionDenied(permission) };
  return { session };
}

/**
 * GET /api/business-pulse — ERP satış, ürün ve stok kayıtlarından günlük özet ve
 * para kaybettiren ürünler. org_id oturumdan gelir; dil modeli kullanılmaz.
 */
export async function GET(req: NextRequest) {
  const { session, response } = await authorize(req, "view_decisions");
  if (!session) return response;
  const loaded = await loadBusinessPulse(session.orgId);
  return NextResponse.json({
    source: loaded ? { name: loaded.source.salesName, hasProducts: loaded.source.productConfigId !== null, hasStock: loaded.source.inventoryConfigId !== null } : null,
    sync: loaded ? await loadSourceSync(session.orgId, loaded.source.salesConfigId) : null,
    reconciliation: loaded?.reconciliation ?? null,
    pulse: loaded?.pulse ?? null,
    followups: await listFollowups(session.orgId, loaded),
    canFollow: hasPermission(session.role, "record_decision"),
  });
}

/** POST — bulguyu takibe alır. Başlangıç ölçüsü istemciden değil sunucudaki hesaptan yazılır. */
export async function POST(req: NextRequest) {
  const { session, response } = await authorize(req, "record_decision");
  if (!session) return response;
  const parsed = await parseBody(req, z.object({
    kind: z.enum(FINDING_KINDS as [FindingKind, ...FindingKind[]]),
    productId: z.string().min(1).max(200),
    note: z.string().max(500).optional(),
  }));
  if (!parsed.ok) return parsed.response;
  const result = await createFollowup({ orgId: session.orgId, userId: session.userId, userName: session.displayName, ...parsed.data });
  if (!result) return localizedError(req, "api.businessPulse.findingGone", 409);
  if (result.created) {
    await recordAuditEvent({ orgId: session.orgId, actor: session.displayName, type: "insight_followup_created", summary: `Bulgu takibe alındı: ${parsed.data.kind}`, detail: result.id });
  }
  return NextResponse.json({ ok: true, created: result.created }, { status: result.created ? 201 : 200 });
}

/** PATCH — takibi kapatır; ölçüm kapanış gününde donar. */
export async function PATCH(req: NextRequest) {
  const { session, response } = await authorize(req, "record_decision");
  if (!session) return response;
  const parsed = await parseBody(req, z.object({ id: z.string().min(1).max(100) }));
  if (!parsed.ok) return parsed.response;
  if (!(await closeFollowup(session.orgId, parsed.data.id, session.displayName))) return localizedError(req, "api.businessPulse.followupMissing", 404);
  await recordAuditEvent({ orgId: session.orgId, actor: session.displayName, type: "insight_followup_closed", summary: "Bulgu takibi kapatıldı", detail: parsed.data.id });
  return NextResponse.json({ ok: true });
}
