import { describe, expect, it } from "vitest";
import { aiModeForPolicy, classifyDataMode, dbBackendFromEnv } from "@/lib/runtime-mode";
import { AI_MODE_KEYS, DATA_MODE_KEYS, isRuntimeInfo, loadRuntimeInfo } from "@/lib/runtime-info-load";
import { t } from "@/lib/i18n";

const respond = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("çalışma modu", () => {
  it("veri modu gerçek yapılandırmadan türetilir", () => {
    expect(classifyDataMode({ isDemoOrg: true, enabledConnectors: 3 })).toBe("demo");
    expect(classifyDataMode({ isDemoOrg: false, enabledConnectors: 1 })).toBe("live");
    expect(classifyDataMode({ isDemoOrg: false, enabledConnectors: 0 })).toBe("local");
  });

  it("AI politikası etikete eşlenir", () => {
    expect(aiModeForPolicy("EVREN_ONLY")).toBe("evren");
    expect(aiModeForPolicy("LOCAL_ONLY")).toBe("local");
    expect(aiModeForPolicy("CLOUD_ALLOWED")).toBe("cloud");
    expect(aiModeForPolicy("CLOUD_ONLY")).toBe("cloud");
    expect(aiModeForPolicy("OPENAI_COMPATIBLE")).toBe("openaiCompatible");
    expect(aiModeForPolicy("DEMO_DETERMINISTIC")).toBe("demo");
  });

  it("veritabanı arka ucu getDb kuralıyla aynı", () => {
    expect(dbBackendFromEnv({})).toBe("pglite");
    expect(dbBackendFromEnv({ DATABASE_URL: "postgres://x" })).toBe("postgres");
    expect(dbBackendFromEnv({ ABYS_DB_BACKEND: "pglite", DATABASE_URL: "postgres://x" })).toBe("pglite");
    expect(dbBackendFromEnv({ ABYS_DB_BACKEND: "Postgres" })).toBe("postgres");
  });

  it("yükleyici yanıt biçimini doğrular", async () => {
    const info = { dataMode: "local", enabledConnectors: 0, aiMode: "evren", dbBackend: "pglite" };
    expect(await loadRuntimeInfo(respond(200, info))).toEqual({ ok: true, info });
    expect(await loadRuntimeInfo(respond(401, {}))).toEqual({ ok: false, aborted: false, status: 401 });
    expect(await loadRuntimeInfo(respond(200, { ...info, dataMode: "x" }))).toEqual({ ok: false, aborted: false, status: null });
    expect(await loadRuntimeInfo(respond(200, { ...info, enabledConnectors: -1 }))).toEqual({ ok: false, aborted: false, status: null });
    expect(isRuntimeInfo(null)).toBe(false);
    const controller = new AbortController();
    controller.abort();
    const aborting = (async () => {
      throw new DOMException("aborted", "AbortError");
    }) as unknown as typeof fetch;
    expect(await loadRuntimeInfo(aborting, controller.signal)).toEqual({ ok: false, aborted: true, status: null });
  });

  it("her mod için TR/EN metin vardır", () => {
    for (const key of [...Object.values(DATA_MODE_KEYS), ...Object.values(AI_MODE_KEYS)]) {
      expect(t("tr", key).length).toBeGreaterThan(3);
      expect(t("en", key).length).toBeGreaterThan(3);
    }
  });
});
