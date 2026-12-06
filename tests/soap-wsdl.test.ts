import { describe, expect, it } from "vitest";
import { discoverWsdl, WsdlDiscoveryError, type WsdlDiscovery } from "../src/lib/connectors/soap-wsdl";
import { importWsdl, validateWsdlUrl } from "../src/lib/connectors/soap-wsdl-import";
import { fetchPinnedWsdlRequest } from "../src/lib/net/pinned-fetch";
import { SsrfError } from "../src/lib/net/ssrf";
import { validateSoapConfig } from "../src/lib/connectors/soap-adapter";
import { soapFieldsFromWsdl } from "../src/lib/connectors/soap-form";
import { NS, buildWsdl, enc } from "./fixtures/wsdl-fixtures";

/** Sınırlı WSDL 1.1 keşfi: saf ayrıştırıcı + içe aktarma denetimleri. Ağ çağrısı yok. */

const ENV = { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "erp.example.com:443" };
const WSDL_URL = new URL("https://erp.example.com/services/Customer.asmx?wsdl");
const discover = (xml: string, selection = {}) => discoverWsdl(enc(xml), WSDL_URL, selection);

function failure(fn: () => unknown): WsdlDiscoveryError {
  try {
    fn();
  } catch (err) {
    if (err instanceof WsdlDiscoveryError) return err;
    throw err;
  }
  throw new Error("hata bekleniyordu");
}
const op = (d: WsdlDiscovery, name: string) => d.operations.find((o) => o.operation === name);

