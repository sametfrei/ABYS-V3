import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * SOAP okuma konnektörünün mevcut zamanlayıcıyla uçtan uca çalışması:
 * API ile oluşturma → zamanlama → `runDueConnectorSyncs` → kayıt/çalıştırma/audit.
 * Atılabilir PGlite (os.tmpdir); ağ yok — sabitlenmiş SOAP POST istemcisi
 * deterministik sentetik yanıt döndürür. Gerçek uç noktaya bağlanılmaz.
 */

const { soapFetch } = vi.hoisted(() => ({ soapFetch: vi.fn() }));
vi.mock("../src/lib/net/pinned-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/net/pinned-fetch")>()),
  fetchPinnedSoapRequest: soapFetch,
}));
vi.mock("dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));
vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-soap-sched-test-${process.pid}-${randomUUID()}`);
const ORG_A = "org-soap-sched-a";
const ORG_B = "org-soap-sched-b";
const SECRET_A = "sched_ro:Sch3d-pass-A";
const SECRET_B = "sched_ro:Sch3d-pass-B";
process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = "erp.example.com:443, erp-b.example.com:443";
process.env.ABYS_CONN_SOAP_SCHED_A = SECRET_A;
process.env.ABYS_CONN_SOAP_SCHED_B = SECRET_B;
process.env.ABYS_CONNECTOR_SECRET_SCOPES = `ABYS_CONN_SOAP_SCHED_A=${ORG_A},ABYS_CONN_SOAP_SCHED_B=${ORG_B}`;

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const connectorsRoute = await import("../src/app/api/connectors/route");
const configRoute = await import("../src/app/api/connectors/[id]/route");
const { runDueConnectorSyncs } = await import("../src/lib/connectors/scheduler");
const { SOAP11_ENVELOPE_NS } = await import("../src/lib/connectors/soap-xml");

const baseConfig = (overrides: Record<string, unknown>) => ({
  kind: "soap",
  soapVersion: "1.1",
  operation: "GetAccounts",
  operationNamespace: "urn:erp:accounts",
  authType: "basic",
  entity: "account",
  recordsPath: "Accounts.Account",
  idField: "@id",
  updatedAtField: "ChangedAt",
  updatedSinceParam: "ChangedSince",
  fieldMap: { name: "Name", balance: "Balance" },
  ...overrides,
});
const CONFIG_A = baseConfig({ endpointUrl: "https://erp.example.com/svc/Accounts.asmx", secretEnvVar: "ABYS_CONN_SOAP_SCHED_A" });
const CONFIG_B = baseConfig({ endpointUrl: "https://erp-b.example.com/svc/Accounts.asmx", secretEnvVar: "ABYS_CONN_SOAP_SCHED_B" });

const account = (id: string, name: string, balance: string, changed: string) =>
  `<m:Account id="${id}"><m:Name>${name}</m:Name><m:Balance>${balance}</m:Balance><m:ChangedAt>${changed}</m:ChangedAt></m:Account>`;
const envelope = (inner: string) =>
  `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><m:GetAccountsResponse xmlns:m="urn:erp:accounts"><m:Accounts>${inner}</m:Accounts></m:GetAccountsResponse></soap:Body></soap:Envelope>`;
const FIRST = envelope(
  account("120.01", "Alıcılar", "1500.25", "2026-12-01T09:00:00Z") + account("320.01", "Satıcılar", "-820", "2026-12-02T09:00:00Z")
);
const SECOND = envelope(account("320.01", "Satıcılar", "-900.5", "2026-12-03T09:00:00Z"));
const xml = (text: string, status = 200) =>
  new Response(text, { status, headers: { "content-type": "text/xml; charset=utf-8" } });
const fromEndpoint = (host: string) => (call: unknown[]) => String(call[0]).includes(host);

let adminA = "";
let adminB = "";
let configA = "";
let configB = "";
let scheduledAt = 0;

async function createAndSchedule(session: string, config: unknown, name: string): Promise<string> {
  nextHeaders.__setTestCookie(SESSION_COOKIE, session);
  const created = await connectorsRoute.POST(
    new NextRequest("http://localhost/api/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ connectorId: "soap-generic", name, config }),
    })
  );
  expect(created.status).toBe(200);
  const id = ((await created.json()) as { id: string }).id;
  const patched = await configRoute.PATCH(
    new NextRequest(`http://localhost/api/connectors/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scheduleIntervalMinutes: 5 }),
    }),
    { params: Promise.resolve({ id }) }
  );
  expect(patched.status).toBe(200);
  return id;
}

