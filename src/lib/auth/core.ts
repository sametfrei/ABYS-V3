import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { getDb, migrate } from "@/lib/db/client";
import { bindRequestOrg } from "@/lib/db/org-scope";
import { SESSION_COOKIE_NAME } from "./password-change-gate";

/**
 * Kimlik doğrulama çekirdeği (Faz 2).
 * - Parolalar scrypt ile hash'lenir (salt'lı, timing-safe karşılaştırma).
 * - Oturumlar sunucu tarafında sessions tablosunda; çerezde yalnızca opak id.
 * - Tenant kuralı: org_id her zaman OTURUMDAN türetilir, istekten alınmaz.
 */

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 saat

/** Oturum çerez adı; route handler'lar ve sunucu kapıları aynı sabiti kullanır. */
export const SESSION_COOKIE = SESSION_COOKIE_NAME;

/**
 * Local desktop runtime is served over loopback HTTP, so its session cookie
 * must not be marked Secure. Hosted deployments keep the secure default
 * unless AUTH_COOKIE_SECURE is set explicitly.
 */
export function authCookieIsSecure(
  env: Partial<Pick<NodeJS.ProcessEnv, "AUTH_COOKIE_SECURE" | "NODE_ENV">> = process.env
): boolean {
  const configured = env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  if (configured === "true") return true;
  if (configured === "false") return false;
  return env.NODE_ENV === "production";
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/**
 * P0.9: oturum belirteci veritabanında yalnızca hash'i ile saklanır ("h:" + SHA-256).
 * Çerez ham belirteci taşır. Hash öncesi oluşturulmuş (ham kimlikli) oturumlar
 * süreleri dolana kadar geçerli kalır — migration gerekmez.
 */
const TOKEN_FORMAT = /^[0-9a-f]{64}$/;
function tokenDigest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
export function sessionStorageKey(token: string): string {
  return "h:" + tokenDigest(token);
}
/**
 * M8: parola değişikliği zorunlu oturumlar "p:" önekiyle saklanır (şema
 * değişikliği/migration gerekmez, sunucu yeniden başlasa da korunur).
 * `getSession` bu kayıtları döndürmez; yalnızca parola değiştirme, me ve
 * çıkış uçları `getSessionAllowingPasswordChange` ile görür.
 */
const PASSWORD_CHANGE_PREFIX = "p:";
export function passwordChangeStorageKey(token: string): string {
  return PASSWORD_CHANGE_PREFIX + tokenDigest(token);
}
/**
 * İki adımlı doğrulama kurması zorunlu yönetici oturumları "e:" önekiyle
 * saklanır; "p:" gibi `getSession` tarafından döndürülmez, yalnızca kurulum
 * ucu ve sayfası görür.
 */
const MFA_ENROLLMENT_PREFIX = "e:";
export function mfaEnrollmentStorageKey(token: string): string {
  return MFA_ENROLLMENT_PREFIX + tokenDigest(token);
}
/** Oturum listesinde gösterilen kimlik: asla kullanılabilir belirteç değildir. */
export function publicSessionId(storageId: string): string {
  return ["h:", PASSWORD_CHANGE_PREFIX, MFA_ENROLLMENT_PREFIX].some((prefix) => storageId.startsWith(prefix))
    ? storageId
    : sessionStorageKey(storageId);
}

export interface SessionInfo {
  userId: string;
  orgId: string;
  orgCode: string | null;
  orgName: string;
  sectorId: string;
  role: string;
  displayName: string;
  /** sessions.id değeri (hash'li veya eski ham kayıt); yalnızca sunucu içi kullanım. */
  storageId?: string;
  /** M8: true ise oturum yalnızca parola değiştirme/me/çıkış için kullanılabilir. */
  passwordChangeRequired?: boolean;
  /** true ise oturum yalnızca iki adımlı doğrulama kurulumu/me/çıkış için kullanılabilir. */
  mfaEnrollmentRequired?: boolean;
}

export async function createSession(
  userId: string,
  orgId: string,
  userAgent?: string | null,
  options: { passwordChangeRequired?: boolean; mfaEnrollmentRequired?: boolean } = {}
): Promise<string> {
  await migrate();
  const id = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const storageId = options.passwordChangeRequired
    ? passwordChangeStorageKey(id)
    : options.mfaEnrollmentRequired
      ? mfaEnrollmentStorageKey(id)
      : sessionStorageKey(id);
  await getDb().query(
    "INSERT INTO sessions (id, user_id, org_id, expires_at, user_agent) VALUES ($1, $2, $3, $4, $5)",
    [storageId, userId, orgId, expires, normalizeUserAgent(userAgent)]
  );
  return id;
}

/**
 * Zorunlu parola değişikliği tamamlanınca oturumu normale çevirir: "p:<hash>"
 * kaydı aynı hash ile "h:<hash>" olur, böylece çerez değişmeden geçerli kalır.
 * Rol ayrıca iki adımlı doğrulama gerektiriyorsa oturum önce o kuruluma geçer.
 */
export async function clearPasswordChangeRequirement(storageId: string, mfaEnrollmentRequired = false): Promise<void> {
  if (!storageId.startsWith(PASSWORD_CHANGE_PREFIX)) return;
  await renameSession(storageId, mfaEnrollmentRequired ? MFA_ENROLLMENT_PREFIX : "h:");
}

/** İki adımlı doğrulama kurulunca bekleyen oturumu normale çevirir. */
export async function clearMfaEnrollmentRequirement(storageId: string): Promise<void> {
  if (storageId.startsWith(MFA_ENROLLMENT_PREFIX)) await renameSession(storageId, "h:");
}

async function renameSession(storageId: string, prefix: string): Promise<void> {
  await migrate();
  await getDb().query("UPDATE sessions SET id = $2 WHERE id = $1", [storageId, prefix + storageId.slice(2)]);
}

/** User-Agent yalnızca cihaz ayırt etmek için saklanır; sınırlı ve normalize. */
function normalizeUserAgent(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, 300) : null;
}