describe("WSDL 1.1 keşfi: desteklenen alt küme", () => {
  it("SOAP 1.1 document/literal wrapped: uç nokta, salt-okunur operasyonlar, sarmalayıcı ve tekrarlı kayıt yolu", () => {
    const d = discover(buildWsdl());
    expect(d.endpoint).toEqual({ service: "CustomerService", port: "CustomerPort", soapVersion: "1.1", endpointUrl: "https://erp.example.com/services/Customer.asmx" });
    expect(d.operations.map((o) => o.operation)).toEqual(["GetCustomers", "ListOrders", "GetStatus"]);
    expect(op(d, "GetCustomers")).toEqual({
      operation: "GetCustomers",
      soapAction: "urn:erp:customers/GetCustomers",
      operationNamespace: NS.tns,
      responseElement: "GetCustomersResponse",
      recordsPath: "Customers.Customer",
    });
    // type= ile adlandırılmış complexType + ref= ile küresel öğe.
    expect(op(d, "ListOrders")?.recordsPath).toBe("Order");
    expect(op(d, "GetStatus")).toMatchObject({ recordsPath: null, recordsPathReason: "no_repeated_element" });
    expect(d.skippedOperations).toEqual([{ operation: "DeleteCustomer", reason: "write_operation" }]);
  });

  it("SOAP 1.2 bağlaması ve tamamen farklı önekler (wsdl varsayılan namespace) aynı sonucu verir", () => {
    const d12 = discover(buildWsdl({ soap: "1.2", prefixes: { wsdl: "", soap: "s12", xs: "x", tns: "t" } }));
    expect(d12.endpoint.soapVersion).toBe("1.2");
    expect(op(d12, "GetCustomers")?.recordsPath).toBe("Customers.Customer");
    expect(op(d12, "ListOrders")?.recordsPath).toBe("Order");
    const d11 = discover(buildWsdl({ prefixes: { wsdl: "d", soap: "sp", xs: "xsd", tns: "erp" } }));
    expect(d11.operations).toEqual(discover(buildWsdl()).operations);
  });

  it("önek doğru namespace'e bağlı değilse (ör. soap öneki HTTP bağlamasına) SOAP olarak sayılmaz", () => {
    const xml = buildWsdl().replace(`xmlns:soap="${NS.soap11}"`, 'xmlns:soap="http://schemas.xmlsoap.org/wsdl/http/"');
    expect(failure(() => discover(xml)).code).toBe("no_compatible_operation");
  });

  it("keşfedilen değerler konnektör doğrulamasından geçer ve form eşlemesi yalnızca SOAP meta verisini doldurur", () => {
    const d = discover(buildWsdl({ soap: "1.2" }));
    const fields = soapFieldsFromWsdl(d, "GetCustomers")!;
    expect(fields).toEqual({
      endpointUrl: "https://erp.example.com/services/Customer.asmx",
      soapVersion: "1.2",
      soapAction: "urn:erp:customers/GetCustomers",
      operation: "GetCustomers",
      operationNamespace: NS.tns,
      responseElement: "GetCustomersResponse",
      recordsPath: "Customers.Customer",
      unqualifiedChildren: false,
    });
    const config = { kind: "soap", ...fields, recordsPath: fields.recordsPath!, authType: "none", entity: "account", idField: "@id", fieldMap: { name: "Name" } };
    expect(validateSoapConfig(config, ENV)).toEqual([]);
    expect(soapFieldsFromWsdl(d, "DeleteCustomer")).toBeNull();
    expect(soapFieldsFromWsdl(d, "GetStatus")?.recordsPath).toBeNull();
  });

  it.each([
    ["choice grubu", `<xs:element name="GetChoice"><xs:complexType><xs:sequence/></xs:complexType></xs:element><xs:element name="GetChoiceResponse"><xs:complexType><xs:choice><xs:element name="A" type="xs:string" maxOccurs="unbounded"/><xs:element name="B" type="xs:string"/></xs:choice></xs:complexType></xs:element>`, "GetChoice", "choice_group"],
    ["iki tekrarlı öğe", `<xs:element name="GetTwo"><xs:complexType><xs:sequence/></xs:complexType></xs:element><xs:element name="GetTwoResponse"><xs:complexType><xs:sequence><xs:element name="A" type="xs:string" maxOccurs="unbounded"/><xs:element name="B" type="xs:string" maxOccurs="5"/></xs:sequence></xs:complexType></xs:element>`, "GetTwo", "multiple_repeated_elements"],
    ["xs:any", `<xs:element name="GetAny"><xs:complexType><xs:sequence/></xs:complexType></xs:element><xs:element name="GetAnyResponse"><xs:complexType><xs:sequence><xs:any maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>`, "GetAny", "open_content"],
    ["tipsiz ara öğe (anyType)", `<xs:element name="GetLoose"><xs:complexType><xs:sequence/></xs:complexType></xs:element><xs:element name="GetLooseResponse"><xs:complexType><xs:sequence><xs:element name="Rows"/></xs:sequence></xs:complexType></xs:element>`, "GetLoose", "open_content"],
    ["çözülemeyen tip", `<xs:element name="GetMissing"><xs:complexType><xs:sequence/></xs:complexType></xs:element><xs:element name="GetMissingResponse" type="tns:Nowhere"/>`, "GetMissing", "unresolved_type"],
  ])("kayıt yolu uydurulmaz: %s → recordsPath null (%s)", (_name, extraSchema, operation, reason) => {
    const d = discover(buildWsdl({ operations: ["GetCustomers", operation], extraSchema }));
    expect(op(d, operation)).toMatchObject({ recordsPath: null, recordsPathReason: reason });
  });

  it("elementFormDefault qualified değilse uyarı bayrağı; wrapped olmayan ve tek yönlü operasyon gerekçeyle atlanır", () => {
    expect(op(discover(buildWsdl({ elementFormDefault: null })), "GetCustomers")?.unqualifiedChildren).toBe(true);
    const notWrapped = buildWsdl().replace('<wsdl:part name="parameters" element="tns:GetStatus"/>', '<wsdl:part name="parameters" element="tns:ListOrders"/>');
    expect(discover(notWrapped).skippedOperations).toContainEqual({ operation: "GetStatus", reason: "not_wrapped" });
    const oneWay = buildWsdl().replace('<wsdl:output message="tns:GetStatusOut"/>', "");
    expect(discover(oneWay).skippedOperations).toContainEqual({ operation: "GetStatus", reason: "one_way" });
  });

  it("SOAP dışı (HTTP) bağlamalı port adla bildirilir, uyumlu port seçilir", () => {
    const extra = `<wsdl:binding name="HttpBinding" type="tns:CustomerPortType"><http:binding xmlns:http="http://schemas.xmlsoap.org/wsdl/http/" verb="GET"/></wsdl:binding>`;
    const xml = buildWsdl({ extraDefinitions: extra }).replace(
      "</wsdl:service>",
      `<wsdl:port name="HttpPort" binding="tns:HttpBinding"><http:address xmlns:http="http://schemas.xmlsoap.org/wsdl/http/" location="https://erp.example.com/x"/></wsdl:port></wsdl:service>`
    );
    const d = discover(xml);
    expect(d.endpoint.port).toBe("CustomerPort");
    expect(d.skippedPorts).toEqual(["CustomerService/HttpPort"]);
  });
});

