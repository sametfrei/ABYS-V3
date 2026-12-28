import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Yönetici öncelik kuyruğu — kural tabanlı puanlama (saf), kalıcı veriden kuyruk
 * (rol/dört göz süzmesi, kiracı izolasyonu, hariç tutulan kalemler) ve API. İzole PGlite.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-priorities-${process.pid}-${randomUUID()}`);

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
const P = await import("../src/lib/priorities");
const { buildPriorityQueue } = await import("../src/lib/db/repos/priorities");
const { createAction } = await import("../src/lib/db/repos/actions");
const { prepareExecutionIntent } = await import("../src/lib/db/repos/execution-intents");
const { saveGovernancePolicy } = await import("../src/lib/db/repos/governance-policy");
const { scheduleDecisionReview } = await import("../src/lib/db/repos/decision-reviews");
const { upsertDefinition, validateDefinition } = await import("../src/lib/db/repos/kpi-registry");
const { GET } = await import("../src/app/api/priorities/route");

const NOW = new Date("2026-12-06T12:00:00.000Z");
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000);
const ORG_A = "org-prio-a";
const ORG_B = "org-prio-b";
let seq = 0;

describe("kural tabanlı puanlama (saf)", () => {
  it("vaka: önem + yaş + güven; sinyal: bilgi düzeyi hariç", () => {
    const c = P.scoreCase({ id: "c", title: "Kritik", severity: "critical", confidence: 84, createdAt: day(-4) }, NOW);
    expect(c.score).toBe(55 + 4 + 8);
    expect(c.factors).toEqual([
      { code: "case_critical", points: 55 },
      { code: "age_days", points: 4, value: 4 },
      { code: "confidence", points: 8, value: 84 },
    ]);
    expect(P.scoreCase({ id: "i", title: "Bilgi", severity: "info", confidence: 0, createdAt: NOW }, NOW)).toMatchObject({ score: 15, factors: [{ code: "case_info", points: 15 }] });
    expect(P.scoreCase({ id: "o", title: "Eski", severity: "warning", confidence: 100, createdAt: day(-90) }, NOW).score).toBe(35 + 15 + 10);
    expect(P.scoreSignal({ id: "s", title: "x", severity: "info", createdAt: NOW, kpi: null }, NOW)).toBeNull();
    expect(P.scoreSignal({ id: "s", title: "x", severity: "critical", createdAt: day(-2), kpi: null }, NOW)?.score).toBe(47);
  });

  it("aksiyon ve gözden geçirme: gecikmiş / yaklaşan / uzak; onaylar; üst sınır 100", () => {
    const late = P.scoreAction({ id: "a", title: "x", owner: "Ayşe", dueAt: day(-5), createdAt: day(-20) }, NOW)!;
    expect(late).toMatchObject({ kind: "action_overdue", score: 75, owner: "Ayşe" });
    expect(P.scoreAction({ id: "a", title: "x", owner: "o", dueAt: day(-40), createdAt: day(-50) }, NOW)!.score).toBe(90);
    expect(P.scoreAction({ id: "a", title: "x", owner: "o", dueAt: new Date(NOW.getTime() - 3600_000), createdAt: NOW }, NOW)!.score).toBe(63);
    expect(P.scoreAction({ id: "a", title: "x", owner: "o", dueAt: day(1.5), createdAt: NOW }, NOW)).toMatchObject({ kind: "action_due_soon", score: 45 });
    expect(P.scoreAction({ id: "a", title: "x", owner: "o", dueAt: day(10), createdAt: NOW }, NOW)).toBeNull();
    expect(P.scoreAction({ id: "a", title: "x", owner: "o", dueAt: null, createdAt: NOW }, NOW)).toBeNull();
    expect(P.scoreReview({ decisionId: "d", title: "x", reviewDate: "2026-11-26", daysUntil: -10, scheduledBy: null })).toMatchObject({ kind: "review_overdue", score: 60 });
    expect(P.scoreReview({ decisionId: "d", title: "x", reviewDate: "2026-12-06", daysUntil: 0, scheduledBy: null })).toMatchObject({ kind: "review_due_soon", score: 34 });
    expect(P.scoreReview({ decisionId: "d", title: "x", reviewDate: "2026-12-20", daysUntil: 14, scheduledBy: null })).toBeNull();
    expect(P.scoreExecutionApproval({ id: "e", title: "x", createdAt: day(-30) }, NOW).score).toBe(70);
    expect(P.scoreKpiApproval({ id: "k", title: "x", waitingSince: day(-3) }, NOW).score).toBe(33);
  });

  it("can güvenliği vakası güven puanı taşımaz ve 100 puanlık eski işlerin de önündedir", () => {
    const emergency = P.scoreCase({ id: "z", title: "Gaz kokusu", severity: "critical", confidence: null, createdAt: NOW }, NOW);
    expect(emergency.factors.map((f) => f.code)).toEqual(["case_critical", "life_safety"]);
    const old = P.scoreAction({ id: "a", title: "x", owner: "o", dueAt: day(-40), createdAt: day(-50), blockedSince: day(-30) }, NOW)!;
    expect(old.score).toBe(100);
    expect(P.rankPriorities([old, emergency]).map((i) => i.refId)).toEqual(["z", "a"]);
  });

  it("sıralama: puan azalan, eşitlikte eski önce, sonra kimlik; sınır", () => {
    const mk = (id: string, score: number, at: number) => ({ id, kind: "signal" as const, refId: id, title: id, kpi: null, score, factors: [], href: "/", occurredAt: day(at).toISOString(), dueAt: null, owner: null, rawScore: score });
    expect(P.rankPriorities([mk("b", 50, -1), mk("a", 50, -1), mk("c", 50, -3), mk("d", 90, 0)]).map((i) => i.id)).toEqual(["d", "c", "a", "b"]);
    expect(P.rankPriorities(Array.from({ length: 40 }, (_, i) => mk(`x${i}`, i, 0))).length).toBe(P.PRIORITY_MAX_ITEMS);
  });
});

describe("puan açıklaması: faktör toplamı = puan (ölçekleme)", () => {
  const sum = (item: { factors: Array<{ points: number }> }) => item.factors.reduce((t, f) => t + f.points, 0);

  it("ham toplam 110 (kritik + yaşlı + yüksek güven + size atandı + son tarih geçti) → puan 100, faktörler toplamı 100, sıra korunur", () => {
    const item = P.scoreCase(
      {
        id: "c110",
        title: "Eski kritik vaka",
        severity: "critical",
        confidence: 100,
        createdAt: day(-60),
        ownership: { assigneeName: "Ben", assignedToViewer: true, decideBy: "2026-12-01", decideByDays: -5 },
      },
      NOW
    );
    expect(item.rawScore).toBe(110);
    expect(item.score).toBe(100);
    expect(sum(item)).toBe(100);
    expect(item.factors.map((f) => f.code)).toEqual(["case_critical", "age_days", "confidence", "assigned_to_you", "decide_by_overdue"]);
    // 55,15,10,10,20 × 100/110 → 50.00,13.63,9.09,9.09,18.18 → taban 50,13,9,9,18 (99); kalan 1 en büyük kesire (age_days .63)
    expect(item.factors.map((f) => f.points)).toEqual([50, 14, 9, 9, 18]);
    // Değerler (gün, güven) ölçeklenmez.
    expect(item.factors.find((f) => f.code === "age_days")?.value).toBe(60);
    expect(item.factors.every((f) => f.points > 0 && Number.isInteger(f.points))).toBe(true);
    // Deterministik: aynı girdi aynı çıktı.
    expect(P.scoreCase({ id: "c110", title: "Eski kritik vaka", severity: "critical", confidence: 100, createdAt: day(-60), ownership: { assigneeName: "Ben", assignedToViewer: true, decideBy: "2026-12-01", decideByDays: -5 } }, NOW)).toEqual(item);
  });

  it("100 ve altı ham toplam aynen kalır; tüm türlerde toplam = puan ≤ 100", () => {
    const low = P.scoreCase({ id: "l", title: "x", severity: "warning", confidence: 50, createdAt: day(-3) }, NOW);
    expect(low).toMatchObject({ score: 43, rawScore: 43 });
    expect(low.factors).toEqual([
      { code: "case_warning", points: 35 },
      { code: "age_days", points: 3, value: 3 },
      { code: "confidence", points: 5, value: 50 },
    ]);
    const items = [
      low,
      P.scoreAction({ id: "a", title: "x", owner: "o", dueAt: day(-40), createdAt: day(-50) }, NOW)!,
      P.scoreSignal({ id: "s", title: "x", severity: "critical", createdAt: day(-30), kpi: null }, NOW)!,
      P.scoreReview({ decisionId: "d", title: "x", reviewDate: "2026-10-01", daysUntil: -66, scheduledBy: null })!,
      P.scoreExecutionApproval({ id: "e", title: "x", createdAt: day(-99) }, NOW),
      P.scoreKpiApproval({ id: "k", title: "x", waitingSince: day(-99) }, NOW),
    ];
    for (const item of items) {
      expect(sum(item)).toBe(item.score);
      expect(item.score).toBeLessThanOrEqual(100);
      expect(item.rawScore).toBe(item.score);
    }
  });

  it("scaleFactors: eşit kesirlerde önce gelen faktör kalanı alır; sıfırlar düşer", () => {
    const scaled = P.scaleFactors([
      { code: "case_critical", points: 50 },
      { code: "age_days", points: 50 },
      { code: "confidence", points: 50 },
    ]);
    expect(scaled.map((f) => f.points)).toEqual([34, 33, 33]);
    expect(P.scaleFactors([{ code: "case_info", points: 0 }, { code: "age_days", points: 7 }])).toEqual([{ code: "age_days", points: 7 }]);
  });
});

async function seedCase(orgId: string, title: string, severity: string, createdAt: Date, status = "open") {
  const id = `case-pr-${++seq}`;
  await getDb().query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload, created_at)
     VALUES ($1, $2, 'retail', 'risk', $3, $4, $5, 70, '{}'::jsonb, $6)`,
    [id, orgId, severity, status, title, createdAt.toISOString()]
  );
  return id;
}

