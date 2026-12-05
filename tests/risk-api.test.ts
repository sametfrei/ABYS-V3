import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-risk-api-${process.pid}-${randomUUID()}`);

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
const { GET } = await import("../src/app/api/risk/route");
const { GET: COMMAND } = await import("../src/app/api/command-center/route");
const { generateRiskSignals } = await import("../src/lib/db/repos/forecast-signals");
const { generateDecisionCasesFromKpiSignals } = await import("../src/lib/db/repos/kpi-signal-cases");
const { computeKpiDefinitionHash } = await import("../src/lib/kpi-definition-provenance");
const { selectRiskCenter } = await import("../src/lib/command-center/model");

const WITH = "org-risk-api";
const EMPTY = "org-risk-empty";
let ceo = "";
let guest = "";
let emptyCeo = "";
const req = (q = "") => new Request(`http://localhost/api/risk${q}`);

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const org of [WITH, EMPTY]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $1, 'other')", [org]);
  }
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ('ds-r', $1, 'other', 'Yükleme: test', '{}', 'test')`,
    [WITH]
  );
  await db.query(
    `INSERT INTO kpi_definitions (id, org_id, name, unit, formula_text, source, warn_threshold, critical_threshold, target, update_frequency, governance_state)
     VALUES ('kd-r', $1, 'Fire oranı', 'ratio', 'fire / üretim', 'manual', 8, 12, 5, 'daily', 'approved')`,
    [WITH]
  );
  const hash = computeKpiDefinitionHash({ formulaText: "fire / üretim", unit: "ratio", source: "manual", sourceRef: null, warn: 8, critical: 12, target: 5 });
  for (let i = 0; i < 12; i++) {
    await db.query(
      `INSERT INTO kpi_values (id, org_id, dataset_id, label, value, created_at, definition_id, definition_hash)
       VALUES ($1, $2, 'ds-r', 'Fire oranı', $3, $4, 'kd-r', $5)`,
      [`kv-r-${i}`, WITH, String(4 + 0.3 * i), new Date(Date.UTC(2026, 10, 1 + i)).toISOString(), hash]
    );
  }
  const pw = hashPassword("mevcut-parola-123");
  for (const [id, org, role] of [["r-ceo", WITH, "ceo"], ["r-guest", WITH, "guest"], ["r-empty", EMPTY, "ceo"]] as const) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, org, `${id}@r.test`, id, role, pw]
    );
  }
  ceo = await createSession("r-ceo", WITH);
  guest = await createSession("r-guest", WITH);
  emptyCeo = await createSession("r-empty", EMPTY);
  await generateRiskSignals(WITH, { now: new Date("2026-11-14T00:00:00Z") });
  await generateDecisionCasesFromKpiSignals(WITH);
});
afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("GET /api/risk", () => {
  it("oturum yoksa 401", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await GET(req())).status).toBe(401);
  });

  it("view_decisions izni olmayan rol 403", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, guest);
    expect((await GET(req())).status).toBe(403);
  });

  it("200: sıralı öğeler, skor bileşenleri, sinyal/vaka/kanıt bağlantıları", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.empty).toBe(false);
    expect(body.generatedFor.orgId).toBe(WITH);
    expect(body.items.length).toBe(1);
    const item = body.items[0];
    expect(item).toMatchObject({ rank: 1, kpiLabel: "Fire oranı", areaId: "other" });
    expect(item.score).toBeGreaterThan(0);
    expect(item.components).toHaveProperty("severityWeight");
    expect(item.linkedSignalIds.length).toBeGreaterThanOrEqual(2);
    expect(item.decisionCaseId).toBeTruthy();
    expect(item.evidenceLinks.some((l: { type: string }) => l.type === "observation")).toBe(true);
    expect(body.areas[0]).toMatchObject({ areaId: "other" });
    // skorlar azalan sırada
    const scores = body.items.map((i: { score: number }) => i.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    const again = await (await GET(req())).json();
    expect(JSON.stringify(again)).toBe(JSON.stringify(body));
  });

  it("başka kurum: dürüst boş durum, yer tutucu yok", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, emptyCeo);
    const body = await (await GET(req())).json();
    expect(body).toMatchObject({ items: [], areas: [], total: 0, empty: true, emptyReason: "no_open_risk_signals" });
  });
});

describe("komuta merkezi risk skoru", () => {
  it("command-center aynı skoru taşır; selectRiskCenter sıralı listeyi seçer", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceo);
    const risk = await (await GET(req())).json();
    const data = await (await COMMAND()).json();
    expect(data.riskRanking.items[0].score).toBe(risk.items[0].score);
    const center = selectRiskCenter(data);
    expect(center.ranked[0].kpiLabel).toBe("Fire oranı");
    expect(center.rankedTotal).toBe(1);
  });

  it("riskRanking yoksa boş liste", () => {
    const c = selectRiskCenter({ brief: null, decisions: [], signals: { bySeverity: {}, top: [] }, actions: { byStatus: {}, open: [] }, outcomes: [], lastActivityAt: null });
    expect(c.ranked).toEqual([]);
    expect(c.rankedTotal).toBe(0);
  });
});
