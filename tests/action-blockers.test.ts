import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Aksiyon engelleri — repo kuralları, denetim, API yetki/doğrulama/izolasyon, öncelik entegrasyonu. İzole PGlite. */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-blockers-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => (value === undefined ? store.delete(name) : store.set(name, value)),
  };
});

const nextHeaders = (await import("next/headers")) as unknown as { __setTestCookie: (n: string, v: string | undefined) => void };
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { createAction, transitionAction } = await import("../src/lib/db/repos/actions");
const { raiseBlocker, resolveBlocker, listOpenBlockers, listBlockerHistory } = await import("../src/lib/db/repos/action-blockers");
const { buildPriorityQueue } = await import("../src/lib/db/repos/priorities");
const { scoreAction } = await import("../src/lib/priorities");
const { GET, POST, PATCH } = await import("../src/app/api/actions/blockers/route");

const A = "org-blk-a";
const B = "org-blk-b";
let seq = 0;

async function action(orgId: string, title: string, dueAt: string | null = null, status = "open") {
  const n = ++seq;
  const db = getDb();
  await db.query(`INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload) VALUES ($1,$2,'retail','risk','warning','decided',$3,60,'{}'::jsonb)`, [`c-blk-${n}`, orgId, title]);
  await db.query(`INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload) VALUES ($1,$2,$3,'retail','accepted','CEO','{}'::jsonb)`, [`d-blk-${n}`, orgId, `c-blk-${n}`]);
  const id = await createAction({ orgId, decisionId: `d-blk-${n}`, caseId: `c-blk-${n}`, title, owner: "Sahip", dueAt: dueAt ?? "2027-06-01T12:00:00.000Z", actorId: "u-blk-ceo", actorName: "CEO" });
  if (status !== "open") await db.query("UPDATE actions SET status=$2 WHERE id=$1", [id, status]);
  return id;
}
const req = (method: string, body?: unknown, lang?: string, qs = "") =>
  new NextRequest(`http://x/api/actions/blockers${qs}`, {
    method,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", ...(lang ? { cookie: `abys_lang=${lang}` } : {}) },
  });
const signIn = async (u: string, o: string) => nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(u, o));

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, n] of [[A, "Engel A"], [B, "Engel B"]]) await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1,$2,'retail')", [id, n]);
  for (const [id, org, role, name] of [["u-blk-ceo", A, "ceo", "Ayşe CEO"], ["u-blk-an", A, "analyst", "Ali Analist"], ["u-blk-b", B, "ceo", "Bora CEO"]]) {
    await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1,$2,$3,$4,$5,$6)", [id, org, `${id}@blk.test`, name, role, hashPassword("sentetik-parola-123")]);
  }
});
afterAll(async () => {
  await getDb().close();
});

