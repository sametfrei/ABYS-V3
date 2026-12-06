import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * SOAP konnektörünün mevcut konnektör API'si, senkron hattı ve kiracı sınırıyla
 * entegrasyonu. Atılabilir PGlite (os.tmpdir) kullanılır; ağ çağrısı yoktur:
 * sabitlenmiş SOAP POST istemcisi deterministik sahte yanıt döndürür.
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

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-soap-api-test-${process.pid}-${randomUUID()}`);
const ORG_A = "org-soap-a";
const ORG_B = "org-soap-b";
const SECRET = "abys_ro:Pa55-word-x";
process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = "erp.example.com:443";
process.env.ABYS_CONN_SOAP_ERP = SECRET;
process.env.ABYS_CONNECTOR_SECRET_SCOPES = `ABYS_CONN_SOAP_ERP=${ORG_A}`;

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const connectorsRoute = await import("../src/app/api/connectors/route");
const syncRoute = await import("../src/app/api/connectors/[id]/sync/route");
const testRoute = await import("../src/app/api/connectors/[id]/test/route");
const runsRoute = await import("../src/app/api/connectors/[id]/runs/route");
const { getDefinition, getAdapter } = await import("../src/lib/connectors/registry");
const { SOAP11_ENVELOPE_NS } = await import("../src/lib/connectors/soap-xml");

const CONFIG = {
  kind: "soap",
  endpointUrl: "https://erp.example.com/services/Accounts.asmx",
  soapVersion: "1.1",
  soapAction: "urn:erp:accounts/GetAccounts",
  operation: "GetAccounts",
  operationNamespace: "urn:erp:accounts",
  authType: "basic",
  secretEnvVar: "ABYS_CONN_SOAP_ERP",
  entity: "account",
  recordsPath: "Accounts.Account",
  idField: "@id",
  updatedAtField: "ChangedAt",
  fieldMap: { name: "Name", balance: "Balance" },
};

const ACCOUNTS = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body>
<m:GetAccountsResponse xmlns:m="urn:erp:accounts"><m:Accounts>
<m:Account id="120.01"><m:Name>Alıcılar</m:Name><m:Balance>1500.25</m:Balance><m:ChangedAt>2026-12-01T09:00:00Z</m:ChangedAt></m:Account>
<m:Account id="320.01"><m:Name>Satıcılar</m:Name><m:Balance>-820</m:Balance><m:ChangedAt>2026-12-02T09:00:00Z</m:ChangedAt></m:Account>
</m:Accounts></m:GetAccountsResponse></soap:Body></soap:Envelope>`;
const xml = (text: string, status = 200) =>
  new Response(text, { status, headers: { "content-type": "text/xml; charset=utf-8" } });

let adminA = "";
let adminB = "";
let ceoA = "";
let configId = "";

async function post(body: unknown) {
  return connectorsRoute.POST(
    new NextRequest("http://localhost/api/connectors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}
const sync = (id: string) => syncRoute.POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id }) });

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const id of [ORG_A, ORG_B]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [id, id]);
  }
  const pw = hashPassword("sentetik-parola-123");
  for (const [id, org, role] of [
    ["soap-admin-a", ORG_A, "data_admin"],
    ["soap-ceo-a", ORG_A, "ceo"],
    ["soap-admin-b", ORG_B, "data_admin"],
  ] as const) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, org, `${id}@soap.test`, id, role, pw]
    );
  }
  adminA = await createSession("soap-admin-a", ORG_A);
  adminB = await createSession("soap-admin-b", ORG_B);
  ceoA = await createSession("soap-ceo-a", ORG_A);
});

afterEach(() => soapFetch.mockReset());

