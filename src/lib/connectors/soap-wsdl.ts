import { parseSoapDocument, SoapXmlError } from "./soap-xml";
import { operationIsReadOnly } from "./soap-adapter";

/**
 * Sınırlı WSDL 1.1 keşfi (genel SOAP konnektörü için alan ön doldurma).
 *
 * DESTEKLENEN alt küme (bilinçli dar):
 * - Yalnızca WSDL 1.1 `wsdl:definitions`; SOAP 1.1 (`wsdl/soap/`) veya SOAP 1.2
 *   (`wsdl/soap12/`) bağlaması, HTTP taşıması, document/literal **wrapped**
 *   istek/yanıt operasyonları (giriş öğesinin yerel adı = operasyon adı).
 * - Yalnızca `operationIsReadOnly` geçen operasyonlar önerilir.
 * - Yanıt şeması: `wsdl:types` içindeki satır içi `xsd:schema` küresel öğeleri
 *   ve adlandırılmış/satır içi complexType (`sequence`/`all`). Kayıt yolu ancak
 *   tek ve belirsiz olmayan tekrarlı öğe yolu varsa çıkarılır; aksi halde
 *   `recordsPath: null` + gerekçe döner, kullanıcı elle girer (uydurma yok).
 *
 * REDDEDİLENLER (yok sayılmaz, tipli hata): WSDL 2.0, `wsdl:import`,
 * `xsd:import/include/redefine`, DTD/varlık (güvenli ayrıştırıcı), WS-Policy,
 * `soap:header`, rpc stili, encoded kullanım, çok parçalı ileti/MIME, MTOM/XOP,
 * bağlama sürümü uyuşmazlığı, köken dışı/HTTP/kimlikli/parçalı uç nokta,
 * `wsdl:required="true"` ile zorunlu kılınmış anlaşılmayan uzantılar.
 * Yinelenen küresel adlar (WSDL message/portType/binding/service/port, portType
 * ve bağlama operasyonları, XSD küresel öğe/tip) "son yazan kazanır" yerine
 * `duplicate_definition` ile; boş/geçersiz ad veya bozuk QName
 * `invalid_definition` ile reddedilir. Önerilen her operasyon için bağlamada
 * giriş ve çıkışta tam olarak bir geçerli `soap:body` ve tek anlamlı ileti
 * gövde parçası gerekir; aksi halde operasyon önerilmez (`invalid_binding`).
 * Ad çözümü her zaman namespace URI ile yapılır; önek yazımı önemsizdir.
 */

export const WSDL11_NS = "http://schemas.xmlsoap.org/wsdl/";
export const WSDL20_NS = "http://www.w3.org/ns/wsdl";
export const WSDL_SOAP11_NS = "http://schemas.xmlsoap.org/wsdl/soap/";
export const WSDL_SOAP12_NS = "http://schemas.xmlsoap.org/wsdl/soap12/";
export const XSD_NS = "http://www.w3.org/2001/XMLSchema";
export const SOAP_HTTP_TRANSPORT = "http://schemas.xmlsoap.org/soap/http";
const WSDL_MIME_NS = "http://schemas.xmlsoap.org/wsdl/mime/";
const POLICY_NAMESPACES = new Set([
  "http://schemas.xmlsoap.org/ws/2004/09/policy",
  "http://www.w3.org/ns/ws-policy",
  "http://www.w3.org/2006/07/ws-policy",
]);
const MTOM_NAMESPACES = new Set([
  "http://www.w3.org/2004/08/xop/include",
  "http://schemas.xmlsoap.org/ws/2004/09/policy/optimizedmimeserialization",
  "http://www.w3.org/2007/08/soap12-mtom-policy",
]);
const NCNAME = /^[A-Za-z_][A-Za-z0-9._-]{0,127}$/;
const MAX_RECORDS_PATH_DEPTH = 10;
const MAX_TYPE_DEPTH = 24;

