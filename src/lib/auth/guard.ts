import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  getSessionAllowingPasswordChange,
  SESSION_COOKIE,
  type SessionInfo,
} from "./core";
import { MFA_SETUP_PATH } from "./mfa-policy";
import { CHANGE_PASSWORD_PATH } from "./password-change-gate";

/**
 * Sunucu taraflı oturum kapıları.
 *
 * `getSession` yalnızca çerezdeki opak kimliği değil, sunucudaki oturum
 * kaydını, kullanıcı durumunu ve sona erme zamanını da doğrular. Bu yüzden
 * süresi dolmuş veya geçersiz çerezler de login'e yönlendirilir.
 * M8: parola değişikliği zorunlu oturumlar /change-password'e yönlendirilir.
 */
async function readSessionFromCookies(): Promise<SessionInfo | null> {
  const store = await cookies();
  return getSessionAllowingPasswordChange(store.get(SESSION_COOKIE)?.value);
}

/** Tam yetkili oturum; parola değişikliği bekleyen oturumlar için null. */
export async function getSessionFromCookies(): Promise<SessionInfo | null> {
  const session = await readSessionFromCookies();
  return session && !session.passwordChangeRequired && !session.mfaEnrollmentRequired ? session : null;
}

/**
 * Korumalı sayfalar için: geçerli oturum yoksa /login'e, parola değişikliği
 * zorunluysa /change-password'e yönlendirir.
 */
export async function requireSession(): Promise<SessionInfo> {
  const session = await readSessionFromCookies();
  if (!session) redirect("/login");
  if (session.passwordChangeRequired) redirect(CHANGE_PASSWORD_PATH);
  if (session.mfaEnrollmentRequired) redirect(MFA_SETUP_PATH);
  return session;
}

/** /change-password sayfası için: zorunluluk bekleyen oturumu da döndürür. */
export async function requireSessionAllowingPasswordChange(): Promise<SessionInfo> {
  const session = await readSessionFromCookies();
  if (!session) redirect("/login");
  return session;
}

/** Login/kök sayfalar için: geçerli oturum varsa /dashboard'a yönlendirir. */
export async function redirectIfAuthenticated(): Promise<void> {
  const session = await readSessionFromCookies();
  if (!session) return;
  redirect(
    session.passwordChangeRequired ? CHANGE_PASSWORD_PATH : session.mfaEnrollmentRequired ? MFA_SETUP_PATH : "/dashboard"
  );
}
