import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * EVREN kabul testi (2026-12-04) S8/S9 bulguları:
 *  S8: risk değerlendirmesinde model girdide olmayan yüzde/fark üretti
 *      ("hedefi %110 aşıyor", "%20 altında"). Bu sayılar kullanıcıya ve
 *      kalıcı risk sinyaline gitmez; "AI taslağı — doğrulanmadı" etiketi korunur.
 *  S9: karar analizinde kaynakta olmayan dönem varsayımı ("Aralık kampanya
 *      dönemi") gerçek olgu gibi sunuldu; başlıktaki türetilmiş sayı denetlenmiyordu.
 * İzole PGlite, sentetik veri; ağ çağrısı yok (fetch taklit edilir).
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-risk-gaps-${process.pid}-${randomUUID()}`);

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
const { verifyRiskAssessments } = await import("../src/lib/ai/verify-risk");
const { verifyDecisionCases } = await import("../src/lib/ai/verify-cases");
const { localizeServerText } = await import("../src/lib/server-text-i18n");
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { POST: assessRisk } = await import("../src/app/api/assess-risk/route");
type AiDecisionCase = import("../src/lib/ai/provider").AiDecisionCase;

const ORG = "org-risk-gaps";
const ENV_KEYS = ["AI_POLICY", "EVREN_API_KEY", "EVREN_BASE_URL", "EVREN_MODEL", "EVREN_REASONING_EFFORT"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = global.fetch;

const DATA = `SENTETİK TEST VERİSİ — Kasım 2026
Satış (TL);70000;80000;100000
Teslimat süresi (gün, WMS Ankara);-;4,2;2
İade oranı (%);1,05;4,8;1
Not: Kasım'da Ankara deposunda 3 gün WMS kesintisi oldu.`;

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

beforeAll(async () => {
  await migrate();
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [ORG, "Sentetik Test AŞ"]);
  await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'data_admin', $5)", [
    "u-risk-gaps",
    ORG,
    "data@risk-gaps.test",
    "Sentetik Veri",
    hashPassword("sentetik-parola-123"),
  ]);
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("u-risk-gaps", ORG));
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

describe("S8 — risk değerlendirmesi sayı doğrulaması (birim)", () => {
  it("girdide olmayan yüzde/fark cümlesi çıkarılır ve not düşülür; seviye değişmez", () => {
    const { assessments, removedSentences } = verifyRiskAssessments(
      [
        {
          categoryId: "supply-chain",
          categoryLabel: "Tedarik Zinciri Riski",
          severity: "warning",
          explanation: "Ankara WMS teslimat süresi 4,2 gün ile 2 günlük hedefi %110 aşıyor. Kasım'da 3 günlük WMS kesintisi yaşandı.",
          recommendedAction: "WMS kesintisinin kök nedenini bul.",
        },
        {
          categoryId: "revenue",
          categoryLabel: "Gelir Riski",
          severity: "warning",
          explanation: "Kasım satışı 80.000 TL; hedef 100.000 TL.",
          recommendedAction: "Satış planını gözden geçir.",
        },
      ],
      DATA
    );
    expect(removedSentences).toEqual([1, 0]);
    expect(assessments[0].explanation).toBe(
      "Kasım'da 3 günlük WMS kesintisi yaşandı. [Otomatik doğrulama: kaynak veride bulunmayan sayı içeren 1 cümle çıkarıldı.]"
    );
    expect(assessments[0].severity).toBe("warning");
    expect(assessments[1].explanation).toBe("Kasım satışı 80.000 TL; hedef 100.000 TL.");
  });

  it("tüm cümleler desteksizse açıklama gösterilmez, nedeni yazılır", () => {
    const { assessments } = verifyRiskAssessments(
      [{ categoryId: "revenue", categoryLabel: "Gelir", severity: "critical", explanation: "Satış hedefin %20 altında.", recommendedAction: "Fiyatı %15 düşür." }],
      DATA
    );
    expect(assessments[0].explanation).toContain("Model açıklaması kaynak veride bulunmayan sayılar içerdiği için gösterilmedi.");
    expect(assessments[0].recommendedAction).toBe("Model önerisi kaynak veride bulunmayan sayılar içerdiği için gösterilmedi.");
  });
});

describe("S8 — POST /api/assess-risk (gerçek rota)", () => {
  it("desteksiz sayı kullanıcıya ve kalıcı sinyale gitmez; AI taslağı etiketi korunur", async () => {
    process.env.AI_POLICY = "EVREN_ONLY";
    process.env.EVREN_API_KEY = "test-evren-key";
    process.env.EVREN_BASE_URL = "https://evren.example/v1";
    process.env.EVREN_MODEL = "qwen3.8-flash-next";
    process.env.EVREN_REASONING_EFFORT = "low";
    global.fetch = vi.fn(async (input: unknown) => {
      if (!String(input).startsWith("https://evren.example/v1/")) throw new Error(`beklenmeyen ağ çağrısı: ${String(input)}`);
      return sse(
        JSON.stringify({
          assessments: [
            {
              categoryId: "supply-chain",
              categoryLabel: "Tedarik Zinciri Riski",
              severity: "warning",
              explanation: "Ankara WMS teslimat süresi 4,2 gün ile hedefi %110 aşıyor. Kasım'da 3 gün WMS kesintisi oldu.",
              recommendedAction: "Kesintinin kök nedenini bul.",
            },
          ],
        })
      );
    }) as unknown as typeof fetch;

    const res = await assessRisk(
      new NextRequest("http://localhost/api/assess-risk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sectorId: "retail", data: DATA }),
      })
    );
    const text = await res.text();
    global.fetch = originalFetch;
    const result = text
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type: string; data?: { assessments: Record<string, unknown>[]; provenance: string } })
      .find((event) => event.type === "result");
    expect(result?.data?.provenance).toBe("ai_unverified");
    const assessment = result!.data!.assessments[0];
    expect(String(assessment.explanation)).not.toContain("110");
    expect(String(assessment.explanation)).toContain("1 cümle çıkarıldı");
    expect((assessment.provenance as { verified: boolean }).verified).toBe(false);
    const persisted = await getDb().query<{ payload: unknown }>("SELECT payload FROM signals WHERE org_id = $1", [ORG]);
    expect(JSON.stringify(persisted.rows)).not.toContain("110");
  });
});

