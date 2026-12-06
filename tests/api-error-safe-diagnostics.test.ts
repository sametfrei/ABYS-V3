import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Güvenlik takibi (8b214ce): ham hata ayrıntısı ne istemciye ne günlüğe gider.
 * - Güvenli günlük: yalnızca sınıf/kod/kapsam/yedek anahtar/korelasyon kimliği.
 * - Teşhis maskeleme: URL kimliği, Authorization, Bearer, parola/anahtar, uzun token, yığın, uzunluk.
 * - Bitrix24: kaynakta katalog metni; status/test/sync yanıtı istek dilinde; bilinmeyen → yedek.
 * - Konnektör çalıştırma geçmişi: metin yalnızca ingest_data'ya maskeli; diğer rollerde null.
 */

const state = vi.hoisted(() => ({
  cookies: {} as Record<string, string>,
  session: null as null | { role: string; orgId: string; userId: string; displayName: string },
  lastBitrixRun: null as null | { finishedAt: string; status: string; errors: { entity: string; message: string }[] },
  runs: [] as Array<Record<string, unknown>>,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name in state.cookies ? { value: state.cookies[name] } : undefined) }),
}));
vi.mock("@/lib/auth/core", () => ({ SESSION_COOKIE: "abys_session", getSession: async () => state.session }));
vi.mock("@/lib/db/repos/bitrix24", () => ({ getLastBitrixSyncRun: async () => state.lastBitrixRun }));
vi.mock("@/lib/db/repos/connectors", () => ({
  getConnectorConfig: async () => ({ id: "cfg-1", orgId: "org-a", name: "ERP" }),
  listSyncRuns: async () => state.runs,
  countRecordsByEntity: async () => ({}),
}));
vi.mock("@/lib/db/repos/connector-promotion", () => ({ getConnectorPromotionCounts: async () => ({}) }));

import { logSafeServerError, safeErrorRecord, sanitizeDiagnosticText } from "../src/lib/server-diagnostics";
import { publicBitrixMessage, publicErrorText } from "../src/lib/api-i18n";
import { streamedJsonResponse } from "../src/lib/ai/stream-route";
import { safeBitrixErrorMessage } from "../src/lib/integrations/bitrix24/safe-error";
import { BitrixApiError } from "../src/lib/integrations/bitrix24/client";
import { GET as bitrixStatusGET } from "../src/app/api/integrations/bitrix24/status/route";
import { GET as connectorRunsGET } from "../src/app/api/connectors/[id]/runs/route";

const SECRET_BITS = ["sk-live-9f8e7d6c5b4a", "hunter2", "relation \"users\"", "/srv/abys/node_modules", "at Object.<anonymous>", "webhook-secret-xyz"];
function leakyError(): Error {
  const err = new Error(
    `SQLSTATE 42P01 relation "users" does not exist; password=hunter2 key=sk-live-9f8e7d6c5b4a https://u:webhook-secret-xyz@b24.example/rest/`
  );
  err.stack = `Error: boom\n    at Object.<anonymous> (/srv/abys/node_modules/pg/lib/client.js:1:1)`;
  return err;
}

let logged: string[] = [];
beforeEach(() => {
  state.cookies = {};
  state.session = null;
  state.lastBitrixRun = null;
  state.runs = [];
  logged = [];
  for (const level of ["error", "warn", "log", "info"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args.map((a) => (typeof a === "string" ? a : a instanceof Error ? `${a.message}\n${a.stack}` : JSON.stringify(a))).join(" "));
    });
  }
});
afterEach(() => vi.restoreAllMocks());

function expectNoLeak(texts: string[]) {
  for (const text of texts) for (const bit of SECRET_BITS) expect(text, `sızıntı: ${bit}`).not.toContain(bit);
}

