import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * M8: eski TAIS ABYS kurulumlarında herkesçe bilinen demo parolasıyla kalan
 * hesaplar, ürünü kullanmadan önce parola değiştirmeye zorlanır (kilitlenmez).
 * Bilinen parolanın değeri hiçbir assertion mesajında/logda yazdırılmaz.
 */

process.env.ABYS_DB_DIR = path.join(
  os.tmpdir(),
  `abys-legacy-demo-password-test-${process.pid}-${randomUUID()}`
);
process.env.AUTH_COOKIE_SECURE = "false";
process.env.ABYS_TRUST_PROXY = "1";

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  const writes: Array<{ name: string; value: string; options?: Record<string, unknown> }> = [];
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string, options?: Record<string, unknown>) => {
        writes.push({ name, value, options });
        if (options?.maxAge === 0) store.delete(name);
        else store.set(name, value);
      },
      delete: (name: string) => {
        writes.push({ name, value: "", options: { deleted: true } });
        store.delete(name);
      },
    }),
    __store: store,
    __writes: writes,
  };
});

const nextHeaders = (await import("next/headers")) as unknown as {
  __store: Map<string, string>;
  __writes: Array<{ name: string; value: string; options?: Record<string, unknown> }>;
};
const { getDb, migrate } = await import("../src/lib/db/client");
const core = await import("../src/lib/auth/core");
const { SESSION_COOKIE, hashPassword, verifyPassword, createSession, getSession } = core;
const { TAIS_DEMO_PASSWORD, isKnownDemoPassword } = await import(
  "../src/lib/demo/tais/constants"
);
const gate = await import("../src/lib/auth/password-change-gate");
const { POST: login } = await import("../src/app/api/auth/login/route");
const { POST: changePassword } = await import("../src/app/api/auth/password/route");
const { GET: me } = await import("../src/app/api/auth/me/route");
const { POST: logout } = await import("../src/app/api/auth/logout/route");
const { GET: listSessions } = await import("../src/app/api/auth/sessions/route");
const { proxy } = await import("../src/proxy");
const { resetRateLimits } = await import("../src/lib/rate-limit");

const ORG = "org-legacy-demo";
const LEGACY_EMAIL = "legacy-admin@example.test";
const STRONG_EMAIL = "strong-user@example.test";
const SHORT_EMAIL = "short-user@example.test";
const STRONG_PASSWORD = "cok-guclu-bir-parola-2026";
const SHORT_PASSWORD = "kisa-123";
const NEW_PASSWORD = "yepyeni-guvenli-parola-77";
const APP = "http://127.0.0.1:3100";