describe("WSDL 1.1 keşfi: reddedilen yapılar (tipli hata, yok sayma yok)", () => {
  const base = buildWsdl();
  it.each([
    ["DTD/XXE", base.replace('<?xml version="1.0" encoding="utf-8"?>', '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]>'), "invalid_xml", undefined],
    ["bozuk XML", base.slice(0, -20), "invalid_xml", undefined],
    ["yorum", base.replace("<wsdl:types>", "<!-- x --><wsdl:types>"), "invalid_xml", undefined],
    ["WSDL 2.0", `<description xmlns="http://www.w3.org/ns/wsdl"/>`, "unsupported_construct", "wsdl20"],
    ["WSDL olmayan kök", `<root xmlns="urn:x"/>`, "not_wsdl11", undefined],
    ["wsdl:import", base.replace("<wsdl:types>", '<wsdl:import namespace="urn:x" location="https://erp.example.com/other.wsdl"/><wsdl:types>'), "unsupported_construct", "wsdl_import"],
    ["xsd:import", base.replace('elementFormDefault="qualified">', 'elementFormDefault="qualified"><xs:import namespace="urn:other"/>'), "unsupported_construct", "xsd_import"],
    ["xsd:include", base.replace('elementFormDefault="qualified">', 'elementFormDefault="qualified"><xs:include schemaLocation="https://erp.example.com/a.xsd"/>'), "unsupported_construct", "xsd_include"],
    ["xsd:redefine", base.replace('elementFormDefault="qualified">', 'elementFormDefault="qualified"><xs:redefine schemaLocation="https://erp.example.com/a.xsd"/>'), "unsupported_construct", "xsd_redefine"],
    ["WS-Policy öğesi", base.replace("<wsdl:types>", '<wsp:Policy xmlns:wsp="http://www.w3.org/ns/ws-policy"/><wsdl:types>'), "unsupported_construct", "ws_policy"],
    ["WS-Policy özniteliği", base.replace('<wsdl:binding name="CustomerBinding"', '<wsdl:binding xmlns:wsp="http://schemas.xmlsoap.org/ws/2004/09/policy" wsp:PolicyURIs="#p" name="CustomerBinding"'), "unsupported_construct", "ws_policy"],
    ["MTOM/XOP", base.replace("<wsdl:types>", '<wsoma:OptimizedMimeSerialization xmlns:wsoma="http://schemas.xmlsoap.org/ws/2004/09/policy/optimizedmimeserialization"/><wsdl:types>'), "unsupported_construct", "mtom_xop"],
    ["soap:header", base.replace('<wsdl:input><soap:body use="literal"/></wsdl:input>', '<wsdl:input><soap:body use="literal"/><soap:header message="tns:GetStatusIn" part="parameters" use="literal"/></wsdl:input>'), "unsupported_construct", "soap_header"],
    ["rpc bağlama stili", buildWsdl({ bindingStyle: "rpc" }), "unsupported_construct", "rpc_style"],
    ["rpc operasyon stili", base.replace('<soap:operation soapAction="urn:erp:customers/GetStatus"/>', '<soap:operation soapAction="urn:erp:customers/GetStatus" style="rpc"/>'), "unsupported_construct", "rpc_style"],
    ["encoded kullanım", base.replace('<wsdl:output><soap:body use="literal"/></wsdl:output>', '<wsdl:output><soap:body use="encoded" encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"/></wsdl:output>'), "unsupported_construct", "encoded_use"],
    ["çok parçalı ileti", base.replace('<wsdl:part name="parameters" element="tns:GetStatus"/>', '<wsdl:part name="a" element="tns:GetStatus"/><wsdl:part name="b" element="tns:ListOrders"/>'), "unsupported_construct", "multipart_message"],
    ["MIME multipartRelated", base.replace('<wsdl:output><soap:body use="literal"/></wsdl:output>', '<wsdl:output><mime:multipartRelated xmlns:mime="http://schemas.xmlsoap.org/wsdl/mime/"/></wsdl:output>'), "unsupported_construct", "mime_multipart"],
    ["HTTP dışı taşıma", base.replace('transport="http://schemas.xmlsoap.org/soap/http"', 'transport="http://example.com/jms"'), "unsupported_construct", "non_http_transport"],
    ["SOAP 1.1 bağlamasında soap12:address", base.replace('<soap:address location=', `<s12:address xmlns:s12="${NS.soap12}" location=`), "unsupported_construct", "binding_version_mismatch"],
    ["bağlamada karışık sürüm", base.replace('<soap:operation soapAction="urn:erp:customers/GetStatus"/>', `<s12:operation xmlns:s12="${NS.soap12}" soapAction="x"/>`), "unsupported_construct", "binding_version_mismatch"],
    ["yalnızca yazma operasyonu", buildWsdl({ operations: ["DeleteCustomer"] }), "no_compatible_operation", undefined],
  ])("%s", (_name, xml, code, construct) => {
    const error = failure(() => discover(xml));
    expect(error.code).toBe(code);
    expect(error.construct).toBe(construct);
  });

  it.each([
    ["köken dışı host", "https://evil.example.net/svc", ],
    ["farklı port", "https://erp.example.com:8443/svc"],
    ["HTTP", "http://erp.example.com/svc"],
    ["URL kimlik bilgisi", "https://user:pw@erp.example.com/svc"],
    ["parça", "https://erp.example.com/svc#frag"],
    ["geçersiz URL", "not a url"],
  ])("servis adresi reddedilir: %s", (_name, address) => {
    expect(failure(() => discover(buildWsdl({ address }))).code).toBe("endpoint_rejected");
  });

  it("birden fazla uyumlu port: sessizce ilki seçilmez; açık seçimle çözülür, yanlış seçim reddedilir", () => {
    const extra = `<wsdl:binding name="CustomerBinding12" type="tns:CustomerPortType"><s12:binding xmlns:s12="${NS.soap12}" transport="http://schemas.xmlsoap.org/soap/http"/>` +
      `<wsdl:operation name="GetCustomers"><s12:operation xmlns:s12="${NS.soap12}" soapAction="urn:erp:customers/GetCustomers"/><wsdl:input><s12:body xmlns:s12="${NS.soap12}" use="literal"/></wsdl:input><wsdl:output><s12:body xmlns:s12="${NS.soap12}" use="literal"/></wsdl:output></wsdl:operation></wsdl:binding>`;
    const xml = buildWsdl({ extraDefinitions: extra }).replace(
      "</wsdl:service>",
      `<wsdl:port name="CustomerPort12" binding="tns:CustomerBinding12"><s12:address xmlns:s12="${NS.soap12}" location="https://erp.example.com/services/Customer.asmx"/></wsdl:port></wsdl:service>`
    );
    const ambiguous = failure(() => discover(xml));
    expect(ambiguous.code).toBe("ambiguous_endpoint");
    expect(ambiguous.choices).toEqual([
      { service: "CustomerService", port: "CustomerPort", soapVersion: "1.1" },
      { service: "CustomerService", port: "CustomerPort12", soapVersion: "1.2" },
    ]);
    const chosen = discover(xml, { service: "CustomerService", port: "CustomerPort12" });
    expect(chosen.endpoint.soapVersion).toBe("1.2");
    expect(chosen.operations.map((o) => o.operation)).toEqual(["GetCustomers"]);
    expect(failure(() => discover(xml, { service: "CustomerService", port: "Nope" })).code).toBe("selection_not_found");
  });
});