describe("repo", () => {
  it("bildir → tek açık engel → çöz → geçmiş ve denetim; aktif olmayan ve başka kurum reddi", async () => {
    const id = await action(A, "Tedarikçi sözleşmesi");
    const b = await raiseBlocker({ orgId: A, actionId: id, reason: "Hukuk onayı bekleniyor", needs: "Hukuk müdürü", actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    expect(b).toMatchObject({ actionId: id, reason: "Hukuk onayı bekleniyor", needs: "Hukuk müdürü", raisedBy: "Ayşe CEO", resolvedAt: null });
    await expect(raiseBlocker({ orgId: A, actionId: id, reason: "ikinci", needs: null, actorId: "x", actorName: "x" })).rejects.toMatchObject({ reason: "already_blocked" });
    expect((await listOpenBlockers(A)).map((x) => x.actionId)).toContain(id);
    const r = await resolveBlocker({ orgId: A, actionId: id, resolution: "Onay alındı", actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    expect(r).toMatchObject({ resolution: "Onay alındı", resolvedBy: "Ayşe CEO" });
    await expect(resolveBlocker({ orgId: A, actionId: id, resolution: "tekrar", actorId: "x", actorName: "x" })).rejects.toMatchObject({ reason: "not_blocked" });
    expect((await listBlockerHistory(A, id)).length).toBe(1);
    const audit = await getDb().query<{ type: string }>("SELECT type FROM audit_events WHERE org_id=$1 AND type IN ('action_blocked','action_unblocked') ORDER BY created_at, id", [A]);
    expect(audit.rows.map((x) => x.type)).toEqual(["action_blocked", "action_unblocked"]);
    const done = await action(A, "Bitmiş", null, "done");
    await expect(raiseBlocker({ orgId: A, actionId: done, reason: "x x x", needs: null, actorId: "x", actorName: "x" })).rejects.toMatchObject({ reason: "not_active" });
    const bAction = await action(B, "B aksiyonu");
    await expect(raiseBlocker({ orgId: A, actionId: bAction, reason: "x x x", needs: null, actorId: "x", actorName: "x" })).rejects.toMatchObject({ reason: "not_found" });
    expect(await listBlockerHistory(A, bAction)).toEqual([]);
  });
});

describe("API", () => {
  it("401; analist okur ama bildiremez; doğrulama TR/EN; 409; kiracı izolasyonu", async () => {
    const id = await action(A, "API aksiyonu");
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await GET(req("GET"))).status).toBe(401);
    await signIn("u-blk-an", A);
    expect(await (await GET(req("GET"))).json()).toMatchObject({ canEdit: false });
    expect((await POST(req("POST", { actionId: id, reason: "Bütçe yok" }))).status).toBe(403);
    await signIn("u-blk-ceo", A);
    for (const body of [{ actionId: id, reason: "x" }, { actionId: id }, { actionId: id, reason: "Bütçe yok", orgId: B }, "{bozuk"]) {
      const res = await POST(req("POST", body));
      expect(res.status).toBe(400);
    }
    const created = await POST(req("POST", { actionId: id, reason: "Bütçe onayı yok", needs: "CFO" }));
    expect(created.status).toBe(201);
    const dup = await POST(req("POST", { actionId: id, reason: "tekrar engel" }, "en"));
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { error: string }).error).toBe("This action already has an open blocker; resolve it first.");
    const list = (await (await GET(req("GET"))).json()) as { blockers: Array<{ actionId: string }>; canEdit: boolean };
    expect(list.canEdit).toBe(true);
    expect(list.blockers.some((x) => x.actionId === id)).toBe(true);
    const bAction = await action(B, "B gizli");
    const nf = await POST(req("POST", { actionId: bAction, reason: "Sızma denemesi" }));
    expect(nf.status).toBe(404);
    expect(((await nf.json()) as { error: string }).error).toBe("Aksiyon bulunamadı.");
    const res = await PATCH(req("PATCH", { actionId: id, resolution: "CFO onayladı" }));
    expect(res.status).toBe(200);
    const again = await PATCH(req("PATCH", { actionId: id, resolution: "CFO onayladı" }));
    expect(again.status).toBe(409);
    await signIn("u-blk-b", B);
    expect(((await (await GET(req("GET"))).json()) as { blockers: unknown[] }).blockers).toEqual([]);
  });
});

