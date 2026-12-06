import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Karar vakası sahipliği — repo (atama, değişmeyen kayıt, kaldırma, denetim, kurallar),
 * API (yetki, doğrulama TR/EN, kiracı izolasyonu) ve öncelik kuyruğu entegrasyonu. İzole PGlite.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-case-assign-${process.pid}-${randomUUID()}`);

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
const { assignCase, getCaseAssignment, listAssignableUsers } = await import("../src/lib/db/repos/case-assignment");
const { buildPriorityQueue } = await import("../src/lib/db/repos/priorities");
const { scoreCase } = await import("../src/lib/priorities");
const { GET, PUT } = await import("../src/app/api/decision-cases/[id]/assignment/route");
const { GET: listCasesGET } = await import("../src/app/api/decision-cases/route");
const { casesAssignedToMe } = await import("../src/lib/decisions");

const ORG_A = "org-assign-a";
const ORG_B = "org-assign-b";
let seq = 0;

function dayOffset(days: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days)).toISOString().slice(0, 10);
}

async function seedCase(orgId: string, title: string, status = "open") {
  const id = `case-as-${++seq}`;
  await getDb().query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
     VALUES ($1, $2, 'retail', 'risk', 'warning', $3, $4, 60, '{}'::jsonb)`,
    [id, orgId, status, title]
  );
  return id;
}

async function signIn(userId: string, orgId: string) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(userId, orgId));
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (id: string) => GET(new NextRequest(`http://x/api/decision-cases/${id}/assignment`), ctx(id));
const put = (id: string, body: unknown, lang?: string) =>
  PUT(
    new NextRequest(`http://x/api/decision-cases/${id}/assignment`, {
      method: "PUT",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", ...(lang ? { cookie: `abys_lang=${lang}` } : {}) },
    }),
    ctx(id)
  );

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, name] of [[ORG_A, "Atama A"], [ORG_B, "Atama B"]]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [id, name]);
  }
  for (const [id, org, role, name, status] of [
    ["u-as-ceo", ORG_A, "ceo", "Ayşe CEO", "active"],
    ["u-as-mgr", ORG_A, "dept_manager", "Mehmet Müdür", "active"],
    ["u-as-analyst", ORG_A, "analyst", "Ali Analist", "active"],
    ["u-as-off", ORG_A, "clevel", "Pasif Direktör", "disabled"],
    ["u-as-b", ORG_B, "ceo", "Bora CEO", "active"],
  ]) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash, status) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [id, org, `${id}@assign.test`, name, role, hashPassword("sentetik-parola-123"), status]
    );
  }
});

afterAll(async () => {
  await getDb().close();
});

