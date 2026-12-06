import { createHash } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { SOAP11_ENVELOPE_NS, SOAP12_ENVELOPE_NS } from "../src/lib/connectors/soap-xml";
import { soapAdapter, validateSoapConfig } from "../src/lib/connectors/soap-adapter";
import {
  WSSE_BASE64_ENCODING_TYPE,
  WSSE_NS,
  WSSE_PASSWORD_DIGEST_TYPE,
  WSU_NS,
  buildUsernameTokenHeader,
  computePasswordDigest,
  resolveUsernameTokenCredentials,
} from "../src/lib/connectors/soap-wsse";
import { connectorConfigSecretErrors } from "../src/lib/connectors/secret-policy";
import type { SoapConnectorConfig, SyncContext } from "../src/lib/connectors/types";

/**
 * WS-Security UsernameToken PasswordDigest: OASIS URI'leri, mustUnderstand,
 * bağımsız digest yeniden hesabı, her iletimde/denemede taze nonce+Created,
 * fail-closed doğrulama, sır politikası ve maskeleme. Ağ çağrısı yok.
 */

const ENV = { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "erp.example.com:443" };
process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = ENV.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS;
const USERNAME = "abys&<svc>";
const PASSWORD = "Wsse-Pa55-ğüş-9f8e";
const API_KEY = "gateway-key-1234567";

const CONFIG: SoapConnectorConfig = {
  kind: "soap",
  endpointUrl: "https://erp.example.com/services/Customer.asmx",
  soapVersion: "1.1",
  operation: "GetCustomers",
  operationNamespace: "urn:erp:customers",
  authType: "none",
  entity: "account",
  recordsPath: "Customers.Customer",
  idField: "@id",
  updatedAtField: "ChangedAt",
  fieldMap: { name: "Name" },
  wsSecurity: { type: "username_token_digest", usernameEnvVar: "ABYS_CONN_WSSE_USER", passwordEnvVar: "ABYS_CONN_WSSE_PASS" },
};

/** Testin kendi, adaptörden bağımsız formül uygulaması. */
function independentDigest(nonceB64: string, created: string, password: string): string {
  const bytes = Buffer.concat([Buffer.from(nonceB64, "base64"), Buffer.from(created, "utf8"), Buffer.from(password, "utf8")]);
  return createHash("sha1").update(bytes).digest("base64");
}

type Token = { username: string; password: string; passwordType: string; nonce: string; nonceEncoding: string; created: string; mustUnderstand: string | null };
function parseToken(xml: string, envelopeNs: string): Token {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const security = doc.getElementsByTagNameNS(WSSE_NS, "Security")[0];
  expect(security, "wsse:Security").toBeTruthy();
  const header = security.parentNode as unknown as Element;
  expect(header.localName).toBe("Header");
  expect(header.namespaceURI).toBe(envelopeNs);
  const one = (ns: string, name: string) => {
    const list = doc.getElementsByTagNameNS(ns, name);
    expect(list.length, name).toBe(1);
    return list[0];
  };
  const password = one(WSSE_NS, "Password");
  const nonce = one(WSSE_NS, "Nonce");
  return {
    username: one(WSSE_NS, "Username").textContent ?? "",
    password: password.textContent ?? "",
    passwordType: password.getAttribute("Type") ?? "",
    nonce: nonce.textContent ?? "",
    nonceEncoding: nonce.getAttribute("EncodingType") ?? "",
    created: one(WSU_NS, "Created").textContent ?? "",
    mustUnderstand: security.getAttributeNS(envelopeNs, "mustUnderstand"),
  };
}

const xmlResponse = (inner: string, status = 200) =>
  new Response(
    `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body>${inner}</soap:Body></soap:Envelope>`,
    { status, headers: { "content-type": "text/xml; charset=utf-8" } }
  );
