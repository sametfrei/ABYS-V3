import { getDb, migrate } from "@/lib/db/client";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  matchTotp,
  mfaEncryptionKey,
  normalizeRecoveryCode,
  openMfaSecret,
  sealMfaSecret,
} from "@/lib/auth/totp";

/** Kullanıcının iki adımlı doğrulama (TOTP) kaydı. Sır yalnızca şifreli saklanır. */
export class MfaKeyMissingError extends Error {
  constructor() {
    super("İki adımlı doğrulama için ABYS_MFA_ENCRYPTION_KEY tanımlı değil.");
    this.name = "MfaKeyMissingError";
  }
}

function requireKey(): Buffer {
  const key = mfaEncryptionKey();
  if (!key) throw new MfaKeyMissingError();
  return key;
}

export async function isMfaEnabled(orgId: string, userId: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query(
    "SELECT 1 FROM user_mfa WHERE user_id = $1 AND org_id = $2 AND enabled_at IS NOT NULL",
    [userId, orgId]
  );
  return r.rows.length > 0;
}

/** Yeni (henüz etkin olmayan) sır üretir; etkin kaydın üstüne yazmaz → null. */
export async function beginMfaSetup(orgId: string, userId: string): Promise<string | null> {
  const key = requireKey();
  await migrate();
  const secret = generateTotpSecret();
  const r = await getDb().query(
    `INSERT INTO user_mfa (user_id, org_id, secret) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET secret = EXCLUDED.secret, last_step = 0, created_at = now()
       WHERE user_mfa.enabled_at IS NULL
     RETURNING user_id`,
    [userId, orgId, sealMfaSecret(secret, userId, key)]
  );
  return r.rows.length > 0 ? secret : null;
}

async function matchStoredCode(
  orgId: string,
  userId: string,
  code: string,
  enabled: boolean
): Promise<{ step: number; sealed: string } | null> {
  const key = requireKey();
  await migrate();
  const r = await getDb().query<{ secret: string }>(
    `SELECT secret FROM user_mfa WHERE user_id = $1 AND org_id = $2 AND (enabled_at IS NOT NULL) = $3`,
    [userId, orgId, enabled]
  );
  const sealed = r.rows[0]?.secret;
  if (!sealed) return null;
  let secret: string;
  try {
    secret = openMfaSecret(sealed, userId, key);
  } catch {
    // Anahtar değiştirilmiş: kod doğrulanamaz ama kurtarma kodu çalışmaya devam eder.
    console.error("[mfa] kayıtlı sır çözülemedi; ABYS_MFA_ENCRYPTION_KEY değişmiş olabilir.");
    return null;
  }
  const step = matchTotp(secret, code.replace(/\s/g, ""));
  return step === null ? null : { step, sealed };
}

/** İlk kodu doğrulayıp etkinleştirir; kurtarma kodlarını yalnızca bir kez döndürür. */
export async function enableMfa(orgId: string, userId: string, code: string): Promise<string[] | null> {
  const match = await matchStoredCode(orgId, userId, code, false);
  if (!match) return null;
  const recovery = generateRecoveryCodes();
  const r = await getDb().query(
    `UPDATE user_mfa SET enabled_at = now(), last_step = $3, recovery_hashes = $4::jsonb
      WHERE user_id = $1 AND org_id = $2 AND enabled_at IS NULL AND secret = $5 RETURNING user_id`,
    [userId, orgId, match.step, JSON.stringify(recovery.map(hashRecoveryCode)), match.sealed]
  );
  return r.rows.length > 0 ? recovery : null;
}

/** TOTP veya kurtarma kodunu TÜKETİR: aynı kod ikinci kez kabul edilmez. */
export async function consumeMfaCode(orgId: string, userId: string, code: string): Promise<"totp" | "recovery" | null> {
  const match = await matchStoredCode(orgId, userId, code, true);
  if (match) {
    const r = await getDb().query(
      `UPDATE user_mfa SET last_step = $3
        WHERE user_id = $1 AND org_id = $2 AND enabled_at IS NOT NULL AND last_step < $3 RETURNING user_id`,
      [userId, orgId, match.step]
    );
    return r.rows.length > 0 ? "totp" : null;
  }
  if (normalizeRecoveryCode(code).length !== 16) return null;
  const hash = hashRecoveryCode(code);
  const r = await getDb().query(
    `UPDATE user_mfa SET recovery_hashes = recovery_hashes - $3::text
      WHERE user_id = $1 AND org_id = $2 AND enabled_at IS NOT NULL
        AND recovery_hashes @> to_jsonb($3::text) RETURNING user_id`,
    [userId, orgId, hash]
  );
  return r.rows.length > 0 ? "recovery" : null;
}

export async function removeMfa(orgId: string, userId: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query("DELETE FROM user_mfa WHERE user_id = $1 AND org_id = $2 RETURNING user_id", [userId, orgId]);
  return r.rows.length > 0;
}
