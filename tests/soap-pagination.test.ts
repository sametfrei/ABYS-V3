import { describe, expect, it } from "vitest";
import { SOAP11_ENVELOPE_NS, SoapXmlError, parseSoapDocument, readSoapBody, selectSoapLeaf } from "../src/lib/connectors/soap-xml";
import { buildSoapEnvelope, soapAdapter, validateSoapConfig } from "../src/lib/connectors/soap-adapter";
import type { SoapConnectorConfig, SyncContext } from "../src/lib/connectors/types";

/**
 * SOAP sayfalama (page/cursor): doğrulama, istek zarfı, durma koşulları,
 * maxPages/maxRecords sınırları, checkpoint güvenliği, imleç döngüsü, sayfalar
 * arası tekrar ve sır maskeleme. Ağ çağrısı yok; tüm yanıtlar sahte `fetchSoapImpl`.
 */

const ENV = { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "erp.example.com:443" };
process.env.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS = ENV.ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS;
const SECRET = "abys_ro:Pa55-word-x";

const BASE: SoapConnectorConfig = {
  kind: "soap",
  endpointUrl: "https://erp.example.com/services/Customer.asmx",
  soapVersion: "1.1",
  operation: "GetCustomers",
  operationNamespace: "urn:erp:customers",
  parameters: { Status: "active" },
  authType: "basic",
  secretEnvVar: "ABYS_CONN_ERP_SOAP",
  entity: "account",
  recordsPath: "Customers.Customer",
  idField: "@id",
  updatedAtField: "ChangedAt",
  fieldMap: { name: "Name" },
};
const PAGE: SoapConnectorConfig = {
  ...BASE,
  pagination: { type: "page", pageParam: "PageNumber", pageSizeParam: "PageSize", pageSize: 2 },
};
const CURSOR: SoapConnectorConfig = {
  ...BASE,
  pagination: { type: "cursor", cursorParam: "Cursor", cursorPath: "Paging.NextCursor" },
};

function customer(id: string, changedAt: string, name = `Müşteri ${id}`): string {
  return `<m:Customer id="${id}"><m:Name>${name}</m:Name><m:ChangedAt>${changedAt}</m:ChangedAt></m:Customer>`;
}
function page(customers: string[], paging = ""): Response {
  const xml =
    `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body>` +
    `<m:GetCustomersResponse xmlns:m="urn:erp:customers" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<m:Customers>${customers.join("")}</m:Customers>${paging}</m:GetCustomersResponse></soap:Body></soap:Envelope>`;
  return new Response(xml, { status: 200, headers: { "content-type": "text/xml; charset=utf-8" } });
}
const nextCursor = (value: string) => `<m:Paging><m:NextCursor>${value}</m:NextCursor></m:Paging>`;
const END_CURSOR = "<m:Paging><m:NextCursor/></m:Paging>";
const fault = (text: string) =>
  new Response(
    `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><soap:Fault><faultcode>soap:Server</faultcode><faultstring>${text}</faultstring></soap:Fault></soap:Body></soap:Envelope>`,
    { status: 500, headers: { "content-type": "text/xml; charset=utf-8" } }
  );

function context(responses: Response[], overrides: Partial<SyncContext> = {}) {
  const bodies: string[] = [];
  const queue = [...responses];
  const ctx: SyncContext = {
    orgId: "org-test",
    configId: "cfg-soap",
    checkpoint: null,
    fetchImpl: (() => Promise.reject(new Error("GET kullanılmamalı"))) as typeof fetch,
    fetchSoapImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      const next = queue.shift();
      if (!next) throw new Error("beklenmeyen ek çağrı");
      return next;
    }) as typeof fetch,
    resolveHost: async () => ["93.184.216.34"],
    resolveSecret: (name: string) => (name === "ABYS_CONN_ERP_SOAP" ? SECRET : undefined),
    now: () => new Date("2026-12-06T00:00:00Z"),
    sleep: async () => {},
    ...overrides,
  };
  return { ctx, bodies };
}