describe("SOAP konnektörü API ve senkron entegrasyonu", () => {
  it("kayıt defterinde hazır adaptör olarak durur; WSDL iddia etmez", () => {
    const definition = getDefinition("soap-generic");
    expect(definition?.status).toBe("ready");
    expect(definition?.note).toMatch(/WSDL içe aktarma yoktur, yalnızca alan ön doldurma için sınırlı WSDL 1\.1 keşfi vardır/);
    expect(definition?.noteEn).toMatch(/no WSDL import, only a bounded WSDL 1\.1 discovery to prefill fields/);
    expect(getAdapter("soap-generic")?.id).toBe("soap-generic");
  });

  it("data_admin oluşturur; CEO 403; allowlist dışı uç nokta, yazma operasyonu ve yasak başlık 400", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    expect((await post({ connectorId: "soap-generic", name: "ERP hesaplar", config: CONFIG })).status).toBe(403);

    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    for (const patch of [
      { endpointUrl: "https://evil.example.net/svc" },
      { endpointUrl: "https://erp.example.com:8443/svc" },
      { operation: "DeleteAccounts" },
      { authType: "api_key", apiKeyHeader: "Authorization" },
      { secretEnvVar: "DATABASE_URL" },
    ]) {
      const res = await post({ connectorId: "soap-generic", name: "x", config: { ...CONFIG, ...patch } });
      expect(res.status, JSON.stringify(patch)).toBe(400);
    }

    const created = await post({ connectorId: "soap-generic", name: "ERP hesaplar", config: CONFIG });
    expect(created.status).toBe(200);
    configId = ((await created.json()) as { id: string }).id;
  });

  it("senkron kayıtları yazar, ikinci çalıştırma çoğaltmaz; istek POST + SOAPAction + Basic", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    soapFetch.mockImplementation(async () => xml(ACCOUNTS));
    const res = await sync(configId);
    const body = (await res.json()) as { status: string; writtenCount: number; checkpoint: string };
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "success", writtenCount: 2, checkpoint: "2026-12-02T09:00:00.000Z" });
    const [url, init] = soapFetch.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe(CONFIG.endpointUrl);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.SOAPAction).toBe('"urn:erp:accounts/GetAccounts"');
    expect(headers.Authorization).toBe(`Basic ${Buffer.from(SECRET).toString("base64")}`);

    const again = await sync(configId);
    expect(((await again.json()) as { writtenCount: number }).writtenCount).toBe(2);
    const rows = await getDb().query<{ org_id: string; n: number }>(
      "SELECT org_id, COUNT(*)::int AS n FROM connector_records WHERE config_id = $1 GROUP BY org_id",
      [configId]
    );
    expect(rows.rows).toEqual([{ org_id: ORG_A, n: 2 }]);
    const balances = await getDb().query<{ data: { fields: Record<string, unknown> } }>(
      "SELECT data FROM connector_records WHERE org_id = $1 AND config_id = $2 ORDER BY external_id",
      [ORG_A, configId]
    );
    expect(balances.rows.map((row) => row.data.fields.balance)).toEqual([1500.25, -820]);
  });

  it("bağlantı testi veri yazmadan alanları raporlar", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    soapFetch.mockImplementation(async () => xml(ACCOUNTS));
    const res = await testRoute.POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: configId }) });
    const body = (await res.json()) as { ok: boolean; recordsSeen: number; missingMappedFields: string[] };
    expect(body).toMatchObject({ ok: true, recordsSeen: 2, missingMappedFields: [] });
  });

  it("kiracı sınırı: B kurumu A'nın SOAP konnektörünü göremez, senkronlayamaz, test edemez; sır B'de çözülmez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminB);
    const list = (await (await connectorsRoute.GET(new NextRequest("http://localhost/api/connectors"))).json()) as {
      configs: { id: string }[];
    };
    expect(list.configs.map((config) => config.id)).not.toContain(configId);
    expect((await sync(configId)).status).toBe(404);
    const test = await testRoute.POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: configId }) });
    expect(test.status).toBe(404);
    expect(soapFetch).not.toHaveBeenCalled();
    // Kapsamı A'ya bağlı sır adı B'de konfigürasyon olarak bile kabul edilmez.
    const created = await post({ connectorId: "soap-generic", name: "B kopya", config: CONFIG });
    expect(created.status).toBe(400);
  });

  it("HTTP 200 içinde Fault: HTTP 500 ile aynı güvenli sözleşme; yanıt, çalıştırma ve audit kayıtlarında sır yankısı yok", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const encoded = Buffer.from(SECRET).toString("base64");
    // Uzun sır, Base64 Authorization değeri ve kısa kullanıcı/parola parçaları ham olarak geri yankılanır.
    const fault = `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><soap:Fault><faultcode>soap:Client ${"abys_ro"}</faultcode><faultstring>200 echo ${SECRET} / Basic ${encoded} / user=abys_ro pass=Pa55-word-x</faultstring></soap:Fault></soap:Body></soap:Envelope>`;
    const leaks = [SECRET, encoded, "Pa55-word-x", "abys_ro", "Basic " + encoded];
    soapFetch.mockImplementation(async () => xml(fault, 200));
    const runsBefore = await getDb().query<{ id: string }>("SELECT id FROM connector_sync_runs WHERE org_id = $1", [ORG_A]);
    const auditBefore = await getDb().query<{ id: string }>("SELECT id FROM audit_events WHERE org_id = $1", [ORG_A]);

    const res = await sync(configId);
    const text = await res.text();
    expect(res.status).toBe(502);
    expect(text).toContain("SOAP Fault");
    expect(text).toContain("[gizli]");
    for (const leaked of leaks) expect(text).not.toContain(leaked);
    expect(soapFetch).toHaveBeenCalledTimes(1); // Fault deterministik: yeniden denenmez.

    const seenRuns = new Set(runsBefore.rows.map((r) => r.id));
    const newRuns = (
      await getDb().query<{ id: string; status: string; error: string | null }>(
        "SELECT id, status, error FROM connector_sync_runs WHERE org_id = $1",
        [ORG_A]
      )
    ).rows.filter((r) => !seenRuns.has(r.id));
    expect(newRuns).toHaveLength(1);
    expect(newRuns[0].status).toBe("failed");
    expect(newRuns[0].error).toContain("SOAP Fault");
    expect(newRuns[0].error).toContain("[gizli]");
    for (const leaked of leaks) expect(newRuns[0].error).not.toContain(leaked);

    const seenAudit = new Set(auditBefore.rows.map((r) => r.id));
    const newAudit = (
      await getDb().query<{ id: string }>("SELECT * FROM audit_events WHERE org_id = $1", [ORG_A])
    ).rows.filter((r) => !seenAudit.has(r.id));
    expect(newAudit.length).toBeGreaterThan(0);
    const auditText = JSON.stringify(newAudit);
    expect(auditText).toContain("Konnektör senkronu başarısız");
    for (const leaked of [...leaks, "Authorization"]) expect(auditText).not.toContain(leaked);

    const runsApi = await (await runsRoute.GET(new Request("http://localhost"), { params: Promise.resolve({ id: configId }) })).text();
    for (const leaked of leaks) expect(runsApi).not.toContain(leaked);

    const probe = await testRoute.POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: configId }) });
    const probeText = await probe.text();
    expect(probeText).toContain("SOAP Fault");
    expect(probeText).toContain("[gizli]");
    for (const leaked of leaks) expect(probeText).not.toContain(leaked);
  });

  it("Fault senkronu başarısız kılar, kayıt yazmaz; sır yankısı yanıt, çalıştırma ve audit kayıtlarına girmez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const encoded = Buffer.from(SECRET).toString("base64");
    const fault = `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><soap:Fault><faultcode>soap:Client</faultcode><faultstring>Reddedildi: ${SECRET} / Basic ${encoded}</faultstring></soap:Fault></soap:Body></soap:Envelope>`;
    soapFetch.mockImplementation(async () => xml(fault, 500));
    const res = await sync(configId);
    const text = await res.text();
    expect(res.status).toBe(502);
    expect(text).toContain("SOAP Fault");
    expect(text).toContain("[gizli]");
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(encoded);
    expect(soapFetch).toHaveBeenCalledTimes(1);

    const runs = await runsRoute.GET(new Request("http://localhost"), { params: Promise.resolve({ id: configId }) });
    const runsText = await runs.text();
    expect(runsText).toContain("failed");
    expect(runsText).not.toContain(SECRET);
    expect(runsText).not.toContain(encoded);

    const stored = await getDb().query<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM connector_records WHERE config_id = $1",
      [configId]
    );
    expect(stored.rows[0].n).toBe(2);
    const audit = await getDb().query<{ summary: string; detail: string | null }>(
      "SELECT summary, detail FROM audit_events WHERE org_id = $1",
      [ORG_A]
    );
    const auditText = JSON.stringify(audit.rows);
    expect(auditText).toContain("Konnektör senkronu başarısız");
    for (const leaked of [SECRET, encoded, "Pa55-word-x", "Authorization"]) expect(auditText).not.toContain(leaked);
    const runRows = JSON.stringify((await getDb().query("SELECT * FROM connector_sync_runs WHERE org_id = $1", [ORG_A])).rows);
    for (const leaked of [SECRET, encoded, "Pa55-word-x"]) expect(runRows).not.toContain(leaked);
  });

  it("sayfalama: API cursor yapılandırmasını saklar; test ilk sayfa, senkron tüm sayfalar; çalıştırma/checkpoint kalıcı; ara sayfa hatası kısmi yazmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const paged = {
      ...CONFIG,
      updatedSinceParam: "ChangedSince",
      pagination: { type: "cursor", cursorParam: "Cursor", cursorPath: "Paging.NextCursor" },
      maxPages: 5,
    };
    for (const bad of [
      { pagination: { type: "offset" } },
      { pagination: { type: "page", pageParam: "Page", pageSize: 5000 } },
      { pagination: { type: "cursor", cursorParam: "ChangedSince", cursorPath: "Paging.NextCursor" } },
      { maxPages: 101 },
    ]) {
      const res = await post({ connectorId: "soap-generic", name: "x", config: { ...paged, ...bad } });
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    const created = await post({ connectorId: "soap-generic", name: "ERP hesaplar sayfalı", config: paged });
    expect(created.status).toBe(200);
    const pagedId = ((await created.json()) as { id: string }).id;
    const stored = await getDb().query<{ config: Record<string, unknown> }>("SELECT config FROM connector_configs WHERE id = $1", [pagedId]);
    expect(stored.rows[0].config).toMatchObject({ pagination: paged.pagination, maxPages: 5 });

    const accountsPage = (ids: [string, string][], cursor?: string) =>
      xml(
        `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body>` +
          `<m:GetAccountsResponse xmlns:m="urn:erp:accounts"><m:Accounts>` +
          ids.map(([id, at]) => `<m:Account id="${id}"><m:Name>Hesap ${id}</m:Name><m:Balance>1</m:Balance><m:ChangedAt>${at}</m:ChangedAt></m:Account>`).join("") +
          `</m:Accounts><m:Paging><m:NextCursor>${cursor ?? ""}</m:NextCursor></m:Paging></m:GetAccountsResponse></soap:Body></soap:Envelope>`
      );
    const bodyOf = (i: number) => String((soapFetch.mock.calls[i] as [URL, RequestInit])[1].body);

    soapFetch.mockImplementationOnce(async () => accountsPage([["600.01", "2026-12-03T09:00:00Z"]], "c2"));
    const probe = await testRoute.POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: pagedId }) });
    const probeBody = (await probe.json()) as { ok: boolean; recordsSeen: number; warnings: string[] };
    expect(probeBody).toMatchObject({ ok: true, recordsSeen: 1 });
    expect(probeBody.warnings).toContain("Bağlantı testi yalnızca ilk sayfayı okur.");
    expect(soapFetch).toHaveBeenCalledTimes(1);
    soapFetch.mockReset();

    soapFetch
      .mockImplementationOnce(async () => accountsPage([["600.01", "2026-12-03T09:00:00Z"], ["600.02", "2026-12-04T09:00:00Z"]], "c2"))
      .mockImplementationOnce(async () => accountsPage([["600.03", "2026-12-05T09:00:00Z"]]));
    const res = await sync(pagedId);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "success", writtenCount: 3, checkpoint: "2026-12-05T09:00:00.000Z" });
    expect(soapFetch).toHaveBeenCalledTimes(2);
    expect(bodyOf(0)).not.toContain("<m:Cursor>");
    expect(bodyOf(1)).toContain("<m:Cursor>c2</m:Cursor>");
    const run = await getDb().query<{ status: string; pages: number; read_count: number; checkpoint: string }>(
      "SELECT status, pages, read_count, checkpoint FROM connector_sync_runs WHERE config_id = $1 ORDER BY started_at DESC LIMIT 1",
      [pagedId]
    );
    expect(run.rows[0]).toMatchObject({ status: "success", pages: 2, read_count: 3, checkpoint: "2026-12-05T09:00:00.000Z" });
    soapFetch.mockReset();

    // İkinci senkron: checkpoint her sayfada gider; ikinci sayfa Fault → çalıştırma failed, yeni kayıt yok, checkpoint korunur.
    soapFetch
      .mockImplementationOnce(async () => accountsPage([["600.04", "2026-12-06T09:00:00Z"]], "c9"))
      .mockImplementationOnce(async () =>
        xml(
          `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><soap:Fault><faultcode>soap:Server</faultcode><faultstring>Geçici hata ${SECRET}</faultstring></soap:Fault></soap:Body></soap:Envelope>`,
          500
        )
      );
    const failed = await sync(pagedId);
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await failed.json())).not.toContain(SECRET);
    expect(bodyOf(0)).toContain("<m:ChangedSince>2026-12-05T09:00:00.000Z</m:ChangedSince>");
    expect(bodyOf(1)).toContain("<m:ChangedSince>2026-12-05T09:00:00.000Z</m:ChangedSince>");
    const count = await getDb().query<{ n: number }>("SELECT COUNT(*)::int AS n FROM connector_records WHERE config_id = $1", [pagedId]);
    expect(count.rows[0].n).toBe(3);
    const runs = await getDb().query<{ status: string; checkpoint: string | null; error: string | null }>(
      "SELECT status, checkpoint, error FROM connector_sync_runs WHERE config_id = $1 ORDER BY started_at DESC",
      [pagedId]
    );
    expect(runs.rows[0].status).toBe("failed");
    expect(runs.rows[0].error ?? "").not.toContain("Pa55-word-x");
    expect(runs.rows.find((row) => row.status === "success")?.checkpoint).toBe("2026-12-05T09:00:00.000Z");
  });
});
