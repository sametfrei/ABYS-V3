import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import {
  clearMfaEnrollmentRequirement,
  getSessionAllowingPasswordChange,
  SESSION_COOKIE,
  verifyPassword,
  type SessionInfo,
} from "@/lib/auth/core";
import { mfaAvailable, mfaRequiredForRole } from "@/lib/auth/mfa-policy";
import { clearAttempts, reserveAttempt } from "@/lib/auth/shared-throttle";
import { otpauthUri } from "@/lib/auth/totp";
import { beginMfaSetup, consumeMfaCode, enableMfa, isMfaEnabled, removeMfa } from "@/lib/db/repos/mfa";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { parseBody } from "@/lib/validation";
import { localizedError } from "@/lib/api-i18n";

/**
 * /api/auth/mfa — oturum sahibinin kendi iki adımlı doğrulaması.
 * Kurulumu zorunlu (e:) oturumlar da kullanabilir; parola değişikliği bekleyen
 * oturum kullanamaz. Kurma ve kaldırma mevcut parolayı ister: çalınmış bir
 * oturum tek başına ikinci adımı ele geçiremez. Sır ve kodlar loglanmaz.
 */
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setup"), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal("enable"), code: z.string().min(1).max(40) }),
  z.object({ action: z.literal("disable"), password: z.string().min(1).max(200), code: z.string().min(1).max(40) }),
]);

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

async function currentSession(): Promise<SessionInfo | null> {
  const store = await cookies();
  const session = await getSessionAllowingPasswordChange(store.get(SESSION_COOKIE)?.value);
  return session && !session.passwordChangeRequired ? session : null;
}

export async function GET(req: NextRequest) {
  const session = await currentSession();
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  return NextResponse.json(
    {
      available: mfaAvailable(),
      enabled: await isMfaEnabled(session.orgId, session.userId),
      required: mfaRequiredForRole(session.role),
    },
    NO_STORE
  );
}

export async function POST(req: NextRequest) {
  const session = await currentSession();
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!mfaAvailable()) return localizedError(req, "mfa.unavailable", 503);

  const parsed = await parseBody(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;
  const { orgId, userId } = session;

  const throttleKey = `mfa:${userId}`;
  const rate = await reserveAttempt(throttleKey, 10);
  if (!rate.allowed) {
    return localizedError(req, "login.error.tooMany", 429, { headers: { "Retry-After": String(rate.retryAfterSec) } });
  }

  const r = await getDb().query<{ email: string; password_hash: string }>(
    "SELECT email, password_hash FROM users WHERE id = $1 AND org_id = $2 AND status = 'active'",
    [userId, orgId]
  );
  const user = r.rows[0];
  if (!user) return localizedError(req, "api.auth.userNotFound", 404);
  if (body.action !== "enable" && !verifyPassword(body.password, user.password_hash)) {
    return localizedError(req, "api.auth.currentPasswordInvalid", 400);
  }

  if (body.action === "setup") {
    const secret = await beginMfaSetup(orgId, userId);
    if (!secret) return localizedError(req, "mfa.alreadyEnabled", 409);
    return NextResponse.json({ secret, uri: otpauthUri(secret, user.email) }, NO_STORE);
  }

  if (body.action === "enable") {
    const recoveryCodes = await enableMfa(orgId, userId, body.code);
    if (!recoveryCodes) return localizedError(req, "mfa.codeInvalid", 400);
    // Yalnız parolayla açılmış diğer oturumlar ikinci adımı atlamış olur; kapatılır.
    await getDb().query("DELETE FROM sessions WHERE user_id = $1 AND org_id = $2 AND id <> $3", [
      userId,
      orgId,
      session.storageId,
    ]);
    if (session.storageId) await clearMfaEnrollmentRequirement(session.storageId);
    await clearAttempts(throttleKey);
    await recordAuditEvent({
      orgId,
      actor: session.displayName,
      type: "mfa_enabled",
      summary: `${session.displayName} iki adımlı doğrulamayı açtı`,
    });
    return NextResponse.json({ ok: true, recoveryCodes }, NO_STORE);
  }

  if (!(await consumeMfaCode(orgId, userId, body.code))) return localizedError(req, "mfa.codeInvalid", 400);
  await removeMfa(orgId, userId);
  await clearAttempts(throttleKey);
  await recordAuditEvent({
    orgId,
    actor: session.displayName,
    type: "mfa_disabled",
    summary: `${session.displayName} iki adımlı doğrulamayı kapattı`,
  });
  return NextResponse.json({ ok: true }, NO_STORE);
}
