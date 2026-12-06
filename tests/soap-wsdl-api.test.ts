import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NS, buildWsdl } from "./fixtures/wsdl-fixtures";

/**
 * POST /api/connectors/wsdl: oturum, RBAC, kurum başına hız sınırı, tipli ve
 * yerelleştirilmiş hatalar, güvenli üst veri. Atılabilir PGlite; sabitlenmiş
 * WSDL GET ve DNS sahtedir — gerçek ağ çağrısı yok.
 */

const { wsdlFetch } = vi.hoisted(() => ({ wsdlFetch: vi.fn() }));
vi.mock("../src/lib/net/pinned-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/net/pinned-fetch")>()),
  fetchPinnedWsdlRequest: wsdlFetch,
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

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-soap-wsdl-api-test-${process.pid}-${randomUUID()}`);
process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = "erp.example.com:443";

const nextHeaders = (await import("next/headers")) as unknown as { __setTestCookie: (name: string, value: string | undefined) => void };
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const wsdlRoute = await import("../src/app/api/connectors/wsdl/route");

const WSDL_URL = "https://erp.example.com/services/Customer.asmx?wsdl";
const xmlResponse = (xml: string) => new Response(xml, { status: 200, headers: { "content-type": "text/xml; charset=utf-8" } });
const sessions: Record<string, string> = {};

function post(body: unknown, lang?: "en" | "tr") {
  return wsdlRoute.POST(
    new NextRequest("http://localhost/api/connectors/wsdl", {
      method: "POST",
      headers: { "content-type": "application/json", ...(lang ? { cookie: `abys_lang=${lang}` } : {}) },
      body: JSON.stringify(body),
    })
  );
}
const as = (who: string | undefined) => nextHeaders.__setTestCookie(SESSION_COOKIE, who ? sessions[who] : undefined);

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const org of ["org-wsdl-a", "org-wsdl-b", "org-wsdl-c"]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [org, org]);
  }
  const pw = hashPassword("sentetik-parola-123");
  for (const [id, org, role] of [
    ["admin-a", "org-wsdl-a", "data_admin"],
    ["ceo-a", "org-wsdl-a", "ceo"],
    ["admin-b", "org-wsdl-b", "data_admin"],
    ["admin-c", "org-wsdl-c", "data_admin"],
  ] as const) {
    await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)", [id, org, `${id}@wsdl.test`, id, role, pw]);
    sessions[id] = await createSession(id, org);
  }
});

afterEach(() => wsdlFetch.mockReset());

describe("POST /api/connectors/wsdl", () => {
  it("oturumsuz 401, ingest_data yetkisi olmayan rol 403; ağa çıkılmaz", async () => {
    as(undefined);
    expect((await post({ wsdlUrl: WSDL_URL })).status).toBe(401);
    as("ceo-a");
    expect((await post({ wsdlUrl: WSDL_URL })).status).toBe(403);
    expect(wsdlFetch).not.toHaveBeenCalled();
  });

  it("data_admin: yalnızca güvenli üst veri döner; WSDL XML yankılanmaz, hiçbir konnektör/kayıt oluşmaz", async () => {
    as("admin-a");
    wsdlFetch.mockImplementation(async () => xmlResponse(buildWsdl({ soap: "1.2" })));
    const before = await getDb().query<{ n: number }>("SELECT COUNT(*)::int AS n FROM connector_configs");
    const res = await post({ wsdlUrl: WSDL_URL });
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as { endpoint: { soapVersion: string; endpointUrl: string }; operations: { operation: string; recordsPath: string | null }[] };
    expect(Object.keys(body).sort()).toEqual(["endpoint", "operations", "skippedOperations", "skippedPorts"]);
    expect(body.endpoint).toMatchObject({ soapVersion: "1.2", endpointUrl: "https://erp.example.com/services/Customer.asmx" });
    expect(body.operations.find((o) => o.operation === "GetCustomers")?.recordsPath).toBe("Customers.Customer");
    expect(body.operations.map((o) => o.operation)).not.toContain("DeleteCustomer");
    for (const leaked of ["<wsdl:", "definitions", NS.wsdl, "xs:schema", "?wsdl"]) expect(text).not.toContain(leaked);
    const [calledUrl] = wsdlFetch.mock.calls[0] as [URL];
    expect(String(calledUrl)).toBe(WSDL_URL);
    const after = await getDb().query<{ n: number }>("SELECT COUNT(*)::int AS n FROM connector_configs");
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("allowlist dışı/HTTP/kimlikli URL ağdan önce 400; bilinmeyen gövde alanı 400", async () => {
    as("admin-a");
    for (const wsdlUrl of ["https://evil.example.net/x?wsdl", "http://erp.example.com/x?wsdl", "https://u:p@erp.example.com/x?wsdl"]) {
      const res = await post({ wsdlUrl });
      expect(res.status, wsdlUrl).toBe(400);
    }
    expect((await post({ wsdlUrl: WSDL_URL, password: "x" })).status).toBe(400);
    expect(wsdlFetch).not.toHaveBeenCalled();
  });

  it("tipli hatalar: desteklenmeyen yapı 422 + construct, yönlendirme 502, belirsiz port 409 + seçenekler; EN yerelleştirme", async () => {
    as("admin-a");
    wsdlFetch.mockImplementationOnce(async () => xmlResponse(buildWsdl().replace("<wsdl:types>", '<wsdl:import namespace="urn:x" location="https://erp.example.com/o.wsdl"/><wsdl:types>')));
    const imported = await post({ wsdlUrl: WSDL_URL }, "en");
    expect(imported.status).toBe(422);
    const importedBody = (await imported.json()) as { error: string; code: string; construct: string };
    expect(importedBody).toMatchObject({ code: "unsupported_construct", construct: "wsdl_import" });
    expect(importedBody.error).toBe("Unsupported WSDL construct: wsdl_import. Only the SOAP 1.1/1.2 document/literal wrapped subset is supported.");

    wsdlFetch.mockImplementationOnce(async () => new Response("", { status: 301, headers: { location: "https://evil.example.net/" } }));
    const redirected = await post({ wsdlUrl: WSDL_URL });
    expect(redirected.status).toBe(502);
    expect(((await redirected.json()) as { code: string }).code).toBe("redirect_rejected");

    const extra = `<wsdl:binding name="B12" type="tns:CustomerPortType"><s12:binding xmlns:s12="${NS.soap12}" transport="http://schemas.xmlsoap.org/soap/http"/><wsdl:operation name="GetCustomers"><s12:operation xmlns:s12="${NS.soap12}"/><wsdl:input><s12:body xmlns:s12="${NS.soap12}"/></wsdl:input><wsdl:output><s12:body xmlns:s12="${NS.soap12}"/></wsdl:output></wsdl:operation></wsdl:binding>`;
    const twoPorts = buildWsdl({ extraDefinitions: extra }).replace(
      "</wsdl:service>",
      `<wsdl:port name="P12" binding="tns:B12"><s12:address xmlns:s12="${NS.soap12}" location="https://erp.example.com/services/Customer.asmx"/></wsdl:port></wsdl:service>`
    );
    wsdlFetch.mockImplementation(async () => xmlResponse(twoPorts));
    const ambiguous = await post({ wsdlUrl: WSDL_URL });
    expect(ambiguous.status).toBe(409);
    const ambiguousBody = (await ambiguous.json()) as { code: string; choices: { port: string }[] };
    expect(ambiguousBody.code).toBe("ambiguous_endpoint");
    expect(ambiguousBody.choices.map((c) => c.port)).toEqual(["CustomerPort", "P12"]);
    const chosen = await post({ wsdlUrl: WSDL_URL, service: "CustomerService", port: "P12" });
    expect(chosen.status).toBe(200);
    expect(((await chosen.json()) as { endpoint: { soapVersion: string } }).endpoint.soapVersion).toBe("1.2");
  });

  it("yinelenen küresel ad 422 duplicate_definition, tanımsız port bağlaması 422 invalid_definition; TR/EN metin, XML yankısı yok", async () => {
    as("admin-b");
    wsdlFetch.mockImplementationOnce(async () => xmlResponse(buildWsdl({ extraSchema: '<xs:element name="GetCustomersResponse"><xs:complexType><xs:sequence/></xs:complexType></xs:element>' })));
    const duplicate = await post({ wsdlUrl: WSDL_URL }, "en");
    expect(duplicate.status).toBe(422);
    const duplicateText = await duplicate.text();
    expect(JSON.parse(duplicateText)).toEqual({
      code: "duplicate_definition",
      error: "The WSDL or XSD defines the same name more than once; the ambiguous definition was rejected for safety.",
    });
    expect(duplicateText).not.toContain("GetCustomersResponse");
    wsdlFetch.mockImplementationOnce(async () => xmlResponse(buildWsdl().replace('binding="tns:CustomerBinding"', 'binding="tns:Missing"')));
    const undefinedBinding = await post({ wsdlUrl: WSDL_URL }, "tr");
    expect(undefinedBinding.status).toBe(422);
    expect(await undefinedBinding.json()).toMatchObject({ code: "invalid_definition", error: expect.stringContaining("bozuk QName") });
  });

  it("hız sınırı kurum başınadır: C kurumu 10 istekten sonra 429 alır, B kurumu etkilenmez", async () => {
    wsdlFetch.mockImplementation(async () => xmlResponse(buildWsdl()));
    as("admin-c");
    for (let i = 0; i < 10; i++) expect((await post({ wsdlUrl: WSDL_URL })).status).toBe(200);
    const limited = await post({ wsdlUrl: WSDL_URL }, "en");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(((await limited.json()) as { error: string }).error).toMatch(/rate limit/);
    as("admin-b");
    expect((await post({ wsdlUrl: WSDL_URL })).status).toBe(200);
  });
});
