import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Unlu mamuller işletmesi ilk kurulumdan itibaren kendi sektörünü seçebilir
 * ve eski /onboarding adresi artık veriyi atan sahte bir form göstermez.
 * İzole PGlite; ağ veya model çağrısı yok.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-food-setup-${process.pid}-${randomUUID()}`);
process.env.ABYS_MIGRATION_18_APPROVED = "true";
process.env.ABYS_BOOTSTRAP_TOKEN = "food-setup-test-token-".repeat(2);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { POST: bootstrap } = await import("../src/app/api/auth/bootstrap/route");
const { default: OnboardingPage } = await import("../src/app/onboarding/page");
const { SECTORS } = await import("../src/lib/sectors");
const { t } = await import("../src/lib/i18n");

async function redirectTarget(): Promise<string> {
  try {
    await OnboardingPage();
  } catch (err) {
    const digest = (err as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw err;
  }
  throw new Error("yönlendirme bekleniyordu");
}

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("unlu mamuller: ilk kurulumda sektör seçimi", () => {
  it("kurulum sektör listesi gıda/unlu mamulleri TR ve EN adıyla sunar", () => {
    const food = SECTORS.find((sector) => sector.id === "food");
    expect(food?.label).toBe("Gıda & Unlu Mamuller");
    expect(t("en", "settings.sector.food")).toBe("Food & Bakery");
    // Her kurulum sektörünün İngilizce adı vardır (EN arayüzde ham anahtar görünmez).
    for (const sector of SECTORS) expect(t("en", `settings.sector.${sector.id}`)).not.toContain("settings.sector");
  });

  it("bootstrap 'food' sektörüyle kurum oluşturur; bilinmeyen sektör reddedilir", async () => {
    const base = {
      token: process.env.ABYS_BOOTSTRAP_TOKEN,
      organizationName: "Sentetik Fırın AŞ",
      adminDisplayName: "Sentetik Yönetici",
      adminEmail: "admin@firin.example.test",
      password: "not-a-real-password-123",
      passwordConfirmation: "not-a-real-password-123",
    };
    const req = (sectorId: string) =>
      new NextRequest("http://localhost/api/auth/bootstrap", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.31" },
        body: JSON.stringify({ ...base, sectorId }),
      });
    expect((await bootstrap(req("bakery-typo"))).status).toBe(400);
    const res = await bootstrap(req("food"));
    expect(res.status).toBe(201);
    const org = await getDb().query<{ sector_id: string }>("SELECT sector_id FROM organizations");
    expect(org.rows.map((row) => row.sector_id)).toEqual(["food"]);
  });
});

describe("/onboarding artık sahte form değil", () => {
  it("oturumsuz istek girişe, oturumlu istek gerçek sektör onayına yönlenir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect(await redirectTarget()).toBe("/login");

    const user = await getDb().query<{ id: string; org_id: string }>("SELECT id, org_id FROM users LIMIT 1");
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(user.rows[0].id, user.rows[0].org_id));
    expect(await redirectTarget()).toBe("/dashboard/discovery");
  });
});
