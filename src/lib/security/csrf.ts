/**
 * CSRF savunması: durum değiştiren API isteklerinde Origin doğrulaması.
 *
 * Oturum çerezi SameSite=lax'tır; bu tek başına aynı-site (alt alan adı)
 * saldırılarına ve eski tarayıcılara karşı yeterli değildir. Bu modül ikinci
 * katmandır ve src/proxy.ts tarafından tüm /api/* isteklerinde çağrılır.
 *
 * Kurallar (sırasıyla):
 *  1. GET/HEAD/OPTIONS serbest (yan etkisiz olmalıdır).
 *  2. Makine uçları (imza / API anahtarı / uygulama token'ı ile doğrulanır,
 *     çerez kullanmaz) bu kontrolden muaftır: MACHINE_PATH_PREFIXES.
 *  3. Origin başlığı varsa:
 *     - "null" veya ayrıştırılamayan değer → red.
 *     - ABYS_TRUSTED_ORIGINS tanımlıysa YALNIZCA bu listedeki origin'ler kabul
 *       edilir (Host başlığına bakılmaz). Reverse proxy arkasında doğru yol budur.
 *     - Tanımlı değilse origin, sunucunun gördüğü origin ile birebir aynı olmalıdır
 *       (protokol + Host; ABYS_TRUST_PROXY=1 ise X-Forwarded-Proto/Host). Saldırgan
 *       sayfası kurbanın tarayıcısında Host'u değiştiremez; Host'u iç adrese çeviren
 *       bir proxy'de istekler reddedilir (güvenli tarafta kalır) ve liste
 *       tanımlanmalıdır.
 *  4. Origin yoksa Sec-Fetch-Site'a bakılır: cross-site/same-site → red;
 *     same-origin/none → kabul. İkisi de yoksa istek tarayıcıdan gelmiyordur
 *     (curl, sunucu-sunucu entegrasyonu); tarayıcı çerezi taşıyamayacağı için
 *     CSRF riski yoktur → kabul.
 */

export type CsrfReason = "origin_null" | "origin_invalid" | "origin_not_trusted" | "cross_site_fetch";
export type CsrfVerdict = { ok: true } | { ok: false; reason: CsrfReason; message: string };

export const MACHINE_PATH_PREFIXES = [
  "/api/webhook/",
  "/api/integration/events",
  "/api/integrations/bitrix24/events",
] as const;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

type Env = Record<string, string | undefined>;

function normalizeOrigin(value: string): string | null {
  try {
    const u = new URL(value);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** ABYS_TRUSTED_ORIGINS="https://abys.example.com,https://www.abys.example.com" */
export function trustedOrigins(env: Env = process.env): string[] {
  return (env.ABYS_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(normalizeOrigin)
    .filter((o): o is string => o !== null);
}

/** Sunucunun kendisini gördüğü origin (Host tabanlı; proxy başlıkları yalnızca açık güvenle). */
export function serverOrigin(url: URL, headers: Headers, env: Env = process.env): string | null {
  const flag = env.ABYS_TRUST_PROXY?.trim().toLowerCase();
  const trustProxy = flag === "1" || flag === "true";
  const fwdHost = trustProxy ? headers.get("x-forwarded-host")?.split(",")[0]?.trim() : undefined;
  const fwdProto = trustProxy ? headers.get("x-forwarded-proto")?.split(",")[0]?.trim() : undefined;
  const host = fwdHost || headers.get("host") || url.host;
  const proto = fwdProto ? `${fwdProto.replace(/:$/, "")}:` : url.protocol;
  return host ? normalizeOrigin(`${proto}//${host}`) : null;
}

export function checkCsrf(
  req: { method: string; url: URL; headers: Headers },
  env: Env = process.env
): CsrfVerdict {
  if (SAFE_METHODS.has(req.method.toUpperCase())) return { ok: true };
  const path = req.url.pathname;
  if (!path.startsWith("/api/")) return { ok: true };
  if (MACHINE_PATH_PREFIXES.some((p) => path.startsWith(p))) return { ok: true };

  const origin = req.headers.get("origin");
  if (origin !== null) {
    if (origin === "null") return { ok: false, reason: "origin_null", message: "İstek kaynağı (Origin) gizli; durum değiştiren istek reddedildi." };
    const normalized = normalizeOrigin(origin);
    if (!normalized) return { ok: false, reason: "origin_invalid", message: "İstek kaynağı (Origin) geçersiz." };
    const list = trustedOrigins(env);
    const allowed = list.length > 0 ? list.includes(normalized) : normalized === serverOrigin(req.url, req.headers, env);
    return allowed
      ? { ok: true }
      : { ok: false, reason: "origin_not_trusted", message: "Bu kaynaktan (Origin) gelen durum değiştiren isteklere izin verilmiyor." };
  }

  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    return { ok: false, reason: "cross_site_fetch", message: "Başka siteden gelen durum değiştiren istek reddedildi." };
  }
  return { ok: true };
}