export type WsdlErrorCode =
  | "invalid_url"
  | "host_not_allowed"
  | "fetch_failed"
  | "redirect_rejected"
  | "invalid_content_type"
  | "too_large"
  | "invalid_xml"
  | "not_wsdl11"
  | "unsupported_construct"
  | "endpoint_rejected"
  | "ambiguous_endpoint"
  | "selection_not_found"
  | "no_compatible_operation"
  | "duplicate_definition"
  | "invalid_definition";

/** Desteklenmeyen yapının sabit (WSDL'den türetilmeyen) etiketi. */
export type WsdlUnsupportedConstruct =
  | "wsdl20"
  | "wsdl_import"
  | "xsd_import"
  | "xsd_include"
  | "xsd_redefine"
  | "ws_policy"
  | "mtom_xop"
  | "mime_multipart"
  | "soap_header"
  | "rpc_style"
  | "encoded_use"
  | "multipart_message"
  | "non_http_transport"
  | "binding_version_mismatch"
  | "required_extension";

export class WsdlDiscoveryError extends Error {
  constructor(
    readonly code: WsdlErrorCode,
    message: string,
    readonly construct?: WsdlUnsupportedConstruct,
    readonly choices?: WsdlEndpointChoice[]
  ) {
    super(message);
    this.name = "WsdlDiscoveryError";
  }
}

export type RecordsPathReason = "no_repeated_element" | "multiple_repeated_elements" | "open_content" | "unresolved_type" | "choice_group" | "too_deep";

export interface WsdlOperation {
  operation: string;
  soapAction?: string;
  operationNamespace: string;
  responseElement: string;
  /** Yalnızca tek ve belirsiz olmayan yol varsa; aksi halde kullanıcı elle girer. */
  recordsPath: string | null;
  recordsPathReason?: RecordsPathReason;
  /** Şema `elementFormDefault="qualified"` değilse istek parametreleri adaptörle uyumsuz olabilir. */
  unqualifiedChildren?: boolean;
}

export type WsdlSkipReason = "write_operation" | "not_wrapped" | "one_way" | "invalid_soap_action" | "unsupported_namespace" | "unresolved_message" | "invalid_binding";

export interface WsdlEndpointChoice {
  service: string;
  port: string;
  soapVersion: "1.1" | "1.2";
}

export interface WsdlDiscovery {
  endpoint: WsdlEndpointChoice & { endpointUrl: string };
  operations: WsdlOperation[];
  skippedOperations: { operation: string; reason: WsdlSkipReason }[];
  /** SOAP dışı (ör. HTTP GET/POST) bağlamalı portlar: incelenmez, adla bildirilir. */
  skippedPorts: string[];
}

type QName = { ns: string | null; local: string };

/** xmldom eksik öznitelikte "" döndürür; eksik ile boş değeri ayırmak için hasAttribute kullanılır. */
function attr(element: Element, name: string): string | null {
  return element.hasAttribute(name) ? element.getAttribute(name) : null;
}

function children(node: Element, ns?: string, local?: string): Element[] {
  const result: Element[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType !== 1) continue;
    const element = child as Element;
    if (ns !== undefined && element.namespaceURI !== ns) continue;
    if (local !== undefined && element.localName !== local) continue;
    result.push(element);
  }
  return result;
}

function descendants(root: Element, visit: (element: Element) => void): void {
  const stack: Element[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    visit(node);
    for (const child of children(node)) stack.push(child);
  }
}

/** `önek:yerel` QName değerini öğenin kapsamındaki namespace URI ile çözer (önek yazımı önemsiz). */
function resolveQName(context: Element, value: string | null): QName | null {
  if (!value) return null;
  const parts = value.trim().split(":");
  if (parts.length > 2 || parts.some((part) => !NCNAME.test(part))) return null;
  const [prefix, local] = parts.length === 2 ? parts : [null, parts[0]];
  const ns = context.lookupNamespaceURI(prefix);
  if (prefix && !ns) return null;
  return { ns: ns ?? null, local };
}

const key = (q: QName) => `${q.ns ?? ""}\u0000${q.local}`;

function unsupported(construct: WsdlUnsupportedConstruct, message: string): never {
  throw new WsdlDiscoveryError("unsupported_construct", message, construct);
}

function invalid(message: string): never {
  throw new WsdlDiscoveryError("invalid_definition", message);
}

