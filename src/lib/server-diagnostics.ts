import { randomUUID } from "node:crypto";

/**
 * Sunucu tarafı güvenli teşhis yardımcıları.
 *
 * `logSafeServerError` ham hata nesnesini, mesajını, yığınını veya rastgele
 * alanlarını ASLA günlüğe yazmaz: sağlayıcı/SQL/kimlik bilgisi içeren metinler
 * merkezi günlüklere sızmasın. Yalnızca güvenli sınıf adı, doğrulanmış makine
 * kodu, kapsam, yedek anahtar ve bir korelasyon kimliği yazılır.
 */

const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const SAFE_CODE = /^[A-Za-z0-9_.:-]{1,64}$/;

function safeName(err: unknown): string {
  if (err instanceof Error) {
    const name = err.name || err.constructor?.name || "Error";
    return SAFE_NAME.test(name) ? name : "Error";
  }
  return err === null ? "null" : typeof err;
}

function safeCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" && SAFE_CODE.test(code)) return code;
  if (typeof code === "number" && Number.isFinite(code)) return String(code);
  return undefined;
}

export interface SafeErrorLog {
  scope: string;
  errorClass: string;
  code?: string;
  fallbackKey?: string;
  correlationId: string;
}

/** Güvenli günlük kaydı alanlarını üretir (test edilebilir; yan etkisiz). */
export function safeErrorRecord(scope: string, err: unknown, fallbackKey?: string): SafeErrorLog {
  const record: SafeErrorLog = {
    scope: SAFE_CODE.test(scope) || /^[a-z0-9/_\-[\]]{1,80}$/i.test(scope) ? scope : "api",
    errorClass: safeName(err),
    correlationId: randomUUID(),
  };
  const code = safeCode(err);
  if (code) record.code = code;
  if (fallbackKey && SAFE_CODE.test(fallbackKey)) record.fallbackKey = fallbackKey;
  return record;
}

/**
 * İstemciye gösterilmeyen bir hatayı güvenli biçimde günlüğe yazar ve
 * korelasyon kimliğini döndürür. Mesaj/yığın/nesne alanları yazılmaz.
 */
export function logSafeServerError(scope: string, err: unknown, fallbackKey?: string): string {
  const record = safeErrorRecord(scope, err, fallbackKey);
  console.error("[abys] gizlenen hata", JSON.stringify(record));
  return record.correlationId;
}

/** Teşhis metni üst sınırı (konnektör çalıştırma geçmişi, yönetici testleri). */
export const DIAGNOSTIC_MAX_LENGTH = 300;

/**
 * Yetkili operatöre gösterilecek teşhis metnini temizler: yalnızca ilk satır
 * (yığın yok), URL kimlik bilgisi, sorgu/anahtar=değer sırları, Authorization
 * başlıkları, Bearer/Basic değerleri, bağlantı dizesi parolaları ve uzun
 * token benzeri diziler maskelenir; uzunluk sınırlanır.
 */
export function sanitizeDiagnosticText(text: string, maxLength = DIAGNOSTIC_MAX_LENGTH): string {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== "")?.trim() ?? "";
  const masked = firstLine
    // scheme://user:pass@host → scheme://[gizli]@host
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1[gizli]@")
    .replace(/\b(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key)\s*[:=]\s*[^\s,;]+(?:\s+[^\s,;]+)?/gi, "$1: [gizli]")
    .replace(/\b(Bearer|Basic|Digest)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [gizli]")
    .replace(
      /\b(password|passwd|pwd|secret|client_secret|token|access_token|refresh_token|api_key|apikey|key|auth|signature|sig)\s*[=:]\s*("[^"]*"|'[^']*'|[^\s&;,]+)/gi,
      "$1=[gizli]"
    )
    .replace(/[A-Za-z0-9_\-+/]{32,}={0,2}/g, "[gizli]");
  return masked.length > maxLength ? `${masked.slice(0, maxLength - 1)}…` : masked;
}
