import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AiProvider } from "@/lib/ai/provider";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-ops-status-test-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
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
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { logModelRun } = await import("../src/lib/db/repos/model-runs");
const { GET: statusRoute } = await import("../src/app/api/operations/status/route");
const { POST: aiTestRoute } = await import("../src/app/api/operations/ai-test/route");
const {
  describeAiProviderConfig,
  deriveAiState,
  deriveConnectorState,
  derivePipelineState,
  withAiReachability,
  resetAiReachabilityCache,
} = await import(
  "../src/lib/operations/status"
);
const { withModelRunLogging, assessOutput, TASK_TYPES } = await import("../src/lib/ai/instrumented");

const ORG_A = "org-ops-a";
const ORG_B = "org-ops-b";
const SECRET = "sk-test-SECRET-VALUE-that-must-never-leak-0123456789";

function fakeProvider(overrides: Partial<AiProvider> = {}): AiProvider {
  return {
    id: "evren",
    generateBriefing: async () => ({ status: "s", problem: "p", action: "a" }),
    generateDailyBriefing: async () => "metin",
    extractData: async () => ({ summary: "x", fields: [] }),
    assessRisk: async () => [],
    analyzeDecisionCases: async () => [],
    ...overrides,
  } as AiProvider;
}

describe("AI sağlayıcı yapılandırma özeti (saf)", () => {
  it("anahtar değerini asla döndürmez, yalnızca tanımlı olduğunu bildirir", () => {
    const status = describeAiProviderConfig({ EVREN_API_KEY: SECRET }, "EVREN_ONLY");
    expect(JSON.stringify(status)).not.toContain(SECRET);
    expect(status.providers[0]).toMatchObject({ id: "evren", credentialConfigured: true });
    expect(status.configured).toBe(true);
    expect(status.issue).toBeNull();
  });

  it("eksik anahtarı yapılandırılmamış olarak raporlar", () => {
    const status = describeAiProviderConfig({}, "EVREN_ONLY");
    expect(status.configured).toBe(false);
    expect(status.issue).toMatch(/EVREN_API_KEY/);
    expect(status.issueCode).toBe("evren_key_missing");
    expect(describeAiProviderConfig({ GEMINI_API_KEY: " " }, "CLOUD_ONLY").configured).toBe(false);
  });

  it("deterministik mod gerçek AI sayılmaz", () => {
    const status = describeAiProviderConfig({}, "DEMO_DETERMINISTIC");
    expect(status.deterministicOnly).toBe(true);
    expect(status.configured).toBe(false);
  });

  it("AI durumu yalnızca gerçek koşulardan türetilir", () => {
    const cfg = describeAiProviderConfig({ EVREN_API_KEY: "k" }, "EVREN_ONLY");
    const base = {
      windowHours: 24,
      lastRunAt: null,
      lastValidRunAt: null,
      lastProvider: null,
      lastModel: null,
      lastValidRealProviderAt: null,
    };
    expect(deriveAiState(cfg, { ...base, total: 0, valid: 0, invalid: 0 })).toBe("no_data");
    expect(deriveAiState(cfg, { ...base, total: 2, valid: 0, invalid: 2 })).toBe("down");
    expect(deriveAiState(cfg, { ...base, total: 3, valid: 2, invalid: 1 })).toBe("degraded");
    expect(deriveAiState(cfg, { ...base, total: 3, valid: 3, invalid: 0 })).toBe("ok");
    expect(
      deriveAiState(describeAiProviderConfig({}, "EVREN_ONLY"), { ...base, total: 3, valid: 3, invalid: 0 })
    ).toBe("not_configured");
  });

  it("konnektör durumu özet sayılardan türetilir", () => {
    const snap = (s: Partial<{ connectorCount: number; scheduledCount: number; failingCount: number; overdueCount: number; lastSuccessAt: string | null }>) => ({
      checkedAt: "",
      staleAfterMinutes: 0,
      connectors: [],
      summary: {
        connectorCount: 0,
        scheduledCount: 0,
        dueCount: 0,
        overdueCount: 0,
        staleRunningCount: 0,
        failingCount: 0,
        nextRunAt: null,
        lastSuccessAt: null,
        ...s,
      },
    });
    expect(deriveConnectorState(snap({}))).toBe("not_configured");
    expect(deriveConnectorState(snap({ connectorCount: 2, failingCount: 2 }))).toBe("down");
    expect(deriveConnectorState(snap({ connectorCount: 2, failingCount: 1 }))).toBe("degraded");
    expect(deriveConnectorState(snap({ connectorCount: 1 }))).toBe("no_data");
    expect(deriveConnectorState(snap({ connectorCount: 1, lastSuccessAt: "2026-01-01T00:00:00Z" }))).toBe("ok");
    // Zamanlanmış konnektör var ama tetikleyici yok: hiç çalışmayacağı için kısmi.
    const scheduled = snap({ connectorCount: 1, scheduledCount: 1, lastSuccessAt: "2026-01-01T00:00:00Z" });
    expect(deriveConnectorState(scheduled, "none")).toBe("degraded");
    expect(deriveConnectorState(scheduled, "in_process")).toBe("ok");
    expect(deriveConnectorState(scheduled, "external_token")).toBe("ok");
    expect(deriveConnectorState(snap({ connectorCount: 1, lastSuccessAt: "2026-01-01T00:00:00Z" }), "none")).toBe("ok");
  });
});

