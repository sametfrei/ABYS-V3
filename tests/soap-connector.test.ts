import { describe, expect, it, vi } from "vitest";
import {
  SOAP11_ENVELOPE_NS,
  SOAP12_ENVELOPE_NS,
  SoapFaultError,
  SoapXmlError,
  elementToPlain,
  parseSoapDocument,
  readSoapBody,
  selectSoapRecords,
} from "../src/lib/connectors/soap-xml";
import {
  buildSoapEnvelope,
  buildSoapHeaders,
  soapAdapter,
  operationIsReadOnly,
  soapHostAllowed,
  validateSoapConfig,
} from "../src/lib/connectors/soap-adapter";
import type { SoapConnectorConfig, SyncContext } from "../src/lib/connectors/types";

/**
 * SOAP okuma konnektörü: katı XML güvenlik fixture'ları, zarf biçimi, Fault,
 * istek/başlık güvenliği, yeniden deneme ve eşleme. Ağ çağrısı yoktur; tüm
 * yanıtlar deterministik sahte `fetchSoapImpl` ile üretilir.
 */

const enc = (text: string) => new TextEncoder().encode(text);
const ENV = { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "erp.example.com:443, legacy.example.com:8443" };
process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = ENV.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS;

const SECRET_BASIC = "abys_ro:Pa55-word-x";
const SECRET_TOKEN = "tok-9f8e7d6c5b4a";

function envelope11(body: string, header = ""): string {
  return `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}">${header}<soap:Body>${body}</soap:Body></soap:Envelope>`;
}
function envelope12(body: string): string {
  return `<env:Envelope xmlns:env="${SOAP12_ENVELOPE_NS}"><env:Body>${body}</env:Body></env:Envelope>`;
}
const CUSTOMERS = `<m:GetCustomersResponse xmlns:m="urn:erp:customers" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><m:Customers>
  <m:Customer id="C-1"><m:Name>Anadolu &amp; Gıda</m:Name><m:Balance>1250.50</m:Balance><m:ChangedAt>2026-11-30T10:00:00Z</m:ChangedAt><m:Email xsi:nil="true"/></m:Customer>
  <m:Customer id="C-2"><m:Name>Ege &#77;arket</m:Name><m:Balance>90</m:Balance><m:ChangedAt>2026-12-01T08:00:00Z</m:ChangedAt><m:Email>info@ege.test</m:Email></m:Customer>
</m:Customers></m:GetCustomersResponse>`;

const BASE: SoapConnectorConfig = {
  kind: "soap",
  endpointUrl: "https://erp.example.com/services/Customer.asmx",
  soapVersion: "1.1",
  soapAction: "urn:erp:customers/GetCustomers",
  operation: "GetCustomers",
  operationNamespace: "urn:erp:customers",
  parameters: { Status: "active" },
  authType: "basic",
  secretEnvVar: "ABYS_CONN_ERP_SOAP",
  entity: "account",
  recordsPath: "Customers.Customer",
  idField: "@id",
  updatedAtField: "ChangedAt",
  // account sözleşmesinde balance sayısaldır: XML metni sözleşmede sayıya dönüşür.
  fieldMap: { name: "Name", balance: "Balance" },
};

type Call = { url: string; init: RequestInit };
function context(
  responses: (Response | Error)[],
  overrides: Partial<SyncContext> = {}
): { ctx: SyncContext; calls: Call[]; sleeps: number[] } {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const queue = [...responses];
  const ctx: SyncContext = {
    orgId: "org-test",
    configId: "cfg-soap",
    checkpoint: null,
    fetchImpl: (() => Promise.reject(new Error("GET kullanılmamalı"))) as typeof fetch,
    fetchSoapImpl: (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      const next = queue.shift();
      if (!next) throw new Error("beklenmeyen ek çağrı");
      if (next instanceof Error) throw next;
      return next;
    }) as typeof fetch,
    resolveHost: async () => ["93.184.216.34"],
    resolveSecret: (name: string) =>
      name === "ABYS_CONN_ERP_SOAP" ? SECRET_BASIC : name === "ABYS_CONN_ERP_TOKEN" ? SECRET_TOKEN : undefined,
    now: () => new Date("2026-12-05T00:00:00Z"),
    sleep: async (ms: number) => {
      sleeps.push(ms);
    },
    ...overrides,
  };
  return { ctx, calls, sleeps };
}
const xmlResponse = (text: string, status = 200, type = "text/xml; charset=utf-8") =>
  new Response(text, { status, headers: { "content-type": type } });

