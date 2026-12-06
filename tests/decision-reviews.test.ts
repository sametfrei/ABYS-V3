import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Karar sonrası gözden geçirme takvimi — saf yardımcılar, repo (kovalar, tamamlanma,
 * denetim, kiracı izolasyonu) ve API (yetki, doğrulama, TR/EN). İzole PGlite, sentetik veri.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-decision-reviews-${process.pid}-${randomUUID()}`);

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
const helpers = await import("../src/lib/decision-review");
const { listDecisionReviews, scheduleDecisionReview, DecisionReviewNotFoundError } = await import(
  "../src/lib/db/repos/decision-reviews"
);
const { GET, PUT } = await import("../src/app/api/decision-reviews/route");

const ORG_A = "org-reviews-a";
const ORG_B = "org-reviews-b";
let seq = 0;

function dayOffset(days: number, from = new Date()): string {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + days)).toISOString().slice(0, 10);
}

async function decision(orgId: string, title: string) {
  const n = ++seq;
  const db = getDb();
  await db.query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
     VALUES ($1, $2, 'retail', 'risk', 'high', 'decided', $3, 80, '{}'::jsonb)`,
    [`case-rv-${n}`, orgId, title]
  );
  await db.query(
    `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload)
     VALUES ($1, $2, $3, 'retail', 'accepted', 'Ayşe CEO', '{}'::jsonb)`,
    [`dec-rv-${n}`, orgId, `case-rv-${n}`]
  );
  return `dec-rv-${n}`;
}

async function outcome(orgId: string, decisionId: string, at?: string) {
  await getDb().query(
    `INSERT INTO outcomes (id, org_id, decision_id, result, note, recorded_by, created_at)
     VALUES ($1, $2, $3, 'improved', 'ölçüldü', 'Ayşe CEO', COALESCE($4::timestamptz, now()))`,
    [`out-${randomUUID()}`, orgId, decisionId, at ?? null]
  );
}

async function signIn(userId: string, orgId: string) {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(userId, orgId));
}

function put(body: unknown, lang?: string) {
  return PUT(
    new NextRequest("http://x/api/decision-reviews", {
      method: "PUT",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", ...(lang ? { cookie: `abys_lang=${lang}` } : {}) },
    })
  );
}

const get = () => GET(new NextRequest("http://x/api/decision-reviews"));

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, name] of [[ORG_A, "Gözden Geçirme A"], [ORG_B, "Gözden Geçirme B"]]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [id, name]);
  }
  for (const [id, org, role, name] of [
    ["u-rv-ceo", ORG_A, "ceo", "Ayşe CEO"],
    ["u-rv-analyst", ORG_A, "analyst", "Ali Analist"],
    ["u-rv-board", ORG_A, "board", "Kurul Üyesi"],
    ["u-rv-b-ceo", ORG_B, "ceo", "Bora CEO"],
  ]) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, org, `${id}@reviews.test`, name, role, hashPassword("sentetik-parola-123")]
    );
  }
});

afterAll(async () => {
  await getDb().close();
});

describe("saf yardımcılar", () => {
  it("takvim günü, kova, doğrulama ve zaman metni", () => {
    expect(helpers.isCalendarDate("2026-12-06")).toBe(true);
    for (const bad of ["2026-02-30", "2026-13-01", "06.12.2026", "2026-12-6", ""]) expect(helpers.isCalendarDate(bad)).toBe(false);
    expect(helpers.reviewBucket("2026-12-05", "2026-12-06")).toBe("overdue");
    expect(helpers.reviewBucket("2026-12-06", "2026-12-06")).toBe("due_soon");
    expect(helpers.reviewBucket("2026-12-13", "2026-12-06")).toBe("due_soon");
    expect(helpers.reviewBucket("2026-12-14", "2026-12-06")).toBe("upcoming");
    expect(helpers.reviewDateProblem("2026-12-05", "2026-12-06")).toBe("past");
    expect(helpers.reviewDateProblem("2026-12-06", "2026-12-06")).toBeNull();
    expect(helpers.reviewDateProblem("2032-01-01", "2026-12-06")).toBe("too_far");
    expect(helpers.reviewDateProblem("yarın", "2026-12-06")).toBe("invalid");
    expect(helpers.reviewTimingKey(-3)).toEqual({ key: "reviews.daysOverdue", days: 3 });
    expect(helpers.reviewTimingKey(0)).toEqual({ key: "reviews.dueToday", days: 0 });
    expect(helpers.reviewTimingKey(4)).toEqual({ key: "reviews.daysLeft", days: 4 });
  });
});

