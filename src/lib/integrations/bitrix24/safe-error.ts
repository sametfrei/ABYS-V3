import { localizeServerMessage } from "@/lib/server-messages";
import { logSafeServerError } from "@/lib/server-diagnostics";

const BITRIX_ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

/**
 * Bitrix24 hata metni kalıcılaştırılır (çalıştırma kaydı, karantina, denetim) ve
 * API'de gösterilir; bu yüzden yalnızca katalogdaki sunucu mesajı veya doğrulanmış
 * Bitrix24 hata kodu taşınır. Sağlayıcının `error_description` metni, ağ/SQL
 * ayrıntısı ve URL (webhook sırrı içerebilir) yazılmaz; ham hata günlüğe de yazılmaz.
 */
export function safeBitrixErrorMessage(err: unknown, scope = "bitrix24"): string {
  if (err instanceof Error && localizeServerMessage(err.message, "tr") !== null) return err.message;
  const code = err && typeof err === "object" ? (err as { code?: unknown }).code : undefined;
  logSafeServerError(scope, err);
  if (typeof code === "string" && BITRIX_ERROR_CODE.test(code)) return `Bitrix24 API hatası (${code}).`;
  return "bilinmeyen hata";
}