describe("güvenli sunucu günlüğü", () => {
  it("yalnızca sınıf, güvenli kod, kapsam, yedek anahtar ve korelasyon kimliği", () => {
    const err = Object.assign(leakyError(), { code: "42P01", detail: "password=hunter2", config: { headers: { authorization: "Bearer sk-live-9f8e7d6c5b4a" } } });
    const id = logSafeServerError("connectors/sync", err, "api.err.syncFailed");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('"errorClass":"Error"');
    expect(logged[0]).toContain('"code":"42P01"');
    expect(logged[0]).toContain('"fallbackKey":"api.err.syncFailed"');
    expect(logged[0]).toContain(id);
    expectNoLeak(logged);
  });

  it("güvensiz ad/kod alanları yazılmaz", () => {
    const err = Object.assign(new Error("x"), { name: "Error: password=hunter2", code: "https://u:p@h/ key=sk" });
    const record = safeErrorRecord("api", err);
    expect(record.errorClass).toBe("Error");
    expect(record.code).toBeUndefined();
    expect(safeErrorRecord("api", "metin hata").errorClass).toBe("string");
  });

  it("publicErrorText TR/EN: istemciye yedek, günlükte ham metin/yığın yok", async () => {
    const tr = await publicErrorText(leakyError(), "api.err.fileParseFailed");
    state.cookies = { abys_lang: "en" };
    const en = await publicErrorText(leakyError(), "api.err.fileParseFailed");
    expect(tr).toBe("Dosya ayrıştırılamadı.");
    expect(en).toBe("The file could not be parsed.");
    expect(logged.length).toBe(2);
    expectNoLeak([tr, en, ...logged]);
  });

  it("NDJSON AI akışı: istemciye yedek, günlükte ham sağlayıcı metni yok (TR/EN)", async () => {
    for (const lang of ["tr", "en"]) {
      state.cookies = { abys_lang: lang };
      const body = await streamedJsonResponse(() => Promise.reject(leakyError())).text();
      expectNoLeak([body]);
      expect(body).toContain(lang === "en" ? "The AI provider could not produce a response" : "AI sağlayıcısı yanıt üretemedi");
    }
    expectNoLeak(logged);
    expect(logged.every((line) => line.includes('"errorClass"'))).toBe(true);
  });
});

describe("sanitizeDiagnosticText", () => {
  it("kimlik bilgilerini maskeler, yığını atar, uzunluğu sınırlar", () => {
    const text = sanitizeDiagnosticText(
      "connect failed postgres://admin:hunter2@db:5432/x Authorization: Bearer abc.def password=hunter2 token=t0k sk-live-9f8e7d6c5b4a9f8e7d6c5b4a9f8e7d6c5b4a\n    at Object.<anonymous> (/srv/abys/node_modules/pg.js)"
    );
    expect(text).toContain("postgres://[gizli]@db:5432/x");
    expect(text).not.toMatch(/hunter2|abc\.def|t0k|sk-live|node_modules|Object\.<anonymous>/);
    expect(sanitizeDiagnosticText("x".repeat(1000)).length).toBeLessThanOrEqual(300);
    expect(sanitizeDiagnosticText("SOAP Fault: soap:Server — Kayıt bulunamadı")).toBe("SOAP Fault: soap:Server — Kayıt bulunamadı");
  });
});

