import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Paylaşılan `requireSession` (sector-intel, external-intel, fx rotaları):
 * 401/403 metni `abys_lang` çerezine göre TR/EN; durum kodları, izin
 * mantığı (anyOf) ve org kapsamı değişmez.
 */

const state = vi.hoisted(() => ({
  cookies: {} as Record<string, string>,
  session: null as null | { role: string; orgId: string; displayName: string },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name in state.cookies ? { value: state.cookies[name] } : undefined) }),
}));

vi.mock("@/lib/auth/core", () => ({
  SESSION_COOKIE: "abys_session",
  getSession: async () => state.session,
}));

import { requireSession } from "../src/app/api/sector-intel/session";
import { localizedPermissionError, permissionError } from "../src/lib/auth/permissions";

beforeEach(() => {
  state.cookies = {};
  state.session = null;
});

async function errorOf(result: Awaited<ReturnType<typeof requireSession>>) {
  expect(result.error).not.toBeNull();
  return { status: result.error!.status, body: (await result.error!.json()) as { error: string } };
}

describe("requireSession i18n", () => {
  it("oturum yoksa EN çerezde İngilizce 401", async () => {
    state.cookies = { abys_lang: "en" };
    const { status, body } = await errorOf(await requireSession(["view_decisions"]));
    expect(status).toBe(401);
    expect(body.error).toBe("Sign-in required.");
  });

  it("oturum yoksa varsayılan Türkçe 401", async () => {
    const { status, body } = await errorOf(await requireSession(["view_decisions"]));
    expect(status).toBe(401);
    expect(body.error).toBe("Oturum gerekli.");
  });

  it("yetkisiz rolde EN çerezde İngilizce 403, TR'de mevcut metin", async () => {
    state.session = { role: "auditor", orgId: "org-a", displayName: "A" };
    state.cookies = { abys_lang: "en" };
    const en = await errorOf(await requireSession(["ingest_data"]));
    expect(en.status).toBe(403);
    expect(en.body.error).toBe(localizedPermissionError("ingest_data", "en"));
    expect(en.body.error).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
    state.cookies = {};
    const tr = await errorOf(await requireSession(["ingest_data"]));
    expect(tr.body.error).toBe(permissionError("ingest_data"));
  });

  it("anyOf: izinlerden biri yeterli; oturum ve org değişmeden döner", async () => {
    state.session = { role: "ceo", orgId: "org-a", displayName: "C" };
    const ok = await requireSession(["ingest_data", "view_decisions"]);
    expect(ok.error).toBeNull();
    expect(ok.session?.orgId).toBe("org-a");
  });

  it("localizedPermissionError: TR çıktısı permissionError ile aynı; her izin için EN metni", () => {
    expect(localizedPermissionError("run_analysis", "tr")).toBe(permissionError("run_analysis"));
    expect(localizedPermissionError("run_analysis", "en")).toBe(
      "You do not have permission for this action (run analysis). Your role does not include this permission."
    );
  });
});