const customers = (ids: string[], paging = "") =>
  xmlResponse(
    `<m:GetCustomersResponse xmlns:m="urn:erp:customers"><m:Customers>${ids
      .map((id) => `<m:Customer id="${id}"><m:Name>N${id}</m:Name><m:ChangedAt>2026-12-0${ids.indexOf(id) + 1}T00:00:00Z</m:ChangedAt></m:Customer>`)
      .join("")}</m:Customers>${paging}</m:GetCustomersResponse>`
  );
const fault = (text: string) =>
  xmlResponse(`<soap:Fault><faultcode>wsse:FailedAuthentication</faultcode><faultstring>${text}</faultstring></soap:Fault>`, 500);

function context(responses: (Response | Error)[], secrets: Record<string, string> = { ABYS_CONN_WSSE_USER: USERNAME, ABYS_CONN_WSSE_PASS: PASSWORD }) {
  const calls: { body: string; headers: Record<string, string> }[] = [];
  const queue = [...responses];
  let tick = Date.parse("2026-12-06T10:00:00.000Z");
  const ctx: SyncContext = {
    orgId: "org-test",
    configId: "cfg-wsse",
    checkpoint: null,
    fetchImpl: (() => Promise.reject(new Error("GET kullanılmamalı"))) as typeof fetch,
    fetchSoapImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push({ body: String(init?.body ?? ""), headers: { ...(init?.headers as Record<string, string>) } });
      const next = queue.shift();
      if (!next) throw new Error("beklenmeyen ek çağrı");
      if (next instanceof Error) throw next;
      return next;
    }) as typeof fetch,
    resolveHost: async () => ["93.184.216.34"],
    resolveSecret: (name: string) => secrets[name],
    // Gerçek saat gibi ilerler: her deneme farklı Created alabilmeli.
    now: () => new Date((tick += 1_250)),
    sleep: async () => {},
  };
  return { ctx, calls };
}

describe("UsernameToken PasswordDigest formülü ve başlık biçimi", () => {
  it("digest = Base64(SHA-1(çözülmüş nonce oktetleri + Created UTF-8 + parola UTF-8)); Base64 metni kullanılmaz", () => {
    const nonce = Uint8Array.from({ length: 16 }, (_, i) => i * 13);
    const created = "2026-12-06T10:00:00.000Z";
    const expected = independentDigest(Buffer.from(nonce).toString("base64"), created, PASSWORD);
    expect(computePasswordDigest(nonce, created, PASSWORD)).toBe(expected);
    const wrong = createHash("sha1").update(Buffer.from(nonce).toString("base64") + created + PASSWORD, "utf8").digest("base64");
    expect(computePasswordDigest(nonce, created, PASSWORD)).not.toBe(wrong);
    expect(Buffer.from(expected, "base64")).toHaveLength(20);
  });

  it.each([
    ["1.1", SOAP11_ENVELOPE_NS, "1"],
    ["1.2", SOAP12_ENVELOPE_NS, "true"],
  ] as const)("SOAP %s: tam OASIS URI'leri, zarf namespace'inde mustUnderstand=%s, kaçışlı kullanıcı adı", (version, ns, mu) => {
    const header = buildUsernameTokenHeader(version, { username: USERNAME, password: PASSWORD }, new Date("2026-12-06T10:00:00.000Z"));
    const xml = `<soap:Envelope xmlns:soap="${ns}">${header.xml}<soap:Body/></soap:Envelope>`;
    const token = parseToken(xml, ns);
    expect(token.mustUnderstand).toBe(mu);
    expect(token.username).toBe(USERNAME);
    expect(header.xml).toContain("<wsse:Username>abys&amp;&lt;svc&gt;</wsse:Username>");
    expect(token.passwordType).toBe(WSSE_PASSWORD_DIGEST_TYPE);
    expect(WSSE_PASSWORD_DIGEST_TYPE).toBe("http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest");
    expect(token.nonceEncoding).toBe(WSSE_BASE64_ENCODING_TYPE);
    expect(WSSE_BASE64_ENCODING_TYPE).toBe("http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary");
    expect(WSSE_NS).toBe("http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd");
    expect(WSU_NS).toBe("http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd");
    expect(token.created).toBe("2026-12-06T10:00:00.000Z");
    expect(Buffer.from(token.nonce, "base64")).toHaveLength(16);
    expect(token.password).toBe(independentDigest(token.nonce, token.created, PASSWORD));
    expect(header.xml).not.toContain(PASSWORD);
    expect(header.xml).not.toContain("PasswordText");
  });

  it("aynı anda üretilen iki başlık bile farklı nonce ve digest taşır (nonce önbelleğe alınmaz)", () => {
    const now = new Date("2026-12-06T10:00:00.000Z");
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(buildUsernameTokenHeader("1.1", { username: "u", password: "p" }, now).nonce);
    expect(seen.size).toBe(50);
  });

  it("kimlik çözümleme: eksik değer veya geçersiz karakter yalnızca ad içeren hata verir", () => {
    const ws = CONFIG.wsSecurity!;
    expect(() => resolveUsernameTokenCredentials(ws, () => undefined)).toThrow(/ABYS_CONN_WSSE_USER ortam değişkeni ayarlanmamış/);
    expect(() => resolveUsernameTokenCredentials(ws, (n) => (n === "ABYS_CONN_WSSE_USER" ? "u" : undefined))).toThrow(/ABYS_CONN_WSSE_PASS/);
    for (const bad of ["kul\u0000lanici", "kul\u001Blanici", "\uD800x"]) {
      let message = "";
      try {
        resolveUsernameTokenCredentials(ws, (n) => (n === "ABYS_CONN_WSSE_USER" ? bad : PASSWORD));
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).toMatch(/ABYS_CONN_WSSE_USER\) geçersiz karakter/);
      expect(message).not.toContain(bad);
      expect(message).not.toContain(PASSWORD);
    }
  });
});

