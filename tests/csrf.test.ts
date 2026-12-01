import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { checkCsrf, serverOrigin, trustedOrigins } from "../src/lib/security/csrf";
import { proxy } from "../src/proxy";

const req = (method: string, url: string, headers: Record<string, string> = {}) => ({
  method,
  url: new URL(url),
  headers: new Headers(headers),
});
const APP = "http://127.0.0.1:3100";

describe("CSRF Origin doğrulaması", () => {
  it("GET/HEAD/OPTIONS ve sayfa yolları kontrol dışı", () => {
    expect(checkCsrf(req("GET", `${APP}/api/decisions`, { origin: "https://evil.example" }), {}).ok).toBe(true);
    expect(checkCsrf(req("OPTIONS", `${APP}/api/decisions`, { origin: "https://evil.example" }), {}).ok).toBe(true);
    expect(checkCsrf(req("POST", `${APP}/dashboard`, { origin: "https://evil.example" }), {}).ok).toBe(true);
  });

  it("aynı origin'den gelen POST kabul (yapılandırma yokken Host ile)", () => {
    expect(checkCsrf(req("POST", `${APP}/api/auth/login`, { origin: APP, host: "127.0.0.1:3100" }), {}).ok).toBe(true);
  });

  it("başka siteden gelen POST/PUT/PATCH/DELETE reddedilir", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
      const v = checkCsrf(req(m, `${APP}/api/sector-intel/focus`, { origin: "https://evil.example", host: "127.0.0.1:3100" }), {});
      expect(v.ok, m).toBe(false);
      if (!v.ok) expect(v.reason).toBe("origin_not_trusted");
    }
  });

  it("aynı ana makine farklı port veya protokol de başka origin sayılır", () => {
    expect(checkCsrf(req("POST", `${APP}/api/reports`, { origin: "http://127.0.0.1:9999", host: "127.0.0.1:3100" }), {}).ok).toBe(false);
    expect(checkCsrf(req("POST", `${APP}/api/reports`, { origin: "https://127.0.0.1:3100", host: "127.0.0.1:3100" }), {}).ok).toBe(false);
  });

  it("Origin: null ve geçersiz origin reddedilir", () => {
    const n = checkCsrf(req("POST", `${APP}/api/reports`, { origin: "null" }), {});
    expect(n.ok).toBe(false);
    if (!n.ok) expect(n.reason).toBe("origin_null");
    const bad = checkCsrf(req("POST", `${APP}/api/reports`, { origin: "javascript:alert(1)" }), {});
    expect(bad.ok).toBe(false);
  });

  it("Origin yokken Sec-Fetch-Site cross-site/same-site reddedilir; tarayıcı dışı istemci (başlık yok) kabul", () => {
    expect(checkCsrf(req("POST", `${APP}/api/reports`, { "sec-fetch-site": "cross-site" }), {}).ok).toBe(false);
    expect(checkCsrf(req("POST", `${APP}/api/reports`, { "sec-fetch-site": "same-site" }), {}).ok).toBe(false);
    expect(checkCsrf(req("POST", `${APP}/api/reports`, { "sec-fetch-site": "same-origin" }), {}).ok).toBe(true);
    expect(checkCsrf(req("POST", `${APP}/api/reports`), {}).ok).toBe(true);
  });

  it("makine uçları (imza / API anahtarı) muaf", () => {
    const evil = { origin: "https://evil.example" };
    expect(checkCsrf(req("POST", `${APP}/api/webhook/org1`, evil), {}).ok).toBe(true);
    expect(checkCsrf(req("POST", `${APP}/api/integration/events`, evil), {}).ok).toBe(true);
    expect(checkCsrf(req("POST", `${APP}/api/integrations/bitrix24/events?orgId=x`, evil), {}).ok).toBe(true);
  });

  it("ABYS_TRUSTED_ORIGINS tanımlıysa yalnızca liste geçerli; Host eşitliği yetmez", () => {
    const env = { ABYS_TRUSTED_ORIGINS: "https://abys.example.com, https://www.abys.example.com/ , bozuk" };
    expect(trustedOrigins(env)).toEqual(["https://abys.example.com", "https://www.abys.example.com"]);
    expect(checkCsrf(req("POST", "http://10.0.0.5:3000/api/reports", { origin: "https://abys.example.com", host: "10.0.0.5:3000" }), env).ok).toBe(true);
    // Host ile aynı origin ama listede değil → red
    expect(checkCsrf(req("POST", "http://10.0.0.5:3000/api/reports", { origin: "http://10.0.0.5:3000", host: "10.0.0.5:3000" }), env).ok).toBe(false);
  });

  it("X-Forwarded-* yalnızca ABYS_TRUST_PROXY=1 iken dikkate alınır", () => {
    const h = new Headers({ host: "10.0.0.5:3000", "x-forwarded-host": "abys.example.com", "x-forwarded-proto": "https" });
    const url = new URL("http://10.0.0.5:3000/api/reports");
    expect(serverOrigin(url, h, {})).toBe("http://10.0.0.5:3000");
    expect(serverOrigin(url, h, { ABYS_TRUST_PROXY: "1" })).toBe("https://abys.example.com");
    const r = { method: "POST", url, headers: new Headers({ ...Object.fromEntries(h), origin: "https://abys.example.com" }) };
    expect(checkCsrf(r, {}).ok).toBe(false);
    expect(checkCsrf(r, { ABYS_TRUST_PROXY: "1" }).ok).toBe(true);
    // Güvenilmeyen proxy başlığıyla saldırgan origin'i taklit edemez
    const spoof = { method: "POST", url, headers: new Headers({ host: "10.0.0.5:3000", "x-forwarded-host": "evil.example", origin: "https://evil.example" }) };
    expect(checkCsrf(spoof, {}).ok).toBe(false);
  });

  it("proxy, başka siteden gelen API POST'unu 403 ile durdurur; aynı origin'i geçirir", async () => {
    const blocked = proxy(new NextRequest(`${APP}/api/sector-intel/focus`, { method: "PUT", headers: { origin: "https://evil.example", host: "127.0.0.1:3100" } }));
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { reason: string }).reason).toBe("origin_not_trusted");
    const passed = proxy(new NextRequest(`${APP}/api/sector-intel/focus`, { method: "PUT", headers: { origin: APP, host: "127.0.0.1:3100" } }));
    expect(passed.status).toBe(200);
    expect(passed.headers.get("x-middleware-next")).toBe("1");
    expect(passed.headers.get("content-security-policy")).toBeNull();
  });
});