describe("SOAP sayfalama doğrulaması", () => {
  it("geçerli page/cursor/none yapılandırmalarını kabul eder", () => {
    expect(validateSoapConfig(PAGE, ENV)).toEqual([]);
    expect(validateSoapConfig({ ...PAGE, pagination: { type: "page", pageParam: "Page", pageSize: 1000, startPage: 0 }, maxPages: 100 }, ENV)).toEqual([]);
    expect(validateSoapConfig(CURSOR, ENV)).toEqual([]);
    expect(validateSoapConfig({ ...BASE, pagination: { type: "none" } }, ENV)).toEqual([]);
  });

  it.each([
    ["geçersiz pageParam", { pagination: { type: "page", pageParam: "1Page", pageSize: 2 } }, /pageParam/],
    ["geçersiz pageSizeParam", { pagination: { type: "page", pageParam: "Page", pageSizeParam: "a b", pageSize: 2 } }, /pageSizeParam/],
    ["pageSize 0", { pagination: { type: "page", pageParam: "Page", pageSize: 0 } }, /pageSize 1–1000/],
    ["pageSize 1001", { pagination: { type: "page", pageParam: "Page", pageSize: 1001 } }, /pageSize 1–1000/],
    ["startPage negatif", { pagination: { type: "page", pageParam: "Page", pageSize: 2, startPage: -1 } }, /startPage/],
    ["cursorPath geçersiz", { pagination: { type: "cursor", cursorParam: "Cursor", cursorPath: "Paging..Next" } }, /cursorPath/],
    ["cursorParam eksik", { pagination: { type: "cursor", cursorPath: "Paging.Next" } }, /cursorParam/],
    ["bilinmeyen tür", { pagination: { type: "offset" } }, /none, page veya cursor/],
    ["pagination nesne değil", { pagination: "page" }, /nesne olmalı/],
    ["sabit parametreyle çakışma", { pagination: { type: "page", pageParam: "Status", pageSize: 2 } }, /'Status'.*aynı olamaz/],
    [
      "updatedSinceParam ile çakışma",
      { updatedSinceParam: "Cursor", pagination: { type: "cursor", cursorParam: "Cursor", cursorPath: "Paging.Next" } },
      /'Cursor'.*aynı olamaz/,
    ],
    ["pageParam = pageSizeParam", { pagination: { type: "page", pageParam: "P", pageSizeParam: "P", pageSize: 2 } }, /'P'.*aynı olamaz/],
    ["maxPages 0", { maxPages: 0 }, /maxPages 1–100/],
    ["maxPages 101", { maxPages: 101 }, /maxPages 1–100/],
  ])("reddeder: %s", (_name, patch, pattern) => {
    const errors = validateSoapConfig({ ...BASE, ...patch }, ENV);
    expect(errors.join(" | ")).toMatch(pattern);
  });

  it("sayfalama parametreleri sabit parametrelerden sonra, XML kaçışlı eklenir", () => {
    const xml = buildSoapEnvelope(BASE, null, [["Cursor", `a<b&"c'`]]);
    expect(xml).toContain("<m:Status>active</m:Status><m:Cursor>a&lt;b&amp;&quot;c&apos;</m:Cursor>");
  });
});

describe("selectSoapLeaf", () => {
  const response = (inner: string) =>
    (
      readSoapBody(
        parseSoapDocument(
          new TextEncoder().encode(
            `<soap:Envelope xmlns:soap="${SOAP11_ENVELOPE_NS}"><soap:Body><r xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${inner}</r></soap:Body></soap:Envelope>`
          )
        ),
        "1.1"
      ) as { response: Element }
    ).response;

  it("yaprak metnini döndürür; boş ve xsi:nil 'bulundu, değer yok' olur", () => {
    expect(selectSoapLeaf(response("<P><N> abc </N></P>"), "P.N")).toEqual({ found: true, text: "abc" });
    expect(selectSoapLeaf(response("<P><N/></P>"), "P.N")).toEqual({ found: true, text: null });
    expect(selectSoapLeaf(response("<P><N>  </N></P>"), "P.N")).toEqual({ found: true, text: null });
    expect(selectSoapLeaf(response('<P><N xsi:nil="true">x</N></P>'), "P.N")).toEqual({ found: true, text: null });
  });

  it("eksik yaprak veya eksik ara öğe 'bulunamadı' olarak ayrışır (boş imleçle karışmaz)", () => {
    expect(selectSoapLeaf(response("<P/>"), "P.N")).toEqual({ found: false });
    expect(selectSoapLeaf(response("<Q><N>x</N></Q>"), "P.N")).toEqual({ found: false });
    expect(selectSoapLeaf(response('<P xsi:nil="true"/>'), "P.N")).toEqual({ found: false });
  });

  it("belirsiz veya yapı içeren imleç fail-closed reddedilir", () => {
    expect(() => selectSoapLeaf(response("<P><N>a</N><N>b</N></P>"), "P.N")).toThrow(SoapXmlError);
    expect(() => selectSoapLeaf(response("<P><P2/></P><P/>"), "P.N")).toThrow(/birden fazla/);
    expect(() => selectSoapLeaf(response("<P><N><X>a</X></N></P>"), "P.N")).toThrow(/yapı içeriyor/);
  });
});