/** Zorunlu `name` özniteliği: boş/eksik/desteklenmeyen biçim belgeyi reddeder. */
function requireName(element: Element, what: string): string {
  const name = attr(element, "name");
  if (name === null || !NCNAME.test(name)) invalid(`${what} adı eksik veya geçersiz.`);
  return name;
}

/** Zorunlu QName referansı: eksik, bozuk veya bildirilmemiş önekli değer belgeyi reddeder. */
function requireQName(context: Element, attribute: string, what: string): QName {
  const qname = resolveQName(context, attr(context, attribute));
  if (!qname) invalid(`${what} QName referansı eksik veya bozuk.`);
  return qname;
}

/** Aynı sembol alanında ikinci tanım: "son yazan kazanır" yerine reddet. */
function addUnique<T>(map: Map<string, T>, qname: QName, value: T, what: string): void {
  const k = key(qname);
  if (map.has(k)) throw new WsdlDiscoveryError("duplicate_definition", `Yinelenen ${what} tanımı.`);
  map.set(k, value);
}

/** Bu keşfin anladığı WSDL/SOAP bağlama öğeleri; diğerleri `wsdl:required="true"` ise reddedilir. */
const UNDERSTOOD_SOAP_LOCALS = new Set(["binding", "operation", "body", "address", "fault", "header", "headerfault"]);
function understoodElement(ns: string, local: string): boolean {
  if (ns === WSDL11_NS || ns === XSD_NS) return true;
  return (ns === WSDL_SOAP11_NS || ns === WSDL_SOAP12_NS) && UNDERSTOOD_SOAP_LOCALS.has(local);
}

/** Belge genelinde desteklenmeyen yapıları reddeder (yok saymaz). */
function rejectUnsupportedConstructs(root: Element): void {
  descendants(root, (element) => {
    const ns = element.namespaceURI ?? "";
    const local = element.localName ?? "";
    if (ns === WSDL11_NS && local === "import") unsupported("wsdl_import", "Harici wsdl:import desteklenmez.");
    if (ns === XSD_NS && local === "import") unsupported("xsd_import", "xsd:import desteklenmez.");
    if (ns === XSD_NS && local === "include") unsupported("xsd_include", "xsd:include desteklenmez.");
    if (ns === XSD_NS && local === "redefine") unsupported("xsd_redefine", "xsd:redefine desteklenmez.");
    if (POLICY_NAMESPACES.has(ns)) unsupported("ws_policy", "WS-Policy desteklenmez.");
    if (MTOM_NAMESPACES.has(ns)) unsupported("mtom_xop", "MTOM/XOP desteklenmez.");
    if (element.hasAttributeNS(WSDL11_NS, "required") && !understoodElement(ns, local)) {
      const required = (element.getAttributeNS(WSDL11_NS, "required") ?? "").trim();
      if (required === "true" || required === "1") unsupported("required_extension", "Zorunlu (wsdl:required) desteklenmeyen WSDL uzantısı.");
    }
    for (let i = 0; i < element.attributes.length; i++) {
      const attributeNs = element.attributes.item(i)!.namespaceURI ?? "";
      if (POLICY_NAMESPACES.has(attributeNs)) unsupported("ws_policy", "WS-Policy desteklenmez.");
      if (MTOM_NAMESPACES.has(attributeNs)) unsupported("mtom_xop", "MTOM/XOP desteklenmez.");
    }
  });
}

interface SchemaIndex {
  elements: Map<string, { node: Element; qualified: boolean }>;
  types: Map<string, Element>;
}

function indexSchemas(definitions: Element): SchemaIndex {
  const elements: SchemaIndex["elements"] = new Map();
  const types: SchemaIndex["types"] = new Map();
  for (const typesNode of children(definitions, WSDL11_NS, "types")) {
    for (const schema of children(typesNode, XSD_NS, "schema")) {
      const tns = attr(schema, "targetNamespace") || null;
      const qualified = attr(schema, "elementFormDefault") === "qualified";
      for (const element of children(schema, XSD_NS, "element")) {
        addUnique(elements, { ns: tns, local: requireName(element, "XSD küresel öğe") }, { node: element, qualified }, "XSD küresel öğe");
      }
      // complexType ve simpleType aynı XSD tip sembol alanını paylaşır.
      for (const typeNode of [...children(schema, XSD_NS, "complexType"), ...children(schema, XSD_NS, "simpleType")]) {
        addUnique(types, { ns: tns, local: requireName(typeNode, "XSD küresel tip") }, typeNode, "XSD küresel tip");
      }
    }
  }
  return { elements, types };
}