describe("WS-Security yapılandırma doğrulaması (fail-closed)", () => {
  it("none ve api_key ile kabul edilir", () => {
    expect(validateSoapConfig(CONFIG, ENV)).toEqual([]);
    expect(validateSoapConfig({ ...CONFIG, authType: "api_key", apiKeyHeader: "X-Gateway-Key", secretEnvVar: "ABYS_CONN_GW" }, ENV)).toEqual([]);
  });

  it.each([
    ["PasswordText türü", { wsSecurity: { type: "password_text", usernameEnvVar: "ABYS_CONN_U", passwordEnvVar: "ABYS_CONN_P" } }, /yalnızca 'username_token_digest'/],
    ["sızdırılmış passwordType", { wsSecurity: { ...CONFIG.wsSecurity, passwordType: "PasswordText" } }, /desteklenmeyen alan: passwordType/],
    ["geçersiz ad", { wsSecurity: { ...CONFIG.wsSecurity, usernameEnvVar: "ABYS CONN" } }, /usernameEnvVar geçerli bir ortam değişkeni adı/],
    ["eksik parola adı", { wsSecurity: { type: "username_token_digest", usernameEnvVar: "ABYS_CONN_U" } }, /passwordEnvVar geçerli/],
    ["aynı ad", { wsSecurity: { ...CONFIG.wsSecurity, passwordEnvVar: "ABYS_CONN_WSSE_USER" } }, /farklı olmalı/],
    ["HTTP sır adıyla aynı", { authType: "api_key", apiKeyHeader: "X-K", secretEnvVar: "ABYS_CONN_WSSE_PASS" }, /secretEnvVar\) aynı olamaz/],
    ["basic ile", { authType: "basic", secretEnvVar: "ABYS_CONN_BASIC" }, /basic\/bearer_token ile birlikte kullanılamaz/],
    ["bearer ile", { authType: "bearer_token", secretEnvVar: "ABYS_CONN_BEARER" }, /basic\/bearer_token ile birlikte kullanılamaz/],
    ["nesne değil", { wsSecurity: "digest" }, /wsSecurity nesne olmalı/],
  ])("reddeder: %s", (_name, patch, pattern) => {
    expect(validateSoapConfig({ ...CONFIG, ...patch }, ENV).join(" | ")).toMatch(pattern);
  });

  it("iç içe ortam değişkeni adları sır politikasından geçer (çekirdek ve önekisiz adlar reddedilir)", () => {
    const env = { ABYS_CONNECTOR_SECRET_SCOPES: "ABYS_CONN_WSSE_USER=org-a,ABYS_CONN_WSSE_PASS=org-a" };
    expect(connectorConfigSecretErrors(CONFIG, "org-a", env)).toEqual([]);
    expect(connectorConfigSecretErrors(CONFIG, "org-b", env)).toHaveLength(2);
    const core = { ...CONFIG, wsSecurity: { ...CONFIG.wsSecurity!, passwordEnvVar: "DATABASE_URL" } };
    expect(connectorConfigSecretErrors(core, "org-a", env).join(" ")).toMatch(/DATABASE_URL/);
    const evren = { ...CONFIG, wsSecurity: { ...CONFIG.wsSecurity!, usernameEnvVar: "EVREN_API_KEY" } };
    expect(connectorConfigSecretErrors(evren, "org-a", env).join(" ")).toMatch(/EVREN_API_KEY/);
  });
});

