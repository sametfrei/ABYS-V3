import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-sector-intel-${process.pid}-${randomUUID()}`);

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

const nextHeaders = (await import("next/headers")) as unknown as { __setTestCookie: (n: string, v: string | undefined) => void };
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const catalogRoute = await import("../src/app/api/sector-intel/route");
const sectorRoute = await import("../src/app/api/sector-intel/[code]/route");
const focusRoute = await import("../src/app/api/sector-intel/focus/route");
const runRoute = await import("../src/app/api/sector-intel/tools/[toolId]/run/route");
const caseRoute = await import("../src/app/api/sector-intel/runs/[id]/case/route");
const { listCasesForOrg } = await import("../src/lib/db/repos/decisions");
const { SOLUTION_TOOLS } = await import("../src/lib/sector-intel/tools");
const decisionsRoute = await import("../src/app/api/decisions/route");

const ORG_A = "org-si-a";
const ORG_B = "org-si-b";
let ceoA: string;
let guestA: string;
let ceoB: string;

const json = (body: unknown, method = "POST") =>
  new Request("http://localhost/api/sector-intel", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function uploadReq(csv: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set("file", new File([csv], "stok.csv", { type: "text/csv" }));
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return new Request("http://localhost/api/sector-intel/tools/x/run", { method: "POST", body: form });
}

const p = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, name] of [[ORG_A, "A"], [ORG_B, "B"]]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [id, name]);
  }
  const pw = hashPassword("mevcut-parola-123");
  for (const [id, org, role] of [["si-ceo-a", ORG_A, "ceo"], ["si-guest-a", ORG_A, "guest"], ["si-ceo-b", ORG_B, "ceo"]] as const) {
    await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, org, `${id}@si.test`, id, role, pw]);
  }
  ceoA = await createSession("si-ceo-a", ORG_A);
  guestA = await createSession("si-guest-a", ORG_A);
  ceoB = await createSession("si-ceo-b", ORG_B);
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("Sektörel İstihbarat API", () => {
  it("oturum ve izin ister", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await catalogRoute.GET()).status).toBe(401);
    nextHeaders.__setTestCookie(SESSION_COOKIE, guestA);
    expect((await catalogRoute.GET()).status).toBe(403);
    expect((await runRoute.POST(json({ source: "sample" }), p({ toolId: "inventory_health" }))).status).toBe(403);
  });

  it("katalog tüm NACE düğümlerini ve sektör dosyasını kaynaklarıyla döndürür", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const cat = (await (await catalogRoute.GET()).json()) as { catalog: unknown[]; focus: unknown; tools: unknown[] };
    expect(cat.catalog.length).toBeGreaterThan(100);
    expect(cat.focus).toBeNull();
    expect(cat.tools.length).toBe(13);
    const res = await sectorRoute.GET(new Request("http://localhost"), p({ code: "47" }));
    const view = (await res.json()) as { dossier: { problems: { id: string }[] }; sources: { id: string; freshness: string }[] };
    expect(view.dossier.problems.map((x) => x.id)).toContain("47-oos");
    expect(view.sources.every((s) => ["current", "aging", "stale"].includes(s.freshness))).toBe(true);
    expect((await sectorRoute.GET(new Request("http://localhost"), p({ code: "zzz" }))).status).toBe(404);
  });

  it("sektör odağını doğrular, kaydeder ve kurum kapsamında tutar", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const bad = await focusRoute.PUT(json({ naceCode: "47", scale: "small", operatingModel: "b2c", priorities: ["A-loss"] }, "PUT") as never);
    expect(bad.status).toBe(400);
    const ok = await focusRoute.PUT(json({ naceCode: "47", scale: "small", operatingModel: "b2c", priorities: ["47-oos", "47-over"] }, "PUT") as never);
    expect(ok.status).toBe(200);
    const cat = (await (await catalogRoute.GET()).json()) as { focus: { naceCode: string; priorities: string[] } };
    expect(cat.focus).toMatchObject({ naceCode: "47", priorities: ["47-oos", "47-over"] });
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    expect(((await (await catalogRoute.GET()).json()) as { focus: unknown }).focus).toBeNull();
  });

  it("örnek veriyle çalışır ama örnek sonuç karar vakasına dönüştürülemez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await runRoute.POST(json({ source: "sample", naceCode: "47", problemId: "47-oos" }), p({ toolId: "inventory_health" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { run: { id: string; dataSource: string; result: { ok: boolean } }; canCreateCase: boolean };
    expect(body.run.dataSource).toBe("sample");
    expect(body.canCreateCase).toBe(false);
    const conv = await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: body.run.id }));
    expect(conv.status).toBe(409);
    expect(((await conv.json()) as { code: string }).code).toBe("sample_data");
  });

  it("yüklenen veriyle analiz → karar vakası (idempotent, kanıtlı, kurum kapsamlı)", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const csv = "Ürün;Eldeki Stok;Günlük Satış;Tedarik Süresi;Birim Maliyet\nA;10;5;4;10\nB;1000;2;10;50\nC;100;4;5;1\n";
    const res = await runRoute.POST(uploadReq(csv, { naceCode: "47", problemId: "47-oos" }), p({ toolId: "inventory_health" }));
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const body = JSON.parse(text) as { run: { id: string; result: { metrics: { key: string; value: number }[] } }; canCreateCase: boolean };
    expect(body.canCreateCase).toBe(true);
    expect(body.run.result.metrics.find((m) => m.key === "tied_capital")?.value).toBe(46900);

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    expect((await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: body.run.id }))).status).toBe(404);

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const conv = await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: body.run.id }));
    expect(conv.status).toBe(201);
    const { caseId } = (await conv.json()) as { caseId: string };
    const again = await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: body.run.id }));
    expect(again.status).toBe(200);
    expect(((await again.json()) as { caseId: string }).caseId).toBe(caseId);

    const cases = await listCasesForOrg(ORG_A);
    const created = cases.find((c) => c.id === caseId)!;
    // Kurum sektörüyle kaydedilir (Karar Merkezi kurum sektörüne göre listeler).
    expect(created.sectorId).toBe("retail");
    expect((await listCasesForOrg(ORG_A, "retail")).some((c) => c.id === caseId)).toBe(true);
    expect(created.case.categoryId).toBe("sector_solution:inventory_health");
    expect(created.case.businessImpact).toContain("46.900");
    expect(created.case.evidence.some((e) => e.source.includes("IHL"))).toBe(true);
    expect(created.case.options[0].feasible).toBe(true);
    expect((await listCasesForOrg(ORG_B)).some((c) => c.id === caseId)).toBe(false);

    const audit = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE org_id = $1 AND type = 'solution_case_created'", [ORG_A]);
    expect(audit.rows[0].n).toBe(1);
  });

  it("tüm araçlar kullanıcı verisiyle (JSON dosyası) analiz → karar vakası üretir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    for (const tool of SOLUTION_TOOLS) {
      const form = new FormData();
      form.set("file", new File([JSON.stringify(tool.sampleRows())], `${tool.id}.json`, { type: "application/json" }));
      form.set("naceCode", "C");
      const res = await runRoute.POST(new Request("http://localhost", { method: "POST", body: form }), p({ toolId: tool.id }));
      const text = await res.text();
      expect(res.status, `${tool.id}: ${text.slice(0, 200)}`).toBe(200);
      const body = JSON.parse(text) as { run: { id: string; dataSource: string }; canCreateCase: boolean };
      expect(body.run.dataSource, tool.id).toBe("upload");
      expect(body.canCreateCase, tool.id).toBe(true);
      const conv = await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: body.run.id }));
      expect(conv.status, tool.id).toBe(201);
    }
    const cases = await listCasesForOrg(ORG_A);
    const toolIds = new Set(cases.map((c) => c.case.categoryId).filter((id) => id.startsWith("sector_solution:")));
    expect(toolIds.size).toBe(SOLUTION_TOOLS.length);
    // Vaka mevcut yönetişimli akışla karara ve sorumlu atanmış aksiyona dönüşür.
    const target = cases.find((c) => c.case.categoryId === "sector_solution:receivables_risk")!;
    const decide = await decisionsRoute.POST(new Request("http://localhost/api/decisions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caseId: target.id, sectorId: target.sectorId, choice: "accepted", chosenAction: target.case.options[0].title, reason: "Kabul testi" }),
    }) as never);
    const decideText = await decide.text();
    expect(decide.status, decideText).toBe(200);
    const actions = await getDb().query<{ title: string; status: string; due_at: string | Date | null }>("SELECT title, status, due_at FROM actions WHERE org_id = $1 AND case_id = $2", [ORG_A, target.id]);
    expect(actions.rows).toHaveLength(1);
    // Alacak aracının önerdiği hedef süre: 7 gün → aksiyon vadesi
    const dueDays = (new Date(actions.rows[0].due_at!).getTime() - Date.now()) / 86_400_000;
    expect(dueDays).toBeGreaterThan(6.9);
    expect(dueDays).toBeLessThan(7.1);
    expect(actions.rows[0]).toMatchObject({ title: target.case.options[0].title, status: "open" });
    for (const c of cases.filter((x) => x.case.categoryId.startsWith("sector_solution:"))) {
      expect(c.sectorId).toBe("retail"); // kurum sektörü (NACE "C" olsa da)
      expect(c.case.options.some((o) => o.feasible), c.case.categoryId).toBe(true);
      expect(c.case.evidence.every((e) => e.reliability === "verified"), c.case.categoryId).toBe(true);
    }
  });

  it("eksik sütunlu dosyada sonuç uydurmaz (422) ve vaka oluşturmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await runRoute.POST(uploadReq("x,y\n1,2\n"), p({ toolId: "inventory_health" }));
    expect(res.status).toBe(422);
    const body = (await res.json()) as { run: { id: string; result: { issues: string[] } }; canCreateCase: boolean };
    expect(body.canCreateCase).toBe(false);
    expect(body.run.result.issues[0]).toMatch(/Eksik zorunlu sütun/);
    expect((await caseRoute.POST(new Request("http://localhost", { method: "POST" }), p({ id: body.run.id }))).status).toBe(409);
  });

  it("araç çalıştırma kurum başına hız sınırlıdır; başka kurumu etkilemez", async () => {
    const { resetRateLimits } = await import("../src/lib/rate-limit");
    resetRateLimits();
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    for (let i = 0; i < 30; i++) {
      expect((await runRoute.POST(json({ source: "sample" }), p({ toolId: "demand_forecast" }))).status, `run ${i}`).toBe(200);
    }
    const limited = await runRoute.POST(json({ source: "sample" }), p({ toolId: "demand_forecast" }));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    expect((await runRoute.POST(json({ source: "sample" }), p({ toolId: "demand_forecast" }))).status).toBe(200);
    resetRateLimits();
  });
});