describe("repo", () => {
  it("aday karar vericiler: yalnız aktif, karar yetkili, aynı kurum", async () => {
    expect((await listAssignableUsers(ORG_A)).map((u) => u.id)).toEqual(["u-as-ceo", "u-as-mgr"]);
  });

  it("atama, değişmeyen kayıt, son tarih değişimi, kaldırma ve denetim önce/sonra", async () => {
    const id = await seedCase(ORG_A, "Tedarikçi değişikliği");
    const first = await assignCase({ orgId: ORG_A, caseId: id, assigneeId: "u-as-mgr", decideBy: dayOffset(5), actorId: "u-as-ceo", actorName: "Ayşe CEO" });
    expect(first).toMatchObject({ changed: true, assignment: { assigneeId: "u-as-mgr", assigneeName: "Mehmet Müdür", decideBy: dayOffset(5), assignedBy: "Ayşe CEO" } });
    expect((await assignCase({ orgId: ORG_A, caseId: id, assigneeId: "u-as-mgr", decideBy: dayOffset(5), actorId: "u-as-ceo", actorName: "Ayşe CEO" })).changed).toBe(false);
    await assignCase({ orgId: ORG_A, caseId: id, assigneeId: "u-as-mgr", decideBy: null, actorId: "u-as-ceo", actorName: "Ayşe CEO" });
    expect((await getCaseAssignment(ORG_A, id))?.assignment).toMatchObject({ assigneeId: "u-as-mgr", decideBy: null });
    // Sahip kaldırılırsa son tarih de kalkar (sahipsiz son tarih yok).
    const cleared = await assignCase({ orgId: ORG_A, caseId: id, assigneeId: null, decideBy: dayOffset(3), actorId: "u-as-ceo", actorName: "Ayşe CEO" });
    expect(cleared).toEqual({ changed: true, assignment: null });
    const row = await getDb().query("SELECT assignee_id, decide_by, assigned_by, assigned_at FROM decision_cases WHERE id=$1", [id]);
    expect(row.rows[0]).toEqual({ assignee_id: null, decide_by: null, assigned_by: null, assigned_at: null });
    const audit = await getDb().query<{ type: string; detail: string }>(
      "SELECT type, detail FROM audit_events WHERE org_id=$1 AND type LIKE 'decision_case_%assigned' ORDER BY created_at, id",
      [ORG_A]
    );
    expect(audit.rows.map((r) => r.type)).toEqual(["decision_case_assigned", "decision_case_assigned", "decision_case_unassigned"]);
    expect(JSON.parse(audit.rows[1].detail)).toEqual({
      actorId: "u-as-ceo",
      caseId: id,
      before: { assigneeId: "u-as-mgr", decideBy: dayOffset(5) },
      after: { assigneeId: "u-as-mgr", decideBy: null },
    });
  });

  it("kurallar: yetkisiz/pasif/başka kurum kullanıcısı, kapalı vaka, başka kurum vakası", async () => {
    const id = await seedCase(ORG_A, "Kurallar");
    for (const assigneeId of ["u-as-analyst", "u-as-off", "u-as-b", "yok"]) {
      const err = await assignCase({ orgId: ORG_A, caseId: id, assigneeId, decideBy: null, actorId: "u-as-ceo", actorName: "Ayşe CEO" }).catch((e: unknown) => e);
      expect(err).toMatchObject({ name: "CaseAssignmentError", reason: "invalid_assignee" });
    }
    const decided = await seedCase(ORG_A, "Kapalı", "decided");
    await expect(assignCase({ orgId: ORG_A, caseId: decided, assigneeId: "u-as-ceo", decideBy: null, actorId: "u-as-ceo", actorName: "Ayşe CEO" })).rejects.toMatchObject({ reason: "not_open" });
    const bCase = await seedCase(ORG_B, "B vakası");
    await expect(assignCase({ orgId: ORG_A, caseId: bCase, assigneeId: "u-as-ceo", decideBy: null, actorId: "u-as-ceo", actorName: "Ayşe CEO" })).rejects.toMatchObject({ reason: "not_found" });
    expect(await getCaseAssignment(ORG_A, bCase)).toBeNull();
  });
});

