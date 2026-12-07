import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * EVREN kabul testi (2026-12-04) bulgularının gerçek /api/ask rotası üzerinde
 * regresyon testleri. İzole PGlite, yalnızca sentetik veri; ağ çağrısı yoktur
 * (`fetch` taklit edilir ve modele giden istek denetlenir).
 *   S2: arayüz dili (abys_lang) modele iletilir.
 *   S6: soruda adı geçen belge kanıta girer; bulunamayan belge açıkça söylenir;
 *       başka kurumun veya rolün erişemediği belge döndürülmez.
 *   S1/S4: kanıtta olmayan sayılar gösterilmez; kalan fark ve kaynaklar arası
 *       fark sunucuda hesaplanır; konnektör kaynakları okunabilir adla gösterilir,
 *       answerSources tekrarsızdır.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-ask-gaps-${process.pid}-${randomUUID()}`);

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
const { upsertDefinition } = await import("../src/lib/db/repos/kpi-registry");
const { recordKpiValues } = await import("../src/lib/db/repos/kpi-values");
const { insertDocument } = await import("../src/lib/db/repos/documents");
const { connectorDatasetId } = await import("../src/lib/db/repos/connector-dataset");
const { POST: ask } = await import("../src/app/api/ask/route");

const ORG = "org-ask-gaps";
const OTHER = "org-ask-gaps-other";
const ENV_KEYS = ["AI_POLICY", "EVREN_API_KEY", "EVREN_BASE_URL", "EVREN_MODEL", "EVREN_REASONING_EFFORT", "EVREN_MAX_TOKENS", "ABYS_ASK_MAX_TOKENS", "ABYS_AI_PAID_CALLS"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = global.fetch;
const LIVE_R2 = process.env.ABYS_LIVE_ASK_R2_TEST === "1";

interface AskBody {
  answer: string;
  synthesis: string;
  synthesisProvider?: string;
  note?: string;
  answerSources?: string[];
  statements: { label: string; text: string; source: string; derived?: boolean; sourceRef?: string }[];
  sources: { kind: string; ref: string; title: string }[];
}

function req(question: string, locale?: "tr" | "en") {
  return new NextRequest("http://localhost/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json", ...(locale ? { cookie: `abys_lang=${locale}` } : {}) },
    body: JSON.stringify({ question }),
  });
}

function sse(content: string): Response {
  const frames = [
    { choices: [{ delta: { content }, finish_reason: null }] },
    { choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } },
  ];
  const body = frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );
}

/** Modele giden prompt'u yakalar; prompt'taki ref'leri kaynağa göre bulup yanıt üretir. */
function mockModel(respond: (refOf: (match: (source: string) => boolean) => string, prompt: string) => unknown) {
  const seen = { prompt: "", calls: 0 };
  process.env.AI_POLICY = "EVREN_ONLY";
  process.env.EVREN_API_KEY = "test-evren-key";
  process.env.EVREN_BASE_URL = "https://evren.example/v1";
  process.env.EVREN_MODEL = "qwen3.8-flash-next";
  process.env.EVREN_REASONING_EFFORT = "low";
  global.fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
    if (!String(input).startsWith("https://evren.example/v1/")) throw new Error(`beklenmeyen ağ çağrısı: ${String(input)}`);
    seen.calls++;
    const sent = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    seen.prompt = sent.messages[1].content;
    const refs = [...seen.prompt.matchAll(/"ref":"(E\d+)","source":"([^"]+)"/g)].map((m) => ({ ref: m[1], source: m[2] }));
    const refOf = (match: (source: string) => boolean) => {
      const hit = refs.find((item) => match(item.source));
      if (!hit) throw new Error("beklenen kanıt prompt'ta yok");
      return hit.ref;
    };
    return sse(JSON.stringify(respond(refOf, seen.prompt)));
  }) as unknown as typeof fetch;
  return seen;
}

async function connectorValue(configId: string, name: string, value: number) {
  const db = getDb();
  await db.query(
    "INSERT INTO connector_configs (id, org_id, connector_id, name, config, created_by) VALUES ($1, $2, 'rest-generic', $3, '{}', 'test')",
    [configId, ORG, name]
  );
  const dataset = connectorDatasetId(ORG, configId);
  await db.query(
    "INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by) VALUES ($1, $2, 'retail', $3, '{}', 'connector-sync')",
    [dataset, ORG, name]
  );
  await db.query(
    "INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, period) VALUES ($1, $2, $3, 'Teslimat süresi', $4, '2026-11-30T12:00:00Z', '2026-11')",
    [`kv-gaps-${configId}`, ORG, dataset, String(value)]
  );
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const org of [ORG, OTHER]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [org, "Sentetik Test AŞ"]);
  }
  await db.query(
    "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'ceo', $5)",
    ["u-ask-gaps", ORG, "ceo@ask-gaps.test", "Sentetik CEO", hashPassword("sentetik-parola-123")]
  );
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("u-ask-gaps", ORG));

  await upsertDefinition({ orgId: ORG, name: "Satış", unit: "TL", target: 100000, warnThreshold: 85000, criticalThreshold: 70000, updateFrequency: "monthly" });
  await upsertDefinition({ orgId: ORG, name: "Teslimat süresi", unit: "gün", target: 2, warnThreshold: 3, criticalThreshold: 5, updateFrequency: "monthly" });
  await recordKpiValues(ORG, [
    { label: "Satış", value: 70000, observedAt: "2026-10-31T12:00:00Z", period: "2026-10" },
    { label: "Satış", value: 80000, observedAt: "2026-11-30T12:00:00Z", period: "2026-11" },
  ]);
  await connectorValue("cfg-gaps-erp", "ERP İstanbul (SENTETİK)", 2.5);
  await connectorValue("cfg-gaps-wms", "WMS Ankara (SENTETİK)", 4.2);

  const doc = (orgId: string, title: string, text: string, allowedRoles?: string[]) =>
    insertDocument({ orgId, title, sourceType: "manual", mime: "text/plain", text, uploadedBy: "seed", allowedRoles });
  // Genel aramada satış kelimesi çok geçen belgeler, adı sorulan belgeyi sıralamada geride bırakır.
  await doc(ORG, "Operasyon raporu Kasım 2026", "SENTETİK. Satış satış satış: Ankara deposunda 3 gün WMS kesintisi; satış sevkiyatları gecikti.");
  await doc(ORG, "Ekim 2026 satış özeti", "SENTETİK. Ekim satış hedefi satış planına göre 95.000 TL idi; satış 70.000 TL.");
  await doc(ORG, "Tedarikçi toplantı notu Kasım 2026", "SENTETİK. Satış ekibi ve tedarikçi X: Aralık satış teslimatlarında kapasite sınırı olabilir.");
  await doc(ORG, "Pazarlama planı 2027 taslağı", "SENTETİK. 2027 kampanya bütçesi henüz onaylanmadı; plan taslak aşamasında.");
  await doc(ORG, "Operasyon raporu Ekim 2026", "SENTETİK. Ekim ayında operasyonlar olağan seyretti.");
  await doc(ORG, "Gizli denetim raporu", "SENTETİK. Yalnızca veri yöneticisinin erişebildiği denetim bulguları.", ["data_admin"]);
  await doc(OTHER, "Bütçe toplantı tutanağı", "SENTETİK. Başka kurumun bütçe toplantısı.");
});

afterEach(() => {
  global.fetch = originalFetch;
});

afterAll(async () => {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("S2 — yanıt dili arayüz dilini izler", () => {
  const englishAnswer = (refOf: (m: (s: string) => boolean) => string) => {
    const attainment = refOf((s) => s.includes("+ kpi-tanım:Satış"));
    return {
      answer: "Sales are at 80% of target.",
      answerSourceRefs: [attainment],
      statements: [{ label: "fact", text: "Sales reached 80% of the 100,000 TL target.", sourceRefs: [attainment] }],
    };
  };

  it("EN arayüz: model İngilizce yanıt ister, İngilizce cevap kullanıcıya ulaşır", async () => {
    const seen = mockModel(englishAnswer);
    const body = (await (await ask(req("How are our sales against target?", "en"))).json()) as AskBody;
    expect(seen.calls).toBe(1);
    expect(seen.prompt).toContain("YANIT DİLİ: İngilizce");
    expect(body.synthesis).toBe("llm");
    expect(body.answer).toBe("Sales are at 80% of target.");
  });

  it("TR arayüz (ve çerez yoksa): Türkçe yanıt istenir", async () => {
    const seen = mockModel(englishAnswer);
    await ask(req("Satış hedefimize göre durumumuz nedir?", "tr"));
    expect(seen.prompt).toContain("YANIT DİLİ: Türkçe");
    await ask(req("Satış hedefimize göre durumumuz nedir?"));
    expect(seen.prompt).toContain("YANIT DİLİ: Türkçe");
    expect(seen.prompt).not.toContain("İngilizce yaz");
  });
});

describe("S6 — soruda adı geçen belgeler", () => {
  const question =
    "Satış hedefe göre nasıl; Ekim 2026 satış özeti, tedarikçi toplantı notu ve pazarlama planı taslağı bu tabloyu nasıl etkiliyor?";

  it("kayıt modu: adı geçen üç belge de kanıtta, başlığı ve parça referansıyla", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await ask(req(question))).json()) as AskBody;
    const docSources = body.statements.map((s) => s.source).filter((s) => s.includes("· parça"));
    expect(docSources).toEqual(
      expect.arrayContaining([
        "Ekim 2026 satış özeti · parça 1",
        "Tedarikçi toplantı notu Kasım 2026 · parça 1",
        "Pazarlama planı 2027 taslağı · parça 1",
      ])
    );
    expect(body.sources.filter((s) => s.kind === "document").map((s) => s.title)).toContain("Pazarlama planı 2027 taslağı");
    expect(body.statements.some((s) => s.text.includes("bulunamadı"))).toBe(false);
  });

  it("LLM modu: adı geçen belge modele gider (KPI kanıtları sınırı doldursa bile önce)", async () => {
    const seen = mockModel((refOf) => {
      const plan = refOf((s) => s.startsWith("Pazarlama planı 2027 taslağı"));
      return { answer: "Pazarlama planı taslak.", answerSourceRefs: [plan], statements: [{ label: "fact", text: "Plan taslak aşamasında.", sourceRefs: [plan] }] };
    });
    const body = (await (await ask(req(question))).json()) as AskBody;
    expect(seen.prompt).toContain("Pazarlama planı 2027 taslağı · parça 1");
    expect(body.answerSources).toEqual(["Pazarlama planı 2027 taslağı · parça 1"]);
  });

  it("bulunamayan belge açıkça söylenir; başka kurumun ve erişilemeyen rolün belgesi dönmez", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await ask(req("Bütçe toplantı tutanağı ve gizli denetim raporu ne diyor?"))).json()) as AskBody;
    const texts = body.statements.map((s) => s.text);
    expect(texts).toContain("Soruda adı geçen “bütçe toplantı tutanağı” belgesi, erişiminiz olan kurum belgelerinde bulunamadı.");
    expect(texts).toContain("Soruda adı geçen “gizli denetim raporu” belgesi, erişiminiz olan kurum belgelerinde bulunamadı.");
    expect(JSON.stringify(body)).not.toContain("Başka kurumun bütçe toplantısı");
    expect(JSON.stringify(body)).not.toContain("denetim bulguları");
  });

  it("aynı türden birden çok belge varsa sorudaki dönemle en iyi eşleşen başlık seçilir", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await ask(req("Kasım operasyon raporu sevkiyat hakkında ne diyor?"))).json()) as AskBody;
    const docTitles = body.sources.filter((s) => s.kind === "document").map((s) => s.title);
    expect(docTitles).toContain("Operasyon raporu Kasım 2026");
    expect(docTitles).not.toContain("Operasyon raporu Ekim 2026");
  });

  it("'plan' gibi kavram olarak da kullanılan isimlerde belge yoksa 'bulunamadı' denmez", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await ask(req("Satış planı hedefe göre nasıl?"))).json()) as AskBody;
    expect(body.statements.some((s) => s.source === "belge-arama")).toBe(false);
  });

  it("belge adı geçmeyen soruda rastgele belge eklenmez", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await ask(req("Müşteri kayıp oranımız nedir?"))).json()) as AskBody;
    expect(body.statements.some((s) => s.source.includes("· parça"))).toBe(false);
    expect(body.statements.some((s) => s.text.includes("bulunamadı") && s.source === "belge-arama")).toBe(false);
  });
});

describe("S1/S4 — deterministik hesap ve kaynak gösterimi", () => {
  it("S1: kalan fark sunucuda hesaplanır; kanıtta olmayan sayı içeren ifade gösterilmez", async () => {
    const seen = mockModel((refOf) => {
      const gap = refOf((s) => s.includes("+ kpi-tanım:Satış"));
      const current = refOf((s) => s === "kpi:Satış@org");
      return {
        answer: "Satış hedefin %80'inde; hedefe kalan fark 20.000 TL. Ortalama aylık satış 75.000 TL.",
        answerSourceRefs: [gap],
        statements: [
          { label: "fact", text: "Hedefe kalan fark 20.000 TL.", sourceRefs: [gap] },
          { label: "inference", text: "Ortalama aylık satış 75.000 TL.", sourceRefs: [current] },
        ],
      };
    });
    const body = (await (await ask(req("Satış hedefimize göre durumumuz nedir?"))).json()) as AskBody;
    expect(seen.prompt).toContain("Satış hedefe kalan fark 20000 TL (100000 - 80000)");
    expect(seen.prompt).toContain("Kanıtta yazılı olmayan hiçbir sayı üretme");
    expect(body.synthesis).toBe("llm");
    expect(body.statements.map((s) => s.text)).toEqual(["Hedefe kalan fark 20.000 TL."]);
    expect(body.answer).toBe("Satış hedefin %80'inde; hedefe kalan fark 20.000 TL.");
    expect(body.note).toBe("Kanıtta bulunmayan sayı içeren 2 ifade gösterilmedi.");
  });

  it("S4: kaynaklar arası fark hesaplanır; konnektör kaynağı hash yerine adıyla, asıl ref korunur", async () => {
    process.env.AI_POLICY = "DEMO_DETERMINISTIC";
    const body = (await (await ask(req("Teslimat süresi kaç gün? Kaynaklar aynı değeri mi gösteriyor?"))).json()) as AskBody;
    const spread = body.statements.find((s) => s.text.includes("kaynaklar arası fark"))!;
    expect(spread.derived).toBe(true);
    expect(spread.text).toContain("kaynaklar arası fark 1.7 gün");
    for (const statement of body.statements) expect(statement.source).not.toContain("@connector:");
    const wms = body.statements.find((s) => s.text.startsWith("Teslimat süresi — WMS Ankara"))!;
    expect(wms.source).toBe("Teslimat süresi · WMS Ankara (SENTETİK)");
    expect(wms.sourceRef).toMatch(/^kpi:Teslimat süresi@connector:[0-9a-f]+$/);
    expect(body.sources.some((s) => s.ref.includes("@connector:") && s.title === "Teslimat süresi · WMS Ankara (SENTETİK)")).toBe(true);
  });

  it("answerSources aynı kaynağa çözülen ref'leri tekrarlamaz; geçersiz ref gösterilmez", async () => {
    mockModel((refOf, prompt) => {
      const current = refOf((s) => s === "kpi:Satış@org");
      const previous = [...prompt.matchAll(/"ref":"(E\d+)","source":"kpi:Satış@org","text":"Satış önceki/g)][0][1];
      return {
        answer: "Kasım satışı 80.000 TL, Ekim 70.000 TL (E99).",
        answerSourceRefs: [current, previous],
        statements: [
          { label: "fact", text: "Kasım satışı 80.000 TL.", sourceRefs: [current] },
          { label: "fact", text: "Ekim satışı 70.000 TL.", sourceRefs: [previous, current] },
        ],
      };
    });
    const body = (await (await ask(req("Satış önceki aya göre nasıl?"))).json()) as AskBody;
    expect(body.answerSources).toEqual(["kpi:Satış@org"]);
    expect(body.statements[1].source).toBe("kpi:Satış@org");
    expect(JSON.stringify(body)).not.toContain("E99");
  });
});

describe("R2 canlı bulgusu (2026-12-05) — düşünme bütçesi tükenmesi", () => {
  const question =
    "Kasım 2026 itibarıyla satış hedefe göre nasıl; Ekim 2026 satış özeti, tedarikçi toplantı notu ve pazarlama planı taslağı bu tabloyu nasıl etkiliyor?";
  const docs = ["Ekim 2026 satış özeti · parça 1", "Tedarikçi toplantı notu Kasım 2026 · parça 1", "Pazarlama planı 2027 taslağı · parça 1"];

  /** Canlı R2 yanıtının biçimi: yalnızca düşünme akışı, nihai içerik yok, finish_reason=length. */
  function mockReasoningExhaustion() {
    const seen = { bodies: [] as Record<string, unknown>[] };
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = "test-evren-key";
    process.env.EVREN_BASE_URL = "https://evren.example/v1";
    delete process.env.EVREN_MODEL;
    process.env.EVREN_REASONING_EFFORT = "low";
    global.fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
      if (!String(input).startsWith("https://evren.example/v1/")) throw new Error(`beklenmeyen ağ çağrısı: ${String(input)}`);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      seen.bodies.push(body);
      const frames = [
        { model: body.model, choices: [{ delta: { reasoning_content: "Kanıtları tek tek inceliyorum... ".repeat(40) }, finish_reason: null }] },
        {
          model: body.model,
          choices: [{ delta: {}, finish_reason: "length" }],
          usage: { prompt_tokens: 4563, completion_tokens: 4096, total_tokens: 8659, completion_tokens_details: { reasoning_tokens: 4096 } },
        },
      ];
      const text = frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("") + "data: [DONE]\n\n";
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(text));
            controller.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      );
    }) as unknown as typeof fetch;
    return seen;
  }

  it("üç belge modele gider; varsayılan model DeepSeek, bütçe sağlayıcı alt sınırının altında değil", async () => {
    const seen = mockReasoningExhaustion();
    await ask(req(question));
    expect(seen.bodies).toHaveLength(1);
    const sent = seen.bodies[0] as { model: string; max_tokens: number; reasoning_effort: string; messages: { content: string }[] };
    expect(sent.model).toBe("deepseek-v4.1-flash");
    expect(sent.reasoning_effort).toBe("low");
    expect(sent.max_tokens).toBe(8192);
    for (const doc of docs) expect(sent.messages[1].content).toContain(doc);
    // Yalnızca kanıtta bulunan türlerin kuralları gider; sıkı JSON şeması korunur.
    expect(sent.messages[1].content).not.toContain("kind=industry_pack");
    expect(sent.messages[1].content).not.toContain("kind=sector_reference");
    expect(sent.messages[1].content).toContain("ÇIKTI SÖZLEŞMESİ");
    expect(sent).toHaveProperty("response_format");
  });

  it("düşünme bütçesi tükenince boş yanıt LLM sentezi sayılmaz; kayıt tabanlı cevap ve belgeler korunur, tekrar deneme yok", async () => {
    const seen = mockReasoningExhaustion();
    const response = await ask(req(question));
    expect(response.status).toBe(200);
    const body = (await response.json()) as AskBody;
    expect(seen.bodies).toHaveLength(1);
    expect(body.synthesis).toBe("records");
    expect(body.note).toContain("kayıt tabanlı");
    expect(body.answer.trim().length).toBeGreaterThan(0);
    const docSources = body.statements.map((s) => s.source);
    expect(docSources).toEqual(expect.arrayContaining(docs));
  });

  it("Qwen yalnızca açıkça seçilirse kullanılır; DeepSeek hatasında sessizce Qwen'e geçilmez", async () => {
    const seen = mockReasoningExhaustion();
    await ask(req(question));
    expect(seen.bodies.map((b) => b.model)).toEqual(["deepseek-v4.1-flash"]);

    const explicit = mockReasoningExhaustion();
    process.env.EVREN_MODEL = "qwen3.8-flash-next";
    await ask(req(question));
    expect(explicit.bodies.map((b) => b.model)).toEqual(["qwen3.8-flash-next"]);
  });

  it("varsayılan 8192 bütçeyi kullanır; EVREN_MAX_TOKENS tavanı her zaman geçerlidir", async () => {
    let seen = mockReasoningExhaustion();
    process.env.EVREN_MAX_TOKENS = "8192";
    delete process.env.ABYS_ASK_MAX_TOKENS;
    await ask(req(question));
    expect(seen.bodies[0].max_tokens).toBe(8192);

    seen = mockReasoningExhaustion();
    process.env.ABYS_ASK_MAX_TOKENS = "8192";
    await ask(req(question));
    expect(seen.bodies[0].max_tokens).toBe(8192);

    seen = mockReasoningExhaustion();
    process.env.EVREN_MAX_TOKENS = "4096";
    await ask(req(question));
    expect(seen.bodies[0].max_tokens).toBe(4096);
    delete process.env.ABYS_ASK_MAX_TOKENS;
    delete process.env.EVREN_MAX_TOKENS;
  });

  it.skipIf(!LIVE_R2)("gerçek EVREN R2: üç isimli sentetik belgeyi Ask yanıtında kaynaklarıyla sentezler (tek çağrı)", async () => {
    const envFile = path.join(os.homedir(), ".config", "evren", "env");
    if (fs.existsSync(envFile)) {
      for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
        const match = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (!match || process.env[match[1]] !== undefined) continue;
        process.env[match[1]] = match[2].replace(/^['\"]|['\"]$/g, "");
      }
    }
    if (!process.env.EVREN_API_KEY) throw new Error("EVREN_API_KEY yok; canlı R2 testi çalıştırılamaz");
    const creditCap = Number(process.env.ABYS_LIVE_ASK_R2_CREDIT_CAP);
    if (!Number.isFinite(creditCap) || creditCap <= 0) throw new Error("Canlı R2 testi için pozitif ABYS_LIVE_ASK_R2_CREDIT_CAP zorunlu");
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_MAX_TOKENS = "8192";
    process.env.ABYS_ASK_MAX_TOKENS = "8192";
    process.env.EVREN_REASONING_EFFORT = "low";
    process.env.ABYS_AI_PAID_CALLS = "enabled";
    process.env.ABYS_AI_MAX_CONCURRENCY = "1";
    process.env.ABYS_AI_DAILY_CALL_BUDGET = "1";
    process.env.ABYS_AI_GLOBAL_DAILY_CALL_BUDGET = "1";
    process.env.ABYS_AI_DAILY_CREDIT_BUDGET = String(creditCap);

    global.fetch = originalFetch;
    const response = await ask(req(question));
    expect(response.status).toBe(200);
    const body = (await response.json()) as AskBody;
    expect(body.synthesis).toBe("llm");
    expect(body.synthesisProvider).toBe("evren");
    expect(body.answer.trim().length).toBeGreaterThan(20);
    const sourceTitles = body.sources.filter((source) => source.kind === "document").map((source) => source.title);
    for (const title of docs.map((document) => document.replace(" · parça 1", ""))) expect(sourceTitles).toContain(title);
    expect(body.answerSources?.length).toBeGreaterThan(0);
    expect(body.statements.length).toBeGreaterThan(0);
    for (const statement of body.statements) expect(statement.source.trim().length).toBeGreaterThan(0);

    const { rows } = await getDb().query<{ calls: number; credits: number; output_valid: boolean }>(
      "SELECT COALESCE(SUM(call_count), 0)::int AS calls, COALESCE(SUM(credits_charged), 0)::float AS credits, bool_and(output_valid) AS output_valid FROM model_runs WHERE org_id = $1 AND task_type = 'ask_grounded_answer'",
      [ORG]
    );
    expect(Number(rows[0]?.calls ?? 0)).toBe(1);
    expect(Number(rows[0]?.credits ?? 0)).toBeLessThanOrEqual(creditCap);
    expect(rows[0]?.output_valid).toBe(true);
  }, 600_000);
});

describe("AI kapısı reddi notu isteğin dilinde", () => {
  it("ücretli çağrılar kapalı: model çağrılmaz; not EN'de İngilizce, TR'de Türkçe; kayıt tabanlı cevap korunur", async () => {
    const seen = mockModel(() => ({ answer: "x", answerSourceRefs: [], statements: [] }));
    process.env.ABYS_AI_PAID_CALLS = "disabled";
    try {
      const en = (await (await ask(req("Satış hedefin neresinde?", "en"))).json()) as AskBody;
      expect(seen.calls).toBe(0);
      expect(en.answer.length).toBeGreaterThan(0);
      expect(en.note).toMatch(/^Paid AI calls are disabled on this installation.* Showing a records-based answer\.$/);
      expect(en.note).not.toMatch(/[ğışçöü]|Kayıt tabanlı/i);
      const tr = (await (await ask(req("Satış hedefin neresinde?", "tr"))).json()) as AskBody;
      expect(tr.note).toMatch(/^Ücretli AI çağrıları bu kurulumda kapalı.* Kayıt tabanlı cevap gösteriliyor\.$/);
    } finally {
      delete process.env.ABYS_AI_PAID_CALLS;
    }
  });
});
