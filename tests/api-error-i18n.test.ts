import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * API hata metinlerinin TR/EN yerelleştirmesi: tek sunucu locale çözücüsü,
 * yetki reddi, hız sınırı ve temsilci rota yolları (401/403/400/404/429).
 * Durum kodları ve gövde biçimi (`{ error }`) değişmez; eksik/geçersiz
 * `abys_lang` Türkçe kalır.
 */

const state = vi.hoisted(() => ({
  cookies: {} as Record<string, string>,
  session: null as null | { role: string; orgId: string; userId: string; displayName: string },
  noRequestScope: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => {
    if (state.noRequestScope) throw new Error("cookies was called outside a request scope");
    return { get: (name: string) => (name in state.cookies ? { value: state.cookies[name] } : undefined) };
  },
}));

vi.mock("@/lib/auth/core", () => ({
  SESSION_COOKIE: "abys_session",
  getSession: async () => state.session,
}));

vi.mock("@/lib/db/repos/reports", () => ({
  listSavedReports: async () => [],
  createSavedReport: async () => "r1",
}));

vi.mock("@/lib/db/repos/fx", () => ({
  getFxSettings: async () => ({ baseCurrency: "TRY", provider: "none" }),
}));

import { apiErrorText, permissionDenied, rateLimitText, resolveServerLocale } from "../src/lib/api-i18n";
import { localizedPermissionError } from "../src/lib/auth/permissions";
import { enforceAiRate } from "../src/lib/ai/rate";
import { checkOrgRate, resetRateLimits } from "../src/lib/rate-limit";
import { GET as reportsGET, POST as reportsPOST } from "../src/app/api/reports/route";
import { GET as sectorGET } from "../src/app/api/sector-intel/[code]/route";
import { GET as fxRateGET } from "../src/app/api/fx/rate/route";
import { parseBody } from "../src/lib/validation";
import { z } from "zod";

const CEO = { role: "ceo", orgId: "org-a", userId: "u1", displayName: "C" };
const AUDITOR = { role: "auditor", orgId: "org-a", userId: "u2", displayName: "A" };

beforeEach(() => {
  state.cookies = {};
  state.session = null;
  state.noRequestScope = false;
});
afterEach(() => {
  delete process.env.ABYS_AI_RATE_PER_MINUTE;
  resetRateLimits();
});

async function body(res: Response) {
  return (await res.json()) as { error: string };
}

describe("resolveServerLocale", () => {
  it("istek çerezi önceliklidir; yoksa bağlam çerezi; eksik/geçersiz → tr", async () => {
    state.cookies = { abys_lang: "tr" };
    expect(await resolveServerLocale(new NextRequest("http://x/", { headers: { cookie: "abys_lang=en" } }))).toBe("en");
    state.cookies = { abys_lang: "en" };
    expect(await resolveServerLocale()).toBe("en");
    state.cookies = { abys_lang: "fr" };
    expect(await resolveServerLocale()).toBe("tr");
    state.cookies = {};
    expect(await resolveServerLocale()).toBe("tr");
  });

  it("istek bağlamı yoksa hata fırlatmaz, Türkçe döner", async () => {
    state.noRequestScope = true;
    expect(await resolveServerLocale()).toBe("tr");
    expect(await apiErrorText("api.err.fileEmpty")).toBe("Dosya boş.");
  });
});