describe("WS-Security ile senkron, yeniden deneme ve sayfalama", () => {
  it("gönderilen zarftaki digest bağımsız olarak doğrulanır; Authorization başlığı ve düz parola yok", async () => {
    const { ctx, calls } = context([customers(["C-1"])]);
    const outcome = await soapAdapter.sync(CONFIG, ctx);
    expect(outcome.records).toHaveLength(1);
    expect(calls).toHaveLength(1);
    const token = parseToken(calls[0].body, SOAP11_ENVELOPE_NS);
    expect(token.username).toBe(USERNAME);
    expect(token.password).toBe(independentDigest(token.nonce, token.created, PASSWORD));
    expect(calls[0].headers.Authorization).toBeUndefined();
    expect(calls[0].body).not.toContain(PASSWORD);
    expect(calls[0].body.indexOf("<soap:Header>")).toBeLessThan(calls[0].body.indexOf("<soap:Body>"));
  });

  it("SOAP 1.2 + api_key: ağ geçidi başlığı ve mustUnderstand=true birlikte gider", async () => {
    const config: SoapConnectorConfig = { ...CONFIG, soapVersion: "1.2", authType: "api_key", apiKeyHeader: "X-Gateway-Key", secretEnvVar: "ABYS_CONN_GW" };
    const response = new Response(
      `<env:Envelope xmlns:env="${SOAP12_ENVELOPE_NS}"><env:Body><m:GetCustomersResponse xmlns:m="urn:erp:customers"><m:Customers/></m:GetCustomersResponse></env:Body></env:Envelope>`,
      { status: 200, headers: { "content-type": "application/soap+xml; charset=utf-8" } }
    );
    const { ctx, calls } = context([response], { ABYS_CONN_WSSE_USER: USERNAME, ABYS_CONN_WSSE_PASS: PASSWORD, ABYS_CONN_GW: API_KEY });
    await soapAdapter.sync(config, ctx);
    expect(calls[0].headers["X-Gateway-Key"]).toBe(API_KEY);
    const token = parseToken(calls[0].body, SOAP12_ENVELOPE_NS);
    expect(token.mustUnderstand).toBe("true");
    expect(token.password).toBe(independentDigest(token.nonce, token.created, PASSWORD));
  });

  it("her yeniden deneme taze nonce ve taze Created alır; her digest kendi değerleriyle geçerlidir", async () => {
    const { ctx, calls } = context([
      new Response("", { status: 503 }),
      new TypeError("fetch failed"),
      customers(["C-1"]),
    ]);
    const outcome = await soapAdapter.sync(CONFIG, ctx);
    expect(outcome.records).toHaveLength(1);
    expect(calls).toHaveLength(3);
    const tokens = calls.map((call) => parseToken(call.body, SOAP11_ENVELOPE_NS));
    expect(new Set(tokens.map((t) => t.nonce)).size).toBe(3);
    expect(new Set(tokens.map((t) => t.created)).size).toBe(3);
    expect(new Set(tokens.map((t) => t.password)).size).toBe(3);
    for (const token of tokens) expect(token.password).toBe(independentDigest(token.nonce, token.created, PASSWORD));
  });

  it("sayfalamada her sayfa isteği ayrı taze jeton taşır", async () => {
    const { ctx, calls } = context([customers(["C-1"]), customers(["C-2"]), customers([])]);
    const config: SoapConnectorConfig = { ...CONFIG, pagination: { type: "page", pageParam: "Page", pageSize: 1 } };
    const outcome = await soapAdapter.sync(config, ctx);
    expect(outcome.pages).toBe(3);
    const nonces = calls.map((call) => parseToken(call.body, SOAP11_ENVELOPE_NS).nonce);
    expect(new Set(nonces).size).toBe(3);
  });

  it("eksik kimlik değeri: istek gönderilmez, hata yalnızca ortam değişkeni adını içerir", async () => {
    const { ctx, calls } = context([customers(["C-1"])], { ABYS_CONN_WSSE_USER: USERNAME });
    await expect(soapAdapter.sync(CONFIG, ctx)).rejects.toThrow(/ABYS_CONN_WSSE_PASS ortam değişkeni ayarlanmamış/);
    expect(calls).toHaveLength(0);
  });
});

