import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, parseLocale, t, type Locale, type ShellKey } from "@/lib/i18n";
import { localizedPermissionError, type Permission } from "@/lib/auth/permissions";
import type { RateVerdict } from "@/lib/rate-limit";
import { localizeServerMessage } from "@/lib/server-messages";
import { logSafeServerError } from "@/lib/server-diagnostics";

function cookieFromHeader(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

/** İstek çerezinden arayüz dilini çözer; varsayılan Türkçedir. */
export function requestLocale(req?: Request): Locale {
  if (!req) return parseLocale(undefined);
  const value =
    (req as NextRequest).cookies?.get?.(LOCALE_COOKIE)?.value ??
    cookieFromHeader(req.headers?.get?.("cookie") ?? null, LOCALE_COOKIE);
  return parseLocale(value);
}

/** Kullanıcıya görünen API hatalarını `abys_lang` çerezine göre döndürür. */
export function localizedError(
  req: Request,
  key: ShellKey,
  status: number,
  init?: { headers?: Record<string, string> }
): NextResponse {
  return NextResponse.json(
    { error: t(requestLocale(req), key) },
    { status, headers: init?.headers }
  );
}

/** Parametreli (ör. sayı/ad içeren) hata mesajları için aynı yardımcı. */
export function localizedErrorWith(
  req: Request,
  key: ShellKey,
  status: number,
  params: Record<string, string | number>
): NextResponse {
  return NextResponse.json(
    { error: t(requestLocale(req), key, params) },
    { status }
  );
}

/**
 * İstek parametresi almayan route handler'lar için: dili `abys_lang`
 * çerezinden okuyup yerelleştirilmiş hata döndürür.
 */
export async function localizedErrorFromCookies(
  key: ShellKey,
  status: number,
  init?: { headers?: Record<string, string> }
): Promise<NextResponse> {
  const store = await cookies();
  const locale = parseLocale(store.get(LOCALE_COOKIE)?.value);
  return NextResponse.json({ error: t(locale, key) }, { status, headers: init?.headers });
}

/**
 * Tek sunucu tarafı locale çözücüsü: önce verilen isteğin `abys_lang` çerezi,
 * yoksa Next istek bağlamının çerezi. İstek bağlamı yoksa (ör. bağlam dışı
 * çağrı) hata fırlatmaz; eksik/geçersiz değerde varsayılan Türkçedir.
 */
export async function resolveServerLocale(req?: Request): Promise<Locale> {
  if (req) {
    const value =
      (req as NextRequest).cookies?.get?.(LOCALE_COOKIE)?.value ??
      cookieFromHeader(req.headers?.get?.("cookie") ?? null, LOCALE_COOKIE);
    if (value !== undefined) return parseLocale(value);
  }
  try {
    const store = await cookies();
    return parseLocale(store?.get?.(LOCALE_COOKIE)?.value);
  } catch {
    return parseLocale(undefined);
  }
}

/** Yetki reddi (403): gövde `{ error }`; metin dil çerezine göre TR/EN. */
export async function permissionDenied(permission: Permission, req?: Request): Promise<NextResponse> {
  const locale = await resolveServerLocale(req);
  return NextResponse.json({ error: localizedPermissionError(permission, locale) }, { status: 403 });
}

/**
 * Yanıt gövdesi `error` dışında makine alanları (`reason`, `code` …) taşıyan
 * yerlerde yalnızca yerelleştirilmiş metni üretir; gövde biçimi korunur.
 */
export async function apiErrorText(
  key: ShellKey,
  params?: Record<string, string | number>,
  req?: Request
): Promise<string> {
  return t(await resolveServerLocale(req), key, params);
}

/** Hız sınırı reddinin kullanıcı metni: `messageKey` varsa TR/EN, yoksa mevcut metin. */
export async function rateLimitText(verdict: RateVerdict, req?: Request): Promise<string | undefined> {
  if (!verdict.messageKey) return verdict.message;
  return t(await resolveServerLocale(req), verdict.messageKey, verdict.messageParams);
}

/**
 * Yakalanan hatanın istemciye gidecek metni. Yalnızca katalogdaki bilinen
 * sunucu mesajları (alan/doğrulama) TR/EN olarak döner; bilinmeyen mesaj
 * (altyapı, kütüphane, sağlayıcı, SQL …) istemciye gitmez — yerine
 * `fallbackKey` metni döner ve ayrıntı yalnızca sunucu günlüğüne yazılır.
 */
export async function publicErrorText(err: unknown, fallbackKey: ShellKey, req?: Request): Promise<string> {
  const locale = await resolveServerLocale(req);
  const message = err instanceof Error ? err.message : undefined;
  const known = message ? localizeServerMessage(message, locale) : null;
  if (known !== null) return known;
  logSafeServerError("api", err, fallbackKey);
  return t(locale, fallbackKey);
}

/** Değer olarak taşınan mesaj (ör. zod issue): katalogdaysa çevrilir, değilse aynen kalır. */
export async function localizedServerText(message: string, req?: Request): Promise<string> {
  return localizeServerMessage(message, await resolveServerLocale(req)) ?? message;
}

/**
 * Kalıcı Bitrix24 senkron hata metninin istemci karşılığı: katalogdaki mesaj
 * istek dilinde, bilinmeyen (eski kayıtlardaki ham sağlayıcı/SQL metni) → sabit yedek.
 */
export function publicBitrixMessage(message: string, locale: Locale): string {
  return localizeServerMessage(message, locale) ?? t(locale, "api.err.bitrixSyncFailed");
}