describe("S9 — karar analizi: kaynakta olmayan varsayım ve sayı", () => {
  const sources = { data: DATA, constraints: "", domainKnowledge: "", decisionMemory: "" };
  const base: AiDecisionCase = {
    categoryId: "customer-experience",
    categoryLabel: "Müşteri Deneyimi Riski",
    severity: "critical",
    title: "İade oranı Kasım'da 1,05%'ten 4,8%'e sıçradı",
    businessImpact: "İade oranındaki sıçrama gelir kaybı yaratır.",
    confidence: 80,
    confidenceRationale: "KPI verisi güçlü.",
    evidence: [{ source: "Operasyonel veri", fact: "İade oranı 1,05% → 4,8%", reliability: "verified" }],
    assumptions: [],
    historicalComparison: "Geçmiş veri sağlanmadı.",
    counterfactual: {
      narrative: "Aksiyon alınmazsa yüksek iade oranı Aralık kampanya dönemine taşınır.",
      projectedImpact: "Kampanya döneminde mutlak kayıp büyür.",
      timeHorizon: "1–2 ay (Aralık kampanya dönemine kadar)",
    },
    options: [],
    recommendedOptionRank: 1,
  } as unknown as AiDecisionCase;

  it("kaynakta olmayan dönem/olay varsayımı açıkça varsayım olarak etiketlenir ve güven sınırlanır", () => {
    const { cases } = verifyDecisionCases([base], sources);
    const verified = cases[0];
    expect(verified.assumptions).toContain(
      "Varsayım (kaynakta yok, doğrulanmadı): karşı senaryo «Aralık» dönemine ve «kampanya» olayına dayanıyor; bu bilgiler girdi verisinde yer almıyor."
    );
    expect(verified.counterfactual.narrative.startsWith("[Varsayım — kaynakta yok] ")).toBe(true);
    expect(verified.confidence).toBeLessThanOrEqual(85);
    expect(verified.confidenceRationale).toContain("kaynakta bulunmayan varsayım");
    expect(localizeServerText(verified.assumptions[0], "en")).toBe(
      "Assumption (not in the source, unverified): the counterfactual relies on «Aralık» period(s) and «kampanya» event(s); this information is not in the input data."
    );
    expect(localizeServerText(verified.counterfactual.narrative, "en").startsWith("[Assumption — not in the source] ")).toBe(true);
  });

  it("kaynakta geçen dönem varsayım sayılmaz", () => {
    const fine = {
      ...base,
      counterfactual: { narrative: "Aksiyon alınmazsa Kasım'daki yüksek iade sürer.", projectedImpact: "Kayıp büyür.", timeHorizon: "1 ay" },
    } as AiDecisionCase;
    const { cases } = verifyDecisionCases([fine], sources);
    expect(cases[0].assumptions).toEqual([]);
    expect(cases[0].confidence).toBe(80);
  });

  it("birimli küçük tam sayı ('hedefin 5 katı', '%7') desteksiz sayılır; kaynaktaki küçük değer desteklidir", () => {
    const multiple = { ...base, title: "İade oranı hedefin 5 katına çıktı", businessImpact: "Kayıp %7 arttı.", counterfactual: { narrative: "", projectedImpact: "", timeHorizon: "" } } as AiDecisionCase;
    expect(verifyDecisionCases([multiple], sources).unsupportedCounts[0]).toBe(2);
    const fromSource = { ...base, title: "İade oranı %4,8; hedef %1", counterfactual: { narrative: "", projectedImpact: "", timeHorizon: "" } } as AiDecisionCase;
    expect(verifyDecisionCases([fromSource], sources).unsupportedCounts[0]).toBe(0);
  });

  it("risk açıklamasında desteksiz '5 katı' cümlesi çıkarılır", () => {
    const { removedSentences } = verifyRiskAssessments(
      [{ categoryId: "cx", categoryLabel: "Müşteri", severity: "critical", explanation: "İade oranı hedefin yaklaşık 5 katı. Kasım'da sıçradı.", recommendedAction: "İncele." }],
      DATA
    );
    expect(removedSentences).toEqual([1]);
  });

  it("başlık ve küçük ondalık türetilmiş sayılar da denetlenir (ör. 'hedefin 3,7 katı')", () => {
    const derived = { ...base, title: "İade oranı hedefin 3,7 katına çıktı", counterfactual: { narrative: "", projectedImpact: "", timeHorizon: "" } } as AiDecisionCase;
    const { unsupportedCounts, cases } = verifyDecisionCases([derived], sources);
    expect(unsupportedCounts[0]).toBe(1);
    expect(cases[0].confidence).toBeLessThanOrEqual(85);
  });
});