const minutesAfterSchedule = (minutes: number) => new Date(scheduledAt + minutes * 60_000);
const records = async (configId: string) =>
  (
    await getDb().query<{ org_id: string; external_id: string; data: { fields: Record<string, unknown> } }>(
      "SELECT org_id, external_id, data FROM connector_records WHERE config_id = $1 ORDER BY external_id",
      [configId]
    )
  ).rows;

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const id of [ORG_A, ORG_B]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [id, id]);
  }
  const pw = hashPassword("sentetik-parola-123");
  for (const [id, org] of [["sched-admin-a", ORG_A], ["sched-admin-b", ORG_B]] as const) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'data_admin', $5)",
      [id, org, `${id}@soap.test`, id, pw]
    );
  }
  adminA = await createSession("sched-admin-a", ORG_A);
  adminB = await createSession("sched-admin-b", ORG_B);
  scheduledAt = Date.now();
  configA = await createAndSchedule(adminA, CONFIG_A, "ERP A hesaplar (zamanlanmış)");
  configB = await createAndSchedule(adminB, CONFIG_B, "ERP B hesaplar (zamanlanmış)");
});

afterEach(() => soapFetch.mockReset());

describe("SOAP konnektörü zamanlanmış senkron", () => {
  it("vadesi gelmeden zamanlayıcı SOAP isteği atmaz", async () => {
    const summary = await runDueConnectorSyncs({ orgId: ORG_A, now: minutesAfterSchedule(1) });
    expect(summary.dueCount).toBe(0);
    expect(soapFetch).not.toHaveBeenCalled();
  });

  it("kurum kapsamlı tetikleme yalnızca A'nın SOAP konnektörünü çalıştırır; trigger=scheduled, B dokunulmaz", async () => {
    soapFetch.mockImplementation(async () => xml(FIRST));
    const summary = await runDueConnectorSyncs({ orgId: ORG_A, now: minutesAfterSchedule(6) });
    expect(summary).toMatchObject({ scope: "organization", dueCount: 1, succeeded: 1, failed: 0, skipped: 0 });
    expect(summary.outcomes[0]).toMatchObject({ orgId: ORG_A, configId: configA, status: "success", trigger: "scheduled", writtenCount: 2 });
    expect(soapFetch).toHaveBeenCalledTimes(1);
    expect(soapFetch.mock.calls.every(fromEndpoint("erp.example.com"))).toBe(true);
    const [, init] = soapFetch.mock.calls[0] as [URL, RequestInit];
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from(SECRET_A).toString("base64")}`);
    // İlk zamanlanmış çalıştırmada checkpoint yoktur; artımlı parametre gönderilmez.
    expect(String(init.body)).not.toContain("ChangedSince");

    const rowsA = await records(configA);
    expect(rowsA.map((row) => [row.org_id, row.external_id, row.data.fields.balance])).toEqual([
      [ORG_A, "120.01", 1500.25],
      [ORG_A, "320.01", -820],
    ]);
    expect(await records(configB)).toEqual([]);
    const run = await getDb().query<{ trigger: string; status: string; org_id: string }>(
      "SELECT trigger, status, org_id FROM connector_sync_runs WHERE config_id = $1",
      [configA]
    );
    expect(run.rows).toEqual([{ trigger: "scheduled", status: "success", org_id: ORG_A }]);
    expect((await getDb().query("SELECT 1 FROM connector_sync_runs WHERE config_id = $1", [configB])).rows).toEqual([]);
  });

  it("aynı pencere tekrar tetiklenince çalışmaz; sonraki vadede checkpoint zarfa girer ve kayıt çoğalmaz", async () => {
    const early = await runDueConnectorSyncs({ orgId: ORG_A, now: minutesAfterSchedule(7) });
    expect(early.dueCount).toBe(0);
    expect(soapFetch).not.toHaveBeenCalled();

    soapFetch.mockImplementation(async () => xml(SECOND));
    const next = await runDueConnectorSyncs({ orgId: ORG_A, now: minutesAfterSchedule(12) });
    expect(next).toMatchObject({ dueCount: 1, succeeded: 1 });
    expect(next.outcomes[0]).toMatchObject({ configId: configA, writtenCount: 1 });
    const [, init] = soapFetch.mock.calls[0] as [URL, RequestInit];
    expect(String(init.body)).toMatch(/<m:ChangedSince>2026-12-02T09:00:00(\.000)?Z<\/m:ChangedSince>/);

    const rowsA = await records(configA);
    expect(rowsA).toHaveLength(2);
    expect(rowsA.find((row) => row.external_id === "320.01")?.data.fields.balance).toBe(-900.5);
  });

  it("genel zamanlayıcı her kurumu kendi sırrı ve uç noktasıyla çalıştırır; veri karışmaz", async () => {
    soapFetch.mockImplementation(async (url: URL) =>
      String(url).includes("erp-b.example.com")
        ? xml(envelope(account("B-1", "B müşteri", "42", "2026-12-04T09:00:00Z")))
        : xml(envelope(""))
    );
    const summary = await runDueConnectorSyncs({ now: minutesAfterSchedule(18) });
    expect(summary.scope).toBe("all");
    const byConfig = new Map(summary.outcomes.map((outcome) => [outcome.configId, outcome]));
    expect(byConfig.get(configB)).toMatchObject({ orgId: ORG_B, status: "success", writtenCount: 1 });
    const bCall = soapFetch.mock.calls.find(fromEndpoint("erp-b.example.com")) as [URL, RequestInit];
    expect((bCall[1].headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from(SECRET_B).toString("base64")}`);
    expect((await records(configB)).map((row) => [row.org_id, row.external_id])).toEqual([[ORG_B, "B-1"]]);
    expect((await records(configA)).every((row) => row.org_id === ORG_A)).toBe(true);
  });

  it("zamanlanmış Fault başarısız sonuç üretir; sır yankısı sonuç, çalıştırma ve audit kayıtlarına girmez; sonraki vade ilerler", async () => {
    const encoded = Buffer.from(SECRET_A).toString("base64");
    soapFetch.mockImplementation(async () =>
      xml(
        `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><soap:Fault><faultcode>soap:Server</faultcode><faultstring>echo ${SECRET_A} ${encoded} Sch3d-pass-A</faultstring></soap:Fault></soap:Body></soap:Envelope>`,
        500
      )
    );
    const summary = await runDueConnectorSyncs({ orgId: ORG_A, now: minutesAfterSchedule(24) });
    expect(summary).toMatchObject({ dueCount: 1, succeeded: 0, failed: 1 });
    const outcome = summary.outcomes[0];
    expect(outcome.status).toBe("failed");
    expect(outcome.error).toContain("SOAP Fault");
    expect(outcome.nextRunAt && Date.parse(outcome.nextRunAt)).toBeGreaterThan(minutesAfterSchedule(24).getTime());
    const leaks = [SECRET_A, encoded, "Sch3d-pass-A"];
    for (const leaked of leaks) expect(JSON.stringify(summary)).not.toContain(leaked);
    const runRows = JSON.stringify((await getDb().query("SELECT * FROM connector_sync_runs WHERE org_id = $1", [ORG_A])).rows);
    expect(runRows).toContain("failed");
    for (const leaked of leaks) expect(runRows).not.toContain(leaked);
    const audit = JSON.stringify((await getDb().query("SELECT summary, detail FROM audit_events WHERE org_id = $1", [ORG_A])).rows);
    for (const leaked of [...leaks, "Authorization"]) expect(audit).not.toContain(leaked);
    expect(await records(configA)).toHaveLength(2);
  });
});