describe("AI sorun kodları yerelleştirilebilir", () => {
  it("her politika için sorun kodu ops.issue.* anahtarına TR ve EN olarak karşılık gelir", async () => {
    const { t } = await import("../src/lib/i18n");
    const configs = [
      describeAiProviderConfig({}, "EVREN_ONLY"),
      describeAiProviderConfig({}, "CLOUD_ONLY"),
      describeAiProviderConfig({}, "CLOUD_ALLOWED"),
      describeAiProviderConfig({}, "DEMO_DETERMINISTIC"),
      describeAiProviderConfig({}, "OPENAI_COMPATIBLE"),
    ];
    resetAiReachabilityCache();
    configs.push(await withAiReachability(describeAiProviderConfig({}, "LOCAL_ONLY"), async () => false));
    resetAiReachabilityCache();
    configs.push(
      await withAiReachability(describeAiProviderConfig({ GEMINI_API_KEY: "k" }, "CLOUD_ALLOWED"), async () => false)
    );
    for (const config of configs) {
      expect(config.issue, config.policy).not.toBeNull();
      expect(config.issueCode, config.policy).toBeTruthy();
      const key = `ops.issue.${config.issueCode}` as Parameters<typeof t>[1];
      const tr = t("tr", key, config.issueParams);
      const en = t("en", key, config.issueParams);
      expect(tr).not.toBe(key);
      expect(en).not.toBe(tr);
      expect(`${tr}${en}`).not.toMatch(/\{\w+\}/);
    }
    expect(
      t("en", "ops.issue.openai_missing", describeAiProviderConfig({}, "OPENAI_COMPATIBLE").issueParams)
    ).toBe("AI_OPENAI_BASE_URL, AI_OPENAI_MODEL not set.");
  });
});