describe("API", () => {
  it("401; analist görür ama atayamaz (403, aday yok); yetkili atar; 'size atandı' işareti", async () => {
    const id = await seedCase(ORG_A, "API vakası");
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await get(id)).status).toBe(401);
    expect((await put(id, { assigneeId: null, decideBy: null })).status).toBe(401);

    await signIn("u-as-analyst", ORG_A);
    const view = await get(id);
    expect(view.status).toBe(200);
    expect(await view.json()).toMatchObject({ caseStatus: "open", assignment: null, canAssign: false, assignees: [] });
    expect((await put(id, { assigneeId: "u-as-mgr", decideBy: null })).status).toBe(403);

    await signIn("u-as-ceo", ORG_A);
    const ok = await put(id, { assigneeId: "u-as-mgr", decideBy: dayOffset(2) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ changed: true, viewerIsAssignee: false, assignment: { assigneeName: "Mehmet Müdür", decideBy: dayOffset(2) } });
    const ceoView = (await (await get(id)).json()) as { canAssign: boolean; assignees: Array<{ id: string }> };
    expect(ceoView.canAssign).toBe(true);
    expect(ceoView.assignees.map((a) => a.id)).toEqual(["u-as-ceo", "u-as-mgr"]);

    await signIn("u-as-mgr", ORG_A);
    expect(((await (await get(id)).json()) as { viewerIsAssignee: boolean }).viewerIsAssignee).toBe(true);
  });

  it("doğrulama 400 TR/EN, kapalı vaka 409, başka kurum 404; kayıt değişmez", async () => {
    await signIn("u-as-ceo", ORG_A);
    const id = await seedCase(ORG_A, "Doğrulama vakası");
    const cases: Array<[unknown, RegExp]> = [
      [{ assigneeId: null, decideBy: dayOffset(3) }, /^Son tarih için önce bir karar sahibi seçin/],
      [{ assigneeId: "u-as-mgr", decideBy: "2026-02-30" }, /^Karar son tarihi geçerli bir gün olmalı/],
      [{ assigneeId: "u-as-mgr", decideBy: dayOffset(-1) }, /^Karar son tarihi geçmişte olamaz/],
      [{ assigneeId: "u-as-mgr", decideBy: dayOffset(2000) }, /^Karar son tarihi en fazla 5 yıl/],
      [{ assigneeId: "u-as-analyst", decideBy: null }, /^Karar sahibi, kurumunuzda karar verme yetkisi olan/],
      [{ assigneeId: "u-as-mgr", decideBy: null, orgId: ORG_B }, /^Geçersiz (girdi|istek gövdesi)/],
      [{ assigneeId: "u-as-mgr" }, /^Geçersiz (girdi|istek gövdesi)/],
      ["{bozuk", /^Geçersiz (girdi|istek gövdesi)/],
    ];
    for (const [body, message] of cases) {
      const res = await put(id, body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(message);
    }
    const en = await put(id, { assigneeId: "u-as-mgr", decideBy: dayOffset(-1) }, "en");
    expect(((await en.json()) as { error: string }).error).toBe("The decision deadline cannot be in the past.");

    const decided = await seedCase(ORG_A, "Kararlı vaka", "decided");
    const closed = await put(decided, { assigneeId: "u-as-mgr", decideBy: null });
    expect(closed.status).toBe(409);
    expect(((await closed.json()) as { error: string }).error).toBe("Yalnızca açık vakalara karar sahibi atanabilir.");
    expect(((await (await get(decided)).json()) as { canAssign: boolean }).canAssign).toBe(false);

    const bCase = await seedCase(ORG_B, "B gizli vaka");
    expect((await get(bCase)).status).toBe(404);
    const nf = await put(bCase, { assigneeId: "u-as-mgr", decideBy: null });
    expect(nf.status).toBe(404);
    expect(((await nf.json()) as { error: string }).error).toBe("Vaka bulunamadı.");
    const rows = await getDb().query<{ assignee_id: string | null }>("SELECT assignee_id FROM decision_cases WHERE id = ANY($1)", [[id, decided, bCase]]);
    expect(rows.rows.every((r) => r.assignee_id === null)).toBe(true);
  });
});

describe("öncelik kuyruğu entegrasyonu", () => {
  it("saf: size atandı +10, son tarih geçti +20 / yaklaşıyor +10; sahip ve vade kalemde", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const base = { id: "c", title: "t", severity: "warning", confidence: 50, createdAt: now };
    expect(scoreCase(base, now).score).toBe(40);
    const mine = scoreCase({ ...base, ownership: { assigneeName: "Ben", assignedToViewer: true, decideBy: "2026-12-04", decideByDays: -2 } }, now);
    expect(mine.score).toBe(70);
    expect(mine.factors.slice(-2)).toEqual([{ code: "assigned_to_you", points: 10 }, { code: "decide_by_overdue", points: 20, value: 2 }]);
    expect(mine).toMatchObject({ owner: "Ben", dueAt: "2026-12-04T00:00:00.000Z" });
    expect(scoreCase({ ...base, ownership: { assigneeName: "O", assignedToViewer: false, decideBy: "2026-12-08", decideByDays: 2 } }, now).score).toBe(50);
    expect(scoreCase({ ...base, ownership: { assigneeName: "O", assignedToViewer: false, decideBy: "2026-12-30", decideByDays: 24 } }, now).score).toBe(40);
  });

  it("kuyruk: atanan kişide vaka puanı artar ve sahip/vade görünür; diğerinde yalnız vade etkisi", async () => {
    const id = await seedCase(ORG_A, "Kuyruk vakası");
    await assignCase({ orgId: ORG_A, caseId: id, assigneeId: "u-as-mgr", decideBy: dayOffset(1), actorId: "u-as-ceo", actorName: "Ayşe CEO" });
    const mgr = await buildPriorityQueue({ orgId: ORG_A, userId: "u-as-mgr", role: "dept_manager" });
    const ceo = await buildPriorityQueue({ orgId: ORG_A, userId: "u-as-ceo", role: "ceo" });
    const m = mgr.items.find((i) => i.refId === id)!;
    const c = ceo.items.find((i) => i.refId === id)!;
    expect(mgr.method).toBe("rules_v3");
    expect(m.factors.map((f) => f.code)).toEqual(expect.arrayContaining(["assigned_to_you", "decide_by_soon"]));
    expect(c.factors.map((f) => f.code)).not.toContain("assigned_to_you");
    expect(m.score - c.score).toBe(10);
    expect(m).toMatchObject({ owner: "Mehmet Müdür", dueAt: `${dayOffset(1)}T00:00:00.000Z` });
  });
});

