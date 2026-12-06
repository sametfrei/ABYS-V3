import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Dört göz onay yönetişimi (kurum politikası) — uçtan uca:
 * politika kalıcılığı + denetim, yürütme hazırlığı ve KPI tanım onayında sunucu
 * zorlaması, API yetki/doğrulama/kiracı izolasyonu, liste işaretleri, TR/EN.
 * İzole PGlite, sentetik veri; dış çağrı yok.
 */

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-four-eyes-${process.pid}-${randomUUID()}`);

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
const { createAction } = await import("../src/lib/db/repos/actions");
const { prepareExecutionIntent, approveExecutionIntent, ExecutionIntentError } = await import(
  "../src/lib/db/repos/execution-intents"
);
const { getGovernancePolicy, saveGovernancePolicy } = await import("../src/lib/db/repos/governance-policy");
const { upsertDefinition, validateDefinition, approveDefinition } = await import("../src/lib/db/repos/kpi-registry");
const { GET: policyGET, PUT: policyPUT } = await import("../src/app/api/governance/policy/route");
const { GET: intentsGET, PATCH: intentsPATCH } = await import("../src/app/api/actions/execution-intents/route");
const { POST: kpiApprovePOST } = await import("../src/app/api/kpi-definitions/[id]/approve/route");
const { isOwnBlockedByFourEyes, kpiApprovalControl } = await import("../src/lib/four-eyes");
const { GET: kpiDefinitionsGET } = await import("../src/app/api/kpi-definitions/route");

const ORG_A = "org-4eyes-a";
const ORG_B = "org-4eyes-b";
const USERS = [
  ["u-a-ceo", ORG_A, "ceo", "Ayşe CEO"],
  ["u-a-risk", ORG_A, "risk_manager", "Rıza Risk"],
  ["u-a-admin", ORG_A, "sys_admin", "Sistem Yönetici"],
  ["u-a-analyst", ORG_A, "analyst", "Ali Analist"],
  ["u-a-data", ORG_A, "data_admin", "Deniz Veri"],
  ["u-b-ceo", ORG_B, "ceo", "Bora CEO"],
  ["u-b-admin", ORG_B, "sys_admin", "B Yönetici"],
] as const;
const NAME = Object.fromEntries(USERS.map(([id, , , name]) => [id, name]));
let seq = 0;

async function signIn(userId: string, orgId: string, lang?: "tr" | "en" | "xx") {
  nextHeaders.__setTestCookie(SESSION_COOKIE, await createSession(userId, orgId));
  nextHeaders.__setTestCookie("abys_lang", lang);
}

function jsonReq(url: string, method: string, body?: unknown, lang?: string) {
  return new NextRequest(url, {
    method,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", ...(lang ? { cookie: `abys_lang=${lang}` } : {}) },
  });
}

async function preparedIntent(orgId: string, preparerId: string) {
  const n = ++seq;
  const db = getDb();
  await db.query(
    `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
     VALUES ($1, $2, 'retail', 'risk', 'high', 'decided', $3, 80, '{}'::jsonb)`,
    [`case-4e-${n}`, orgId, `Vaka ${n}`]
  );
  await db.query(
    `INSERT INTO decision_records (id, org_id, case_id, sector_id, choice, decided_by, payload, state)
     VALUES ($1, $2, $3, 'retail', 'accepted', $4, '{}'::jsonb, 'approved')`,
    [`dec-4e-${n}`, orgId, `case-4e-${n}`, NAME[preparerId]]
  );
  const actionId = await createAction({
    orgId,
    decisionId: `dec-4e-${n}`,
    caseId: `case-4e-${n}`,
    title: `Aksiyon ${n}`,
    owner: NAME[preparerId],
    dueAt: "2026-12-31T12:00:00.000Z",
    actorId: preparerId,
    actorName: NAME[preparerId],
  });
  const { intent } = await prepareExecutionIntent({
    orgId,
    actionId,
    idempotencyKey: `four-eyes-${n}-${randomUUID()}`,
    mode: "manual",
    summary: `Yürütme ${n}`,
    payload: { n },
    actorId: preparerId,
    actorName: NAME[preparerId],
  });
  return { actionId, intentId: intent.id };
}

async function auditCount(orgId: string, type: string) {
  const r = await getDb().query<{ n: number }>("SELECT COUNT(*)::int AS n FROM audit_events WHERE org_id=$1 AND type=$2", [orgId, type]);
  return Number(r.rows[0].n);
}

async function setPolicy(orgId: string, execution: boolean, kpi: boolean) {
  await saveGovernancePolicy({ orgId, actorId: "u-a-admin", actorName: "Sistem Yönetici", fourEyesExecution: execution, fourEyesKpiApproval: kpi });
}

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, name] of [[ORG_A, "Dört Göz A"], [ORG_B, "Dört Göz B"]]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [id, name]);
  }
  for (const [id, org, role, name] of USERS) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, org, `${id}@four-eyes.test`, name, role, hashPassword("sentetik-parola-123")]
    );
  }
});

afterAll(async () => {
  await getDb().close();
});

beforeEach(async () => {
  await setPolicy(ORG_A, false, false);
  await saveGovernancePolicy({ orgId: ORG_B, actorId: "u-b-admin", actorName: "B Yönetici", fourEyesExecution: false, fourEyesKpiApproval: false });
});

describe("politika kalıcılığı ve denetim", () => {
  it("varsayılan kapalı; değişiklik önce/sonra ile denetlenir; değişmeyen kayıt denetim üretmez", async () => {
    expect(await getGovernancePolicy("org-hic-yok")).toMatchObject({ fourEyesExecution: false, fourEyesKpiApproval: false, updatedAt: null });
    const before = await auditCount(ORG_A, "governance_policy_updated");
    const first = await saveGovernancePolicy({ orgId: ORG_A, actorId: "u-a-admin", actorName: "Sistem Yönetici", fourEyesExecution: true, fourEyesKpiApproval: false });
    expect(first.changed).toBe(true);
    expect(first.policy).toMatchObject({ fourEyesExecution: true, fourEyesKpiApproval: false, updatedByName: "Sistem Yönetici" });
    const again = await saveGovernancePolicy({ orgId: ORG_A, actorId: "u-a-admin", actorName: "Sistem Yönetici", fourEyesExecution: true, fourEyesKpiApproval: false });
    expect(again.changed).toBe(false);
    expect(await auditCount(ORG_A, "governance_policy_updated")).toBe(before + 1);
    const detail = await getDb().query<{ detail: string }>(
      "SELECT detail FROM audit_events WHERE org_id=$1 AND type='governance_policy_updated' ORDER BY created_at DESC, id DESC LIMIT 1",
      [ORG_A]
    );
    expect(JSON.parse(detail.rows[0].detail)).toEqual({
      actorId: "u-a-admin",
      before: { fourEyesExecution: false, fourEyesKpiApproval: false },
      after: { fourEyesExecution: true, fourEyesKpiApproval: false },
    });
    // Kiracı izolasyonu: A'nın politikası B'yi etkilemez.
    expect((await getGovernancePolicy(ORG_B)).fourEyesExecution).toBe(false);
  });
});

describe("yürütme hazırlığı onayı", () => {
  it("kapalıyken hazırlayan onaylayabilir (mevcut davranış korunur)", async () => {
    const { intentId } = await preparedIntent(ORG_A, "u-a-ceo");
    const approved = await approveExecutionIntent({ orgId: ORG_A, intentId, actorId: "u-a-ceo", actorName: NAME["u-a-ceo"] });
    expect(approved.status).toBe("approved");
  });

  it("açıkken hazırlayan reddedilir (kayıt değişmez), başka yetkili onaylar ve denetimde dört göz izi kalır", async () => {
    await setPolicy(ORG_A, true, false);
    const { intentId } = await preparedIntent(ORG_A, "u-a-ceo");
    const err = await approveExecutionIntent({ orgId: ORG_A, intentId, actorId: "u-a-ceo", actorName: NAME["u-a-ceo"] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExecutionIntentError);
    expect((err as InstanceType<typeof ExecutionIntentError>).reason).toBe("four_eyes_required");
    const still = await getDb().query<{ status: string; approved_by_id: string | null }>(
      "SELECT status, approved_by_id FROM action_execution_intents WHERE id=$1",
      [intentId]
    );
    expect(still.rows[0]).toEqual({ status: "prepared", approved_by_id: null });

    const approved = await approveExecutionIntent({ orgId: ORG_A, intentId, actorId: "u-a-risk", actorName: NAME["u-a-risk"] });
    expect(approved.status).toBe("approved");
    expect(approved.approved_by_id).toBe("u-a-risk");
    const audit = await getDb().query<{ detail: string }>(
      "SELECT detail FROM audit_events WHERE org_id=$1 AND type='execution_intent_approved' ORDER BY created_at DESC, id DESC LIMIT 1",
      [ORG_A]
    );
    expect(JSON.parse(audit.rows[0].detail)).toMatchObject({ intentId, actorId: "u-a-risk", preparedById: "u-a-ceo", fourEyes: true });
  });

  it("başka kurumun politikası uygulanmaz", async () => {
    await setPolicy(ORG_A, true, true);
    const { intentId } = await preparedIntent(ORG_B, "u-b-ceo");
    const approved = await approveExecutionIntent({ orgId: ORG_B, intentId, actorId: "u-b-ceo", actorName: NAME["u-b-ceo"] });
    expect(approved.status).toBe("approved");
  });
});

describe("KPI tanım onayı", () => {
  async function validatedDefinition(authorId: string) {
    const id = await upsertDefinition({
      orgId: ORG_A,
      name: `Dört göz KPI ${++seq}`,
      unit: "%",
      target: 1,
      warnThreshold: 2,
      criticalThreshold: 3,
      formulaText: "iade / satış",
      updateFrequency: "monthly",
      owner: "ceo",
      actorId: authorId,
      actorName: NAME[authorId],
    });
    await validateDefinition({ orgId: ORG_A, id, userId: "u-a-data", displayName: NAME["u-a-data"], role: "data_admin" });
    return id;
  }

  it("açıkken revizyonu yazan onaylayamaz; başka onaylayıcı onaylar; kapalıyken yazan onaylayabilir", async () => {
    await setPolicy(ORG_A, false, true);
    const id = await validatedDefinition("u-a-ceo");
    await expect(
      approveDefinition({ orgId: ORG_A, id, userId: "u-a-ceo", displayName: NAME["u-a-ceo"], role: "ceo" })
    ).rejects.toThrow(/^Four-eyes rule: the author of this definition revision cannot approve it/);
    expect(await approveDefinition({ orgId: ORG_A, id, userId: "u-a-risk", displayName: NAME["u-a-risk"], role: "risk_manager" })).toBe(true);

    await setPolicy(ORG_A, false, false);
    const own = await validatedDefinition("u-a-ceo");
    expect(await approveDefinition({ orgId: ORG_A, id: own, userId: "u-a-ceo", displayName: NAME["u-a-ceo"], role: "ceo" })).toBe(true);
  });

  it("API: 409 ve TR varsayılan / EN çevirisi", async () => {
    await setPolicy(ORG_A, false, true);
    const id = await validatedDefinition("u-a-ceo");
    const call = () => kpiApprovePOST(new Request("http://x/"), { params: Promise.resolve({ id }) });
    await signIn("u-a-ceo", ORG_A);
    const tr = await call();
    expect(tr.status).toBe(409);
    expect(((await tr.json()) as { error: string }).error).toBe("Dört göz kuralı: bu tanım revizyonunu yazan kişi onu onaylayamaz; başka bir yetkili onaylamalı.");
    await signIn("u-a-ceo", ORG_A, "en");
    expect(((await (await call()).json()) as { error: string }).error).toBe(
      "Four-eyes rule: the author of this definition revision cannot approve it; another authorized approver must approve."
    );
  });
});

describe("politika API'si", () => {
  it("401 oturumsuz; GET herkes (canEdit yalnız yönetici); PUT yalnız manage_users", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await policyGET(jsonReq("http://x/api/governance/policy", "GET"))).status).toBe(401);

    await signIn("u-a-analyst", ORG_A);
    const view = await policyGET(jsonReq("http://x/api/governance/policy", "GET"));
    expect(view.status).toBe(200);
    expect(await view.json()).toMatchObject({ policy: { fourEyesExecution: false, fourEyesKpiApproval: false }, canEdit: false });
    const denied = await policyPUT(jsonReq("http://x/api/governance/policy", "PUT", { fourEyesExecution: true, fourEyesKpiApproval: true }));
    expect(denied.status).toBe(403);
    expect((await getGovernancePolicy(ORG_A)).fourEyesExecution).toBe(false);

    await signIn("u-a-ceo", ORG_A);
    expect((await policyPUT(jsonReq("http://x/api/governance/policy", "PUT", { fourEyesExecution: true, fourEyesKpiApproval: true }))).status).toBe(403);

    await signIn("u-a-admin", ORG_A);
    const ok = await policyPUT(jsonReq("http://x/api/governance/policy", "PUT", { fourEyesExecution: true, fourEyesKpiApproval: false }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ changed: true, canEdit: true, policy: { fourEyesExecution: true, fourEyesKpiApproval: false, updatedByName: "Sistem Yönetici" } });
    expect((await (await policyGET(jsonReq("http://x/api/governance/policy", "GET"))).json()).canEdit).toBe(true);
    // Kiracı: org_id yalnız oturumdan; B etkilenmez.
    expect((await getGovernancePolicy(ORG_B)).fourEyesExecution).toBe(false);
  });

  it("geçersiz gövde 400: eksik/yanlış tip/fazla alan, TR/EN; politika değişmez", async () => {
    await signIn("u-a-admin", ORG_A);
    for (const body of [{ fourEyesExecution: "evet", fourEyesKpiApproval: true }, { fourEyesExecution: true }, { fourEyesExecution: true, fourEyesKpiApproval: true, orgId: ORG_B }, "{bozuk"]) {
      const res = await policyPUT(jsonReq("http://x/api/governance/policy", "PUT", body));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(/^Geçersiz (girdi|istek gövdesi)/);
    }
    const en = await policyPUT(jsonReq("http://x/api/governance/policy", "PUT", { fourEyesExecution: 1, fourEyesKpiApproval: true }, "en"));
    expect(en.status).toBe(400);
    expect(((await en.json()) as { error: string }).error).toMatch(/^Invalid input: fourEyesExecution: /);
    expect(await getGovernancePolicy(ORG_A)).toMatchObject({ fourEyesExecution: false, fourEyesKpiApproval: false });
    expect(await getGovernancePolicy(ORG_B)).toMatchObject({ fourEyesExecution: false });
  });
});

describe("yürütme hazırlığı API'si", () => {
  it("liste: fourEyesRequired ve oturum sahibine göre işaret; PATCH 409 kod/gerekçe TR/EN; başka onaylayıcı 200", async () => {
    await setPolicy(ORG_A, true, false);
    const { actionId, intentId } = await preparedIntent(ORG_A, "u-a-ceo");

    await signIn("u-a-ceo", ORG_A);
    const listed = (await (await intentsGET(jsonReq(`http://x/api/actions/execution-intents?actionId=${actionId}`, "GET"))).json()) as {
      intents: Array<{ id: string; prepared_by_current_user: boolean }>;
      fourEyesRequired: boolean;
    };
    expect(listed.fourEyesRequired).toBe(true);
    expect(listed.intents.find((i) => i.id === intentId)?.prepared_by_current_user).toBe(true);
    expect(isOwnBlockedByFourEyes(listed.fourEyesRequired, listed.intents[0])).toBe(true);

    const tr = await intentsPATCH(jsonReq("http://x/api/actions/execution-intents", "PATCH", { intentId }));
    expect(tr.status).toBe(409);
    expect(await tr.json()).toEqual({
      error: "Dört göz kuralı: yürütme hazırlığını hazırlayan kişi aynı hazırlığı onaylayamaz; başka bir yetkili onaylamalı.",
      code: "EXECUTION_INTENT_REJECTED",
      reason: "four_eyes_required",
    });
    await signIn("u-a-ceo", ORG_A, "en");
    const en = await intentsPATCH(jsonReq("http://x/api/actions/execution-intents", "PATCH", { intentId }));
    expect(((await en.json()) as { error: string }).error).toBe(
      "Four-eyes rule: the person who prepared this execution cannot approve it; another authorized approver must approve."
    );

    await signIn("u-a-risk", ORG_A);
    const other = (await (await intentsGET(jsonReq(`http://x/api/actions/execution-intents?actionId=${actionId}`, "GET"))).json()) as {
      intents: Array<{ prepared_by_current_user: boolean }>;
      fourEyesRequired: boolean;
    };
    expect(other.intents[0].prepared_by_current_user).toBe(false);
    expect(isOwnBlockedByFourEyes(other.fourEyesRequired, other.intents[0])).toBe(false);
    const approved = await intentsPATCH(jsonReq("http://x/api/actions/execution-intents", "PATCH", { intentId }));
    expect(approved.status).toBe(200);

    // Politika kapalıyken işaret kimseyi engellemez.
    await setPolicy(ORG_A, false, false);
    await signIn("u-a-ceo", ORG_A);
    const off = (await (await intentsGET(jsonReq(`http://x/api/actions/execution-intents?actionId=${actionId}`, "GET"))).json()) as {
      fourEyesRequired: boolean;
    };
    expect(off.fourEyesRequired).toBe(false);
    expect(isOwnBlockedByFourEyes(false, { prepared_by_current_user: true })).toBe(false);
  });
});