describe("SOAP page sayfalaması", () => {
  it("boş sayfada durur; tüm sayfalar yazılır ve checkpoint ilerler", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]),
      page([customer("C-3", "2026-12-04T00:00:00Z"), customer("C-4", "2026-12-03T00:00:00Z")]),
      page([customer("C-5", "2026-11-30T00:00:00Z")]),
      page([]),
    ]);
    const outcome = await soapAdapter.sync(PAGE, ctx);
    expect(bodies).toHaveLength(4);
    bodies.forEach((body, i) => {
      expect(body).toContain(`<m:Status>active</m:Status><m:PageNumber>${i + 1}</m:PageNumber><m:PageSize>2</m:PageSize>`);
    });
    expect(outcome.pages).toBe(4);
    expect(outcome.readCount).toBe(5);
    expect(outcome.records.map((r) => r.externalId)).toEqual(["C-1", "C-2", "C-3", "C-4", "C-5"]);
    expect(outcome.checkpoint).toBe("2026-12-04T00:00:00.000Z");
    expect(outcome.warnings).toEqual([]);
  });

  it("regresyon: sunucu sayfa boyutunu düşürürse kısa sayfa son sayfa sayılmaz; veri kaybı ve erken checkpoint yok", async () => {
    // pageSize 100 istendi, sunucu üst sınırı 2: eski kural ilk sayfada durur, C-3..C-5'i atlar ve checkpoint'i ilerletirdi.
    const config: SoapConnectorConfig = { ...BASE, pagination: { type: "page", pageParam: "Page", pageSizeParam: "Size", pageSize: 100 } };
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]),
      page([customer("C-3", "2026-12-03T00:00:00Z"), customer("C-4", "2026-12-04T00:00:00Z")]),
      page([customer("C-5", "2026-12-05T00:00:00Z")]),
      page([]),
    ]);
    const outcome = await soapAdapter.sync(config, ctx);
    expect(bodies).toHaveLength(4);
    expect(bodies[0]).toContain("<m:Size>100</m:Size>");
    expect(outcome.records.map((r) => r.externalId)).toEqual(["C-1", "C-2", "C-3", "C-4", "C-5"]);
    expect(outcome.checkpoint).toBe("2026-12-05T00:00:00.000Z");
  });

  it("art arda birebir aynı dolu sayfa: sayfa parametresi yok sayılıyor; senkron fail-closed durur", async () => {
    const same = () => page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]);
    const { ctx, bodies } = context([same(), same()]);
    await expect(soapAdapter.sync(PAGE, ctx)).rejects.toThrow(/bir öncekiyle birebir aynı/);
    expect(bodies).toHaveLength(2);
  });

  it("startPage 0 ve boş son sayfa: tam dolu sayfadan sonra boş sayfa okunur ve durur", async () => {
    const config: SoapConnectorConfig = { ...BASE, pagination: { type: "page", pageParam: "Page", pageSize: 1, startPage: 0 } };
    const { ctx, bodies } = context([page([customer("C-1", "2026-12-01T00:00:00Z")]), page([])]);
    const outcome = await soapAdapter.sync(config, ctx);
    expect(bodies.map((b) => /<m:Page>(\d+)<\/m:Page>/.exec(b)?.[1])).toEqual(["0", "1"]);
    expect(bodies[0]).not.toContain("PageSize");
    expect(outcome).toMatchObject({ pages: 2, readCount: 1, checkpoint: "2026-12-01T00:00:00.000Z" });
  });

  it("maxPages sınırında devamı varsa durur, uyarır ve checkpoint ilerlemez", async () => {
    const { ctx, bodies } = context(
      [
        page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]),
        page([customer("C-3", "2026-12-03T00:00:00Z"), customer("C-4", "2026-12-04T00:00:00Z")]),
      ],
      { checkpoint: "2026-11-01T00:00:00.000Z" }
    );
    const outcome = await soapAdapter.sync({ ...PAGE, maxPages: 2 }, ctx);
    expect(bodies).toHaveLength(2);
    expect(outcome.records).toHaveLength(4);
    expect(outcome.checkpoint).toBe("2026-11-01T00:00:00.000Z");
    expect(outcome.warnings.join(" ")).toMatch(/maxPages \(2\) sınırına ulaşıldı.*checkpoint ilerletilmedi/);
  });

  it("maxRecords aşılırsa sonraki sayfa istenmez, kırpılır ve checkpoint ilerlemez", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]),
      page([customer("C-3", "2026-12-03T00:00:00Z"), customer("C-4", "2026-12-04T00:00:00Z")]),
    ]);
    const outcome = await soapAdapter.sync({ ...PAGE, maxRecords: 3 }, ctx);
    expect(bodies).toHaveLength(2);
    expect(outcome.records.map((r) => r.externalId)).toEqual(["C-1", "C-2", "C-3"]);
    expect(outcome.readCount).toBe(4);
    expect(outcome.checkpoint).toBeNull();
    expect(outcome.warnings.join(" ")).toMatch(/maxRecords \(3\) sınırında kırpıldı/);
  });

  it("maxRecords tam dolduğunda devamı olabilecek sayfa istenmez; checkpoint ilerlemez", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]),
    ]);
    const outcome = await soapAdapter.sync({ ...PAGE, maxRecords: 2 }, ctx);
    expect(bodies).toHaveLength(1);
    expect(outcome.records).toHaveLength(2);
    expect(outcome.checkpoint).toBeNull();
    expect(outcome.warnings.join(" ")).toMatch(/maxRecords \(2\) sınırına ulaşıldı/);
  });

  it("artımlı checkpoint her sayfada aynı updatedSinceParam ile gönderilir", async () => {
    const { ctx, bodies } = context(
      [page([customer("C-1", "2026-12-05T00:00:00Z"), customer("C-2", "2026-12-05T01:00:00Z")]), page([])],
      { checkpoint: "2026-12-04T00:00:00.000Z" }
    );
    const outcome = await soapAdapter.sync({ ...PAGE, updatedSinceParam: "ChangedSince" }, ctx);
    for (const body of bodies) expect(body).toContain("<m:ChangedSince>2026-12-04T00:00:00.000Z</m:ChangedSince>");
    expect(outcome.checkpoint).toBe("2026-12-05T01:00:00.000Z");
  });

  it("sayfalar arası tekrarlanan dış kimlik birleştirilir; son görülen kayıt kalır", async () => {
    const { ctx } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z", "Eski"), customer("C-2", "2026-12-02T00:00:00Z")]),
      page([customer("C-1", "2026-12-03T00:00:00Z", "Yeni")]),
      page([]),
    ]);
    const outcome = await soapAdapter.sync(PAGE, ctx);
    expect(outcome.records).toHaveLength(2);
    expect(outcome.records.find((r) => r.externalId === "C-1")?.fields.name).toBe("Yeni");
    expect(outcome.readCount).toBe(3);
    expect(outcome.warnings.join(" ")).toMatch(/1 tekrarlanan dış kimlik birleştirildi/);
  });

  it("ikinci sayfada Fault: senkron bütünüyle başarısız, kısmi kayıt dönmez, sır maskelenir", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]),
      fault(`Erişim reddedildi: ${SECRET} / Pa55-word-x`),
    ]);
    let error: Error | null = null;
    try {
      await soapAdapter.sync(PAGE, ctx);
    } catch (err) {
      error = err as Error;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toMatch(/\[gizli\]/);
    expect(error?.message).not.toContain("Pa55-word-x");
    expect(bodies).toHaveLength(2);
  });
});

