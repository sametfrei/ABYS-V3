import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionAllowingPasswordChange } from "@/lib/auth/core";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { PASSWORD_CHANGE_COOKIE } from "@/lib/auth/password-change-gate";

/**
 * Aktif oturum bilgisi — UI bunun üzerinden kim olduğunu öğrenir.
 * M8: parola değişikliği zorunlu oturumlarda `passwordChangeRequired: true`
 * döner; istemci kullanıcıyı /change-password ekranına yönlendirir.
 */
export async function GET() {
  const store = await cookies();
  const session = await getSessionAllowingPasswordChange(store.get(SESSION_COOKIE)?.value);
  const passwordChangeRequired = Boolean(session?.passwordChangeRequired);
  // Bayat işaret çerezi (oturum yok veya artık normal) kendini temizler.
  if (!passwordChangeRequired && store.get(PASSWORD_CHANGE_COOKIE)) {
    store.delete(PASSWORD_CHANGE_COOKIE);
  }
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({
    user: {
      displayName: session.displayName,
      role: session.role,
      orgId: session.orgId,
      orgCode: session.orgCode,
      orgName: session.orgName,
      sectorId: session.sectorId,
    },
    passwordChangeRequired,
    ...(session.mfaEnrollmentRequired ? { mfaEnrollmentRequired: true } : {}),
  });
}