describe("WS-Security sır maskeleme", () => {
  function leaks(text: string, values: string[]): string[] {
    return values.filter((value) => text.includes(value));
  }

  it("Fault kullanıcı adı, parola, nonce ve digest yankılasa bile senkron hatası maskelenir", async () => {
    const { ctx, calls } = context([]);
    let sentToken: Token | null = null;
    ctx.fetchSoapImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = String(init?.body ?? "");
      calls.push({ body, headers: {} });
      sentToken = parseToken(body, SOAP11_ENVELOPE_NS);
      const escaped = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return fault(escaped(`Reddedildi user=${USERNAME} pass=${PASSWORD} nonce=${sentToken.nonce} digest=${sentToken.password}`));
    }) as typeof fetch;
    let message = "";
    try {
      await soapAdapter.sync(CONFIG, ctx);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/\[gizli\]/);
    const token = sentToken as unknown as Token;
    expect(leaks(message, [USERNAME, PASSWORD, token.nonce, token.password])).toEqual([]);
    expect(message).not.toContain("svc>");
    expect(calls).toHaveLength(1);
  });

  it("yeniden deneme uyarıları ve probe hatası önceki denemelerin nonce/digest değerlerini de maskeler", async () => {
    const sent: Token[] = [];
    const { ctx } = context([]);
    ctx.fetchSoapImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      const token = parseToken(String(init?.body ?? ""), SOAP11_ENVELOPE_NS);
      sent.push(token);
      // Ağ katmanı hatası bir önceki gönderimin değerlerini yankılar.
      throw new TypeError(`fetch failed nonce=${token.nonce} digest=${token.password} pass=${PASSWORD}`);
    }) as typeof fetch;
    const probe = await soapAdapter.probe!(CONFIG, ctx);
    expect(probe.ok).toBe(false);
    expect(sent).toHaveLength(3);
    const text = JSON.stringify(probe);
    const values = [PASSWORD, ...sent.flatMap((t) => [t.nonce, t.password])];
    expect(leaks(text, values)).toEqual([]);
    expect(probe.warnings).toHaveLength(2);
    for (const warning of probe.warnings) expect(warning).toContain("[gizli]");
  });
});