describe("Yerel AI erişilebilirliği", () => {
  it("Ollama kapalıysa LOCAL_ONLY yapılandırılmış GÖSTERİLMEZ", async () => {
    resetAiReachabilityCache();
    const status = await withAiReachability(describeAiProviderConfig({}, "LOCAL_ONLY"), async () => false);
    expect(status).toMatchObject({ configured: false, reachable: false });
    expect(status.issue).toMatch(/Ollama.*erişilemiyor/);
    expect(status).toMatchObject({ issueCode: "ollama_down", issueParams: { endpoint: "http://localhost:11434" } });
    expect(deriveAiState(status, { windowHours: 24, total: 0, valid: 0, invalid: 0, lastRunAt: null, lastValidRunAt: null, lastProvider: null, lastModel: null, lastValidRealProviderAt: null })).toBe("down");
  });

  it("Ollama açıksa erişilebilir; bulut yedeği varsa durum dürüstçe belirtilir", async () => {
    resetAiReachabilityCache();
    const up = await withAiReachability(describeAiProviderConfig({}, "LOCAL_ONLY"), async () => true);
    expect(up).toMatchObject({ configured: true, reachable: true });
    resetAiReachabilityCache();
    const fallback = await withAiReachability(
      describeAiProviderConfig({ GEMINI_API_KEY: "k" }, "CLOUD_ALLOWED"),
      async () => false
    );
    expect(fallback).toMatchObject({ configured: true, reachable: false });
    expect(fallback.issue).toMatch(/bulut yedeğine/);
    expect(fallback.issueCode).toBe("ollama_down_cloud_fallback");
  });

  it("bulut/uyumlu sağlayıcılarda yoklama yapılmaz; sonuç 30 sn önbellekte tutulur", async () => {
    resetAiReachabilityCache();
    const probe = vi.fn(async () => true);
    const cloud = await withAiReachability(describeAiProviderConfig({ EVREN_API_KEY: "k" }, "EVREN_ONLY"), probe);
    expect(cloud.reachable).toBeNull();
    expect(probe).not.toHaveBeenCalled();
    let t = 0;
    await withAiReachability(describeAiProviderConfig({}, "LOCAL_ONLY"), probe, () => t);
    t = 10_000;
    await withAiReachability(describeAiProviderConfig({}, "LOCAL_ONLY"), probe, () => t);
    expect(probe).toHaveBeenCalledTimes(1);
    t = 40_000;
    await withAiReachability(describeAiProviderConfig({}, "LOCAL_ONLY"), probe, () => t);
    expect(probe).toHaveBeenCalledTimes(2);
  });
});

describe("Zekâ hattı durumu (saf)", () => {
  it("çalıştırma kayıtlarından türetilir", () => {
    expect(derivePipelineState({ success: 0, skipped: 0, failed: 0 })).toBe("no_data");
    expect(derivePipelineState({ success: 0, skipped: 2, failed: 0 })).toBe("ok");
    expect(derivePipelineState({ success: 3, skipped: 0, failed: 1 })).toBe("degraded");
    expect(derivePipelineState({ success: 0, skipped: 0, failed: 2 })).toBe("down");
  });
});

describe("Model koşusu kayıt sarmalayıcısı", () => {
  it("başarılı ve başarısız çağrıları task_type adlandırmasıyla kaydeder", async () => {
    const logged: Array<{ taskType: string; outputValid: boolean; resultCount?: number }> = [];
    const logger = async (p: { taskType: string; outputValid: boolean; resultCount?: number }) => {
      logged.push(p);
    };
    const provider = withModelRunLogging(
      fakeProvider({
        assessRisk: async () => [{ categoryId: "f", severity: "warning" }] as never,
        extractData: async () => {
          throw new Error("sağlayıcı 503");
        },
      }),
      { orgId: ORG_A },
      logger
    );
    await provider.assessRisk({ sectorLabel: "x", riskCategories: [], data: "" });
    await expect(provider.extractData({ sectorLabel: "x", rawText: "y" })).rejects.toThrow("503");
    expect(logged).toEqual([
      expect.objectContaining({ taskType: "risk_assessment", outputValid: true, resultCount: 1 }),
      expect.objectContaining({ taskType: "extract", outputValid: false }),
    ]);
    expect(TASK_TYPES.analyzeDecisionCases).toBe("decision_cases");
  });

  it("kayıt hatası asıl çağrıyı bozmaz", async () => {
    const provider = withModelRunLogging(fakeProvider(), { orgId: ORG_A }, async () => {
      throw new Error("db down");
    });
    await expect(provider.generateDailyBriefing({} as never)).resolves.toBe("metin");
  });

  it("boş dizi ve boş metin geçersiz çıktı sayılır", () => {
    expect(assessOutput([]).valid).toBe(false);
    expect(assessOutput("  ").valid).toBe(false);
    expect(assessOutput({ a: 1 }).valid).toBe(true);
  });
});