async function seedSignal(orgId: string, title: string, severity: string, createdAt: Date) {
  const id = `sig-pr-${++seq}`;
  await getDb().query(
    `INSERT INTO signals (id, org_id, sector_id, category_id, severity, title, payload, created_at)
     VALUES ($1, $2, 'retail', 'risk', $3, $4, '{}'::jsonb, $5)`,
    [id, orgId, severity, title, createdAt.toISOString()]
  );
  return id;
}

async function seedDecision(orgId: string, title: string) {
  const caseId = await seedCase(orgId, title, "warning", day(-30), "decided");
  const id = `dec-pr-${++seq}`;
  await getDb().query(
    `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload) VALUES ($1, $2, $3, 'retail', 'accepted', 'Ayşe CEO', '{}'::jsonb)`,
    [id, orgId, caseId]
  );
  return { id, caseId };
}

async function seedAction(orgId: string, title: string, dueAt: string, actor = "u-pr-ceo") {
  const dec = await seedDecision(orgId, `Karar: ${title}`);
  const actionId = await createAction({ orgId, decisionId: dec.id, caseId: dec.caseId, title, owner: "Sahip Kişi", dueAt, actorId: actor, actorName: actor });
  return actionId;
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, name] of [[ORG_A, "Öncelik A"], [ORG_B, "Öncelik B"]]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [id, name]);
  }
  for (const [id, org, role, name] of [
    ["u-pr-ceo", ORG_A, "ceo", "Ayşe CEO"],
    ["u-pr-risk", ORG_A, "risk_manager", "Rıza Risk"],
    ["u-pr-analyst", ORG_A, "analyst", "Ali Analist"],
    ["u-pr-board", ORG_A, "board", "Kurul"],
    ["u-pr-data", ORG_A, "data_admin", "Deniz Veri"],
    ["u-pr-b", ORG_B, "ceo", "Bora CEO"],
  ]) {
    await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, org, `${id}@prio.test`, name, role, hashPassword("sentetik-parola-123")]);
  }

  // A: dahil edilecekler
  await seedCase(ORG_A, "Kritik stok riski", "critical", day(-5));
  await seedCase(ORG_A, "Bilgi vakası", "info", day(-1));
  await seedSignal(ORG_A, "Bağlanmamış kritik sinyal", "critical", day(-2));
  await seedAction(ORG_A, "Gecikmiş tedarikçi görüşmesi", "2026-12-01T12:00:00.000Z");
  const review = await seedDecision(ORG_A, "Gözden geçirilecek fiyat kararı");
  await scheduleDecisionReview({ orgId: ORG_A, decisionId: review.id, reviewDate: "2026-12-07", actorId: "u-pr-ceo", actorName: "Ayşe CEO" });
  await db.query("UPDATE decision_records SET review_date = '2026-11-30T00:00:00Z' WHERE id = $1", [review.id]);
  // A: hariç tutulacaklar
  const linkedCase = await seedCase(ORG_A, "Bağlı sinyalin vakası", "warning", day(-1));
  const linked = await seedSignal(ORG_A, "Vakaya bağlı sinyal", "critical", day(-1));
  await db.query(
    "INSERT INTO decision_case_signals (id, org_id, case_id, signal_id, link_reason, linked_by_id, linked_by_name) VALUES ($1, $2, $3, $4, 'test', 'u-pr-ceo', 'Ayşe CEO')",
    [`link-${seq}`, ORG_A, linkedCase, linked]
  );
  await seedSignal(ORG_A, "Bilgi sinyali", "info", day(-1));
  await seedAction(ORG_A, "Uzak vadeli aksiyon", "2027-03-01T12:00:00.000Z");
  const done = await seedAction(ORG_A, "Tamamlanmış gecikmiş aksiyon", "2026-11-20T12:00:00.000Z");
  await db.query("UPDATE actions SET status = 'done' WHERE id = $1", [done]);
  // A: onaylar
  const intentAction = await seedAction(ORG_A, "Yürütülecek aksiyon", "2027-02-01T12:00:00.000Z");
  for (const [actor, name] of [["u-pr-ceo", "Ayşe CEO"], ["u-pr-risk", "Rıza Risk"]]) {
    await prepareExecutionIntent({ orgId: ORG_A, actionId: intentAction, idempotencyKey: `prio-${actor}-${randomUUID()}`, mode: "manual", summary: `Hazırlayan ${name}`, payload: {}, actorId: actor, actorName: name });
  }
  const kpi = await upsertDefinition({ orgId: ORG_A, name: "Brüt marj", unit: "%", target: 30, warnThreshold: 25, criticalThreshold: 20, formulaText: "kar / satış", updateFrequency: "monthly", owner: "ceo", actorId: "u-pr-ceo", actorName: "Ayşe CEO" });
  await validateDefinition({ orgId: ORG_A, id: kpi, userId: "u-pr-data", displayName: "Deniz Veri", role: "data_admin" });
  // B
  await seedCase(ORG_B, "B kurumunun vakası", "critical", day(-10));
  await seedSignal(ORG_B, "B sinyali", "critical", day(-10));
});