describe("WSDL içe aktarma: URL, allowlist, taşıma ve yanıt denetimleri", () => {
  const ok = () => new Response(buildWsdl(), { status: 200, headers: { "content-type": "text/xml; charset=utf-8" } });
  const neverFetch = async () => {
    throw new Error("ağa çıkılmamalı");
  };

  it.each([
    ["HTTP", "http://erp.example.com/svc?wsdl", "invalid_url"],
    ["kimlik bilgisi", "https://u:p@erp.example.com/svc?wsdl", "invalid_url"],
    ["parça", "https://erp.example.com/svc?wsdl#x", "invalid_url"],
    ["geçersiz", "::", "invalid_url"],
    ["allowlist dışı host", "https://other.example.com/svc?wsdl", "host_not_allowed"],
    ["allowlist dışı port", "https://erp.example.com:8443/svc?wsdl", "host_not_allowed"],
  ])("ağdan önce reddedilir: %s", async (_name, wsdlUrl, code) => {
    await expect(importWsdl({ wsdlUrl, fetchWsdl: neverFetch, env: ENV })).rejects.toMatchObject({ code });
  });

  it("geçerli yanıt keşfedilir; servis adresi WSDL kökeniyle eşleşir", async () => {
    const d = await importWsdl({ wsdlUrl: WSDL_URL.href, fetchWsdl: async () => ok(), env: ENV });
    expect(d.endpoint.endpointUrl).toBe("https://erp.example.com/services/Customer.asmx");
    expect(validateWsdlUrl(WSDL_URL.href, ENV).href).toBe(WSDL_URL.href);
  });

  it.each([
    ["302 yönlendirme", async () => new Response("", { status: 302, headers: { location: "https://evil.example.net/" } }), "redirect_rejected"],
    ["HTTP 500", async () => new Response("x", { status: 500 }), "fetch_failed"],
    ["JSON içerik türü", async () => new Response(buildWsdl(), { status: 200, headers: { "content-type": "application/json" } }), "invalid_content_type"],
    ["içerik türü yok", async () => new Response(new TextEncoder().encode(buildWsdl()), { status: 200 }), "invalid_content_type"],
    ["UTF-8 dışı charset", async () => new Response(buildWsdl(), { status: 200, headers: { "content-type": "text/xml; charset=iso-8859-9" } }), "invalid_content_type"],
    ["bildirilen boyut > 2MB", async () => new Response(buildWsdl(), { status: 200, headers: { "content-type": "text/xml", "content-length": String(3 * 1024 * 1024) } }), "too_large"],
    ["gövde > 2MB", async () => new Response("<a>" + "x".repeat(2 * 1024 * 1024) + "</a>", { status: 200, headers: { "content-type": "application/xml" } }), "too_large"],
    ["SSRF reddi", async () => { throw new SsrfError("Özel ağ adresine istek engellendi."); }, "host_not_allowed"],
    ["ağ hatası", async () => { throw new TypeError("fetch failed"); }, "fetch_failed"],
  ])("%s → %s", async (_name, fetchWsdl, code) => {
    await expect(importWsdl({ wsdlUrl: WSDL_URL.href, fetchWsdl: fetchWsdl as never, env: ENV })).rejects.toMatchObject({ code });
  });

  it("sabitlenmiş WSDL GET: loopback çözümlemesi ve HTTP ağ isteğinden önce reddedilir", async () => {
    await expect(fetchPinnedWsdlRequest("https://erp.example.com/svc?wsdl", async () => ["127.0.0.1"])).rejects.toBeInstanceOf(SsrfError);
    await expect(fetchPinnedWsdlRequest("http://erp.example.com/svc?wsdl", async () => ["93.184.216.34"])).rejects.toThrow(/HTTPS/);
  });
});