function loginRequest(email: string, password: string, ip: string) {
  return new NextRequest(`${APP}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip, origin: APP },
    body: JSON.stringify({ email, password }),
  });
}

function passwordRequest(body: unknown) {
  return new NextRequest(`${APP}/api/auth/password`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP },
    body: JSON.stringify(body),
  });
}

function apiRequest(pathname: string, cookies: Record<string, string>) {
  return new NextRequest(`${APP}${pathname}`, {
    method: "GET",
    headers: {
      cookie: Object.entries(cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join("; "),
    },
  });
}

async function storageIdsFor(userId: string): Promise<string[]> {
  const r = await getDb().query<{ id: string }>(
    "SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at",
    [userId]
  );
  return r.rows.map((row) => row.id);
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, $3)", [
    ORG,
    "Legacy Demo Org",
    "other",
  ]);
  const insert =
    "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)";
  await db.query(insert, ["legacy-admin", ORG, LEGACY_EMAIL, "Eski Demo Yönetici", "ceo", hashPassword(TAIS_DEMO_PASSWORD)]);
  await db.query(insert, ["strong-user", ORG, STRONG_EMAIL, "Güçlü Kullanıcı", "ceo", hashPassword(STRONG_PASSWORD)]);
  await db.query(insert, ["short-user", ORG, SHORT_EMAIL, "Kısa Parola", "ceo", hashPassword(SHORT_PASSWORD)]);
});

afterAll(async () => {
  await getDb().close();
});

beforeEach(() => {
  resetRateLimits();
  nextHeaders.__store.clear();
  nextHeaders.__writes.length = 0;
});

describe("isKnownDemoPassword", () => {
  it("bilinen demo parolasını tanır, diğerlerini tanımaz", () => {
    expect(isKnownDemoPassword(TAIS_DEMO_PASSWORD)).toBe(true);
    expect(isKnownDemoPassword(`${TAIS_DEMO_PASSWORD} `)).toBe(false);
    expect(isKnownDemoPassword("")).toBe(false);
    expect(isKnownDemoPassword(STRONG_PASSWORD)).toBe(false);
  });
});

describe("M8: bilinen demo parolasıyla giriş → zorunlu parola değişikliği", () => {
  it("giriş kabul edilir ama oturum yalnızca parola değiştirmeye izin verir; değişiklik sonrası normal erişim döner", async () => {
    // Saldırganın/eski cihazın daha önce açılmış normal oturumu.
    const staleToken = await createSession("legacy-admin", ORG);
    expect(await getSession(staleToken)).not.toBeNull();

    const res = await login(loginRequest(LEGACY_EMAIL, TAIS_DEMO_PASSWORD, "203.0.113.20"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { passwordChangeRequired?: boolean };
    expect(body.passwordChangeRequired).toBe(true);
    expect(JSON.stringify(body)).not.toContain(TAIS_DEMO_PASSWORD);

    const token = nextHeaders.__store.get(SESSION_COOKIE);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(nextHeaders.__store.get(gate.PASSWORD_CHANGE_COOKIE)).toBe("1");
    // Oturum çerezi son yazılan çerezdir (mevcut login testleriyle uyumlu).
    expect(nextHeaders.__writes.at(-1)?.name).toBe(SESSION_COOKIE);

    // Bayrak veritabanında kalıcıdır (sunucu yeniden başlasa da korunur).
    const flaggedKey = core.passwordChangeStorageKey(token!);
    expect(await storageIdsFor("legacy-admin")).toContain(flaggedKey);

    // Ortak oturum yardımcısı zorunlu oturumu reddeder → tüm korumalı uçlar.
    expect(await getSession(token)).toBeNull();
    const allowing = await core.getSessionAllowingPasswordChange(token);
    expect(allowing?.passwordChangeRequired).toBe(true);
    expect(allowing?.userId).toBe("legacy-admin");

    // Korumalı route handler: oturum yok sayılır.
    const sessionsRes = await listSessions(apiRequest("/api/auth/sessions", {}));
    expect(sessionsRes.status).toBe(401);

    // Proxy: korumalı API 403 + password_change_required alır.
    const blocked = proxy(
      apiRequest("/api/decision-cases", {
        [SESSION_COOKIE]: token!,
        [gate.PASSWORD_CHANGE_COOKIE]: "1",
      })
    );
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { code?: string }).code).toBe("password_change_required");
    // İzin verilen kimlik uçları proxy'den geçer.
    for (const allowed of ["/api/auth/me", "/api/auth/password", "/api/auth/logout"]) {
      const pass = proxy(
        apiRequest(allowed, { [SESSION_COOKIE]: token!, [gate.PASSWORD_CHANGE_COOKIE]: "1" })
      );
      expect(pass.status, allowed).not.toBe(403);
    }

    // /api/auth/me zorunluluğu bildirir.
    const meRes = await me();
    expect(meRes.status).toBe(200);
    expect(((await meRes.json()) as { passwordChangeRequired?: boolean }).passwordChangeRequired).toBe(true);

    // Audit: olay kaydedilir, parola yazılmaz.
    const audit = await getDb().query<{ summary: string; detail: string | null }>(
      "SELECT summary, detail FROM audit_events WHERE org_id = $1 AND type = 'legacy_demo_password_forced_change'",
      [ORG]
    );
    expect(audit.rows.length).toBe(1);
    expect(audit.rows[0]?.detail).toBe("reason=known_demo_password");
    expect(JSON.stringify(audit.rows)).not.toContain(TAIS_DEMO_PASSWORD);

    // Demo parolasını yeniden ayarlamak mümkün değil (aynı parola kuralı da reddeder).
    const again = await changePassword(
      passwordRequest({ currentPassword: TAIS_DEMO_PASSWORD, newPassword: TAIS_DEMO_PASSWORD })
    );
    expect(again.status).toBe(400);

    // Zorunlu oturum /api/auth/password ile parolayı değiştirebilir.
    const changed = await changePassword(
      passwordRequest({ currentPassword: TAIS_DEMO_PASSWORD, newPassword: NEW_PASSWORD })
    );
    expect(changed.status).toBe(200);
    expect(nextHeaders.__store.has(gate.PASSWORD_CHANGE_COOKIE)).toBe(false);

    const stored = await getDb().query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = 'legacy-admin'"
    );
    expect(verifyPassword(NEW_PASSWORD, stored.rows[0]!.password_hash)).toBe(true);
    expect(verifyPassword(TAIS_DEMO_PASSWORD, stored.rows[0]!.password_hash)).toBe(false);

    // Aynı çerez artık tam yetkili; eski oturum iptal edildi.
    const normal = await getSession(token);
    expect(normal).not.toBeNull();
    expect(normal?.passwordChangeRequired).toBe(false);
    expect(await getSession(staleToken)).toBeNull();
    expect(await storageIdsFor("legacy-admin")).toEqual([core.sessionStorageKey(token!)]);
    expect((await listSessions(apiRequest("/api/auth/sessions", {}))).status).toBe(200);

    const completed = await getDb().query<{ detail: string | null }>(
      "SELECT detail FROM audit_events WHERE org_id = $1 AND type = 'legacy_demo_password_forced_change' ORDER BY created_at",
      [ORG]
    );
    expect(completed.rows.map((r) => r.detail)).toContain("status=completed");

    // Yeni parolayla giriş artık zorunluluk üretmez.
    nextHeaders.__store.clear();
    const relogin = await login(loginRequest(LEGACY_EMAIL, NEW_PASSWORD, "203.0.113.21"));
    expect(relogin.status).toBe(200);
    expect(((await relogin.json()) as { passwordChangeRequired?: boolean }).passwordChangeRequired).toBe(false);
    expect(await getSession(nextHeaders.__store.get(SESSION_COOKIE))).not.toBeNull();
  });

  it("çıkış zorunlu oturumu ve işaret çerezini siler", async () => {
    const token = await createSession("short-user", ORG, null, { passwordChangeRequired: true });
    nextHeaders.__store.set(SESSION_COOKIE, token);
    nextHeaders.__store.set(gate.PASSWORD_CHANGE_COOKIE, "1");
    const res = await logout();
    expect(res.status).toBe(200);
    expect(await core.getSessionAllowingPasswordChange(token)).toBeNull();
    expect(nextHeaders.__store.has(gate.PASSWORD_CHANGE_COOKIE)).toBe(false);
  });
});

describe("M8: diğer giriş durumları", () => {
  it("politika altı (kısa) parola ile giriş de zorunluluk üretir", async () => {
    const res = await login(loginRequest(SHORT_EMAIL, SHORT_PASSWORD, "203.0.113.30"));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { passwordChangeRequired?: boolean }).passwordChangeRequired).toBe(true);
    const token = nextHeaders.__store.get(SESSION_COOKIE);
    expect(await getSession(token)).toBeNull();
    const audit = await getDb().query<{ detail: string | null }>(
      "SELECT detail FROM audit_events WHERE org_id = $1 AND type = 'legacy_demo_password_forced_change' AND detail = 'reason=below_policy_minimum'",
      [ORG]
    );
    expect(audit.rows.length).toBeGreaterThan(0);
  });

  it("güçlü parola ile giriş etkilenmez; bayat işaret çerezi temizlenir", async () => {
    const res = await login(
      new NextRequest(`${APP}/api/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.40",
          cookie: `${gate.PASSWORD_CHANGE_COOKIE}=1`,
        },
        body: JSON.stringify({ email: STRONG_EMAIL, password: STRONG_PASSWORD }),
      })
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { passwordChangeRequired?: boolean }).passwordChangeRequired).toBe(false);
    const token = nextHeaders.__store.get(SESSION_COOKIE);
    const session = await getSession(token);
    expect(session?.userId).toBe("strong-user");
    expect(session?.passwordChangeRequired).toBe(false);
    expect(await storageIdsFor("strong-user")).toEqual([core.sessionStorageKey(token!)]);
    expect(nextHeaders.__writes.some((w) => w.name === gate.PASSWORD_CHANGE_COOKIE && w.options?.maxAge === 0)).toBe(true);
    expect(nextHeaders.__writes.at(-1)?.name).toBe(SESSION_COOKIE);

    // Proxy, işaret çerezi olmayan normal oturumu engellemez.
    const pass = proxy(apiRequest("/api/decision-cases", { [SESSION_COOKIE]: token! }));
    expect(pass.status).not.toBe(403);
  });

  it("parola değiştirme ucu bilinen demo parolasını yeni parola olarak reddeder", async () => {
    const token = await createSession("strong-user", ORG);
    nextHeaders.__store.set(SESSION_COOKIE, token);
    const res = await changePassword(
      passwordRequest({ currentPassword: STRONG_PASSWORD, newPassword: TAIS_DEMO_PASSWORD })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("demo");
    expect(JSON.stringify(body)).not.toContain(TAIS_DEMO_PASSWORD);
    const stored = await getDb().query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = 'strong-user'"
    );
    expect(verifyPassword(STRONG_PASSWORD, stored.rows[0]!.password_hash)).toBe(true);
  });

  it("proxy kararı: muaf yollar ve eksik çerezler", () => {
    const base = { sessionCookie: "x", marker: "1" };
    expect(gate.apiBlockedByPasswordChange({ ...base, pathname: "/api/decision-cases" })).toBe(true);
    expect(gate.apiBlockedByPasswordChange({ ...base, pathname: "/api/auth/login" })).toBe(false);
    expect(gate.apiBlockedByPasswordChange({ ...base, pathname: "/api/health" })).toBe(false);
    expect(gate.apiBlockedByPasswordChange({ ...base, pathname: "/dashboard" })).toBe(false);
    expect(gate.apiBlockedByPasswordChange({ pathname: "/api/kpi", sessionCookie: undefined, marker: "1" })).toBe(false);
    expect(gate.apiBlockedByPasswordChange({ pathname: "/api/kpi", sessionCookie: "x", marker: undefined })).toBe(false);
    expect(gate.SESSION_COOKIE_NAME).toBe(SESSION_COOKIE);
  });
});

describe("M8 — bilinen demo parolası hiçbir sunucu yolundan atanamaz", () => {
  it("serverPasswordSchema bilinen demo parolasını reddeder, güçlü parolayı kabul eder", async () => {
    const { serverPasswordSchema } = await import("../src/lib/auth/server-password-schema");
    const { TAIS_DEMO_PASSWORD } = await import("../src/lib/demo/tais/constants");
    expect(serverPasswordSchema.safeParse(TAIS_DEMO_PASSWORD).success).toBe(false);
    expect(serverPasswordSchema.safeParse("guclu-ve-uzun-bir-parola-42").success).toBe(true);
  });
});