describe("yardımcılar", () => {
  it("permissionDenied: 403 ve { error } biçimi, TR/EN", async () => {
    const tr = await permissionDenied("ingest_data");
    expect(tr.status).toBe(403);
    expect(Object.keys(await tr.clone().json())).toEqual(["error"]);
    expect((await body(tr)).error).toBe(localizedPermissionError("ingest_data", "tr"));
    state.cookies = { abys_lang: "en" };
    const en = await permissionDenied("ingest_data");
    expect((await body(en)).error).toBe("You do not have permission for this action (ingest data). Your role does not include this permission.");
  });

  it("apiErrorText parametreyi iki dilde yerleştirir", async () => {
    expect(await apiErrorText("api.err.maxUploadRows", { value: 500 })).toBe("En fazla 500 satır yüklenebilir.");
    state.cookies = { abys_lang: "en" };
    expect(await apiErrorText("api.err.maxUploadRows", { value: 500 })).toBe("At most 500 rows can be uploaded.");
  });

  it("rateLimitText: kurum sınırı TR metni eski `message` ile aynı, EN İngilizce", async () => {
    let verdict = checkOrgRate("org-r", "t", 1);
    expect(verdict.allowed).toBe(true);
    verdict = checkOrgRate("org-r", "t", 1);
    expect(verdict.allowed).toBe(false);
    expect(await rateLimitText(verdict)).toBe(verdict.message);
    state.cookies = { abys_lang: "en" };
    expect(await rateLimitText(verdict)).toMatch(/^Organization request limit exceeded \(1 per minute\)\. Retry in \d+ s\.$/);
  });

  it("enforceAiRate 429: Retry-After korunur, metin TR/EN", async () => {
    process.env.ABYS_AI_RATE_PER_MINUTE = "1";
    expect(await enforceAiRate("org-x", "analyze")).toBeNull();
    const tr = (await enforceAiRate("org-x", "analyze"))!;
    expect(tr.status).toBe(429);
    expect(tr.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect((await body(tr)).error).toMatch(/^AI istek sınırı aşıldı/);
    state.cookies = { abys_lang: "en" };
    const en = (await enforceAiRate("org-x", "analyze"))!;
    expect((await body(en)).error).toMatch(/^AI request limit exceeded \(1 per minute per organization\)/);
  });
});

describe("temsilci rotalar", () => {
  it("401: oturum yok — TR varsayılan, EN çerez, geçersiz çerez TR", async () => {
    let res = await reportsGET();
    expect(res.status).toBe(401);
    expect((await body(res)).error).toBe("Oturum gerekli.");
    state.cookies = { abys_lang: "en" };
    res = await reportsGET();
    expect(res.status).toBe(401);
    expect((await body(res)).error).toBe("Sign-in required.");
    state.cookies = { abys_lang: "xx" };
    expect((await body(await reportsGET())).error).toBe("Oturum gerekli.");
  });

  it("403: izinsiz rol — durum ve gövde biçimi korunur", async () => {
    state.session = AUDITOR;
    const req = () => new NextRequest("http://x/api/reports", { method: "POST", body: "{}" });
    const tr = await reportsPOST(req());
    expect(tr.status).toBe(403);
    expect((await body(tr)).error).toBe(localizedPermissionError("manage_reports", "tr"));
    state.cookies = { abys_lang: "en" };
    const en = await reportsPOST(req());
    expect(en.status).toBe(403);
    expect((await body(en)).error).toBe(localizedPermissionError("manage_reports", "en"));
  });

  it("404: bilinmeyen sektör TR/EN", async () => {
    state.session = CEO;
    const call = () => sectorGET(new Request("http://x/"), { params: Promise.resolve({ code: "ZZ.99" }) });
    const tr = await call();
    expect(tr.status).toBe(404);
    expect((await body(tr)).error).toBe("Sektör bulunamadı.");
    state.cookies = { abys_lang: "en" };
    expect((await body(await call())).error).toBe("Sector not found.");
  });

  it("400: eksik kur parametreleri TR/EN", async () => {
    state.session = CEO;
    const call = () => fxRateGET(new NextRequest("http://x/api/fx/rate?from=US"));
    const tr = await call();
    expect(tr.status).toBe(400);
    expect((await body(tr)).error).toBe("from, to (ISO 4217) ve date (YYYY-AA-GG) gerekli.");
    state.cookies = { abys_lang: "en" };
    const en = await call();
    expect(en.status).toBe(400);
    expect((await body(en)).error).toBe("from, to (ISO 4217) and date (YYYY-MM-DD) are required.");
  });
});

describe("parseBody (44 rota)", () => {
  const schema = z.object({ n: z.number() });
  const req = (body: string, cookie?: string) =>
    new NextRequest("http://x/", { method: "POST", body, headers: cookie ? { cookie } : {} });

  it("bozuk JSON 400: TR varsayılan, EN çerez", async () => {
    const tr = await parseBody(req("{"), schema);
    expect(tr.ok).toBe(false);
    if (tr.ok) return;
    expect(tr.response.status).toBe(400);
    expect((await body(tr.response)).error).toBe("Geçersiz istek gövdesi.");
    const en = await parseBody(req("{", "abys_lang=en"), schema);
    if (en.ok) return;
    expect((await body(en.response)).error).toBe("Invalid request body.");
  });

  it("şema ihlali 400: önek yerelleşir, alan yolu korunur", async () => {
    const tr = await parseBody(req('{"n":"x"}'), schema);
    if (tr.ok) throw new Error("beklenmedik");
    expect((await body(tr.response)).error).toMatch(/^Geçersiz girdi: n: /);
    const en = await parseBody(req('{"n":"x"}', "abys_lang=en"), schema);
    if (en.ok) throw new Error("beklenmedik");
    expect(en.response.status).toBe(400);
    expect((await body(en.response)).error).toMatch(/^Invalid input: n: /);
  });

  it("413: gövde sınırı TR/EN", async () => {
    const tr = await parseBody(req('{"n":1}'), schema, { maxBytes: 2 });
    if (tr.ok) throw new Error("beklenmedik");
    expect(tr.response.status).toBe(413);
    expect((await body(tr.response)).error).toBe("İstek gövdesi çok büyük.");
    const en = await parseBody(req('{"n":1}', "abys_lang=en"), schema, { maxBytes: 2 });
    if (en.ok) throw new Error("beklenmedik");
    expect((await body(en.response)).error).toBe("The request body is too large.");
  });
});

describe("statik envanter (regresyon)", () => {
  const ROOT = path.resolve(__dirname, "..");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
    });
  const files = walk(path.join(ROOT, "src/app/api"));
  const TR = /[çğışöüÇĞİŞÖÜ]/;
  const EN = /^["`][A-Za-z][a-z]+ [a-z]/;
  const MACHINE = /^"[a-z0-9_]+"$/;
  const LIT = /\berror:\s*("(?:[^"\\]|\\.)*"|`[^`]*`)/g;

  it("rota dosyası bulunur", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it("`error:` alanında sabit insan dili metni yok (makine kodları hariç)", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(LIT)) {
        const lit = m[1];
        if (MACHINE.test(lit)) continue;
        if (TR.test(lit) || EN.test(lit)) offenders.push(`${path.relative(ROOT, file)}: ${lit.slice(0, 60)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("yalnızca Türkçe permissionError rotalarda kullanılmaz; hız sınırı ham `message` döndürülmez", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      if (/\bpermissionError\(/.test(src)) offenders.push(`${path.relative(ROOT, file)}: permissionError`);
      if (/error:\s*rate\.message\b/.test(src)) offenders.push(`${path.relative(ROOT, file)}: rate.message`);
    }
    expect(offenders).toEqual([]);
  });
});
