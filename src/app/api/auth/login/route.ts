import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getDb, migrate } from "@/lib/db/client";
import {
  authCookieIsSecure,
  verifyPassword,
  createSession,
  SESSION_COOKIE,
} from "@/lib/auth/core";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import {
  LEGACY_DEMO_PASSWORD_AUDIT_TYPE,
  passwordChangeReason,
} from "@/lib/auth/password-change";
import { PASSWORD_CHANGE_COOKIE } from "@/lib/auth/password-change-gate";
import { checkLoginRate, recordLoginFailure, resetLoginRate } from "@/lib/rate-limit";
import { mfaRequiredForRole } from "@/lib/auth/mfa-policy";
import { clearAttempts, reserveAttempt } from "@/lib/auth/shared-throttle";
import { consumeMfaCode, isMfaEnabled } from "@/lib/db/repos/mfa";
import { parseBody } from "@/lib/validation";
import { LOCALE_COOKIE, parseLocale, t } from "@/lib/i18n";


// Sayı/nesne gibi yanlış tipli alanlar TypeError -> 500 yerine 400 üretir.
const loginBodySchema = z.object({
  email: z.string().max(254, "e-posta en fazla 254 karakter olmalı").optional(),
  password: z.string().max(200, "parola en fazla 200 karakter olmalı").optional(),
  code: z.string().max(40, "doğrulama kodu en fazla 40 karakter olmalı").optional(),
});

export async function POST(req: NextRequest) {
  const locale = parseLocale(req.cookies.get(LOCALE_COOKIE)?.value);
  const parsed = await parseBody(req, loginBodySchema);
  if (!parsed.ok) return parsed.response;

  const email = parsed.data.email?.trim().toLowerCase();
  // Parola KIRPILMAZ: politika boşlukları parolanın parçası sayar; trim
  // edilirse baş/son boşluklu parolalar hiç giriş yapamaz hale gelir.
  const password = parsed.data.password ?? "";
  if (!email || !password) {
    return NextResponse.json(
      { error: t(locale, "login.error.emailRequired") },
      { status: 400 }
    );
  }

  // Kaba kuvvet koruması: başarısız denemeler e-posta+IP ve IP bazında sınırlanır.
  const rate = checkLoginRate(req, email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: t(locale, "login.error.tooMany") },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec ?? 60) },
      }
    );
  }

  await migrate();
  // Kalıcı sayaç: yeniden başlatma, birden çok örnek ve eşzamanlı istekler sınırı aşamaz.
  const throttleKey = `login:${email}`;
  const shared = await reserveAttempt(throttleKey, 5);
  if (!shared.allowed) {
    return NextResponse.json(
      { error: t(locale, "login.error.tooMany") },
      { status: 429, headers: { "Retry-After": String(shared.retryAfterSec) } }
    );
  }
  const db = getDb();
  const r = await db.query<{
    id: string;
    org_id: string;
    password_hash: string;
    role: string;
    display_name: string;
  }>("SELECT id, org_id, password_hash, role, display_name FROM users WHERE email = $1 AND status = 'active'", [email]);
  const user = r.rows[0];

  // Zamanlama sızıntısını azalt: kullanıcı yoksa da sahte doğrulama yap.
  const ok = user ? verifyPassword(password, user.password_hash) : verifyPassword(password, "00:00");
  if (!user || !ok) {
    recordLoginFailure(req, email);
    return NextResponse.json(
      { error: t(locale, "login.error.invalid") },
      { status: 401 }
    );
  }

  const mfaEnabled = await isMfaEnabled(user.org_id, user.id);
  let mfaMethod: string | null = null;
  if (mfaEnabled) {
    const code = parsed.data.code?.trim();
    // Kod istenmesi sayacı sıfırlamaz: parolayı bilen biri sınırsız kod deneyemez.
    if (!code) return NextResponse.json({ error: t(locale, "mfa.codeRequired"), mfaRequired: true }, { status: 401 });
    mfaMethod = await consumeMfaCode(user.org_id, user.id, code);
    if (!mfaMethod) {
      recordLoginFailure(req, email);
      return NextResponse.json({ error: t(locale, "mfa.codeInvalid"), mfaRequired: true }, { status: 401 });
    }
  }

  resetLoginRate(req, email);
  await clearAttempts(throttleKey);
  // M8: bilinen demo parolası veya politika altı parola ile giriş kabul edilir,
  // ancak oturum yalnızca parola değiştirmeye izin verir (hesap kilitlenmez).
  const changeReason = passwordChangeReason(password);
  const passwordChangeRequired = changeReason !== null;
  const mfaEnrollmentRequired = !mfaEnabled && mfaRequiredForRole(user.role);
  const sessionId = await createSession(user.id, user.org_id, req.headers.get("user-agent"), {
    passwordChangeRequired,
    mfaEnrollmentRequired,
  });
  await recordAuditEvent({
    orgId: user.org_id,
    actor: user.display_name,
    type: "login",
    summary: `${email} giriş yaptı`,
    ...(mfaMethod ? { detail: `mfa=${mfaMethod}` } : {}),
  });
  if (changeReason) {
    await recordAuditEvent({
      orgId: user.org_id,
      actor: user.display_name,
      type: LEGACY_DEMO_PASSWORD_AUDIT_TYPE,
      summary: `${email} için parola değişikliği zorunlu kılındı`,
      detail: `reason=${changeReason}`,
    });
  }

  const store = await cookies();
  // İşaret çerezi yalnızca proxy'nin 403 kodu içindir; yetki kararı oturum kaydındadır.
  // Oturum çerezinden önce yazılır.
  if (passwordChangeRequired) {
    store.set(PASSWORD_CHANGE_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: authCookieIsSecure(),
      path: "/",
      maxAge: 60 * 60 * 12,
    });
  } else if (req.cookies.get(PASSWORD_CHANGE_COOKIE)) {
    store.set(PASSWORD_CHANGE_COOKIE, "", { path: "/", maxAge: 0 });
  }
  store.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: authCookieIsSecure(),
    path: "/",
    maxAge: 60 * 60 * 12,
  });

  return NextResponse.json({
    user: { displayName: user.display_name, role: user.role, email },
    passwordChangeRequired,
    ...(mfaEnrollmentRequired ? { mfaEnrollmentRequired } : {}),
  });
}