describe("vaka listesi: karar sahibi özeti ve 'bana atananlar'", () => {
  type Row = { id: string; owner: { name: string; decideBy: string | null; assignedToMe: boolean } | null };
  const list = async () => ((await (await listCasesGET(new NextRequest("http://x/api/decision-cases"))).json()) as { cases: Row[] }).cases;

  it("liste yanıtı sahip adı/son tarih/bana-atandı taşır; kullanıcı kimliği sızdırmaz; kurum izolasyonu", async () => {
    const mine = await seedCase(ORG_A, "Liste: müdüre atanan");
    const other = await seedCase(ORG_A, "Liste: CEO'ya atanan");
    const none = await seedCase(ORG_A, "Liste: atanmamış");
    const bCase = await seedCase(ORG_B, "Liste: B kurumu");
    await assignCase({ orgId: ORG_A, caseId: mine, assigneeId: "u-as-mgr", decideBy: dayOffset(2), actorId: "u-as-ceo", actorName: "Ayşe CEO" });
    await assignCase({ orgId: ORG_A, caseId: other, assigneeId: "u-as-ceo", decideBy: null, actorId: "u-as-ceo", actorName: "Ayşe CEO" });
    await assignCase({ orgId: ORG_B, caseId: bCase, assigneeId: "u-as-b", decideBy: null, actorId: "u-as-b", actorName: "Bora CEO" });

    await signIn("u-as-mgr", ORG_A);
    const rows = await list();
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(mine)?.owner).toEqual({ name: "Mehmet Müdür", decideBy: dayOffset(2), assignedToMe: true });
    expect(byId.get(other)?.owner).toEqual({ name: "Ayşe CEO", decideBy: null, assignedToMe: false });
    expect(byId.get(none)?.owner).toBeNull();
    expect(byId.has(bCase)).toBe(false);
    expect(JSON.stringify(rows)).not.toContain("u-as-ceo");
    expect(casesAssignedToMe(rows).map((r) => r.id)).toContain(mine);
    expect(casesAssignedToMe(rows).some((r) => r.id === other || r.id === none)).toBe(false);

    await signIn("u-as-ceo", ORG_A);
    const ceoRows = new Map((await list()).map((r) => [r.id, r]));
    expect(ceoRows.get(mine)?.owner?.assignedToMe).toBe(false);
    expect(ceoRows.get(other)?.owner?.assignedToMe).toBe(true);
  });

  it("casesAssignedToMe: sahipsiz ve başkasına atanmış vakaları dışlar", () => {
    expect(
      casesAssignedToMe([
        { id: "a", owner: { name: "x", decideBy: null, assignedToMe: true } },
        { id: "b", owner: { name: "y", decideBy: null, assignedToMe: false } },
        { id: "c", owner: null },
        { id: "d" },
      ]).map((c) => c.id)
    ).toEqual(["a"]);
  });
});
