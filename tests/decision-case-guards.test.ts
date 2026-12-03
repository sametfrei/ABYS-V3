import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Karar yazma korumaları (push öncesi denetim P3-2 ve P2-2):
 * - Arşivlenmiş vaka karar alamaz; karar, aksiyon ve audit yazılmaz.
 * - Aynı vakaya eşzamanlı iki kabul isteği tam olarak bir karar + bir aksiyon üretir.
 *
 * Varsayılan arka uç PGlite'tır. Aynı dosya izole bir PostgreSQL veritabanında da
 * koşturulur (ABYS_DB_BACKEND=postgres + ABYS_DATABASE_URL + ABYS_ALLOW_TEST_POSTGRES=1);
 * gerçek eşzamanlılık yalnızca orada sınanır, PGlite tek bağlantıyla seri çalışır.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-decision-guards-${process.pid}-${randomUUID()}`);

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
const { recordHumanDecision, DecisionLifecycleError } = await import("../src/lib/db/repos/decision-lifecycle");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const { verifyAuditChain } = await import("../src/lib/db/repos/audit");
const { POST } = await import("../src/app/api/decisions/route");

const RUN = randomUUID().slice(0, 8);
const ORG_A = `org-guard-a-${RUN}`;
const ORG_B = `org-guard-b-${RUN}`;

async function insertCase(id: string, orgId: string, status: string): Promise<void> {
  await getDb().query(
    `INSERT INTO decision_cases
       (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
     VALUES ($1, $2, 'other', 'risk', 'warning', $3, 'Guard case', 80, '{}'::jsonb)`,
    [id, orgId, status]
  );
}

async function counts(orgId: string, caseId: string) {
  const db = getDb();
  const one = async (sql: string) => (await db.query<{ n: number }>(sql, [orgId, caseId])).rows[0].n;
  return {
    records: await one("SELECT count(*)::int AS n FROM decision_records WHERE org_id = $1 AND case_id = $2"),
    actions: await one("SELECT count(*)::int AS n FROM actions WHERE org_id = $1 AND case_id = $2"),
    audits: await one(
      `SELECT count(*)::int AS n FROM audit_events
        WHERE org_id = $1 AND type = 'decision_made' AND detail LIKE '%' || $2 || '%'`
    ),
    status: (
      await db.query<{ status: string }>("SELECT status FROM decision_cases WHERE org_id = $1 AND id = $2", [orgId, caseId])
    ).rows[0]?.status,
  };
}

const decide = (orgId: string, caseId: string, actor = "CEO") =>
  recordHumanDecision({
    orgId,
    caseId,
    choice: "accepted",
    chosenAction: "Aksiyon",
    actorId: `user-${orgId}`,
    actorName: actor,
    actorRole: "ceo",
  });

let ceoA: string;

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, name] of [[ORG_A, "Guard A"], [ORG_B, "Guard B"]]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [id, name]);
  }
  await db.query(
    "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, 'CEO A', 'ceo', $4)",
    [`user-${ORG_A}`, ORG_A, `ceo-${RUN}@guard.test`, hashPassword("guard-parola-123456")]
  );
  ceoA = await createSession(`user-${ORG_A}`, ORG_A);
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("arşivlenmiş vaka karar alamaz", () => {
  it("açık vaka karar alır", async () => {
    await insertCase(`open-${RUN}`, ORG_A, "open");
    const result = await decide(ORG_A, `open-${RUN}`);
    expect(result.actionId).toBeTruthy();
    expect(await counts(ORG_A, `open-${RUN}`)).toMatchObject({ records: 1, actions: 1, audits: 1, status: "decided" });
  });

  it("arşivlenmiş vaka reddedilir; karar, aksiyon ve audit yazılmaz, durum değişmez", async () => {
    await insertCase(`archived-${RUN}`, ORG_A, "archived");
    const error = await decide(ORG_A, `archived-${RUN}`).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DecisionLifecycleError);
    expect(error).toMatchObject({ reason: "case_not_decidable" });
    expect(await counts(ORG_A, `archived-${RUN}`)).toEqual({ records: 0, actions: 0, audits: 0, status: "archived" });
  });

  it("bilinmeyen durumdaki vaka da reddedilir", async () => {
    await insertCase(`unknown-${RUN}`, ORG_A, "superseded");
    await expect(decide(ORG_A, `unknown-${RUN}`)).rejects.toMatchObject({ reason: "case_not_decidable" });
    expect(await counts(ORG_A, `unknown-${RUN}`)).toMatchObject({ records: 0, actions: 0 });
  });

  it("API arşivlenmiş vaka için 409 döner ve hiçbir şey yazmaz", async () => {
    await insertCase(`archived-api-${RUN}`, ORG_A, "archived");
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await POST(
      new NextRequest("http://localhost/api/decisions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caseId: `archived-api-${RUN}`, sectorId: "other", choice: "accepted" }),
      })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/karar almaya uygun değil|cannot take a decision/);
    expect(await counts(ORG_A, `archived-api-${RUN}`)).toMatchObject({ records: 0, actions: 0, status: "archived" });
  });

  it("tenant izolasyonu: başka kurumun açık vakası bulunamaz ve dokunulmaz", async () => {
    await insertCase(`b-open-${RUN}`, ORG_B, "open");
    await expect(decide(ORG_A, `b-open-${RUN}`)).rejects.toMatchObject({ reason: "not_found" });
    expect(await counts(ORG_B, `b-open-${RUN}`)).toMatchObject({ records: 0, actions: 0, status: "open" });
  });
});

describe("eşzamanlı çift karar", () => {
  it("aynı vakaya iki eşzamanlı kabul: tam olarak bir karar ve bir aksiyon", async () => {
    const caseId = `race-${RUN}`;
    await insertCase(caseId, ORG_A, "open");
    const results = await Promise.allSettled([decide(ORG_A, caseId, "CEO 1"), decide(ORG_A, caseId, "CEO 2")]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ reason: "already_decided" });
    expect(await counts(ORG_A, caseId)).toMatchObject({ records: 1, actions: 1, audits: 1, status: "decided" });
  });

  it("tekrarlı yarışlarda da her vakada tek karar kalır ve audit zinciri geçerlidir", async () => {
    const ids = Array.from({ length: 5 }, (_, i) => `race-loop-${i}-${RUN}`);
    for (const id of ids) await insertCase(id, ORG_A, "open");
    for (const id of ids) {
      await Promise.allSettled([decide(ORG_A, id, "CEO 1"), decide(ORG_A, id, "CEO 2"), decide(ORG_A, id, "CEO 3")]);
      expect(await counts(ORG_A, id)).toMatchObject({ records: 1, actions: 1 });
    }
    const chain = await verifyAuditChain(ORG_A);
    expect(chain.valid).toBe(true);
  });

  it("geri alma: yetkisiz rol reddedilince kilit bırakılır, ardından geçerli karar yazılır", async () => {
    const caseId = `rollback-${RUN}`;
    await insertCase(caseId, ORG_A, "open");
    await expect(
      recordHumanDecision({
        orgId: ORG_A,
        caseId,
        choice: "accepted",
        actorId: "auditor",
        actorName: "Denetçi",
        actorRole: "auditor",
      })
    ).rejects.toMatchObject({ reason: "unauthorized_approver" });
    expect(await counts(ORG_A, caseId)).toMatchObject({ records: 0, actions: 0, status: "open" });
    const ok = await decide(ORG_A, caseId);
    expect(ok.actionId).toBeTruthy();
    expect(await counts(ORG_A, caseId)).toMatchObject({ records: 1, actions: 1, status: "decided" });
  });
});
