import { mfaEncryptionKey } from "./totp";

type Env = Record<string, string | undefined>;
export const MFA_SETUP_PATH = "/mfa-setup";

/** Şifreleme anahtarı olmayan kurulumda (ör. tek bilgisayarlık masaüstü) özellik kapalıdır. */
export function mfaAvailable(env: Env = process.env): boolean {
  return mfaEncryptionKey(env) !== null;
}

/**
 * Kullanıcı yönetebilen roller internete açık kurulumda iki adımlı doğrulama
 * kurmadan panele giremez. Varsayılan: genel adres (ABYS_TRUSTED_ORIGINS'te
 * https) tanımlıysa açık. ABYS_REQUIRE_ADMIN_MFA=1/0 ile açıkça belirlenebilir.
 */
export function mfaRequiredForRole(role: string, env: Env = process.env): boolean {
  if (role !== "owner" && role !== "sys_admin") return false;
  if (!mfaAvailable(env)) return false;
  const configured = env.ABYS_REQUIRE_ADMIN_MFA?.trim();
  if (configured === "1") return true;
  if (configured === "0") return false;
  return isPublicDeployment(env);
}

/** ABYS_TRUSTED_ORIGINS içinde loopback olmayan bir adres varsa kurulum ağa açıktır. */
export function isPublicDeployment(env: Env = process.env): boolean {
  return (env.ABYS_TRUSTED_ORIGINS ?? "").split(",").some((raw) => {
    try {
      const host = new URL(raw.trim()).hostname.replace(/^\[|\]$/g, "");
      return host !== "localhost" && host !== "127.0.0.1" && host !== "::1";
    } catch {
      return false;
    }
  });
}