describe("SOAP cursor sayfalaması", () => {
  it("ilk istek imleçsiz; yanıttaki imleç sonraki istekte kaçışlı gönderilir; açıkça boş imleçte durur", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z")], nextCursor("tok&lt;1&gt;&amp;x")),
      page([customer("C-2", "2026-12-02T00:00:00Z")], nextCursor("tok-2")),
      page([customer("C-3", "2026-12-03T00:00:00Z")], END_CURSOR),
    ]);
    const outcome = await soapAdapter.sync(CURSOR, ctx);
    expect(bodies).toHaveLength(3);
    expect(bodies[0]).not.toContain("<m:Cursor>");
    expect(bodies[1]).toContain("<m:Cursor>tok&lt;1&gt;&amp;x</m:Cursor>");
    expect(bodies[2]).toContain("<m:Cursor>tok-2</m:Cursor>");
    expect(outcome).toMatchObject({ pages: 3, readCount: 3, checkpoint: "2026-12-03T00:00:00.000Z" });
  });

  it.each([
    ["imleç öğesi ve kapsayıcısı yok", ""],
    ["kapsayıcı var, imleç yaprağı yok", "<m:Paging><m:Total>3</m:Total></m:Paging>"],
    ["imleç başka adla geliyor (şema değişimi)", "<m:Paging><m:Next>tok-3</m:Next></m:Paging>"],
  ])("regresyon: %s → son sayfa sayılmaz, senkron başarısız olur ve kısmi kayıt dönmez", async (_name, paging) => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z")], nextCursor("n1")),
      page([customer("C-2", "2026-12-02T00:00:00Z")], paging),
    ]);
    await expect(soapAdapter.sync(CURSOR, ctx)).rejects.toThrow(/imleç öğesi 'Paging\.NextCursor' bulunamadı/);
    expect(bodies).toHaveLength(2);
  });

  it("ilk sayfada imleç öğesi yoksa bağlantı testi yanlış cursorPath'i bildirir; sır yankısı yok", async () => {
    const { ctx } = context([page([customer("C-1", "2026-12-01T00:00:00Z")])]);
    const probe = await soapAdapter.probe!(CURSOR, ctx);
    expect(probe.ok).toBe(false);
    expect(probe.error).toMatch(/imleç öğesi 'Paging\.NextCursor' bulunamadı/);
    expect(probe.error).not.toContain("Pa55-word-x");
  });

  it("boş veya xsi:nil imleç son sayfadır", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z")], nextCursor("n1")),
      page([customer("C-2", "2026-12-02T00:00:00Z")], '<m:Paging><m:NextCursor xsi:nil="true"/></m:Paging>'),
    ]);
    const outcome = await soapAdapter.sync(CURSOR, ctx);
    expect(bodies).toHaveLength(2);
    expect(outcome.pages).toBe(2);
  });

  it("tekrarlanan imleç sonsuz döngü sayılır ve senkron başarısız olur", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z")], nextCursor("same")),
      page([customer("C-2", "2026-12-02T00:00:00Z")], nextCursor("same")),
    ]);
    await expect(soapAdapter.sync(CURSOR, ctx)).rejects.toThrow(/imleci tekrarlandı/);
    expect(bodies).toHaveLength(2);
  });

  it("2000 karakteri aşan imleç fail-closed reddedilir", async () => {
    const { ctx } = context([page([customer("C-1", "2026-12-01T00:00:00Z")], nextCursor("x".repeat(2001)))]);
    await expect(soapAdapter.sync(CURSOR, ctx)).rejects.toThrow(/2000 karakter/);
  });

  it("maxPages sınırında imleç hâlâ varsa checkpoint ilerlemez", async () => {
    const { ctx, bodies } = context([page([customer("C-1", "2026-12-01T00:00:00Z")], nextCursor("n1"))]);
    const outcome = await soapAdapter.sync({ ...CURSOR, maxPages: 1 }, ctx);
    expect(outcome.records).toHaveLength(1);
    expect(bodies).toHaveLength(1);
    expect(outcome.checkpoint).toBeNull();
    expect(outcome.warnings.join(" ")).toMatch(/maxPages \(1\)/);
  });
});

describe("SOAP sayfalama: bağlantı testi ve geriye uyumluluk", () => {
  it("bağlantı testi yalnızca ilk sayfayı ister ve bunu uyarı olarak bildirir", async () => {
    const { ctx, bodies } = context([
      page([customer("C-1", "2026-12-01T00:00:00Z"), customer("C-2", "2026-12-02T00:00:00Z")]),
    ]);
    const probe = await soapAdapter.probe!(PAGE, ctx);
    expect(probe.ok).toBe(true);
    expect(probe.recordsSeen).toBe(2);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain("<m:PageNumber>1</m:PageNumber>");
    expect(probe.warnings).toContain("Bağlantı testi yalnızca ilk sayfayı okur.");
  });

  it("sayfalamasız yapılandırma tek istek yapar; maxPages yok sayılır", async () => {
    const { ctx, bodies } = context([page([customer("C-1", "2026-12-01T00:00:00Z")], nextCursor("ignored"))]);
    const outcome = await soapAdapter.sync({ ...BASE, maxPages: 5 }, ctx);
    expect(bodies).toHaveLength(1);
    expect(outcome).toMatchObject({ pages: 1, readCount: 1, warnings: [] });
  });
});