describe("katı XML ön tarama ve ayrıştırma (fail-closed)", () => {
  const bad: [string, string | Uint8Array, RegExp][] = [
    ["XXE: DOCTYPE + SYSTEM varlık", `<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>`, /DOCTYPE/],
    ["iç varlık genişletme", `<!DOCTYPE r [<!ENTITY a "aaaa">]><r>&a;</r>`, /DOCTYPE/],
    [
      "billion laughs",
      `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]><lolz>&lol2;</lolz>`,
      /DOCTYPE/,
    ],
    ["DTD olmadan tanımsız varlık", `<r>&foo;</r>`, /tanımsız varlık/],
    ["geçersiz karakter referansı", `<r>&#0;</r>`, /karakter referansı/],
    ["yorum", `<r><!-- x --></r>`, /yorum/],
    ["CDATA", `<r><![CDATA[x]]></r>`, /CDATA/],
    ["işleme talimatı", `<r><?php echo 1 ?></r>`, /işleme talimatı/],
    ["UTF-8 dışı kodlama bildirimi", `<?xml version="1.0" encoding="ISO-8859-9"?><r/>`, /UTF-8/],
    ["bildirim belgenin başında değil", ` <?xml version="1.0"?><r/>`, /işleme talimatı/],
    ["UTF-16 BOM", new Uint8Array([0xff, 0xfe, 0x3c, 0x00]), /UTF-8/],
    ["bozuk UTF-8", new Uint8Array([0x3c, 0x72, 0x3e, 0xc3, 0x28, 0x3c, 0x2f, 0x72, 0x3e]), /UTF-8/],
    ["XML 1.0 dışı karakter", `<r>\u0001</r>`, /XML 1\.0 dışı/],
    ["etiket uyuşmazlığı", `<a><b></a>`, /geçerli XML değil/],
    ["kapanmamış kök", `<a><b></b>`, /geçerli XML değil/],
    ["iki kök", `<a/><b/>`, /geçerli XML değil|kök öğe dışında/],
    ["kök sonrası metin", `<a/>tail`, /geçerli XML değil|kök öğe dışında/],
    ["XML olmayan metin", `not xml`, /geçerli XML değil|kök öğe/],
    ["tanımsız önek", `<p:a/>`, /Tanımsız namespace öneki/],
    ["yinelenen öznitelik", `<a x="1" x="2"/>`, /geçerli XML değil/],
    ["yinelenen namespace bildirimi", `<a xmlns:p="urn:x" xmlns:p="urn:y"/>`, /geçerli XML değil/],
    ["karışık içerik", `<a>metin<b/></a>`, /karışık içerik/],
    ["prototip adı", `<a><__proto__>x</__proto__></a>`, /izin verilmeyen öğe adı/],
  ];
  for (const [name, input, message] of bad) {
    it(`reddeder: ${name}`, () => {
      expect(() => parseSoapDocument(typeof input === "string" ? enc(input) : input)).toThrow(message);
    });
  }

  it("derinlik, düğüm, metin ve bayt sınırlarını uygular", () => {
    expect(() => parseSoapDocument(enc(`${"<a>".repeat(40)}${"</a>".repeat(40)}`))).toThrow(/derinlik/);
    expect(() => parseSoapDocument(enc(`<r>${"<i/>".repeat(20_001)}</r>`))).toThrow(/düğüm/);
    expect(() => parseSoapDocument(enc(`<r>${"x".repeat(16_385)}</r>`))).toThrow(/metin sınırı/);
    expect(() => parseSoapDocument(new Uint8Array(2 * 1024 * 1024 + 1))).toThrow(/2MB/);
    expect(() => parseSoapDocument(new Uint8Array(0))).toThrow(/boş/);
  });

  it("UTF-8 bildirimi, UTF-8 BOM, beş öntanımlı varlık ve sayısal referansı kabul eder", () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(`<?xml version="1.0" encoding="UTF-8"?><r a="&quot;q&quot;">A&amp;B &lt;&gt; &apos; &#65;&#x42;</r>`)]);
    const root = parseSoapDocument(withBom);
    expect(root.textContent).toBe("A&B <> ' AB");
    expect(root.getAttribute("a")).toBe('"q"');
  });
});