describe("Operasyon durumu API'si", () => {
  let ceoA: string;
  let ceoB: string;
  let guestA: string;
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [
      [ORG_A, "Ops A"],
      [ORG_B, "Ops B"],
    ]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'aviation')", [id, name]);
    }
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [
      ["ops-ceo-a", ORG_A, "ceo"],
      ["ops-ceo-b", ORG_B, "ceo"],
      ["ops-guest-a", ORG_A, "guest"],
    ] as const) {
      await db.query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, org, `${id}@ops.test`, id, role, pw]
      );
    }
    ceoA = await createSession("ops-ceo-a", ORG_A);
    ceoB = await createSession("ops-ceo-b", ORG_B);
    guestA = await createSession("ops-guest-a", ORG_A);

    await logModelRun({
      orgId: ORG_A, taskType: "briefing", provider: "evren", latencyMs: 900, outputValid: true,
      usage: { calls: 1, promptTokens: 100, completionTokens: 30, reasoningTokens: 10, creditsCharged: 0.004, creditsRemaining: 99.996, respondedModel: "qwen3.8-flash-next" },
    });
    await logModelRun({
      orgId: ORG_A, taskType: "briefing", provider: "evren", latencyMs: 900, outputValid: false,
      usage: { calls: 1, promptTokens: 50, completionTokens: 0, reasoningTokens: null, creditsCharged: 0.001, creditsRemaining: 99.995, respondedModel: "qwen3.8-flash-next" },
    });
    // Aynı milisaniyede yazılan iki kayıtta "son" belirsiz olmasın.
    await getDb().query(
      "UPDATE model_runs SET created_at = created_at + interval '1 second' WHERE org_id = $1 AND credits_remaining = 99.995",
      [ORG_A]
    );
    await db.query(
      `INSERT INTO data_quality_issues (id, org_id, source, entity, reason) VALUES ('dq-a', $1, 'csv', 'sale', 'eksik tutar')`,
      [ORG_A]
    );
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("oturum ve görüntüleme izni ister", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await statusRoute()).status).toBe(401);
    nextHeaders.__setTestCookie(SESSION_COOKIE, guestA);
    expect((await statusRoute()).status).toBe(403);
  });

  it("gerçek kayıtları org kapsamlı raporlar ve anahtar sızdırmaz", async () => {
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = SECRET;
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await statusRoute();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(SECRET);
    const body = JSON.parse(text);
    expect(body.database.state).toBe("ok");
    expect(body.ai.runs).toMatchObject({ total: 2, valid: 1, invalid: 1 });
    expect(body.ai.runs.usage).toEqual({
      promptTokens: 150,
      completionTokens: 30,
      reasoningTokens: 10,
      creditsCharged: 0.005,
      lastCreditsRemaining: 99.995,
      lastRespondedModel: "qwen3.8-flash-next",
    });
    expect(body.ai.state).toBe("degraded");
    expect(body.ai.runs.lastValidRealProviderAt).not.toBeNull();
    expect(body.dataQuality).toMatchObject({ pending: 1, state: "degraded" });
    expect(body.connectors.state).toBe("not_configured");
    expect(body.connectors.scheduler.mode).toMatch(/^(in_process|external_token|none)$/);
    expect(body.pipeline).toMatchObject({ success: 0, failed: 0, state: "no_data" });
  });

  it("başka kurumun koşularını ve karantinasını göstermez", async () => {
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = "k";
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const body = await (await statusRoute()).json();
    expect(body.ai.runs.total).toBe(0);
    expect(body.ai.state).toBe("no_data");
    expect(body.dataQuality.pending).toBe(0);
  });

  it("AI testi yapılandırma yoksa istek atmadan 409 döner", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await aiTestRoute();
    expect(res.status).toBe(409);
    expect((await res.json()).state).toBe("not_configured");

    process.env.AI_POLICY = "EVREN_ONLY";
    delete process.env.EVREN_API_KEY;
    expect((await aiTestRoute()).status).toBe(409);
  });

  it("AI testi yetkisiz rolü reddeder", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, guestA);
    expect((await aiTestRoute()).status).toBe(403);
  });

  it("erişilemeyen sağlayıcıyı başarısız olarak raporlar ve kaydeder", async () => {
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = SECRET;
    process.env.EVREN_BASE_URL = "http://127.0.0.1:9/v1"; // kapalı port: gerçek ağ hatası
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const res = await aiTestRoute();
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text)).toMatchObject({ ok: false, state: "error" });

    const body = await (await statusRoute()).json();
    expect(body.ai.runs).toMatchObject({ total: 1, valid: 0, invalid: 1 });
    expect(body.ai.state).toBe("down");
  });
});