describe("WSDL incelemesi: yinelenen adlar, bozuk referanslar, gövde/operasyon bağlaması, zorunlu uzantılar", () => {
  const base = buildWsdl();
  const statusBindingOp =
    '<wsdl:operation name="GetStatus"><soap:operation soapAction="urn:erp:customers/GetStatus"/><wsdl:input><soap:body use="literal"/></wsdl:input><wsdl:output><soap:body use="literal"/></wsdl:output></wsdl:operation>';
  const statusPortTypeOp = '<wsdl:operation name="GetStatus"><wsdl:input message="tns:GetStatusIn"/><wsdl:output message="tns:GetStatusOut"/></wsdl:operation>';
  const replaceOnce = (xml: string, from: string, to: string) => {
    expect(xml.split(from).length - 1, from).toBe(1);
    return xml.replace(from, to);
  };
  const secondSchema = (inner: string) =>
    replaceOnce(base, "</wsdl:types>", `<xs:schema targetNamespace="${NS.tns}" elementFormDefault="qualified">${inner}</xs:schema></wsdl:types>`);

  it.each([
    ["XSD küresel öğe aynı şemada", buildWsdl({ extraSchema: '<xs:element name="GetStatusResponse"><xs:complexType><xs:sequence><xs:element name="Row" type="xs:string" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>' })],
    ["XSD küresel öğe aynı targetNamespace'li ikinci şemada", secondSchema('<xs:element name="GetStatus"><xs:complexType><xs:sequence/></xs:complexType></xs:element>')],
    ["XSD complexType ile aynı adlı simpleType", buildWsdl({ extraSchema: '<xs:simpleType name="Customer"><xs:restriction base="xs:string"/></xs:simpleType>' })],
    ["XSD complexType iki kez", buildWsdl({ extraSchema: '<xs:complexType name="OrderList"><xs:sequence/></xs:complexType>' })],
    ["wsdl:message", buildWsdl({ extraDefinitions: '<wsdl:message name="GetStatusIn"><wsdl:part name="parameters" element="tns:ListOrders"/></wsdl:message>' })],
    ["wsdl:portType", buildWsdl({ extraDefinitions: '<wsdl:portType name="CustomerPortType"/>' })],
    ["wsdl:binding", buildWsdl({ extraDefinitions: '<wsdl:binding name="CustomerBinding" type="tns:CustomerPortType"><soap:binding transport="http://schemas.xmlsoap.org/soap/http"/></wsdl:binding>' })],
    ["portType operasyonu (aşırı yükleme)", replaceOnce(base, statusPortTypeOp, statusPortTypeOp + statusPortTypeOp)],
    ["bağlama operasyonu", replaceOnce(base, statusBindingOp, statusBindingOp + statusBindingOp)],
    ["wsdl:service", replaceOnce(base, "</wsdl:definitions>", '<wsdl:service name="CustomerService"/></wsdl:definitions>')],
    ["aynı serviste wsdl:port", replaceOnce(base, "</wsdl:service>", '<wsdl:port name="CustomerPort" binding="tns:CustomerBinding"><soap:address location="https://erp.example.com/x"/></wsdl:port></wsdl:service>')],
    ["başka serviste aynı wsdl:port adı", replaceOnce(base, "</wsdl:definitions>", '<wsdl:service name="Other"><wsdl:port name="CustomerPort" binding="tns:CustomerBinding"><soap:address location="https://erp.example.com/x"/></wsdl:port></wsdl:service></wsdl:definitions>')],
  ])("yinelenen tanım son yazan kazanır yerine reddedilir: %s", (_name, xml) => {
    expect(failure(() => discover(xml)).code).toBe("duplicate_definition");
  });

  it.each([
    ["boş servis adı", replaceOnce(base, 'name="CustomerService"', 'name=""')],
    ["eksik port adı", replaceOnce(base, '<wsdl:port name="CustomerPort" ', "<wsdl:port ")],
    ["boş port adı", replaceOnce(base, 'name="CustomerPort"', 'name=""')],
    ["port binding iki iki nokta", replaceOnce(base, 'binding="tns:CustomerBinding"', 'binding="tns:Customer:Binding"')],
    ["port binding bildirilmemiş önek", replaceOnce(base, 'binding="tns:CustomerBinding"', 'binding="nope:CustomerBinding"')],
    ["port binding boş", replaceOnce(base, 'binding="tns:CustomerBinding"', 'binding=""')],
    ["port binding tanımsız bağlama", replaceOnce(base, 'binding="tns:CustomerBinding"', 'binding="tns:Missing"')],
    ["bağlama type bozuk QName", replaceOnce(base, 'type="tns:CustomerPortType"', 'type="a:b:c"')],
    ["operasyon input message bozuk QName", replaceOnce(base, '<wsdl:input message="tns:GetStatusIn"/>', '<wsdl:input message="1bad"/>')],
    ["parça element bildirilmemiş önek", replaceOnce(base, 'element="tns:GetStatus"', 'element="x:GetStatus"')],
    ["parça hem element hem type", replaceOnce(base, '<wsdl:part name="parameters" element="tns:GetStatus"/>', '<wsdl:part name="parameters" element="tns:GetStatus" type="xs:string"/>')],
    ["parça adsız", replaceOnce(base, '<wsdl:part name="parameters" element="tns:GetStatus"/>', '<wsdl:part element="tns:GetStatus"/>')],
    ["bağlama operasyonu adsız", replaceOnce(base, statusBindingOp, statusBindingOp.replace(' name="GetStatus"', ""))],
    ["iki soap:operation", replaceOnce(base, statusBindingOp, statusBindingOp.replace("<wsdl:input>", '<soap:operation soapAction="urn:x"/><wsdl:input>'))],
    ["iki aynı sürüm soap:binding", replaceOnce(base, '<soap:binding transport=', '<soap:binding transport="http://schemas.xmlsoap.org/soap/http"/><soap:binding transport=')],
    ["portType operasyonunda iki input", replaceOnce(base, statusPortTypeOp, statusPortTypeOp.replace("<wsdl:output", '<wsdl:input message="tns:GetStatusIn"/><wsdl:output'))],
    ["adsız XSD küresel öğe", buildWsdl({ extraSchema: '<xs:element type="xs:string"/>' })],
  ])("geçersiz ad/QName/yapı belgeyi reddeder: %s", (_name, xml) => {
    expect(failure(() => discover(xml)).code).toBe("invalid_definition");
  });

  const statusWith = (bindingOp: string) => discover(replaceOnce(base, statusBindingOp, bindingOp));
  it.each([
    ["input'ta soap:body yok", statusBindingOp.replace('<wsdl:input><soap:body use="literal"/></wsdl:input>', "<wsdl:input></wsdl:input>")],
    ["output'ta iki soap:body", statusBindingOp.replace('<wsdl:output><soap:body use="literal"/></wsdl:output>', '<wsdl:output><soap:body use="literal"/><soap:body use="literal"/></wsdl:output>')],
    ["bağlamada wsdl:output yok", statusBindingOp.replace('<wsdl:output><soap:body use="literal"/></wsdl:output>', "")],
    ["soap:body input dışında (operasyon altında)", statusBindingOp.replace('<wsdl:input><soap:body use="literal"/></wsdl:input>', '<soap:body use="literal"/><wsdl:input/>')],
    ["soap:body parts boş (gövdesiz)", statusBindingOp.replace('<wsdl:input><soap:body use="literal"/>', '<wsdl:input><soap:body use="literal" parts=""/>')],
    ["soap:body parts ileti parçasıyla eşleşmiyor", statusBindingOp.replace('<wsdl:output><soap:body use="literal"/>', '<wsdl:output><soap:body use="literal" parts="other"/>')],
  ])("geçerli tek soap:body olmayan operasyon önerilmez: %s", (_name, bindingOp) => {
    const d = statusWith(bindingOp);
    expect(op(d, "GetStatus")).toBeUndefined();
    expect(d.skippedOperations).toContainEqual({ operation: "GetStatus", reason: "invalid_binding" });
    expect(op(d, "GetCustomers")?.recordsPath).toBe("Customers.Customer");
  });

  it("parts tek parçayı adlandırırsa kabul; soap:operation yoksa SOAPAction boş kalır (uydurulmaz)", () => {
    const named = statusWith(statusBindingOp.replace('<wsdl:input><soap:body use="literal"/>', '<wsdl:input><soap:body use="literal" parts="parameters"/>'));
    expect(op(named, "GetStatus")?.soapAction).toBe("urn:erp:customers/GetStatus");
    const noAction = statusWith(statusBindingOp.replace('<soap:operation soapAction="urn:erp:customers/GetStatus"/>', ""));
    expect(op(noAction, "GetStatus")).toBeDefined();
    expect(op(noAction, "GetStatus")?.soapAction).toBeUndefined();
    const badAction = statusWith(statusBindingOp.replace('soapAction="urn:erp:customers/GetStatus"', 'soapAction="urn:x&#10;Injected: y"'));
    expect(badAction.skippedOperations).toContainEqual({ operation: "GetStatus", reason: "invalid_soap_action" });
  });

  it.each([
    ["wsdl:required=\"true\" bağlamada", replaceOnce(base, "<soap:binding ", '<ext:Feature xmlns:ext="urn:vendor:ext" wsdl:required="true"/><soap:binding ')],
    ["wsdl:required=\"1\" portta", replaceOnce(base, "<soap:address ", '<ext:Feature xmlns:ext="urn:vendor:ext" wsdl:required="1"/><soap:address ')],
    ["SOAP namespace'inde bilinmeyen zorunlu öğe", replaceOnce(base, "<soap:binding ", '<soap:feature wsdl:required="true"/><soap:binding ')],
    ["önek farklı ama WSDL namespace'i aynı", replaceOnce(base, "<soap:binding ", `<ext:Feature xmlns:ext="urn:vendor:ext" xmlns:w="${NS.wsdl}" w:required="true"/><soap:binding `)],
  ])("anlaşılmayan zorunlu uzantı reddedilir: %s", (_name, xml) => {
    const error = failure(() => discover(xml));
    expect(error.code).toBe("unsupported_construct");
    expect(error.construct).toBe("required_extension");
  });

  it("zorunlu olmayan uzantılar (required yok/false) yok sayılır; anlaşılan SOAP öğesinde required kabul", () => {
    const optional = replaceOnce(base, "<soap:binding ", '<ext:A xmlns:ext="urn:vendor:ext"/><ext:B xmlns:ext="urn:vendor:ext" wsdl:required="false"/><soap:binding ');
    expect(op(discover(optional), "GetCustomers")).toBeDefined();
    const understood = replaceOnce(base, "<soap:binding ", '<soap:binding wsdl:required="true" ');
    expect(op(discover(understood), "GetCustomers")).toBeDefined();
  });

  it.each([
    ["açık :443 varsayılan port normalize edilir", "https://erp.example.com:443/services/X.asmx", "https://erp.example.com/services/X.asmx"],
    ["host büyük harf normalize edilir", "https://ERP.Example.com/services/X.asmx", "https://erp.example.com/services/X.asmx"],
  ])("aynı köken kabul: %s", (_name, address, expected) => {
    expect(discover(buildWsdl({ address })).endpoint.endpointUrl).toBe(expected);
  });

  it.each([
    ["alt alan adı", "https://api.erp.example.com/svc"],
    ["şemaya göreli", "//erp.example.com/svc"],
    ["göreli yol", "/services/Customer.asmx"],
    ["benzer host son eki", "https://erp.example.com.evil.net/svc"],
  ])("köken dışı servis adresi reddedilir: %s", (_name, address) => {
    expect(failure(() => discover(buildWsdl({ address }))).code).toBe("endpoint_rejected");
  });

  const fetchWith = (contentType: string, body = buildWsdl()) => async () => new Response(body, { status: 200, headers: { "content-type": contentType } });
  it.each([
    ["text/xml; charset=UTF-8", "text/xml; charset=UTF-8"],
    ["application/wsdl+xml;charset=\"utf-8\"", 'application/wsdl+xml;charset="utf-8"'],
    ["application/xml (charset yok)", "application/xml"],
  ])("içerik türü kabul: %s", async (_name, contentType) => {
    const d = await importWsdl({ wsdlUrl: WSDL_URL.href, fetchWsdl: fetchWith(contentType), env: ENV });
    expect(op(d, "GetCustomers")).toBeDefined();
  });

  it.each([
    ["charset=utf-16", "text/xml; charset=utf-16"],
    ["charset=utf8 (katı)", "text/xml; charset=utf8"],
    ["text/html", "text/html; charset=utf-8"],
    ["text/plain", "text/plain"],
  ])("içerik türü reddedilir: %s", async (_name, contentType) => {
    await expect(importWsdl({ wsdlUrl: WSDL_URL.href, fetchWsdl: fetchWith(contentType), env: ENV })).rejects.toMatchObject({ code: "invalid_content_type" });
  });

  it("başlık UTF-8 ama XML bildirimi başka kodlama: güvenli ayrıştırıcı reddeder", async () => {
    const body = buildWsdl().replace('encoding="utf-8"', 'encoding="ISO-8859-1"');
    await expect(importWsdl({ wsdlUrl: WSDL_URL.href, fetchWsdl: fetchWith("text/xml; charset=utf-8", body), env: ENV })).rejects.toMatchObject({ code: "invalid_xml" });
  });
});