describe("KPI ekranı dört göz bilgilendirmesi", () => {
  type ListBody = {
    definitions: Array<{ id: string; governanceState: string; latestRevisionByCurrentUser: boolean } & Record<string, unknown>>;
    capabilities: { canValidate: boolean; canApprove: boolean; fourEyesKpiApproval: boolean };
  };
  async function list(): Promise<ListBody> {
    const res = await kpiDefinitionsGET();
    expect(res.status).toBe(200);
    return (await res.json()) as ListBody;
  }
  async function validated(orgId: string, authorId: string) {
    const id = await upsertDefinition({
      orgId, name: `Ekran KPI ${++seq}`, unit: "%", target: 1, warnThreshold: 2, criticalThreshold: 3,
      formulaText: "a / b", updateFrequency: "monthly", owner: "ceo", actorId: authorId, actorName: NAME[authorId],
    });
    const validator = orgId === ORG_A ? "u-a-data" : "u-b-ceo";
    await validateDefinition({ orgId, id, userId: validator, displayName: NAME[validator], role: orgId === ORG_A ? "data_admin" : "ceo" });
    return id;
  }

  it("açık + yazar: işaret true ve düğme yerine açıklama; açık + başka onaylayıcı: düğme; kapalı + yazar: düğme", async () => {
    const id = await validated(ORG_A, "u-a-ceo");
    await setPolicy(ORG_A, false, true);

    await signIn("u-a-ceo", ORG_A);
    const self = await list();
    const mine = self.definitions.find((d) => d.id === id)!;
    expect(self.capabilities).toMatchObject({ canApprove: true, fourEyesKpiApproval: true });
    expect(mine.latestRevisionByCurrentUser).toBe(true);
    expect(kpiApprovalControl(self.capabilities, mine)).toBe("blocked_own_revision");
    // Başka kullanıcı kimliği yanıta girmez.
    expect(JSON.stringify(self)).not.toMatch(/u-a-risk|u-a-data|actor_id|actorId/);

    await signIn("u-a-risk", ORG_A);
    const other = await list();
    const theirs = other.definitions.find((d) => d.id === id)!;
    expect(theirs.latestRevisionByCurrentUser).toBe(false);
    expect(kpiApprovalControl(other.capabilities, theirs)).toBe("available");

    await setPolicy(ORG_A, false, false);
    await signIn("u-a-ceo", ORG_A);
    const off = await list();
    expect(off.capabilities.fourEyesKpiApproval).toBe(false);
    expect(kpiApprovalControl(off.capabilities, off.definitions.find((d) => d.id === id)!)).toBe("available");
    // Yetkili engel transaction'da kalır: kural açıkken yazar API ile de onaylayamaz.
    await setPolicy(ORG_A, false, true);
    expect((await kpiApprovePOST(new Request("http://x/"), { params: Promise.resolve({ id }) })).status).toBe(409);
  });

  it("kiracı izolasyonu: B kurumunun tanımları/politikası A yanıtına girmez", async () => {
    const bId = await validated(ORG_B, "u-b-ceo");
    await saveGovernancePolicy({ orgId: ORG_B, actorId: "u-b-admin", actorName: "B Yönetici", fourEyesExecution: false, fourEyesKpiApproval: true });
    await setPolicy(ORG_A, false, false);
    await signIn("u-a-ceo", ORG_A);
    const a = await list();
    expect(a.capabilities.fourEyesKpiApproval).toBe(false);
    expect(a.definitions.some((d) => d.id === bId)).toBe(false);
    await signIn("u-b-ceo", ORG_B);
    const b = await list();
    expect(b.capabilities.fourEyesKpiApproval).toBe(true);
    expect(b.definitions.find((d) => d.id === bId)?.latestRevisionByCurrentUser).toBe(true);
  });

  it("yardımcı: izin yok veya validated değil → gizli", () => {
    expect(kpiApprovalControl({ canApprove: false, fourEyesKpiApproval: true }, { governanceState: "validated", latestRevisionByCurrentUser: false })).toBe("hidden");
    expect(kpiApprovalControl({ canApprove: true, fourEyesKpiApproval: true }, { governanceState: "approved", latestRevisionByCurrentUser: true })).toBe("hidden");
    expect(kpiApprovalControl({ canApprove: true }, { governanceState: "validated" })).toBe("available");
  });
});