const repeated = (element: Element) => {
  const max = attr(element, "maxOccurs");
  return max === "unbounded" || (max !== null && /^[0-9]+$/.test(max) && Number(max) > 1);
};

class PathProblem extends Error {
  constructor(readonly reason: RecordsPathReason) {
    super(reason);
  }
}

/**
 * Yanıt sarmalayıcı öğenin tipinden tekrarlı kayıt yollarını toplar. Bir yol
 * ilk tekrarlı öğede biter (içine inilmez). `choice`/`any` belirsizdir.
 */
function collectRepeatedPaths(element: Element, index: SchemaIndex, prefix: string[], depth: number, seen: Set<Element>): string[][] {
  if (depth > MAX_TYPE_DEPTH) throw new PathProblem("too_deep");
  const complex = complexTypeOf(element, index);
  if (complex === null) return [];
  if (seen.has(complex)) return [];
  const nextSeen = new Set(seen).add(complex);
  const paths: string[][] = [];
  const walkGroup = (group: Element) => {
    for (const particle of children(group)) {
      if (particle.namespaceURI !== XSD_NS) continue;
      const local = particle.localName;
      if (local === "any") throw new PathProblem("open_content");
      if (local === "choice") throw new PathProblem("choice_group");
      if (local === "sequence" || local === "all") {
        if (repeated(particle)) throw new PathProblem("choice_group");
        walkGroup(particle);
        continue;
      }
      if (local !== "element") continue;
      const target = particleTarget(particle, index);
      const path = [...prefix, target.name];
      if (path.length > MAX_RECORDS_PATH_DEPTH) throw new PathProblem("too_deep");
      if (repeated(particle)) paths.push(path);
      else paths.push(...collectRepeatedPaths(target.node, index, path, depth + 1, nextSeen));
    }
  };
  for (const child of children(complex)) {
    if (child.namespaceURI !== XSD_NS) continue;
    if (child.localName === "sequence" || child.localName === "all") walkGroup(child);
    else if (child.localName === "choice") throw new PathProblem("choice_group");
    else if (child.localName === "complexContent" || child.localName === "simpleContent" || child.localName === "anyAttribute") {
      throw new PathProblem("open_content");
    }
  }
  return paths;
}

function particleTarget(particle: Element, index: SchemaIndex): { name: string; node: Element } {
  const ref = attr(particle, "ref");
  if (ref) {
    const qname = resolveQName(particle, ref);
    const global = qname ? index.elements.get(key(qname)) : undefined;
    if (!qname || !global) throw new PathProblem("unresolved_type");
    return { name: qname.local, node: global.node };
  }
  const name = attr(particle, "name");
  if (!name || !NCNAME.test(name)) throw new PathProblem("unresolved_type");
  return { name, node: particle };
}

/** Öğenin complexType'ı; basit/yerleşik XSD tipi ise null. */
function complexTypeOf(element: Element, index: SchemaIndex): Element | null {
  const inline = children(element, XSD_NS, "complexType");
  if (inline.length > 1) throw new PathProblem("unresolved_type");
  if (inline.length === 1) return inline[0];
  const typeAttr = attr(element, "type");
  if (!typeAttr) {
    // Tipsiz öğe xsd:anyType'tır (açık içerik); yalnızca satır içi simpleType basit sayılır.
    if (children(element, XSD_NS, "simpleType").length === 1) return null;
    throw new PathProblem("open_content");
  }
  const qname = resolveQName(element, typeAttr);
  if (!qname) throw new PathProblem("unresolved_type");
  if (qname.ns === XSD_NS) return null;
  const named = index.types.get(key(qname));
  if (!named) throw new PathProblem("unresolved_type");
  return named.localName === "simpleType" ? null : named;
}

