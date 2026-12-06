import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { parseBody } from "@/lib/validation";
import { getGovernancePolicy, saveGovernancePolicy } from "@/lib/db/repos/governance-policy";

const putSchema = z
  .object({
    fourEyesExecution: z.boolean(),
    fourEyesKpiApproval: z.boolean(),
  })
  .strict();

/**
 * GET — kurumun onay yönetişimi politikası. Onaylayıcılar kuralı görebilsin diye
 * `view_decisions` yeterlidir; `canEdit` yalnızca politikayı değiştirebilen için true.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");
  const policy = await getGovernancePolicy(session.orgId);
  return NextResponse.json({ policy, canEdit: hasPermission(session.role, "manage_users") });
}

/**
 * PUT — politikayı değiştirir (kurum yöneticisi: `manage_users`). org_id yalnızca oturumdan;
 * her gerçek değişiklik önceki/sonraki değerle denetim kaydına yazılır.
 */
export async function PUT(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "manage_users")) return await permissionDenied("manage_users");
  const parsed = await parseBody(req, putSchema, { maxBytes: 2 * 1024 });
  if (!parsed.ok) return parsed.response;
  const { policy, changed } = await saveGovernancePolicy({
    orgId: session.orgId,
    actorId: session.userId,
    actorName: session.displayName,
    fourEyesExecution: parsed.data.fourEyesExecution,
    fourEyesKpiApproval: parsed.data.fourEyesKpiApproval,
  });
  return NextResponse.json({ policy, changed, canEdit: true });
}
