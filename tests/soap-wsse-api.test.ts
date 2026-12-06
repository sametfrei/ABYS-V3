import { createHash, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * SOAP WS-Security UsernameToken PasswordDigest: API şeması, sır adı politikası,
 * senkron/probe ve kalıcı kayıtlarda sır sızıntısı yokluğu. Atılabilir PGlite
 * (os.tmpdir); ağ çağrısı yok — sabitlenmiş SOAP POST sahte yanıt döndürür.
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

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-soap-wsse-api-test-${process.pid}-${randomUUID()}`);
const ORG_A = "org-wsse-a";
const ORG_B = "org-wsse-b";
const USERNAME = "erp-wsse-svc";
const PASSWORD = "Wsse-Api-Pa55-7c1d";
process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = "erp.example.com:443";
process.env.ABYS_CONN_WSSE_API_USER = USERNAME;
process.env.ABYS_CONN_WSSE_API_PASS = PASSWORD;
process.env.ABYS_CONNECTOR_SECRET_SCOPES = `ABYS_CONN_WSSE_API_USER=${ORG_A},ABYS_CONN_WSSE_API_PASS=${ORG_A}`;

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const connectorsRoute = await import("../src/app/api/connectors/route");
const syncRoute = await import("../src/app/api/connectors/[id]/sync/route");
const testRoute = await import("../src/app/api/connectors/[id]/test/route");
const { SOAP11_ENVELOPE_NS } = await import("../src/lib/connectors/soap-xml");
const { WSSE_NS, WSU_NS } = await import("../src/lib/connectors/soap-wsse");

const WSSE = { type: "username_token_digest", usernameEnvVar: "ABYS_CONN_WSSE_API_USER", passwordEnvVar: "ABYS_CONN_WSSE_API_PASS" };
const CONFIG = {
  kind: "soap",
  endpointUrl: "https://erp.example.com/services/Accounts.asmx",
  soapVersion: "1.1",
  operation: "GetAccounts",
  operationNamespace: "urn:erp:accounts",
  authType: "none",
  entity: "account",
  recordsPath: "Accounts.Account",
  idField: "@id",
  updatedAtField: "ChangedAt",
  fieldMap: { name: "Name" },
  wsSecurity: WSSE,
};
const xml = (inner: string, status = 200) =>
  new Response(`<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body>${inner}</soap:Body></soap:Envelope>`, {
    status,
    headers: { "content-type": "text/xml; charset=utf-8" },
  });
const ACCOUNTS = `<m:GetAccountsResponse xmlns:m="urn:erp:accounts"><m:Accounts><m:Account id="100"><m:Name>Kasa</m:Name><m:ChangedAt>2026-12-01T00:00:00Z</m:ChangedAt></m:Account></m:Accounts></m:GetAccountsResponse>`;

function tokenFrom(body: string) {
  const pick = (re: RegExp) => re.exec(body)?.[1] ?? "";
  return {
    username: pick(/<wsse:Username>([^<]*)<\/wsse:Username>/),
    digest: pick(/<wsse:Password Type="[^"]+">([^<]*)<\/wsse:Password>/),
    nonce: pick(/<wsse:Nonce EncodingType="[^"]+">([^<]*)<\/wsse:Nonce>/),
    created: pick(/<wsu:Created>([^<]*)<\/wsu:Created>/),
  };
}
const independentDigest = (nonce: string, created: string, password: string) =>
  createHash("sha1")
    .update(Buffer.concat([Buffer.from(nonce, "base64"), Buffer.from(created, "utf8"), Buffer.from(password, "utf8")]))
    .digest("base64");

let adminA = "";
let adminB = "";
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
const probe = (id: string) => testRoute.POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id }) });

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const id of [ORG_A, ORG_B]) await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [id, id]);
  const pw = hashPassword("sentetik-parola-123");
  for (const [id, org] of [["wsse-admin-a", ORG_A], ["wsse-admin-b", ORG_B]] as const) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, 'data_admin', $5)",
      [id, org, `${id}@wsse.test`, id, pw]
    );
  }
  adminA = await createSession("wsse-admin-a", ORG_A);
  adminB = await createSession("wsse-admin-b", ORG_B);
});

afterEach(() => soapFetch.mockReset());

describe("SOAP WS-Security UsernameToken API", () => {
  it("şema: yalnızca username_token_digest, bilinmeyen anahtar, PasswordText, çekirdek/kapsam dışı ad ve basic birleşimi 400", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    for (const patch of [
      { wsSecurity: { ...WSSE, type: "password_text" } },
      { wsSecurity: { ...WSSE, passwordType: "PasswordText" } },
      { wsSecurity: { ...WSSE, password: PASSWORD } },
      { wsSecurity: { ...WSSE, passwordEnvVar: "DATABASE_URL" } },
      { wsSecurity: { ...WSSE, usernameEnvVar: "ABYS_CONN_NOT_SCOPED" } },
      { wsSecurity: { ...WSSE, usernameEnvVar: "bad name" } },
      { authType: "basic", secretEnvVar: "ABYS_CONN_WSSE_API_PASS" },
    ]) {
      const res = await post({ connectorId: "soap-generic", name: "x", config: { ...CONFIG, ...patch } });
      expect(res.status, JSON.stringify(patch)).toBe(400);
      expect(JSON.stringify(await res.json())).not.toContain(PASSWORD);
    }
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminB);
    expect((await post({ connectorId: "soap-generic", name: "B", config: CONFIG })).status).toBe(400);

    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const created = await post({ connectorId: "soap-generic", name: "ERP WSSE", config: CONFIG });
    expect(created.status).toBe(200);
    configId = ((await created.json()) as { id: string }).id;
    const stored = await getDb().query<{ config: Record<string, unknown> }>("SELECT config FROM connector_configs WHERE id = $1", [configId]);
    expect(stored.rows[0].config.wsSecurity).toEqual(WSSE);
    const storedText = JSON.stringify(stored.rows);
    expect(storedText).not.toContain(PASSWORD);
    expect(storedText).not.toContain(USERNAME);
  });

  it("senkron: zarfta geçerli PasswordDigest, kayıt yazılır; probe her çağrıda yeni nonce kullanır", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    soapFetch.mockImplementation(async () => xml(ACCOUNTS));
    const res = await sync(configId);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "success", writtenCount: 1 });
    const [, init] = soapFetch.mock.calls[0] as [URL, RequestInit];
    const body = String(init.body);
    expect(body).toContain(`xmlns:wsse="${WSSE_NS}"`);
    expect(body).toContain(`xmlns:wsu="${WSU_NS}"`);
    expect(body).toContain('soap:mustUnderstand="1"');
    const token = tokenFrom(body);
    expect(token.username).toBe(USERNAME);
    expect(token.digest).toBe(independentDigest(token.nonce, token.created, PASSWORD));
    expect(body).not.toContain(PASSWORD);
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();

    const probed = (await (await probe(configId)).json()) as { ok: boolean };
    expect(probed.ok).toBe(true);
    const probeToken = tokenFrom(String((soapFetch.mock.calls[1] as [URL, RequestInit])[1].body));
    expect(probeToken.nonce).not.toBe(token.nonce);
    expect(probeToken.digest).toBe(independentDigest(probeToken.nonce, probeToken.created, PASSWORD));
  });

  it("Fault tüm kimlik değerlerini yankılar: yanıt, çalıştırma kaydı, audit ve probe yanıtında sızıntı yok", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const sent: ReturnType<typeof tokenFrom>[] = [];
    soapFetch.mockImplementation(async (_url: URL, init: RequestInit) => {
      const token = tokenFrom(String(init.body));
      sent.push(token);
      return xml(
        `<soap:Fault><faultcode>wsse:FailedAuthentication</faultcode><faultstring>user=${USERNAME} pass=${PASSWORD} nonce=${token.nonce} digest=${token.digest}</faultstring></soap:Fault>`,
        500
      );
    });
    const failed = await sync(configId);
    expect(failed.status).toBe(502);
    const failedText = JSON.stringify(await failed.json());
    const probeText = JSON.stringify(await (await probe(configId)).json());
    expect(probeText).toContain("[gizli]");
    expect(sent).toHaveLength(2);
    const values = [USERNAME, PASSWORD, ...sent.flatMap((t) => [t.nonce, t.digest])];
    const runs = JSON.stringify((await getDb().query("SELECT * FROM connector_sync_runs WHERE org_id = $1", [ORG_A])).rows);
    const audit = JSON.stringify((await getDb().query("SELECT summary, detail FROM audit_events WHERE org_id = $1", [ORG_A])).rows);
    expect(runs).toContain("failed");
    for (const [label, text] of [["sync", failedText], ["probe", probeText], ["runs", runs], ["audit", audit]] as const) {
      for (const value of values) expect(text.includes(value), `${label} sızdırdı`).toBe(false);
    }
  });
});