function inferRecordsPath(responseElement: Element, index: SchemaIndex): { recordsPath: string | null; reason?: RecordsPathReason } {
  try {
    const paths = collectRepeatedPaths(responseElement, index, [], 0, new Set());
    if (paths.length === 0) return { recordsPath: null, reason: "no_repeated_element" };
    if (paths.length > 1) return { recordsPath: null, reason: "multiple_repeated_elements" };
    return { recordsPath: paths[0].join(".") };
  } catch (err) {
    if (err instanceof PathProblem) return { recordsPath: null, reason: err.reason };
    throw err;
  }
}

function isAbsoluteNamespace(value: string | null): value is string {
  if (!value || value.length > 500) return false;
  try {
    return /^(https?|urn):$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** soap:address location: yalnızca HTTPS, kimliksiz, parçasız ve WSDL adresiyle AYNI köken. */
function validateEndpoint(location: string | null, wsdlUrl: URL): string {
  let url: URL;
  try {
    url = new URL(location ?? "");
  } catch {
    throw new WsdlDiscoveryError("endpoint_rejected", "Servis adresi geçerli bir URL değil.");
  }
  if (url.protocol !== "https:") throw new WsdlDiscoveryError("endpoint_rejected", "Servis adresi HTTPS olmalı.");
  if (url.username || url.password) throw new WsdlDiscoveryError("endpoint_rejected", "Servis adresi kimlik bilgisi içeremez.");
  if (url.hash || (location ?? "").includes("#")) throw new WsdlDiscoveryError("endpoint_rejected", "Servis adresi parça (#) içeremez.");
  if (url.origin !== wsdlUrl.origin) {
    throw new WsdlDiscoveryError("endpoint_rejected", "Servis adresi WSDL adresiyle aynı kökende (şema, host, port) olmalı.");
  }
  return url.href;
}

/** soap:body `parts`: null = iletinin tüm parçaları; dizi = adlandırılmış parçalar. */
interface BindingBody {
  parts: string[] | null;
}

interface BindingOperation {
  soapAction?: string;
  /** Tam olarak bir wsdl:input ve içinde tam olarak bir soap:body yoksa undefined. */
  input?: BindingBody;
  output?: BindingBody;
}

interface BindingInfo {
  soapVersion: "1.1" | "1.2";
  soapNs: string;
  portType: QName;
  operations: Map<string, BindingOperation>;
}

/** SOAP bağlamasını doğrular; desteklenmeyen kullanım tüm belgeyi reddeder. */
function readSoapBinding(binding: Element): BindingInfo | null {
  const soap11 = children(binding, WSDL_SOAP11_NS, "binding");
  const soap12 = children(binding, WSDL_SOAP12_NS, "binding");
  if (soap11.length + soap12.length === 0) return null;
  if (soap11.length > 0 && soap12.length > 0) unsupported("binding_version_mismatch", "Bağlama SOAP 1.1 ve 1.2 bağlama öğelerini karıştırıyor.");
  if (soap11.length + soap12.length > 1) invalid("Bağlama birden fazla soap:binding öğesi içeriyor.");
  const soapNs = soap11.length === 1 ? WSDL_SOAP11_NS : WSDL_SOAP12_NS;
  const soapBinding = (soap11[0] ?? soap12[0])!;
  if (attr(soapBinding, "transport") !== SOAP_HTTP_TRANSPORT) unsupported("non_http_transport", "Yalnızca SOAP/HTTP taşıması desteklenir.");
  const bindingStyle = attr(soapBinding, "style") ?? "document";
  if (bindingStyle !== "document") unsupported("rpc_style", "Yalnızca document stili desteklenir.");
  const portType = requireQName(binding, "type", "Bağlama portType");

  const operations: BindingInfo["operations"] = new Map();
  for (const operation of children(binding, WSDL11_NS, "operation")) {
    const name = requireName(operation, "Bağlama operasyonu");
    if (operations.has(name)) throw new WsdlDiscoveryError("duplicate_definition", "Bağlamada yinelenen operasyon adı (aşırı yükleme desteklenmez).");
    // Bağlama içinde başka SOAP sürümünün öğesi: sürüm uyuşmazlığı.
    descendants(operation, (element) => {
      const ns = element.namespaceURI ?? "";
      if ((ns === WSDL_SOAP11_NS || ns === WSDL_SOAP12_NS) && ns !== soapNs) {
        unsupported("binding_version_mismatch", "Bağlama farklı SOAP sürümlerini karıştırıyor.");
      }
      if (ns === WSDL_MIME_NS) unsupported("mime_multipart", "MIME/çok parçalı bağlama desteklenmez.");
      if (ns === soapNs && (element.localName === "header" || element.localName === "headerfault")) {
        unsupported("soap_header", "SOAP başlık gereksinimi (soap:header) desteklenmez.");
      }
      if (ns === soapNs && element.localName === "body") {
        const use = attr(element, "use") ?? "literal";
        if (use !== "literal" || element.hasAttribute("encodingStyle")) unsupported("encoded_use", "Yalnızca literal kullanım desteklenir.");
        const parts = attr(element, "parts");
        if (parts !== null && parts.trim().split(/\s+/).length > 1) unsupported("multipart_message", "Çok parçalı gövde desteklenmez.");
      }
    });
    const soapOperation = children(operation, soapNs, "operation");
    if (soapOperation.length > 1) invalid("Operasyon birden fazla soap:operation içeriyor.");
    const style = (soapOperation[0] ? attr(soapOperation[0], "style") : null) ?? bindingStyle;
    if (style !== "document") unsupported("rpc_style", "Yalnızca document stili desteklenir.");
    const soapAction = (soapOperation[0] ? attr(soapOperation[0], "soapAction") : null) ?? undefined;
    const body = (direction: "input" | "output"): BindingBody | undefined => {
      const messages = children(operation, WSDL11_NS, direction);
      if (messages.length !== 1) return undefined;
      const bodies = children(messages[0], soapNs, "body");
      if (bodies.length !== 1) return undefined;
      const parts = attr(bodies[0], "parts");
      return { parts: parts === null ? null : parts.trim() === "" ? [] : parts.trim().split(/\s+/) };
    };
    operations.set(name, { soapAction: soapAction === "" ? undefined : soapAction, input: body("input"), output: body("output") });
  }
  return { soapVersion: soapNs === WSDL_SOAP11_NS ? "1.1" : "1.2", soapNs, portType, operations };
}

/**
 * İletinin tek `element` parçası. Birden fazla parça çok parçalıdır (red);
 * yalnızca `type` parçası document/literal wrapped değildir (null). Hem
 * `element` hem `type`, ikisi de yok, adsız parça veya bozuk QName reddedilir.
 */
function singlePartElement(message: Element | undefined): { part: string; element: QName } | "multipart" | null {
  if (!message) return null;
  const parts = children(message, WSDL11_NS, "part");
  if (parts.length > 1) return "multipart";
  if (parts.length !== 1) return null;
  const part = parts[0];
  const partName = requireName(part, "İleti parçası");
  const hasElement = part.hasAttribute("element");
  const hasType = part.hasAttribute("type");
  if (hasElement === hasType) invalid("İleti parçası tam olarak bir element veya type içermeli.");
  if (hasType) return null;
  return { part: partName, element: requireQName(part, "element", "İleti parçası element") };
}

/** soap:body yalnızca iletinin tek parçasını (veya parts belirtilmeden tümünü) taşımalı. */
const bodyCarriesPart = (body: BindingBody, part: string) => body.parts === null || (body.parts.length === 1 && body.parts[0] === part);

/**
 * Saf keşif: WSDL baytlarını güvenli ayrıştırıcıyla okur, desteklenmeyen
 * yapıları reddeder ve tek (veya açıkça seçilmiş) SOAP uç noktası için okuma
 * operasyonlarını döndürür. Ağ erişimi yoktur.
 */
export function discoverWsdl(bytes: Uint8Array, wsdlUrl: URL, selection: { service?: string; port?: string } = {}): WsdlDiscovery {
  let root: Element;
  try {
    root = parseSoapDocument(bytes);
  } catch (err) {
    if (err instanceof SoapXmlError) throw new WsdlDiscoveryError("invalid_xml", "WSDL güvenli XML kurallarını karşılamıyor.");
    throw err;
  }
  if (root.namespaceURI === WSDL20_NS) unsupported("wsdl20", "WSDL 2.0 desteklenmez.");
  if (root.namespaceURI !== WSDL11_NS || root.localName !== "definitions") {
    throw new WsdlDiscoveryError("not_wsdl11", "Belge bir WSDL 1.1 definitions öğesi değil.");
  }
  rejectUnsupportedConstructs(root);
  const tns = attr(root, "targetNamespace") || null;
  const index = indexSchemas(root);
  const byName = (local: string) => {
    const map = new Map<string, Element>();
    for (const element of children(root, WSDL11_NS, local)) {
      addUnique(map, { ns: tns, local: requireName(element, `wsdl:${local}`) }, element, `wsdl:${local}`);
    }
    return map;
  };
  const messages = byName("message");
  const portTypes = byName("portType");
  const bindings = byName("binding");

  // Tüm SOAP bağlamaları kullanılsın ya da kullanılmasın doğrulanır (reddetme yok saymaktan önce gelir).
  const bindingInfo = new Map<string, BindingInfo | null>();
  for (const [bindingKey, binding] of bindings) bindingInfo.set(bindingKey, readSoapBinding(binding));

  const compatible: (WsdlEndpointChoice & { location: string | null; binding: BindingInfo })[] = [];
  const skippedPorts: string[] = [];
  const serviceNames = new Set<string>();
  // WSDL 1.1: port adı belgedeki tüm portlar arasında benzersizdir.
  const portNames = new Set<string>();
  for (const service of children(root, WSDL11_NS, "service")) {
    const serviceName = requireName(service, "wsdl:service");
    if (serviceNames.has(serviceName)) throw new WsdlDiscoveryError("duplicate_definition", "Yinelenen wsdl:service adı.");
    serviceNames.add(serviceName);
    for (const port of children(service, WSDL11_NS, "port")) {
      const portName = requireName(port, "wsdl:port");
      if (portNames.has(portName)) throw new WsdlDiscoveryError("duplicate_definition", "Yinelenen wsdl:port adı.");
      portNames.add(portName);
      const bindingRef = requireQName(port, "binding", "Port binding");
      if (!bindingInfo.has(key(bindingRef))) invalid("Portun bağlaması WSDL'de tanımlı değil.");
      const info = bindingInfo.get(key(bindingRef));
      const addresses11 = children(port, WSDL_SOAP11_NS, "address");
      const addresses12 = children(port, WSDL_SOAP12_NS, "address");
      if (!info) {
        if (addresses11.length + addresses12.length > 0) unsupported("binding_version_mismatch", "SOAP adresli port SOAP bağlamasına bağlı değil.");
        skippedPorts.push(`${serviceName}/${portName}`.slice(0, 200));
        continue;
      }
      const addresses = info.soapVersion === "1.1" ? addresses11 : addresses12;
      const others = info.soapVersion === "1.1" ? addresses12 : addresses11;
      if (others.length > 0 || addresses.length !== 1) unsupported("binding_version_mismatch", "Port adresi bağlamanın SOAP sürümüyle uyuşmuyor.");
      compatible.push({ service: serviceName, port: portName, soapVersion: info.soapVersion, location: attr(addresses[0], "location"), binding: info });
    }
  }
  if (compatible.length === 0) throw new WsdlDiscoveryError("no_compatible_operation", "WSDL'de SOAP 1.1/1.2 uç noktası yok.");

  const choices = compatible.map(({ service, port, soapVersion }) => ({ service, port, soapVersion }));
  let chosen = compatible;
  if (selection.service !== undefined || selection.port !== undefined) {
    chosen = compatible.filter((c) => c.service === selection.service && c.port === selection.port);
    if (chosen.length === 0) throw new WsdlDiscoveryError("selection_not_found", "Seçilen servis/port WSDL'de uyumlu değil.", undefined, choices);
  }
  if (chosen.length > 1) {
    throw new WsdlDiscoveryError("ambiguous_endpoint", "WSDL birden fazla uyumlu servis/port içeriyor; açık seçim gerekli.", undefined, choices);
  }
  const target = chosen[0];
  const endpointUrl = validateEndpoint(target.location, wsdlUrl);
  const portType = portTypes.get(key(target.binding.portType));
  if (!portType) throw new WsdlDiscoveryError("not_wsdl11", "Bağlamanın portType'ı bulunamadı.");

  const operations: WsdlOperation[] = [];
  const skippedOperations: WsdlDiscovery["skippedOperations"] = [];
  const portTypeOperationNames = new Set<string>();
  for (const operation of children(portType, WSDL11_NS, "operation")) {
    const name = requireName(operation, "portType operasyonu");
    if (portTypeOperationNames.has(name)) throw new WsdlDiscoveryError("duplicate_definition", "portType içinde yinelenen operasyon adı (aşırı yükleme desteklenmez).");
    portTypeOperationNames.add(name);
  }
  for (const operation of children(portType, WSDL11_NS, "operation")) {
    const name = attr(operation, "name")!;
    const skip = (reason: WsdlSkipReason) => skippedOperations.push({ operation: name.slice(0, 128), reason });
    if (!operationIsReadOnly(name)) { skip("write_operation"); continue; }
    const inputs = children(operation, WSDL11_NS, "input");
    const outputs = children(operation, WSDL11_NS, "output");
    if (inputs.length > 1 || outputs.length > 1) invalid("portType operasyonu birden fazla input/output içeriyor.");
    const [input] = inputs;
    const [output] = outputs;
    if (!input || !output) { skip("one_way"); continue; }
    const inputElement = singlePartElement(messages.get(key(requireQName(input, "message", "Operasyon input message"))));
    const outputElement = singlePartElement(messages.get(key(requireQName(output, "message", "Operasyon output message"))));
    if (inputElement === "multipart" || outputElement === "multipart") unsupported("multipart_message", "Çok parçalı ileti desteklenmez.");
    if (!inputElement || !outputElement) { skip("unresolved_message"); continue; }
    if (inputElement.element.local !== name) { skip("not_wrapped"); continue; }
    if (!isAbsoluteNamespace(inputElement.element.ns)) { skip("unsupported_namespace"); continue; }
    const binding = target.binding.operations.get(name);
    if (!binding) { skip("unresolved_message"); continue; }
    if (!binding.input || !binding.output || !bodyCarriesPart(binding.input, inputElement.part) || !bodyCarriesPart(binding.output, outputElement.part)) {
      skip("invalid_binding");
      continue;
    }
    if (binding.soapAction !== undefined && (binding.soapAction.length > 500 || /["\r\n\u0000-\u001F\u007F]/.test(binding.soapAction))) {
      skip("invalid_soap_action");
      continue;
    }
    const inputDeclaration = index.elements.get(key(inputElement.element));
    const outputDeclaration = index.elements.get(key(outputElement.element));
    if (!inputDeclaration || !outputDeclaration) { skip("unresolved_message"); continue; }
    const inferred = inferRecordsPath(outputDeclaration.node, index);
    operations.push({
      operation: name,
      ...(binding.soapAction !== undefined ? { soapAction: binding.soapAction } : {}),
      operationNamespace: inputElement.element.ns,
      responseElement: outputElement.element.local,
      recordsPath: inferred.recordsPath,
      ...(inferred.reason ? { recordsPathReason: inferred.reason } : {}),
      ...(inputDeclaration.qualified ? {} : { unqualifiedChildren: true }),
    });
  }
  if (operations.length === 0) {
    throw new WsdlDiscoveryError("no_compatible_operation", "Seçilen uç noktada uyumlu (document/literal wrapped, salt-okunur) operasyon yok.");
  }
  return {
    endpoint: { service: target.service, port: target.port, soapVersion: target.soapVersion, endpointUrl },
    operations,
    skippedOperations,
    skippedPorts,
  };
}
