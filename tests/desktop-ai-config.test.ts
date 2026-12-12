import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EVREN_DEFAULT_BASE_URL, EVREN_DEFAULT_MODEL } from "@/lib/ai/providers/evren";

const req = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ai = req("../desktop/ai-config.cjs") as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const desktopConfig = req("../desktop/desktop-config.cjs") as any;
const root = path.resolve(__dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

const KEY = "test-key-0123456789abcdef";

describe("masaüstü AI sağlayıcı yapılandırması", () => {
  it("varsayılanlar sunucu sağlayıcılarıyla aynıdır", () => {
    expect(ai.EVREN_DEFAULT_BASE_URL).toBe(EVREN_DEFAULT_BASE_URL);
    expect(ai.EVREN_DEFAULT_MODEL).toBe(EVREN_DEFAULT_MODEL);
    expect(read("src/lib/ai/providers/ollama.ts")).toContain(`"${ai.OLLAMA_DEFAULT_URL}"`);
    expect(read("src/lib/ai/providers/ollama.ts")).toContain(`"${ai.OLLAMA_DEFAULT_MODEL}"`);
  });

  it("EVREN formunu doğrular: anahtar zorunlu, https zorunlu, URL'de kimlik yok", () => {
    expect(ai.validateAiSetup({ provider: "x" })).toEqual({ ok: false, errors: { provider: "providerInvalid" } });
    expect(ai.validateAiSetup({ provider: "evren" })).toEqual({ ok: false, errors: { apiKey: "apiKeyRequired" } });
    const ok = ai.validateAiSetup({ provider: "evren", apiKey: ` ${KEY} `, evrenBaseUrl: "https://llm.example.test/v1/" });
    expect(ok).toEqual({
      ok: true,
      config: { provider: "evren", evren: { baseUrl: "https://llm.example.test/v1", model: EVREN_DEFAULT_MODEL } },
      apiKey: KEY,
    });
    expect(ai.validateAiSetup({ provider: "evren", apiKey: KEY, evrenBaseUrl: "http://llm.example.test/v1" }).errors)
      .toEqual({ evrenBaseUrl: "urlHttpsRequired" });
    expect(ai.validateAiSetup({ provider: "evren", apiKey: KEY, evrenBaseUrl: "https://u:p@llm.example.test" }).errors)
      .toEqual({ evrenBaseUrl: "urlCredentials" });
    expect(ai.validateAiSetup({ provider: "evren", apiKey: "short" }).errors).toEqual({ apiKey: "apiKeyInvalid" });
    expect(ai.validateAiSetup({ provider: "evren", apiKey: "has space key" }).errors).toEqual({ apiKey: "apiKeyInvalid" });
    expect(ai.validateAiSetup({ provider: "evren", apiKey: KEY, evrenModel: "bad model;" }).errors).toEqual({ evrenModel: "modelInvalid" });
    // Kayıtlı anahtar varsa yeni anahtar isteğe bağlıdır.
    expect(ai.validateAiSetup({ provider: "evren" }, { hasStoredKey: true })).toMatchObject({ ok: true, apiKey: null });
  });

  it("Ollama http yerel adresini kabul eder, demo alan istemez", () => {
    expect(ai.validateAiSetup({ provider: "ollama", ollamaUrl: "http://192.168.1.20:11434", ollamaModel: "llama3" })).toEqual({
      ok: true,
      config: { provider: "ollama", ollama: { url: "http://192.168.1.20:11434", model: "llama3" } },
      apiKey: null,
    });
    expect(ai.validateAiSetup({ provider: "ollama", ollamaUrl: "ftp://x" }).errors).toEqual({ ollamaUrl: "urlInvalid" });
    expect(ai.validateAiSetup({ provider: "demo", apiKey: KEY })).toEqual({ ok: true, config: { provider: "demo" }, apiKey: null });
  });

  it("kayıt yalnızca şifreli anahtarı taşır ve geri okunur", () => {
    const { config } = ai.validateAiSetup({ provider: "evren", apiKey: KEY });
    const record = ai.buildStoredConfig(config, "ZW5jcnlwdGVk", new Date("2026-12-07T10:00:00Z"));
    const text = JSON.stringify(record);
    expect(text).not.toContain(KEY);
    expect(record).toEqual({
      version: 1,
      provider: "evren",
      evren: { baseUrl: EVREN_DEFAULT_BASE_URL, model: EVREN_DEFAULT_MODEL },
      ollama: null,
      encryptedApiKey: "ZW5jcnlwdGVk",
      updatedAt: "2026-12-07T10:00:00.000Z",
    });
    expect(ai.parseStoredConfig(text)).toEqual(record);
    expect(ai.parseStoredConfig("{bozuk")).toBeNull();
    expect(ai.parseStoredConfig(JSON.stringify({ ...record, version: 2 }))).toBeNull();
    expect(ai.parseStoredConfig(JSON.stringify({ ...record, encryptedApiKey: null }))).toBeNull();
    expect(ai.parseStoredConfig(JSON.stringify({ ...record, evren: { baseUrl: "http://x.test", model: "m" } }))).toBeNull();
  });

  it("hizmet ortamı yalnızca seçilen sağlayıcıyı içerir; anahtar yoksa demo", () => {
    const evren = { provider: "evren", evren: { baseUrl: EVREN_DEFAULT_BASE_URL, model: "m1" } };
    expect(ai.aiConfigToEnv(evren, KEY)).toEqual({
      AI_POLICY: "EVREN_ONLY",
      EVREN_BASE_URL: EVREN_DEFAULT_BASE_URL,
      EVREN_MODEL: "m1",
      EVREN_API_KEY: KEY,
    });
    expect(ai.aiConfigToEnv(evren, null)).toEqual({ AI_POLICY: "DEMO_DETERMINISTIC" });
    expect(ai.aiConfigToEnv({ provider: "ollama", ollama: { url: "http://localhost:11434", model: "q" } }, null)).toEqual({
      AI_POLICY: "LOCAL_ONLY",
      OLLAMA_URL: "http://localhost:11434",
      OLLAMA_MODEL: "q",
    });
    expect(ai.aiConfigToEnv(null, null)).toEqual({ AI_POLICY: "DEMO_DETERMINISTIC" });
  });

  it("buildServiceEnv aiEnv verildiğinde üst süreçteki AI değişkenlerini temizler", () => {
    const base = { PATH: "/bin", AI_POLICY: "CLOUD_ONLY", GEMINI_API_KEY: "inherited", EVREN_API_KEY: "inherited" };
    const input = { baseEnv: base, port: 1, dataDirectory: "/d", nodePath: "/n", config: {}, bootstrapToken: "t" };
    const legacy = desktopConfig.buildServiceEnv(input);
    expect(legacy.AI_POLICY).toBe("DEMO_DETERMINISTIC");
    const ollama = desktopConfig.buildServiceEnv({ ...input, aiEnv: { AI_POLICY: "LOCAL_ONLY", OLLAMA_URL: "http://localhost:11434", OLLAMA_MODEL: "q" } });
    expect(ollama.AI_POLICY).toBe("LOCAL_ONLY");
    expect(ollama.GEMINI_API_KEY).toBeUndefined();
    expect(ollama.EVREN_API_KEY).toBeUndefined();
    expect(ollama.PATH).toBe("/bin");
  });

  it("kurulum görünümü anahtarı asla içermez", () => {
    const view = ai.setupViewModel(
      { provider: "evren", evren: { baseUrl: "https://e.test/v1", model: "m" }, ollama: null, encryptedApiKey: "abc" },
      { encryptionAvailable: true, firstRun: false }
    );
    expect(view).toEqual({
      firstRun: false,
      encryptionAvailable: true,
      provider: "evren",
      evrenBaseUrl: "https://e.test/v1",
      evrenModel: "m",
      ollamaUrl: ai.OLLAMA_DEFAULT_URL,
      ollamaModel: ai.OLLAMA_DEFAULT_MODEL,
      hasStoredKey: true,
    });
    expect(ai.setupViewModel(null, { encryptionAvailable: false, firstRun: true })).toMatchObject({ provider: "evren", firstRun: true, hasStoredKey: false });
  });

  it("bağlantı denemesi model listesini okur, kredi harcayan çağrı yapmaz", () => {
    const evren = { provider: "evren", evren: { baseUrl: "https://e.test/v1", model: "m1" } };
    expect(ai.connectionTestRequest(evren, KEY)).toEqual({
      url: "https://e.test/v1/models",
      headers: { Authorization: `Bearer ${KEY}`, Accept: "application/json" },
    });
    expect(ai.interpretConnectionTest(evren, 200, JSON.stringify({ data: [{ id: "m1" }] }))).toEqual({ ok: true, code: "ok", status: 200 });
    expect(ai.interpretConnectionTest(evren, 200, JSON.stringify({ data: [{ id: "m2" }] }))).toEqual({ ok: false, code: "modelMissing", status: 200, available: ["m2"] });
    expect(ai.interpretConnectionTest(evren, 401, "")).toEqual({ ok: false, code: "unauthorized", status: 401 });
    expect(ai.interpretConnectionTest(evren, 500, "")).toEqual({ ok: false, code: "http", status: 500 });
    expect(ai.interpretConnectionTest(evren, 200, "<html>")).toEqual({ ok: false, code: "invalidResponse", status: 200 });
    const ollama = { provider: "ollama", ollama: { url: "http://localhost:11434", model: "llama3" } };
    expect(ai.connectionTestRequest(ollama, null).url).toBe("http://localhost:11434/api/tags");
    expect(ai.interpretConnectionTest(ollama, 200, JSON.stringify({ models: [{ name: "llama3:latest" }] })).ok).toBe(true);
    expect(ai.interpretConnectionTest(ollama, 200, JSON.stringify({ models: [] })).code).toBe("modelMissing");
  });

  it("masaüstü ana süreci anahtarı safeStorage ile saklar ve paket kurulum dosyalarını içerir", () => {
    const main = read("desktop/main.cjs");
    expect(main).toContain("safeStorage.encryptString");
    expect(main).toContain("safeStorage.decryptString");
    expect(main).toContain("event.sender !== window.webContents");
    expect(main).toContain("aiEnv: resolveAiEnv()");
    expect(main).not.toMatch(/log\([^)]*apiKey/);
    const pkg = JSON.parse(read("package.json"));
    for (const f of ["desktop/ai-config.cjs", "desktop/ai-setup-preload.cjs", "desktop/ai-setup.html", "desktop/ai-setup.js"]) {
      expect(pkg.build.files).toContain(f);
    }
    const html = read("desktop/ai-setup.html");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain('type="password"');
  });
});

describe("masaüstü ilk kurulum: Migration 18 ve zamanlayıcı", () => {
  const input = { baseEnv: { PATH: "/bin" }, port: 1, dataDirectory: "/d", nodePath: "/n", config: {}, bootstrapToken: "t" };

  it("Migration 18 onayı yalnızca açıkça verildiğinde aktarılır", () => {
    expect(desktopConfig.buildServiceEnv(input).ABYS_MIGRATION_18_APPROVED).toBeUndefined();
    expect(desktopConfig.buildServiceEnv({ ...input, migration18Approved: true }).ABYS_MIGRATION_18_APPROVED).toBe("true");
    // Üst süreçten gelen onay da korunur (operatör ortamı).
    expect(desktopConfig.buildServiceEnv({ ...input, baseEnv: { ABYS_MIGRATION_18_APPROVED: "true" } }).ABYS_MIGRATION_18_APPROVED).toBe("true");
  });

  it("uygulama içi zamanlayıcı varsayılan açıktır, operatör kapatabilir", () => {
    expect(desktopConfig.buildServiceEnv(input).ABYS_INPROCESS_SCHEDULER).toBe("1");
    expect(desktopConfig.buildServiceEnv({ ...input, baseEnv: { ABYS_INPROCESS_SCHEDULER: "0" } }).ABYS_INPROCESS_SCHEDULER).toBe("0");
  });

  it("boş veya olmayan veri dizini yeni kurulumdur", () => {
    const fs = (entries: Record<string, string[]>) => ({
      exists: (p: string) => p in entries,
      list: (p: string) => entries[p],
    });
    expect(desktopConfig.isFreshDataDirectory("/d", fs({}))).toBe(true);
    expect(desktopConfig.isFreshDataDirectory("/d", fs({ "/d": [] }))).toBe(true);
    expect(desktopConfig.isFreshDataDirectory("/d", fs({ "/d": ["PG_VERSION"] }))).toBe(false);
    expect(desktopConfig.isFreshDataDirectory("/d", { exists: () => true, list: () => { throw new Error("EACCES"); } })).toBe(false);
  });

  it("verisi olan kurulumda onay soğuk yedekten sonra ve bir kez kaydedilir", () => {
    const main = read("desktop/main.cjs");
    const fn = main.slice(main.indexOf("async function resolveMigration18Approval"), main.indexOf("async function startServer"));
    expect(fn.indexOf("cpSync(dataDirectory, backup")).toBeGreaterThan(0);
    expect(fn.indexOf("cpSync(dataDirectory, backup")).toBeLessThan(fn.lastIndexOf("migration18Approved: true"));
    expect(main.indexOf("resolveMigration18Approval(dataDirectory)")).toBeLessThan(main.indexOf("serverProcess = spawn("));
    expect(desktopConfig.parseDesktopState("{bozuk")).toEqual({});
    expect(desktopConfig.parseDesktopState('{"migration18Approved":true}')).toEqual({ migration18Approved: true });
  });
});

describe("masaüstü: demo AI ile hizmet açılır", () => {
  it("demo seçimi veya yapılandırma yoksa üretim ön denetimi geçer", async () => {
    const { startupConfigurationErrors } = await import("@/lib/startup-preflight");
    const base = { baseEnv: {}, port: 1, dataDirectory: "/d", nodePath: "/n", config: { AI_POLICY: "DEMO_DETERMINISTIC" }, bootstrapToken: "b".repeat(64) };
    for (const aiEnv of [null, { AI_POLICY: "DEMO_DETERMINISTIC" }]) {
      const env = desktopConfig.buildServiceEnv({ ...base, aiEnv });
      expect(env.ABYS_ALLOW_DEMO_AI).toBe("1");
      expect(startupConfigurationErrors(env)).toEqual([]);
    }
    const evren = desktopConfig.buildServiceEnv({
      ...base,
      aiEnv: { AI_POLICY: "EVREN_ONLY", EVREN_BASE_URL: "https://api.evren.example/v1", EVREN_MODEL: "m", EVREN_API_KEY: "k" },
    });
    expect(evren.ABYS_ALLOW_DEMO_AI).toBeUndefined();
  });
});