describe("repo", () => {
  it("planlama, değişmeyen kayıt, tarih değiştirme (planlama zamanı korunur), kaldırma ve denetim", async () => {
    const id = await decision(ORG_A, "Fiyat artışı");
    const first = await scheduleDecisionReview({ orgId: ORG_A, decisionId: id, reviewDate: dayOffset(10), actorId: "u-rv-ceo", actorName: "Ayşe CEO" });
    expect(first).toEqual({ changed: true, reviewDate: dayOffset(10) });
    const scheduledAt = (await getDb().query<{ review_scheduled_at: Date }>("SELECT review_scheduled_at FROM decision_records WHERE id=$1", [id])).rows[0].review_scheduled_at;
    expect(scheduledAt).toBeTruthy();
    expect((await scheduleDecisionReview({ orgId: ORG_A, decisionId: id, reviewDate: dayOffset(10), actorId: "u-rv-ceo", actorName: "Ayşe CEO" })).changed).toBe(false);
    await scheduleDecisionReview({ orgId: ORG_A, decisionId: id, reviewDate: dayOffset(2), actorId: "u-rv-ceo", actorName: "Ayşe CEO" });
    const after = (await getDb().query<{ review_scheduled_at: Date }>("SELECT review_scheduled_at FROM decision_records WHERE id=$1", [id])).rows[0].review_scheduled_at;
    expect(new Date(after).getTime()).toBe(new Date(scheduledAt).getTime());

    const listed = await listDecisionReviews(ORG_A);
    expect(listed.reviews.find((r) => r.decisionId === id)).toMatchObject({ title: "Fiyat artışı", reviewDate: dayOffset(2), bucket: "due_soon", daysUntil: 2, scheduledBy: "Ayşe CEO" });
    expect(listed.candidates.some((c) => c.decisionId === id)).toBe(false);

    expect(await scheduleDecisionReview({ orgId: ORG_A, decisionId: id, reviewDate: null, actorId: "u-rv-ceo", actorName: "Ayşe CEO" })).toEqual({ changed: true, reviewDate: null });
    const again = await listDecisionReviews(ORG_A);
    expect(again.reviews.some((r) => r.decisionId === id)).toBe(false);
    expect(again.candidates.some((c) => c.decisionId === id)).toBe(true);

    const audit = await getDb().query<{ type: string; detail: string }>(
      "SELECT type, detail FROM audit_events WHERE org_id=$1 AND type LIKE 'decision_review_%' ORDER BY created_at, id",
      [ORG_A]
    );
    expect(audit.rows.map((r) => r.type)).toEqual(["decision_review_scheduled", "decision_review_scheduled", "decision_review_cleared"]);
    expect(JSON.parse(audit.rows[1].detail)).toEqual({ actorId: "u-rv-ceo", decisionId: id, before: dayOffset(10), after: dayOffset(2) });
  });

  it("kovalar sabit 'şimdi' ile; planlamadan sonra kaydedilen sonuç tamamlar, önceki sonuç tamamlamaz", async () => {
    const overdue = await decision(ORG_A, "Gecikmiş gözden geçirme");
    const later = await decision(ORG_A, "İleride");
    const withOldOutcome = await decision(ORG_A, "Eski sonuçlu");
    await outcome(ORG_A, withOldOutcome, "2020-01-01T00:00:00Z");
    for (const [id, offset] of [[overdue, 1], [later, 30], [withOldOutcome, 3]] as const) {
      await scheduleDecisionReview({ orgId: ORG_A, decisionId: id, reviewDate: dayOffset(offset), actorId: "u-rv-ceo", actorName: "Ayşe CEO" });
    }
    const future = new Date(Date.now() + 5 * 86_400_000);
    const view = await listDecisionReviews(ORG_A, future);
    const byId = new Map(view.reviews.map((r) => [r.decisionId, r]));
    expect(byId.get(overdue)).toMatchObject({ bucket: "overdue", daysUntil: -4 });
    expect(byId.get(later)?.bucket).toBe("upcoming");
    expect(byId.get(withOldOutcome)?.bucket).toBe("overdue");
    expect(view.reviews.map((r) => r.reviewDate)).toEqual([...view.reviews.map((r) => r.reviewDate)].sort());

    await outcome(ORG_A, overdue);
    const done = await listDecisionReviews(ORG_A, future);
    expect(done.reviews.some((r) => r.decisionId === overdue)).toBe(false);
  });

  it("kiracı izolasyonu: başka kurumun kararı bulunamaz ve listelerde görünmez", async () => {
    const bId = await decision(ORG_B, "B kararı");
    await expect(
      scheduleDecisionReview({ orgId: ORG_A, decisionId: bId, reviewDate: dayOffset(3), actorId: "u-rv-ceo", actorName: "Ayşe CEO" })
    ).rejects.toBeInstanceOf(DecisionReviewNotFoundError);
    await scheduleDecisionReview({ orgId: ORG_B, decisionId: bId, reviewDate: dayOffset(3), actorId: "u-rv-b-ceo", actorName: "Bora CEO" });
    const a = await listDecisionReviews(ORG_A);
    expect([...a.reviews, ...a.candidates].some((r) => r.decisionId === bId)).toBe(false);
    expect((await listDecisionReviews(ORG_B)).reviews.map((r) => r.decisionId)).toEqual([bId]);
  });
});

