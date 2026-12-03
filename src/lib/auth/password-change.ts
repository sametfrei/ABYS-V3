import { isKnownDemoPassword } from "@/lib/demo/tais/constants";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-policy";

/**
 * M8 — girişte zorunlu parola değişikliği kararı (sunucu tarafı).
 *
 * Eski "TAIS ABYS" kurulumlarında herkesçe bilinen demo parolasına sahip bir
 * yönetici hesabı kalmış olabilir. Hesabı kilitlemek yerine (meşru sahip de
 * aynı parolayı kullanıyor olabilir) giriş kabul edilir, ancak oturum
 * yalnızca parola değiştirmeye izin verir. Güncel politikanın altındaki
 * kısa parolalar da aynı yola girer.
 */

export const LEGACY_DEMO_PASSWORD_AUDIT_TYPE = "legacy_demo_password_forced_change";

export type PasswordChangeReason = "known_demo_password" | "below_policy_minimum";

/** Düz metin parola yalnızca bellekte değerlendirilir; hiçbir yere yazılmaz. */
export function passwordChangeReason(password: string): PasswordChangeReason | null {
  // Demo parola karşılaştırması uzunluktan bağımsız ve sabit zamanlıdır; her zaman çalışır.
  const known = isKnownDemoPassword(password);
  if (known) return "known_demo_password";
  if (password.length < MIN_PASSWORD_LENGTH) return "below_policy_minimum";
  return null;
}