afterAll(async () => {
  await getDb().close();
});

describe("kalıcı veriden kuyruk", () => {
  it("CEO (dört göz kapalı): doğru kalemler, hariç tutulanlar yok, puan sırası ve açıklamalar", async () => {
    const q = await buildPriorityQueue({ orgId: ORG_A, userId: "u-pr-ceo", role: "ceo", now: NOW });
    expect(q.method).toBe("rules_v4");
    const titles = q.items.map((i) => i.title);
    expect(titles).toEqual(expect.arrayContaining(["Kritik stok riski", "Bilgi vakası", "Bağlanmamış kritik sinyal", "Gecikmiş tedarikçi görüşmesi", "Gözden geçirilecek fiyat kararı", "Brüt marj"]));
    for (const excluded of ["Vakaya bağlı sinyal", "Bilgi sinyali", "Uzak vadeli aksiyon", "Tamamlanmış gecikmiş aksiyon"]) expect(titles).not.toContain(excluded);
    expect(q.counts).toMatchObject({ decision_case: 3, signal: 1, action_overdue: 1, review_overdue: 1, execution_approval: 2, kpi_approval: 1 });
    expect(q.total).toBe(9);
    const scores = q.items.map((i) => i.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    const overdue = q.items.find((i) => i.kind === "action_overdue")!;
    expect(overdue).toMatchObject({ score: 75, href: "/dashboard/actions", owner: "Sahip Kişi", factors: [{ code: "action_overdue", points: 60 }, { code: "action_overdue_days", points: 15, value: 5 }] });
    expect(q.items.find((i) => i.kind === "review_overdue")).toMatchObject({ score: 52, href: "/dashboard/decision-ledger" });
    expect(q.items[0].kind).toBe("action_overdue");
    // Ham yük veya diğer kullanıcı kimlikleri yanıtta yer almaz.
    expect(JSON.stringify(q)).not.toMatch(/prepared_by_id|actor_id|u-pr-risk|payload/);
  });

  it("rol süzmesi: analist ve kurul onay kalemi görmez", async () => {
    for (const role of ["analyst", "board"]) {
      const q = await buildPriorityQueue({ orgId: ORG_A, userId: `u-pr-${role}`, role, now: NOW });
      expect(q.items.some((i) => i.kind === "execution_approval" || i.kind === "kpi_approval")).toBe(false);
      expect(q.counts.decision_case).toBe(3);
    }
  });

  it("dört göz açıkken kendi hazırlığı/revizyonu onay kuyruğuna girmez; diğer onaylayıcı görür", async () => {
    await saveGovernancePolicy({ orgId: ORG_A, actorId: "admin", actorName: "Yönetici", fourEyesExecution: true, fourEyesKpiApproval: true });
    const ceo = await buildPriorityQueue({ orgId: ORG_A, userId: "u-pr-ceo", role: "ceo", now: NOW });
    expect(ceo.items.filter((i) => i.kind === "execution_approval").map((i) => i.title)).toEqual(["Yürütülecek aksiyon — Hazırlayan Rıza Risk"]);
    expect(ceo.counts.kpi_approval).toBeUndefined();
    const risk = await buildPriorityQueue({ orgId: ORG_A, userId: "u-pr-risk", role: "risk_manager", now: NOW });
    expect(risk.items.filter((i) => i.kind === "execution_approval").map((i) => i.title)).toEqual(["Yürütülecek aksiyon — Hazırlayan Ayşe CEO"]);
    expect(risk.counts.kpi_approval).toBe(1);
    await saveGovernancePolicy({ orgId: ORG_A, actorId: "admin", actorName: "Yönetici", fourEyesExecution: false, fourEyesKpiApproval: false });
  });

  it("kiracı izolasyonu: B kalemleri A kuyruğunda yok ve tersi", async () => {
    const a = await buildPriorityQueue({ orgId: ORG_A, userId: "u-pr-ceo", role: "ceo", now: NOW });
    expect(a.items.some((i) => i.title.startsWith("B "))).toBe(false);
    const b = await buildPriorityQueue({ orgId: ORG_B, userId: "u-pr-b", role: "ceo", now: NOW });
    expect(b.items.map((i) => i.title).sort()).toEqual(["B kurumunun vakası", "B sinyali"]);
  });
});

describe("API", () => {
  it("401 oturumsuz; görüntüleme yetkili roller 200 ve oturum kurumunun kuyruğu", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await GET(new NextRequest("http://x/api/priorities"))).status).toBe(401);
    nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession("u-pr-board", ORG_A));
    const res = await GET(new NextRequest("http://x/api/priorities?orgId=org-prio-b"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { method: string; items: Array<{ title: string; kind: string }> };
    expect(body.method).toBe("rules_v4");
    expect(body.items.some((i) => i.title === "Kritik stok riski")).toBe(true);
    expect(body.items.some((i) => i.title.startsWith("B "))).toBe(false);
    expect(body.items.some((i) => i.kind === "execution_approval")).toBe(false);
  });
});