describe("Bitrix24 hata metinleri", () => {
  it("kaynak: katalog metni aynen, doğrulanmış kod etiketlenir, sağlayıcı açıklaması/URL yazılmaz", () => {
    expect(safeBitrixErrorMessage(new BitrixApiError("Bitrix24 isteği başarısız (HTTP 500).", "http_error"))).toBe("Bitrix24 isteği başarısız (HTTP 500).");
    expect(safeBitrixErrorMessage(new BitrixApiError("The webhook webhook-secret-xyz is invalid", "INVALID_CREDENTIALS")))
      .toBe("Bitrix24 API hatası (INVALID_CREDENTIALS).");
    expect(safeBitrixErrorMessage(new BitrixApiError("x", "https://u:webhook-secret-xyz@h"))).toBe("bilinmeyen hata");
    expect(safeBitrixErrorMessage(leakyError())).toBe("bilinmeyen hata");
    expectNoLeak(logged);
  });

  it("yanıt: katalog metni istek dilinde (iç içe), bilinmeyen eski ham metin → yedek", () => {
    expect(publicBitrixMessage("Kanonik kayıtlar kalıcılaştırılamadı: bilinmeyen hata", "en")).toBe("Canonical records could not be persisted: unknown error");
    expect(publicBitrixMessage("Live bağlantı yapılandırılmamış: BITRIX24_BASE_URL", "en")).toBe("Live connection is not configured: BITRIX24_BASE_URL");
    expect(publicBitrixMessage("Bitrix24 API hatası (QUERY_LIMIT_EXCEEDED).", "tr")).toBe("Bitrix24 API hatası (QUERY_LIMIT_EXCEEDED).");
    const legacy = leakyError().message;
    expect(publicBitrixMessage(legacy, "tr")).toBe("Bitrix24 senkron adımı başarısız oldu; ayrıntı sunucu günlüğünde.");
    expect(publicBitrixMessage(legacy, "en")).toBe("A Bitrix24 sync step failed; details are in the server log.");
  });

  it("status rotası: alan biçimi ve 200 korunur; lastError TR/EN, eski ham metin sızmaz, çalıştırma yoksa null", async () => {
    state.session = { role: "analyst", orgId: "org-a", userId: "u", displayName: "A" };
    const keys = ["mode", "configured", "connected", "lastSyncAt", "lastError", "importedRecordCounts", "persistedCount", "demoRecordCounts"];

    let res = await bitrixStatusGET();
    expect(res.status).toBe(200);
    let body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(keys);
    expect(body.lastError).toBeNull();

    state.lastBitrixRun = { finishedAt: "2026-12-06T00:00:00Z", status: "error", errors: [{ entity: "companies", message: "Bitrix24 isteği başarısız (HTTP 503)." }] };
    body = (await (await bitrixStatusGET()).json()) as Record<string, unknown>;
    expect(body.lastError).toBe("Bitrix24 isteği başarısız (HTTP 503).");
    state.cookies = { abys_lang: "en" };
    body = (await (await bitrixStatusGET()).json()) as Record<string, unknown>;
    expect(body.lastError).toBe("The Bitrix24 request failed (HTTP 503).");

    state.lastBitrixRun = { finishedAt: "2026-12-06T00:00:00Z", status: "error", errors: [{ entity: "config", message: leakyError().message }] };
    res = await bitrixStatusGET();
    body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(keys);
    expect(body.lastError).toBe("A Bitrix24 sync step failed; details are in the server log.");
    expectNoLeak([JSON.stringify(body)]);
  });
});

describe("konnektör çalıştırma geçmişi teşhisi", () => {
  const failedRun = (error: string) => ({ id: "run-1", status: "failed", startedAt: "2026-12-06T00:00:00Z", finishedAt: null, error });

  it("data_admin: maskeli/sınırlı metin; diğer roller: null; failureKind ve alan biçimi korunur", async () => {
    state.runs = [failedRun(`401 Unauthorized ${leakyError().message}`)];
    const call = () => connectorRunsGET(new Request("http://x/"), { params: Promise.resolve({ id: "cfg-1" }) });

    state.session = { role: "data_admin", orgId: "org-a", userId: "u", displayName: "D" };
    const admin = (await (await call()).json()) as { runs: Array<{ error: string | null }>; health: Record<string, unknown> };
    expect(admin.runs[0].error).toMatch(/^401 Unauthorized/);
    expect((admin.runs[0].error ?? "").length).toBeLessThanOrEqual(300);
    expect(admin.health.lastErrorMessage).toBe(admin.runs[0].error);
    expect(admin.health.failureKind).toBe("auth");
    expectNoLeak([JSON.stringify(admin)]);

    state.session = { role: "analyst", orgId: "org-a", userId: "u", displayName: "A" };
    const res = await call();
    expect(res.status).toBe(200);
    const analyst = (await res.json()) as { runs: Array<Record<string, unknown>>; health: Record<string, unknown> };
    expect(analyst.runs[0].error).toBeNull();
    expect("error" in analyst.runs[0]).toBe(true);
    expect(analyst.health.lastErrorMessage).toBeNull();
    expect(analyst.health.failureKind).toBe("auth");
    expect(Object.keys(analyst.health).sort()).toEqual(Object.keys(admin.health).sort());
  });
});