describe("API", () => {
  it("401; görüntüleyici okur ama planlayamaz (403, aday listesi boş); karar yetkilisi planlar", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await get()).status).toBe(401);
    expect((await put({ decisionId: "x", reviewDate: null })).status).toBe(401);

    const id = await decision(ORG_A, "API kararı");
    for (const user of ["u-rv-analyst", "u-rv-board"]) {
      await signIn(user, ORG_A);
      const view = await get();
      expect(view.status).toBe(200);
      const body = (await view.json()) as { canSchedule: boolean; candidates: unknown[] };
      expect(body.canSchedule).toBe(false);
      expect(body.candidates).toEqual([]);
      expect((await put({ decisionId: id, reviewDate: dayOffset(5) })).status).toBe(403);
    }

    await signIn("u-rv-ceo", ORG_A);
    const ok = await put({ decisionId: id, reviewDate: dayOffset(5) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ changed: true, reviewDate: dayOffset(5) });
    const listed = (await (await get()).json()) as { canSchedule: boolean; today: string; reviews: Array<{ decisionId: string; bucket: string }> };
    expect(listed.canSchedule).toBe(true);
    expect(listed.today).toBe(dayOffset(0));
    expect(listed.reviews.find((r) => r.decisionId === id)?.bucket).toBe("due_soon");
  });

  it("doğrulama 400 TR/EN, başka kurum kararı 404, kayıt değişmez", async () => {
    await signIn("u-rv-ceo", ORG_A);
    const id = await decision(ORG_A, "Doğrulama kararı");
    const cases: Array<[unknown, RegExp]> = [
      [{ decisionId: id, reviewDate: "2026-02-30" }, /^Gözden geçirme tarihi geçerli bir gün olmalı/],
      [{ decisionId: id, reviewDate: dayOffset(-1) }, /^Gözden geçirme tarihi geçmişte olamaz/],
      [{ decisionId: id, reviewDate: dayOffset(2000) }, /^Gözden geçirme tarihi en fazla 5 yıl/],
      [{ decisionId: id, reviewDate: dayOffset(3), orgId: ORG_B }, /^Geçersiz (girdi|istek gövdesi)/],
      [{ decisionId: id }, /^Geçersiz (girdi|istek gövdesi)/],
      ["{bozuk", /^Geçersiz (girdi|istek gövdesi)/],
    ];
    for (const [body, message] of cases) {
      const res = await put(body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(message);
    }
    const en = await put({ decisionId: id, reviewDate: dayOffset(-1) }, "en");
    expect(((await en.json()) as { error: string }).error).toBe("Review date cannot be in the past.");

    const bId = await decision(ORG_B, "B gizli karar");
    const notFound = await put({ decisionId: bId, reviewDate: dayOffset(3) });
    expect(notFound.status).toBe(404);
    expect(((await notFound.json()) as { error: string }).error).toBe("Karar bulunamadı.");
    const rows = await getDb().query<{ review_date: unknown }>("SELECT review_date FROM decision_records WHERE id = ANY($1)", [[id, bId]]);
    expect(rows.rows.every((r) => r.review_date === null)).toBe(true);
  });
});
