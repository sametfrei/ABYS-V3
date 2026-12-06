import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { parseBody } from "@/lib/validation";
import { getGovernancePolicy } from "@/lib/db/repos/governance-policy";
import { SESSION_COOKIE } from "@/lib/auth/core";
import {
  EXECUTION_INTENT_MODES,
  ExecutionIntentError,
  approveExecutionIntent,
  listExecutionIntents,
  prepareExecutionIntent,
} from "@/lib/db/repos/execution-intents";
import { localizedError, permissionDenied, publicErrorText } from "@/lib/api-i18n";

const payloadSchema = z
  .record(z.string(), z.unknown())
  .refine((payload) => JSON.stringify(payload).length <= 50_000, {
    message: "Yürütme yükü en fazla 50.000 karakter olabilir.",
  });

const postSchema = z.object({
  actionId: z.string().min(1).max(300),
  idempotencyKey: z
    .string()
    .min(8)
    .max(128)
    .regex(/^[A-Za-z0-9._:-]+$/, "Idempotency anahtarı yalnızca güvenli karakterler içermeli."),
  mode: z.enum(EXECUTION_INTENT_MODES),
  targetSystem: z.string().trim().max(200).optional(),
  summary: z.string().trim().min(1).max(2000),
  payload: payloadSchema.optional(),
});

const patchSchema = z.object({
  intentId: z.string().min(1).max(300),
});

async function intentErrorResponse(err: ExecutionIntentError) {
  const status = err.reason === "not_found" ? 404 : 409;
  return NextResponse.json(
    { error: await publicErrorText(err, "api.err.executionIntentFailed"), code: err.code, reason: err.reason },
    { status }
  );
}

/** Yürütme hazırlıkları — dış sistem çağrısı değil, insan onaylı niyet kaydı. */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  const actionId = req.nextUrl.searchParams.get("actionId") ?? undefined;
  if (actionId && actionId.length > 300) {
    return localizedError(req, "api.actions.invalidId", 400);
  }
  const [intents, policy] = await Promise.all([
    listExecutionIntents({ orgId: session.orgId, actionId }),
    getGovernancePolicy(session.orgId),
  ]);
  // Arayüz bilgilendirmesi: kural sunucuda onay transaction'ında uygulanır; burada yalnızca
  // oturum sahibinin hazırladığı kayıtlar işaretlenir (kullanıcı kimliği istemciye verilmez).
  return NextResponse.json({
    intents: intents.map((intent) => ({ ...intent, prepared_by_current_user: intent.prepared_by_id === session.userId })),
    fourEyesRequired: policy.fourEyesExecution,
  });
}

export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "record_decision")) {
    return await permissionDenied("record_decision");
  }
  const parsed = await parseBody(req, postSchema, { maxBytes: 64 * 1024 });
  if (!parsed.ok) return parsed.response;
  try {
    const result = await prepareExecutionIntent({
      orgId: session.orgId,
      actionId: parsed.data.actionId,
      idempotencyKey: parsed.data.idempotencyKey,
      mode: parsed.data.mode,
      targetSystem: parsed.data.targetSystem,
      summary: parsed.data.summary,
      payload: parsed.data.payload,
      actorId: session.userId,
      actorName: session.displayName,
    });
    return NextResponse.json(result, { status: result.created ? 201 : 200 });
  } catch (err) {
    if (err instanceof ExecutionIntentError) return intentErrorResponse(err);
    throw err;
  }
}

/** Hazırlanmış niyeti insan onayına sunar; dış çağrı yapmaz. */
export async function PATCH(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "record_decision")) {
    return await permissionDenied("record_decision");
  }
  const parsed = await parseBody(req, patchSchema, { maxBytes: 8 * 1024 });
  if (!parsed.ok) return parsed.response;
  try {
    const intent = await approveExecutionIntent({
      orgId: session.orgId,
      intentId: parsed.data.intentId,
      actorId: session.userId,
      actorName: session.displayName,
    });
    return NextResponse.json({ intent });
  } catch (err) {
    if (err instanceof ExecutionIntentError) return intentErrorResponse(err);
    throw err;
  }
}
