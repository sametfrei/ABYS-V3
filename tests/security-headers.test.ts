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