describe("SOAP zarf biçimi ve Fault", () => {
  const body = (xml: string, version: "1.1" | "1.2" = "1.1") => readSoapBody(parseSoapDocument(enc(xml)), version);

  it("SOAP 1.1 ve 1.2 yanıtını namespaceURI ile tanır; kayıtları seçer", () => {
    const result = body(envelope11(CUSTOMERS, `<soap:Header><h:Trace xmlns:h="urn:t">1</h:Trace></soap:Header>`));
    expect(result.kind).toBe("response");
    if (result.kind !== "response") return;
    const records = selectSoapRecords(result.response, "GetCustomersResponse", "Customers.Customer");
    expect(records).toHaveLength(2);
    expect(elementToPlain(records[0])).toEqual({
      "@id": "C-1",
      Name: "Anadolu & Gıda",
      Balance: "1250.50",
      ChangedAt: "2026-11-30T10:00:00Z",
      Email: null,
    });
    expect(body(envelope12(`<r:GetXResponse xmlns:r="urn:x"/>`), "1.2").kind).toBe("response");
  });

  const malformed: [string, string, RegExp, ("1.1" | "1.2")?][] = [
    ["kök Envelope değil", `<soap:Body xmlns:soap="${SOAP11_ENVELOPE_NS}"/>`, /Envelope değil/],
    ["yanlış namespace", `<soap:Envelope xmlns:soap="urn:bogus"><soap:Body/></soap:Envelope>`, /namespace'i geçersiz/],
    ["sürüm uyuşmazlığı", envelope12(`<r:X xmlns:r="urn:x"/>`), /sürümü yapılandırmayla uyuşmuyor/],
    ["Body yok", `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"/>`, /tam olarak bir Body/],
    [
      "iki Body",
      `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><a:X xmlns:a="urn:a"/></soap:Body><soap:Body><a:X xmlns:a="urn:a"/></soap:Body></soap:Envelope>`,
      /tam olarak bir Body/,
    ],
    [
      "iki Header",
      `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Header/><soap:Header/><soap:Body><a:X xmlns:a="urn:a"/></soap:Body></soap:Envelope>`,
      /birden fazla Header/,
    ],
    [
      "Header Body'den sonra",
      `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><a:X xmlns:a="urn:a"/></soap:Body><soap:Header/></soap:Envelope>`,
      /Header, Body'den önce|Body son öğe/,
    ],
    [
      "Envelope içinde yabancı öğe",
      `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><x:Extra xmlns:x="urn:x"/><soap:Body><a:X xmlns:a="urn:a"/></soap:Body></soap:Envelope>`,
      /beklenmeyen öğe/,
    ],
    ["boş Body", envelope11(""), /tam olarak bir yanıt öğesi/],
    ["Body içinde iki yanıt", envelope11(`<a:X xmlns:a="urn:a"/><a:Y xmlns:a="urn:a"/>`), /tam olarak bir yanıt öğesi/],
    [
      "Fault + kardeş öğe (Fault kayıtla karışmaz)",
      envelope11(`<soap:Fault><faultcode>soap:Server</faultcode><faultstring>x</faultstring></soap:Fault><a:X xmlns:a="urn:a"/>`),
      /tam olarak bir yanıt öğesi/,
    ],
    ["eksik faultstring", envelope11(`<soap:Fault><faultcode>soap:Server</faultcode></soap:Fault>`), /Fault biçimi geçersiz/],
    ["Body içinde zarf öğesi", envelope11(`<soap:Header/>`), /beklenmeyen zarf öğesi/],
  ];
  for (const [name, xml, message, version] of malformed) {
    it(`reddeder: ${name}`, () => expect(() => body(xml, version ?? "1.1")).toThrow(message));
  }

  it("SOAP 1.1 ve 1.2 Fault kayıt değil, SoapFaultError olarak döner", () => {
    const f11 = body(envelope11(`<soap:Fault><faultcode>soap:Client</faultcode><faultstring>Geçersiz istek</faultstring></soap:Fault>`));
    expect(f11.kind).toBe("fault");
    if (f11.kind === "fault") expect(f11.fault).toMatchObject({ faultCode: "soap:Client", faultString: "Geçersiz istek" });
    const f12 = body(
      envelope12(`<env:Fault><env:Code><env:Value>env:Receiver</env:Value></env:Code><env:Reason><env:Text xml:lang="tr">Servis kapalı</env:Text></env:Reason></env:Fault>`),
      "1.2"
    );
    expect(f12.kind === "fault" && f12.fault.faultString).toBe("Servis kapalı");
  });

  it("beklenmeyen yanıt kökünü ve belirsiz ara öğeyi reddeder; eksik ara öğe sıfır kayıt verir", () => {
    const result = body(envelope11(CUSTOMERS));
    if (result.kind !== "response") throw new Error("yanıt bekleniyordu");
    expect(() => selectSoapRecords(result.response, "GetOrdersResponse", "Customers.Customer")).toThrow(/Beklenen yanıt öğesi/);
    expect(selectSoapRecords(result.response, "GetCustomersResponse", "Missing.Customer")).toEqual([]);
    const dup = body(envelope11(`<m:GetCustomersResponse xmlns:m="urn:c"><m:Customers/><m:Customers/></m:GetCustomersResponse>`));
    if (dup.kind !== "response") throw new Error("yanıt bekleniyordu");
    expect(() => selectSoapRecords(dup.response, "GetCustomersResponse", "Customers.Customer")).toThrow(/belirsiz/);
  });
});

describe("SOAP konfigürasyon doğrulaması ve başlık güvenliği", () => {
  it("geçerli konfigürasyonu kabul eder", () => {
    expect(validateSoapConfig(BASE, ENV)).toEqual([]);
  });

  it("allowlist yalnızca tam host:port eşleşmesidir; joker ve portsuz girdi açmaz", () => {
    expect(soapHostAllowed(new URL("https://erp.example.com/x"), ENV)).toBe(true);
    expect(soapHostAllowed(new URL("https://erp.example.com:8443/x"), ENV)).toBe(false);
    expect(soapHostAllowed(new URL("https://legacy.example.com:8443/x"), ENV)).toBe(true);
    expect(soapHostAllowed(new URL("https://sub.erp.example.com/x"), ENV)).toBe(false);
    expect(soapHostAllowed(new URL("https://erp.example.com/x"), { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "*.example.com:443" })).toBe(false);
    expect(soapHostAllowed(new URL("https://erp.example.com/x"), { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "erp.example.com" })).toBe(false);
    expect(soapHostAllowed(new URL("https://erp.example.com/x"), {})).toBe(false);
  });

  it("güvensiz uç nokta, yazma operasyonu ve desteklenmeyen eşlemeleri reddeder", () => {
    const errors = (patch: Partial<SoapConnectorConfig> & Record<string, unknown>) =>
      validateSoapConfig({ ...BASE, ...patch }, ENV).join(" | ");
    expect(errors({ endpointUrl: "http://erp.example.com/svc" })).toMatch(/HTTPS/);
    expect(errors({ endpointUrl: "https://u:p@erp.example.com/svc" })).toMatch(/kimlik bilgisi olamaz/);
    expect(errors({ endpointUrl: "https://evil.example.net/svc" })).toMatch(/izinli değil/);
    expect(errors({ operation: "CreateCustomer" })).toMatch(/Yalnızca okuma operasyonları/);
    for (const operation of ["GetAndDeleteOrders", "ListUpdateQueue", "FetchCustomerAndSave", "QueryCancel_Order", "Select-Insert", "GETDELETE", "GETCUSTOMERS", "GetCUSTOMERDELETE", "ListORDERUPDATE"]) {
      expect(operationIsReadOnly(operation), operation).toBe(false);
    }
    for (const operation of ["GetCustomers", "ListAddresses", "GetAssetSettings", "QueryInvoiceUpdates", "ExportPostingPeriods"]) {
      // "Updates"/"Posting"/"Addresses" tam fiil parçası değildir; okuma kabul edilir.
      expect(operationIsReadOnly(operation), operation).toBe(true);
    }
    expect(errors({ operation: "Get<x>" })).toMatch(/XML yerel adı/);
    expect(errors({ soapAction: 'urn:a"\r\nX-Injected: 1' })).toMatch(/soapAction/);
    expect(errors({ parameters: { "bad name": "x" } })).toMatch(/Parametre adı/);
    expect(errors({ computedKpiMap: { dso: "DSO" } })).toMatch(/Hesaplanan KPI/);
    expect(errors({ eventTypeField: "Status" })).toMatch(/Süreç olayı/);
    expect(errors({ secretEnvVar: "bad-name" })).toMatch(/secretEnvVar/);
    expect(errors({ recordsPath: "a..b" })).toMatch(/recordsPath/);
    expect(errors({ maxRecords: 50_000 })).toMatch(/maxRecords/);
  });

  it("API anahtarı yalnızca X-* özel başlığında; yasak ve hop-by-hop başlıklar reddedilir", () => {
    const apiKey = (apiKeyHeader: string) =>
      validateSoapConfig({ ...BASE, authType: "api_key", secretEnvVar: "ABYS_CONN_ERP_TOKEN", apiKeyHeader }, ENV);
    expect(apiKey("X-Api-Key")).toEqual([]);
    for (const header of [
      "Host",
      "Authorization",
      "Cookie",
      "Content-Length",
      "Content-Type",
      "SOAPAction",
      "Connection",
      "Transfer-Encoding",
      "Upgrade",
      "TE",
      "Proxy-Authorization",
      "Api-Key",
      "X-Forwarded-For",
      "X-Bad Header",
    ]) {
      expect(apiKey(header).length, header).toBeGreaterThan(0);
    }
    expect(validateSoapConfig({ ...BASE, apiKeyHeader: "X-Api-Key" }, ENV).join()).toMatch(/yalnızca api_key/);
  });

  it("basic: sır 'kullanıcı:parola' olmalı ve Base64 ile yalnızca Authorization'a gider", () => {
    const headers = buildSoapHeaders(BASE, { resolveSecret: () => SECRET_BASIC });
    expect(headers.Authorization).toBe(`Basic ${Buffer.from(SECRET_BASIC).toString("base64")}`);
    expect(Object.values(headers).join(" ")).not.toContain(SECRET_BASIC);
    for (const bad of ["onlyuserQ7", ":secretQ7", "userQ7:", ":"]) {
      expect(() => buildSoapHeaders(BASE, { resolveSecret: () => bad }), bad).toThrow(/kullanıcı:parola/);
      try {
        buildSoapHeaders(BASE, { resolveSecret: () => bad });
      } catch (err) {
        expect((err as Error).message).not.toMatch(/Q7/);
      }
    }
    expect(() => buildSoapHeaders(BASE, { resolveSecret: () => undefined })).toThrow(/ABYS_CONN_ERP_SOAP ortam değişkeni/);
  });

  it("bearer yalnızca Authorization'da; api_key yalnızca X-* başlığında", () => {
    const bearer = buildSoapHeaders({ ...BASE, authType: "bearer_token", secretEnvVar: "T" }, { resolveSecret: () => SECRET_TOKEN });
    expect(bearer.Authorization).toBe(`Bearer ${SECRET_TOKEN}`);
    const key = buildSoapHeaders(
      { ...BASE, authType: "api_key", secretEnvVar: "T", apiKeyHeader: "X-Api-Key" },
      { resolveSecret: () => SECRET_TOKEN }
    );
    expect(key["X-Api-Key"]).toBe(SECRET_TOKEN);
    expect(key.Authorization).toBeUndefined();
  });

  it("istek zarfı parametre ve checkpoint değerlerini kaçışlar; SOAP 1.1/1.2 başlıkları doğrudur", () => {
    const xml = buildSoapEnvelope({ ...BASE, parameters: { Filter: `</m:Filter><m:Drop>&"'` }, updatedSinceParam: "ChangedSince" }, "2026-12-01T00:00:00.000Z");
    expect(xml).toContain("<m:Filter>&lt;/m:Filter&gt;&lt;m:Drop&gt;&amp;&quot;&apos;</m:Filter>");
    expect(xml).toContain("<m:ChangedSince>2026-12-01T00:00:00.000Z</m:ChangedSince>");
    // Üretilen istek, yanıt için uygulanan katı kurallardan da geçer (enjeksiyon yok).
    const parsed = parseSoapDocument(enc(xml));
    expect(parsed.localName).toBe("Envelope");
    expect(parsed.getElementsByTagNameNS("urn:erp:customers", "Drop").length).toBe(0);
    const h11 = buildSoapHeaders(BASE, { resolveSecret: () => SECRET_BASIC });
    expect(h11).toMatchObject({ "Content-Type": "text/xml; charset=utf-8", SOAPAction: '"urn:erp:customers/GetCustomers"' });
    const h12 = buildSoapHeaders({ ...BASE, soapVersion: "1.2" }, { resolveSecret: () => SECRET_BASIC });
    expect(h12["Content-Type"]).toBe('application/soap+xml; charset=utf-8; action="urn:erp:customers/GetCustomers"');
    expect(h12.SOAPAction).toBeUndefined();
  });
});

describe("SOAP adaptörü: taşıma, yeniden deneme, eşleme", () => {
  it("POST ile çağırır, kayıtları yalnızca fieldMap üzerinden eşler ve checkpoint'i ilerletir", async () => {
    const { ctx, calls } = context([xmlResponse(envelope11(CUSTOMERS))], { checkpoint: "2026-11-01T00:00:00.000Z" });
    const outcome = await soapAdapter.sync({ ...BASE, updatedSinceParam: "ChangedSince" }, ctx);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.redirect).toBe("manual");
    expect(String(calls[0].init.body)).toContain("<m:ChangedSince>2026-11-01T00:00:00.000Z</m:ChangedSince>");
    expect(outcome.records.map((record) => [record.externalId, record.fields])).toEqual([
      ["C-1", { name: "Anadolu & Gıda", balance: 1250.5 }],
      ["C-2", { name: "Ege Market", balance: 90 }],
    ]);
    expect(outcome.checkpoint).toBe("2026-12-01T08:00:00.000Z");
    expect(outcome.pages).toBe(1);
  });

  it("dış kimliği olmayan kaydı reddeder; maxRecords aşılırsa kırpar ve checkpoint'i ilerletmez", async () => {
    const xml = envelope11(
      `<m:GetCustomersResponse xmlns:m="urn:c"><m:Customers><m:Customer><m:Name>Kimliksiz</m:Name></m:Customer>` +
        `<m:Customer id="C-3"><m:Name>A</m:Name><m:ChangedAt>2026-12-02T00:00:00Z</m:ChangedAt></m:Customer>` +
        `<m:Customer id="C-4"><m:Name>B</m:Name><m:ChangedAt>2026-12-03T00:00:00Z</m:ChangedAt></m:Customer></m:Customers></m:GetCustomersResponse>`
    );
    const { ctx } = context([xmlResponse(xml)], { checkpoint: "2026-11-01T00:00:00.000Z" });
    const outcome = await soapAdapter.sync({ ...BASE, maxRecords: 2 }, ctx);
    expect(outcome.readCount).toBe(3);
    expect(outcome.rejected[0]).toMatchObject({ code: "MISSING_EXTERNAL_ID" });
    expect(outcome.records.map((record) => record.externalId)).toEqual(["C-3"]);
    expect(outcome.checkpoint).toBe("2026-11-01T00:00:00.000Z");
    expect(outcome.warnings.join(" ")).toMatch(/kırpıldı ve checkpoint ilerletilmedi/);
  });

  it("503 ve zaman aşımında yeniden dener; üçüncü denemede başarır", async () => {
    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    const { ctx, calls, sleeps } = context([xmlResponse("", 503), timeout, xmlResponse(envelope11(CUSTOMERS))]);
    const outcome = await soapAdapter.sync(BASE, ctx);
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([250, 500]);
    expect(outcome.records).toHaveLength(2);
  });

  it("HTTP 500 + Fault yeniden denenmez ve kayıt üretmez; Fault olmayan 500 üç kez denenir", async () => {
    const fault = envelope11(`<soap:Fault><faultcode>soap:Server</faultcode><faultstring>Veritabanı kilitli</faultstring></soap:Fault>`);
    const a = context([xmlResponse(fault, 500)]);
    await expect(soapAdapter.sync(BASE, a.ctx)).rejects.toBeInstanceOf(SoapFaultError);
    expect(a.calls).toHaveLength(1);
    const b = context([xmlResponse(fault, 200)]);
    await expect(soapAdapter.sync(BASE, b.ctx)).rejects.toThrow(/SOAP Fault: soap:Server — Veritabanı kilitli/);
    const c = context([xmlResponse("x", 500), xmlResponse("x", 500), xmlResponse("x", 500)]);
    await expect(soapAdapter.sync(BASE, c.ctx)).rejects.toThrow(/hata döndü: 500/);
    expect(c.calls).toHaveLength(3);
  });

  it("401, yönlendirme, yanlış içerik türü, büyük yanıt ve bozuk zarf yeniden denenmeden reddedilir", async () => {
    const cases: [Response, RegExp][] = [
      [new Response("", { status: 401 }), /kimlik doğrulamayı reddetti/],
      [new Response("", { status: 302, headers: { location: "https://evil.example.net/" } }), /yönlendirme/],
      [new Response("{}", { status: 200, headers: { "content-type": "application/json" } }), /içerik türü/],
      [xmlResponse(envelope11(CUSTOMERS), 200, "text/xml; charset=iso-8859-9"), /içerik türü/],
      [new Response("x", { status: 200, headers: { "content-type": "text/xml", "content-length": String(3 * 1024 * 1024) } }), /2MB/],
      [xmlResponse(`<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>`), /DOCTYPE/],
      [xmlResponse(envelope12(`<r:GetCustomersResponse xmlns:r="urn:x"/>`), 200), /sürümü yapılandırmayla uyuşmuyor/],
    ];
    for (const [response, message] of cases) {
      const { ctx, calls } = context([response]);
      await expect(soapAdapter.sync(BASE, ctx)).rejects.toThrow(message);
      expect(calls).toHaveLength(1);
    }
  });

  it("özel ağ adresine çözülen veya allowlist dışı uç noktaya istek göndermez", async () => {
    const privateHost = context([], { resolveHost: async () => ["10.0.0.5"] });
    await expect(soapAdapter.sync(BASE, privateHost.ctx)).rejects.toThrow();
    expect(privateHost.calls).toHaveLength(0);
    const previous = process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS;
    process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = "other.example.com:443";
    try {
      const blocked = context([]);
      await expect(soapAdapter.sync(BASE, blocked.ctx)).rejects.toThrow(/izinli değil/);
      expect(blocked.calls).toHaveLength(0);
    } finally {
      process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = previous;
    }
  });

  it("sunucu Fault/hata metninde yankılanan sır maskelenir; hata metninde başlık değeri yoktur", async () => {
    const encoded = Buffer.from(SECRET_BASIC).toString("base64");
    const echo = envelope11(
      `<soap:Fault><faultcode>soap:Client</faultcode><faultstring>Bad auth Basic ${encoded} for ${SECRET_BASIC}</faultstring></soap:Fault>`
    );
    const { ctx } = context([xmlResponse(echo, 500)]);
    const error = (await soapAdapter.sync(BASE, ctx).catch((err) => err)) as Error;
    expect(error).toBeInstanceOf(SoapFaultError);
    expect(error.message).toContain("[gizli]");
    expect(error.message).not.toContain(SECRET_BASIC);
    expect(error.message).not.toContain(encoded);

    const bearerCfg = { ...BASE, authType: "bearer_token" as const, secretEnvVar: "ABYS_CONN_ERP_TOKEN" };
    const net = context([new TypeError(`connect failed for token ${SECRET_TOKEN}`), new TypeError("x"), new TypeError(`again ${SECRET_TOKEN}`)]);
    const netError = (await soapAdapter.sync(bearerCfg, net.ctx).catch((err) => err)) as Error;
    expect(netError.message).not.toContain(SECRET_TOKEN);
    expect(netError.message).toContain("[gizli]");
  });

  it("HTTP 200 içindeki Fault ve yanıt seçimi hataları da senkron ve probe'da maskelenir", async () => {
    const encoded = Buffer.from(SECRET_BASIC).toString("base64");
    const fault200 = envelope11(
      `<soap:Fault><faultcode>soap:Client</faultcode><faultstring>echo ${SECRET_BASIC} ${encoded} Pa55-word-x</faultstring></soap:Fault>`
    );
    const a = context([xmlResponse(fault200, 200)]);
    const syncError = (await soapAdapter.sync(BASE, a.ctx).catch((e) => e)) as Error;
    expect(syncError).toBeInstanceOf(SoapFaultError);
    for (const leaked of [SECRET_BASIC, encoded, "Pa55-word-x"]) expect(syncError.message).not.toContain(leaked);
    expect(syncError.message).toContain("[gizli]");

    const b = context([xmlResponse(fault200, 200)]);
    const probe = await soapAdapter.probe!(BASE, b.ctx);
    expect(probe.ok).toBe(false);
    for (const leaked of [SECRET_BASIC, encoded, "Pa55-word-x"]) expect(probe.error).not.toContain(leaked);

    // Beklenmeyen yanıt kökü adı hata metnine girer; sır içeriyorsa maskelenir.
    const tokenCfg = { ...BASE, authType: "bearer_token" as const, secretEnvVar: "ABYS_CONN_ERP_TOKEN" };
    const wrongRoot = envelope11(`<m:${SECRET_TOKEN.replace(/-/g, "_")}Response xmlns:m="urn:x"/>`);
    const c = context([xmlResponse(wrongRoot)], { resolveSecret: () => SECRET_TOKEN.replace(/-/g, "_") });
    const rootError = (await soapAdapter.sync(tokenCfg, c.ctx).catch((e) => e)) as Error;
    expect(rootError).toBeInstanceOf(SoapXmlError);
    expect(rootError.message).toMatch(/Beklenen yanıt öğesi/);
    expect(rootError.message).not.toContain(SECRET_TOKEN.replace(/-/g, "_"));
  });

  it("kısa sırlar ve Basic kullanıcı/parola parçaları da maskelenir; yeniden deneme uyarıları sır içermez", async () => {
    const shortBasic = "ab:c9";
    const shortCtx = (responses: (Response | Error)[]) =>
      context(responses, { resolveSecret: (name: string) => (name === "ABYS_CONN_ERP_SOAP" ? shortBasic : name === "K" ? "k1" : undefined) });
    const fault = envelope11(`<soap:Fault><faultcode>soap:Client</faultcode><faultstring>user ab pass c9 pair ab:c9</faultstring></soap:Fault>`);
    const a = shortCtx([xmlResponse(fault, 500)]);
    const err = (await soapAdapter.sync(BASE, a.ctx).catch((e) => e)) as Error;
    expect(err.message).not.toMatch(/\bab\b|c9/);

    const keyCfg = { ...BASE, authType: "api_key" as const, secretEnvVar: "K", apiKeyHeader: "X-Api-Key" };
    const b = shortCtx([new TypeError("socket reset k1"), new TypeError("again k1"), xmlResponse(envelope11(CUSTOMERS))]);
    const probe = await soapAdapter.probe!(keyCfg, b.ctx);
    expect(probe.ok).toBe(true);
    expect(probe.warnings).toHaveLength(2);
    expect(probe.warnings.join(" ")).not.toContain("k1");
    expect(probe.warnings.join(" ")).toContain("[gizli]");
  });

  it("bağlantı testi alanları ve eksik eşlemeyi raporlar; Fault'ta ok=false döner", async () => {
    const ok = context([xmlResponse(envelope11(CUSTOMERS))]);
    const probe = await soapAdapter.probe!({ ...BASE, fieldMap: { ...BASE.fieldMap, phone: "Phone" } }, ok.ctx);
    expect(probe).toMatchObject({ ok: true, httpStatus: 200, recordsSeen: 2, missingMappedFields: ["phone"] });
    const fault = context([xmlResponse(envelope11(`<soap:Fault><faultcode>soap:Client</faultcode><faultstring>Yetkisiz</faultstring></soap:Fault>`), 500)]);
    const failed = await soapAdapter.probe!(BASE, fault.ctx);
    expect(failed).toMatchObject({ ok: false, recordsSeen: 0 });
    expect(failed.error).toMatch(/SOAP Fault/);
  });

  it("SOAP istemcisi yoksa ve GET istemcisi verilse bile POST'u başka yoldan göndermez", async () => {
    const fetchImpl = vi.fn();
    const { ctx } = context([], { fetchSoapImpl: undefined, fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(soapAdapter.sync(BASE, ctx)).rejects.toThrow(/SOAP istemcisi yapılandırılmadı/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("sabitlenmiş SOAP POST istemcisi", () => {
  it("POST dışı, HTTPS dışı ve özel ağ hedeflerini ağa çıkmadan reddeder", async () => {
    const { fetchPinnedSoapRequest } = await import("../src/lib/net/pinned-fetch");
    const publicHost = async () => ["93.184.216.34"];
    await expect(fetchPinnedSoapRequest("https://erp.example.com/s", { method: "GET", body: "x" }, publicHost)).rejects.toThrow(/yalnızca POST/);
    await expect(fetchPinnedSoapRequest("https://erp.example.com/s", { method: "POST" }, publicHost)).rejects.toThrow(/metin zarf/);
    await expect(fetchPinnedSoapRequest("http://erp.example.com/s", { method: "POST", body: "x" }, publicHost)).rejects.toThrow(/HTTPS/);
    await expect(
      fetchPinnedSoapRequest("https://erp.example.com/s", { method: "POST", body: "x" }, async () => ["127.0.0.1"])
    ).rejects.toThrow();
  });
});

describe("SoapXmlError türü", () => {
  it("ayrıştırma hataları ayırt edilebilir", () => {
    expect(() => parseSoapDocument(enc("<r>&bad;</r>"))).toThrow(SoapXmlError);
  });
});
