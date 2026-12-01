import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("güvenli varsayılan HTTP başlıkları", () => {
  it("tüm yollar için çerçeveleme, MIME koklama ve base/object enjeksiyonu engellenir", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((rule) => rule.source === "/(.*)");
    const headers = Object.fromEntries((all?.headers ?? []).map((h) => [h.key, h.value]));
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    const csp = headers["Content-Security-Policy"] ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("object-src 'none'");
    // script-src nonce stratejisi olmadan eklenirse Next.js inline script'leri kırılır.
    expect(csp).not.toContain("script-src");
  });
});

describe("nonce tabanlı sayfa CSP'si (proxy)", async () => {
  const { buildContentSecurityPolicy, createNonce } = await import("../src/lib/security/csp");
  const { proxy, config } = await import("../src/proxy");
  const { NextRequest } = await import("next/server");

  it("üretimde script yalnızca nonce + strict-dynamic ile çalışır; unsafe-inline/eval yok", () => {
    const csp = buildContentSecurityPolicy("abc123", false);
    const scriptSrc = csp.split("; ").find((part) => part.startsWith("script-src")) ?? "";
    expect(scriptSrc).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(buildContentSecurityPolicy("x", true)).toContain("'unsafe-eval'");
  });

  it("her istek için farklı, tahmin edilemez nonce üretir ve yanıta CSP koyar", () => {
    const a = proxy(new NextRequest("http://localhost/dashboard"));
    const b = proxy(new NextRequest("http://localhost/dashboard"));
    const nonceOf = (value: string | null) => /'nonce-([^']+)'/.exec(value ?? "")?.[1];
    const na = nonceOf(a.headers.get("content-security-policy"));
    const nb = nonceOf(b.headers.get("content-security-policy"));
    expect(na).toBeTruthy();
    expect(na).not.toBe(nb);
    expect(new Set(Array.from({ length: 50 }, () => createNonce())).size).toBe(50);
  });

  it("sayfa CSP eşleyicisi API, statik dosya ve prefetch isteklerini dışlar; API ayrı eşleyiciyle (CSRF) girer", () => {
    expect(config.matcher[0]).toBe("/api/:path*");
    const matcher = config.matcher[1] as { source: string; missing: { key: string }[] };
    const pattern = new RegExp(`^${matcher.source}$`);
    expect(pattern.test("/dashboard/kpi")).toBe(true);
    expect(pattern.test("/api/health")).toBe(false);
    expect(pattern.test("/_next/static/chunks/app.js")).toBe(false);
    expect(matcher.missing.map((item) => item.key)).toContain("next-router-prefetch");
  });
});
