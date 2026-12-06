import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { parseBody } from "@/lib/validation";
import {
  ActionBlockerError,
  listBlockerHistory,
  listOpenBlockers,
  raiseBlocker,
  resolveBlocker,
} from "@/lib/db/repos/action-blockers";

const actionId = z.string().trim().min(1).max(300);
const postSchema = z
  .object({
    actionId,
    reason: z.string().trim().min(3).max(2000),
    needs: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
const patchSchema = z.object({ actionId, resolution: z.string().trim().min(3).max(2000) }).strict();

function errorResponse(req: NextRequest, err: unknown) {
  if (!(err instanceof ActionBlockerError)) throw err;
  if (err.reason === "not_found") return localizedError(req, "api.err.actionNotFound", 404);
  if (err.reason === "not_active") return localizedError(req, "api.err.blockerActionNotActive", 409);
  if (err.reason === "already_blocked") return localizedError(req, "api.err.blockerAlreadyOpen", 409);
  return localizedError(req, "api.err.blockerNotOpen", 409);
}

/**
 * GET — `?actionId=` verilirse o aksiyonun engel geçmişi, verilmezse kurumun açık engelleri.
 * Okuma `view_decisions`; `canEdit` aksiyonları güncelleyebilen (`record_decision`) için true.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");
  const canEdit = hasPermission(session.role, "record_decision");
  const id = req.nextUrl.searchParams.get("actionId");
  if (id !== null) {
    const parsed = actionId.safeParse(id);
    if (!parsed.success) return localizedError(req, "api.err.actionNotFound", 404);
    return NextResponse.json({ history: await listBlockerHistory(session.orgId, parsed.data), canEdit });
  }
  return NextResponse.json({ blockers: await listOpenBlockers(session.orgId), canEdit });
}

/** POST — engel bildirir (aksiyon güncelleme yetkisi: `record_decision`). */
export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "record_decision")) return await permissionDenied("record_decision");
  const parsed = await parseBody(req, postSchema, { maxBytes: 8 * 1024 });
  if (!parsed.ok) return parsed.response;
  try {
    const blocker = await raiseBlocker({
      orgId: session.orgId,
      actionId: parsed.data.actionId,
      reason: parsed.data.reason,
      needs: parsed.data.needs ? parsed.data.needs : null,
      actorId: session.userId,
      actorName: session.displayName,
    });
    return NextResponse.json({ blocker }, { status: 201 });
  } catch (err) {
    return errorResponse(req, err);
  }
}

/** PATCH — açık engeli çözüm notuyla kapatır. */
export async function PATCH(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "record_decision")) return await permissionDenied("record_decision");
  const parsed = await parseBody(req, patchSchema, { maxBytes: 8 * 1024 });
  if (!parsed.ok) return parsed.response;
  try {
    const blocker = await resolveBlocker({
      orgId: session.orgId,
      actionId: parsed.data.actionId,
      resolution: parsed.data.resolution,
      actorId: session.userId,
      actorName: session.displayName,
    });
    return NextResponse.json({ blocker });
  } catch (err) {
    return errorResponse(req, err);
  }
}
