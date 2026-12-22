import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-mfa-test-${process.pid}-${randomUUID()}`);
process.env.AUTH_COOKIE_SECURE = "false";
process.env.ABYS_MFA_ENCRYPTION_KEY = "ab".repeat(32);

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const login = (await import("../src/app/api/auth/login/route")).POST;
const mfa = await import("../src/app/api/auth/mfa/route");
const { PATCH } = await import("../src/app/api/users/[id]/route");
const { getSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { getDb, migrate } = await import("../src/lib/db/client");
const { totpCode, totpStep } = await import("../src/lib/auth/totp");
const { resetRateLimits } = await import("../src/lib/rate-limit");
const { reserveAttempt } = await import("../src/lib/auth/shared-throttle");

const PASSWORD = "mfa-test-parola-123";
const post = (url: string, body: unknown, method = "POST") =>
  new NextRequest(`http://127.0.0.1${url}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const signIn = (email: string, code?: string) => login(post("/api/auth/login", { email, password: PASSWORD, code }));
const setMfa = (body: unknown) => mfa.POST(post("/api/auth/mfa", body));

async function enroll(email: string) {
  await signIn(email);
  const { secret } = await (await setMfa({ action: "setup", password: PASSWORD })).json();
  const res = await setMfa({ action: "enable", code: totpCode(secret, totpStep() - 1) });
  expect(res.status).toBe(200);
  return { secret: secret as string, recovery: (await res.json()).recoveryCodes as string[] };
}

beforeAll(async () => {
  await migrate();
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ('o1', 'Org', 'other')");
  for (const [id, role] of [["ana", "analyst"], ["own", "owner"], ["two", "analyst"], ["adm", "sys_admin"]]) {
    await getDb().query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, 'o1', $2, $1, $3, $4)",
      [id, `${id}@example.test`, role, hashPassword(PASSWORD)]
    );
  }
});
beforeEach(async () => {
  delete process.env.ABYS_REQUIRE_ADMIN_MFA;
  jar.clear();
  resetRateLimits();
  await getDb().query("DELETE FROM auth_throttle");
});
afterAll(async () => {
  await getDb().close();
});

describe("iki adımlı doğrulama", () => {
  it("kurulum parola ister; açıldıktan sonra parola tek başına oturum açmaz, kod bir kez geçer", async () => {
    await signIn("ana@example.test");
    expect((await setMfa({ action: "setup", password: "yanlis" })).status).toBe(400);
    const { secret, recovery } = await enroll("ana@example.test");
    const row = await getDb().query<{ secret: string; recovery_hashes: string[] }>("SELECT * FROM user_mfa WHERE user_id = 'ana'");
    expect(row.rows[0]!.secret).not.toContain(secret);
    expect(JSON.stringify(row.rows[0]!.recovery_hashes)).not.toContain(recovery[0]!);

    jar.clear();
    const asked = await signIn("ana@example.test");
    expect(asked.status).toBe(401);
    expect((await asked.json()).mfaRequired).toBe(true);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect((await signIn("ana@example.test", "000000")).status).toBe(401);

    const code = totpCode(secret, totpStep());
    expect((await signIn("ana@example.test", code)).status).toBe(200);
    expect(await getSession(jar.get(SESSION_COOKIE))).not.toBeNull();
    // Tekrar kullanım (araya girme) reddedilir.
    expect((await signIn("ana@example.test", code)).status).toBe(401);
    // Kurtarma kodu bir kez geçer.
    expect((await signIn("ana@example.test", recovery[0])).status).toBe(200);
    expect((await signIn("ana@example.test", recovery[0])).status).toBe(401);
  });

  it("etkin kaydın üstüne yeni kurulum yazılamaz; kapatmak parola ve kod ister", async () => {
    const { recovery } = await enroll("two@example.test");
    expect((await setMfa({ action: "setup", password: PASSWORD })).status).toBe(409);
    expect((await setMfa({ action: "disable", password: PASSWORD, code: "000000" })).status).toBe(400);
    expect((await setMfa({ action: "disable", password: "yanlis", code: recovery[0] })).status).toBe(400);
    expect((await setMfa({ action: "disable", password: PASSWORD, code: recovery[0] })).status).toBe(200);
    jar.clear();
    expect((await signIn("two@example.test")).status).toBe(200);
  });

  it("zorunluysa yönetici kurulum yapana kadar korumalı uçlara erişemez", async () => {
    process.env.ABYS_REQUIRE_ADMIN_MFA = "1";
    const res = await signIn("own@example.test");
    expect((await res.json()).mfaEnrollmentRequired).toBe(true);
    expect(await getSession(jar.get(SESSION_COOKIE))).toBeNull();
    await enroll("own@example.test");
    expect((await getSession(jar.get(SESSION_COOKIE)))?.userId).toBe("own");
  });

  it("yönetici, telefonunu kaybeden kullanıcının kaydını sıfırlayabilir", async () => {
    await enroll("two@example.test");
    jar.clear();
    await signIn("adm@example.test");
    const res = await PATCH(post("/api/users/two", { resetMfa: true }, "PATCH"), { params: Promise.resolve({ id: "two" }) });
    expect(res.status).toBe(200);
    jar.clear();
    expect((await signIn("two@example.test")).status).toBe(200);
  });

  it("parolayı bilen biri kodu sınırsız deneyemez; eşzamanlı denemeler ve yeniden başlatma sınırı aşmaz", async () => {
    const { secret } = await enroll("two@example.test");
    jar.clear();
    await getDb().query("DELETE FROM auth_throttle");
    const tries = await Promise.all(Array.from({ length: 12 }, () => signIn("two@example.test", "000000")));
    expect(tries.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
    resetRateLimits(); // süreç yeniden başlamış gibi
    expect((await signIn("two@example.test", totpCode(secret, totpStep()))).status).toBe(429);
  });

  it("şifreleme anahtarı değişirse giriş çökmez, kurtarma kodu çalışır", async () => {
    await getDb().query("DELETE FROM user_mfa WHERE user_id = 'two'");
    const { secret, recovery } = await enroll("two@example.test");
    const original = process.env.ABYS_MFA_ENCRYPTION_KEY;
    process.env.ABYS_MFA_ENCRYPTION_KEY = "cd".repeat(32);
    try {
      jar.clear();
      expect((await signIn("two@example.test", totpCode(secret, totpStep()))).status).toBe(401);
      expect((await signIn("two@example.test", recovery[0])).status).toBe(200);
    } finally {
      process.env.ABYS_MFA_ENCRYPTION_KEY = original;
    }
  });

  it("deneme sayacı pencere dolunca yeniden başlar", async () => {
    for (let i = 0; i < 3; i++) await reserveAttempt("k", 2);
    expect((await reserveAttempt("k", 2)).allowed).toBe(false);
    await getDb().query("UPDATE auth_throttle SET reset_at = now() - interval '1 second'");
    expect((await reserveAttempt("k", 2)).allowed).toBe(true);
  });
});
