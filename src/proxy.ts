import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy, createNonce } from "@/lib/security/csp";
import { checkCsrf } from "@/lib/security/csrf";

/**
 * Her sayfa isteği için yeni nonce üretir ve nonce tabanlı CSP uygular.
 * Next.js nonce'u istek başlığındaki CSP'den çıkarır ve kendi script'lerine
 * ekler; bu yüzden sayfalar dinamik render edilir (bkz. app/layout.tsx).
 * Statik dosyalar ve prefetch istekleri hariçtir. /api isteklerinde CSP
 * dokunulmaz; yalnızca CSRF Origin kontrolü yapılır.
 */
export function proxy(request: NextRequest) {
  // API: durum değiştiren isteklerde Origin doğrulaması (bkz. lib/security/csrf.ts).
  if (request.nextUrl.pathname.startsWith("/api/")) {
    const verdict = checkCsrf({ method: request.method, url: request.nextUrl, headers: request.headers });
    if (!verdict.ok) {
      console.warn(`[csrf] reddedildi: ${request.method} ${request.nextUrl.pathname} (${verdict.reason})`);
      return NextResponse.json({ error: verdict.message, reason: verdict.reason }, { status: 403 });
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
