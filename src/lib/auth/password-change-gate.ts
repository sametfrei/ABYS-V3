/**
 * M8 — zorunlu parola değişikliği kapısı (veritabanına dokunmayan, proxy'de
 * de kullanılabilen saf yardımcılar).
 *
 * Yetkili karar her zaman sunucudaki oturum kaydından verilir: zorunlu
 * değişiklik bekleyen oturumlar sessions tablosunda "p:" önekli kimlikle
 * tutulur ve `getSession` bunları hiç döndürmez (bkz. core.ts). Bu modüldeki
 * işaret çerezi yalnızca proxy'nin, korumalı API çağrılarına anlaşılır bir
 * 403 `password_change_required` yanıtı verebilmesi içindir; çerez silinse
 * veya taklit edilse bile erişim açılmaz (oturum yine reddedilir).
 */

export const SESSION_COOKIE_NAME = "abys_session";
export const PASSWORD_CHANGE_COOKIE = "abys_pw_change";
export const PASSWORD_CHANGE_REQUIRED_CODE = "password_change_required";
export const CHANGE_PASSWORD_PATH = "/change-password";

/**
 * Parola değişikliği beklerken de çalışması gereken API yolları:
 * kimlik uçları (login, logout, me, password, OIDC, bootstrap kendi
 * doğrulamasını yapar) ve oturumsuz sağlık kontrolü.
 */
export function isPasswordChangeExemptApiPath(pathname: string): boolean {
  return (
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/health" ||
    pathname.startsWith("/api/health/")
  );
}

/** Proxy kararı: oturum çerezi + işaret varsa korumalı API isteği 403 alır. */
export function apiBlockedByPasswordChange(input: {
  pathname: string;
  sessionCookie: string | undefined;
  marker: string | undefined;
}): boolean {
  if (!input.pathname.startsWith("/api/")) return false;
  if (!input.sessionCookie || input.marker !== "1") return false;
  return !isPasswordChangeExemptApiPath(input.pathname);
}