/**
 * Geçerli oturumu döner; süresi dolmuşsa null (ve kaydı temizler).
 * M8: parola değişikliği zorunlu oturumlar için de null döner; böylece bu
 * yardımcıyı kullanan tüm korumalı uçlar varsayılan olarak erişimi reddeder.
 */
export async function getSession(sessionId: string | undefined): Promise<SessionInfo | null> {
  const session = await getSessionAllowingPasswordChange(sessionId);
  if (!session || session.passwordChangeRequired || session.mfaEnrollmentRequired) return null;
  return session;
}

/**
 * Parola değişikliği veya iki adımlı doğrulama kurulumu bekleyen oturumları da döndürür (`passwordChangeRequired`
 * işaretiyle). YALNIZCA parola değiştirme, me, çıkış ve sayfa kapıları kullanır.
 */
export async function getSessionAllowingPasswordChange(
  sessionId: string | undefined
): Promise<SessionInfo | null> {
  // Yalnızca ham belirteç biçimi kabul edilir; listeden görülen "h:" kimlikleri çerez olamaz.
  if (!sessionId || !TOKEN_FORMAT.test(sessionId)) return null;
  await migrate();
  const db = getDb();
  const r = await db.query<{
    storage_id: string;
    user_id: string;
    org_id: string;
    org_code: string | null;
    org_name: string;
    sector_id: string;
    role: string;
    display_name: string;
    expires_at: string;
  }>(
    `SELECT s.id AS storage_id, s.user_id, s.org_id, u.role, u.display_name, s.expires_at,
            o.code AS org_code, o.name AS org_name, o.sector_id
     FROM sessions s JOIN users u ON u.id = s.user_id
     JOIN organizations o ON o.id = s.org_id
     WHERE s.id IN ($1, $2, $3, $4) AND u.status = 'active' AND u.org_id = s.org_id
     ORDER BY (s.id = $1) DESC, (s.id = $2) DESC LIMIT 1`,
    [sessionStorageKey(sessionId), passwordChangeStorageKey(sessionId), sessionId, mfaEnrollmentStorageKey(sessionId)]
  );
  const row = r.rows[0];
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.query("DELETE FROM sessions WHERE id = $1", [row.storage_id]);
    return null;
  }
  bindRequestOrg(row.org_id);
  // Son görülme her istekte yazılmasın: yalnızca 5 dakikadan eskiyse güncelle.
  await db.query(
    "UPDATE sessions SET last_seen_at = now() WHERE id = $1 AND last_seen_at < now() - interval '5 minutes'",
    [row.storage_id]
  );
  return {
    userId: row.user_id,
    orgId: row.org_id,
    orgCode: row.org_code,
    orgName: row.org_name,
    sectorId: row.sector_id,
    role: row.role,
    displayName: row.display_name,
    storageId: row.storage_id,
    passwordChangeRequired: row.storage_id.startsWith(PASSWORD_CHANGE_PREFIX),
    mfaEnrollmentRequired: row.storage_id.startsWith(MFA_ENROLLMENT_PREFIX),
  };
}

export async function destroySession(sessionId: string): Promise<void> {
  await migrate();
  if (!TOKEN_FORMAT.test(sessionId)) return;
  await getDb().query("DELETE FROM sessions WHERE id IN ($1, $2, $3, $4)", [
    sessionStorageKey(sessionId),
    passwordChangeStorageKey(sessionId),
    sessionId,
    mfaEnrollmentStorageKey(sessionId),
  ]);
}