describe("öncelik entegrasyonu (rules_v3)", () => {
  it("saf: vadesi uzak engelli aksiyon kalem olur; gecikmiş + engelli toplam ölçeklenir", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const far = scoreAction({ id: "a", title: "x", owner: "o", dueAt: new Date("2027-03-01T00:00:00Z"), createdAt: now, blockedSince: new Date("2026-12-01T12:00:00Z") }, now)!;
    expect(far).toMatchObject({ kind: "action_blocked", score: 45, factors: [{ code: "action_blocked", points: 40 }, { code: "blocked_days", points: 5, value: 5 }] });
    expect(scoreAction({ id: "a", title: "x", owner: "o", dueAt: new Date("2027-03-01T00:00:00Z"), createdAt: now }, now)).toBeNull();
    const late = scoreAction({ id: "a", title: "x", owner: "o", dueAt: new Date("2026-11-01T00:00:00Z"), createdAt: now, blockedSince: new Date("2026-11-01T00:00:00Z") }, now)!;
    expect(late.kind).toBe("action_overdue");
    expect(late.rawScore).toBe(145);
    expect(late.score).toBe(100);
    expect(late.factors.reduce((t, f) => t + f.points, 0)).toBe(100);
  });

  it("kuyruk: engelli aksiyon görünür, çözülünce kalkar", async () => {
    const id = await action(A, "Kuyruk engelli aksiyon");
    await raiseBlocker({ orgId: A, actionId: id, reason: "Tedarikçi yanıt vermiyor", needs: null, actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    const q = await buildPriorityQueue({ orgId: A, userId: "u-blk-ceo", role: "ceo" });
    expect(q.method).toBe("rules_v3");
    expect(q.items.find((i) => i.refId === id)?.kind).toBe("action_blocked");
    await resolveBlocker({ orgId: A, actionId: id, resolution: "Yanıt geldi", actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    expect((await buildPriorityQueue({ orgId: A, userId: "u-blk-ceo", role: "ceo" })).items.some((i) => i.refId === id)).toBe(false);
  });
});

describe("aksiyon kapanınca açık engel", () => {
  it("tamamlanan veya iptal edilen aksiyonun açık engeli aynı işlemde otomatik kapanır ve denetlenir", async () => {
    await getDb().query("UPDATE decision_records SET state = 'approved' WHERE org_id = $1", [A]);
    for (const [to, expected] of [["done", "Aksiyon tamamlandı; engel otomatik kapatıldı."], ["cancelled", "Aksiyon iptal edildi; engel otomatik kapatıldı."]] as const) {
      const id = await action(A, `Kapanan aksiyon ${to}`);
      await raiseBlocker({ orgId: A, actionId: id, reason: "Bekleyen onay", needs: null, actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
      if (to === "done") await transitionAction({ orgId: A, actionId: id, status: "in_progress", actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
      await transitionAction({ orgId: A, actionId: id, status: to, actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
      expect((await listOpenBlockers(A)).some((b) => b.actionId === id)).toBe(false);
      const [closed] = await listBlockerHistory(A, id);
      expect(closed).toMatchObject({ resolution: expected, resolvedBy: "Ayşe CEO" });
      expect(closed.resolvedAt).not.toBeNull();
      const audit = await getDb().query<{ detail: string }>(
        "SELECT detail FROM audit_events WHERE org_id=$1 AND type='action_unblocked' ORDER BY created_at DESC, id DESC LIMIT 1",
        [A]
      );
      expect(JSON.parse(audit.rows[0].detail)).toMatchObject({ actionId: id, automatic: true, actionStatus: to });
    }
  });

  it("yalnız ilerleme notu veya yürütmeye alma engeli kapatmaz", async () => {
    const id = await action(A, "Devam eden engelli aksiyon");
    await raiseBlocker({ orgId: A, actionId: id, reason: "Bütçe bekleniyor", needs: null, actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    await transitionAction({ orgId: A, actionId: id, progressNote: "Takipte", actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    await transitionAction({ orgId: A, actionId: id, status: "in_progress", actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    expect((await listOpenBlockers(A)).some((b) => b.actionId === id)).toBe(true);
  });

  it("savunma: eski veride kapalı aksiyonun açık engeli açık engel listesine girmez", async () => {
    const id = await action(A, "Eski veri aksiyonu");
    await raiseBlocker({ orgId: A, actionId: id, reason: "Eski engel", needs: null, actorId: "u-blk-ceo", actorName: "Ayşe CEO" });
    await getDb().query("UPDATE actions SET status = 'done' WHERE id = $1", [id]);
    expect((await listOpenBlockers(A)).some((b) => b.actionId === id)).toBe(false);
  });
});
