import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { parseBody } from "@/lib/validation";
import { SESSION_COOKIE } from "@/lib/auth/core";
import {
  ACTION_STATUSES,
  ActionTransitionError,
  listActionEvents,
  listActions,
  transitionAction,
  updateActionPlan,
} from "@/lib/db/repos/actions";
import { localizedError } from "@/lib/api-i18n";

const patchSchema = z
  .object({
    actionId: z.string().min(1).max(300),
    status: z.enum(ACTION_STATUSES).optional(),
    progressNote: z.string().trim().max(20000).optional(),
    owner: z.string().trim().min(1).max(200).optional(),
    dueAt: z.string().datetime().optional(),
  })
  .superRefine((body, ctx) => {
    const planUpdate = body.owner !== undefined || body.dueAt !== undefined;
    if (planUpdate && (body.owner === undefined || body.dueAt === undefined)) {
      ctx.addIssue({ code: "custom", path: ["owner"], message: "Sorumlu ve bitiş tarihi birlikte gerekli." });
    }
    if (planUpdate && (body.status !== undefined || body.progressNote !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["status"], message: "Plan ve durum güncellemesi ayrı istekler olmalı." });
    }
    if (!planUpdate && !body.status && !body.progressNote) {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Durum, ilerleme notu veya plan güncellemesi gerekli.",
      });
    }
  });

/** Kurumun aksiyonları. Görüntüleme view_decisions izniyle. */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return NextResponse.json({ error: permissionError("view_decisions") }, { status: 403 });
  }
  const eventsFor = req.nextUrl.searchParams.get("eventsFor");
  if (eventsFor) {
    if (eventsFor.length > 300) {
      return localizedError(req, "api.actions.invalidId", 400);
    }
    const events = await listActionEvents(session.orgId, eventsFor);
    return NextResponse.json({ events });
  }
  const status = req.nextUrl.searchParams.get("status") ?? undefined;
  const actions = await listActions(session.orgId, status);
  return NextResponse.json({ actions });
}

/** Aksiyon ilerleme/durum güncelleme — record_decision izni (yürütme sorumlusu). */
export async function PATCH(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "record_decision")) {
    return NextResponse.json({ error: permissionError("record_decision") }, { status: 403 });
  }

  const parsed = await parseBody(req, patchSchema);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  try {
    if (body.owner !== undefined && body.dueAt !== undefined) {
      const plan = await updateActionPlan({
        orgId: session.orgId,
        actionId: body.actionId,
        owner: body.owner,
        dueAt: body.dueAt,
        actorId: session.userId,
        actorName: session.displayName,
      });
      return NextResponse.json({ ok: true, ...plan });
    }
    const transition = await transitionAction({
      orgId: session.orgId,
      actionId: body.actionId,
      status: body.status,
      progressNote: body.progressNote,
      actorId: session.userId,
      actorName: session.displayName,
    });
    return NextResponse.json({ ok: true, ...transition });
  } catch (err) {
    if (err instanceof ActionTransitionError) {
      const status =
        err.reason === "not_found"
          ? 404
          : err.reason === "decision_not_approved"
            ? 409
            : 409;
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          reason: err.reason,
          currentStatus: err.currentStatus ?? null,
          decisionState: err.decisionState ?? null,
        },
        { status }
      );
    }
    throw err;
  }
}
