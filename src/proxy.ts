import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy, createNonce } from "@/lib/security/csp";
import { checkCsrf } from "@/lib/security/csrf";
import { strictTransportSecurity } from "@/lib/security/hsts";
import {
  apiBlockedByPasswordChange,
  PASSWORD_CHANGE_COOKIE,
  PASSWORD_CHANGE_REQUIRED_CODE,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/password-change-gate";
import { LOCALE_COOKIE, parseLocale, t } from "@/lib/i18n";

/**
 * Her sayfa isteği için yeni nonce üretir ve nonce tabanlı CSP uygular.
 * Next.js nonce'u istek başlığındaki CSP'den çıkarır ve kendi script'lerine
 * ekler; bu yüzden sayfalar dinamik render edilir (bkz. app/layout.tsx).
 * Statik dosyalar ve prefetch istekleri hariçtir. /api isteklerinde CSP
 * dokunulmaz; yalnızca CSRF Origin kontrolü yapılır.
 */
export function proxy(request: NextRequest) {
  const response = handle(request);
  const hsts = strictTransportSecurity();
  if (hsts) response.headers.set("Strict-Transport-Security", hsts);
  return response;
}

function handle(request: NextRequest): NextResponse {
  // API: durum değiştiren isteklerde Origin doğrulaması (bkz. lib/security/csrf.ts).
  if (request.nextUrl.pathname.startsWith("/api/")) {
    const verdict = checkCsrf({ method: request.method, url: request.nextUrl, headers: request.headers });
    if (!verdict.ok) {
      console.warn(`[csrf] reddedildi: ${request.method} ${request.nextUrl.pathname} (${verdict.reason})`);
      return NextResponse.json({ error: verdict.message, reason: verdict.reason }, { status: 403 });
    }
    // M8: parola değişikliği zorunlu oturum korumalı API'lere 403 + kod alır.
    // Yetkili kontrol yine getSession'dadır (zorunlu oturumu hiç döndürmez).
    if (
      apiBlockedByPasswordChange({
        pathname: request.nextUrl.pathname,
        sessionCookie: request.cookies.get(SESSION_COOKIE_NAME)?.value,
        marker: request.cookies.get(PASSWORD_CHANGE_COOKIE)?.value,
      })
    ) {
      const locale = parseLocale(request.cookies.get(LOCALE_COOKIE)?.value);
      return NextResponse.json(
        { error: t(locale, "pwChange.required"), code: PASSWORD_CHANGE_REQUIRED_CODE },
        { status: 403 }
      );
    }
    return NextResponse.next();
  }
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy(nonce, process.env.NODE_ENV === "development");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    "/api/:path*",
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
