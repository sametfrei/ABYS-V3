import { DOMParser } from "@xmldom/xmldom";

/**
 * SOAP yanıtı için dar, fail-closed XML okuma katmanı.
 *
 * Genel amaçlı bir XML parser DEĞİLDİR: mevcut `@xmldom/xmldom` ayrıştırıcısı
 * yalnızca ön taramadan geçen, beklenen biçimdeki SOAP zarfları için kullanılır.
 *
 * Ön tarama (ayrıştırmadan önce, ham metin üzerinde) reddeder:
 * - UTF-8 dışı kodlama / bozuk UTF-8 / UTF-16 BOM / XML 1.0 dışı karakterler
 * - DOCTYPE, ENTITY ve tüm `<!` yapıları (yorum, CDATA dahil)
 * - işleme talimatları (`<?`); yalnızca belgenin başındaki
 *   `<?xml version="1.0" encoding="utf-8"?>` bildirimi kabul edilir
 * - beş önceden tanımlı varlık ve sayısal karakter referansı dışındaki her
 *   `&…;` referansı. Bu referanslar tek karaktere çözülür, genişleme yoktur;
 *   DTD reddedildiği için "billion laughs" türü genişleme mümkün değildir.
 *
 * Ayrıştırıcının her uyarı/hata/ölümcül hatası reddedilir (xmldom bazı bozuk
 * belgeleri yalnızca uyarıyla kabul eder). DOM üzerinde derinlik, düğüm ve
 * metin sınırları, tanımsız namespace önekleri ve SOAP 1.1/1.2 zarf biçimi
 * (namespaceURI ile) kesin olarak denetlenir. Fault hiçbir zaman kayıt olarak
 * döndürülmez.
 */

export const SOAP11_ENVELOPE_NS = "http://schemas.xmlsoap.org/soap/envelope/";
export const SOAP12_ENVELOPE_NS = "http://www.w3.org/2003/05/soap-envelope";
const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

export type SoapVersion = "1.1" | "1.2";

export const SOAP_XML_LIMITS = {
  maxBytes: 2 * 1024 * 1024,
  maxDepth: 32,
  maxNodes: 20_000,
  maxTextLength: 16_384,
  maxAttributes: 32,
} as const;

export class SoapXmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SoapXmlError";
  }
}

/** Sunucunun döndürdüğü SOAP Fault. Kayıt değildir; senkron başarısız sayılır. */
export class SoapFaultError extends Error {
  constructor(
    readonly faultCode: string,
    readonly faultString: string
  ) {
    super(`SOAP Fault: ${faultCode} — ${faultString}`);
    this.name = "SoapFaultError";
  }
}

const FORBIDDEN_NAMES = new Set(["__proto__", "constructor", "prototype"]);
const INVALID_XML_CHAR = /[^\u0009\u000A\u000D -퟿-�\u{10000}-\u{10FFFF}]/u;
const XML_DECLARATION = /^<\?xml\s+version\s*=\s*(["'])1\.0\1(?:\s+encoding\s*=\s*(["'])([A-Za-z0-9._-]+)\2)?(?:\s+standalone\s*=\s*(["'])(?:yes|no)\4)?\s*\?>/;

function isValidXmlCodePoint(cp: number): boolean {
  return (
    cp === 0x9 || cp === 0xa || cp === 0xd ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff)
  );
}

/** Ham baytları UTF-8 metne çevirir ve ayrıştırıcıya gitmeden önce yasak yapıları reddeder. */
export function prescanSoapXml(bytes: Uint8Array): string {
  if (bytes.byteLength > SOAP_XML_LIMITS.maxBytes) {
    throw new SoapXmlError("SOAP yanıtı 2MB sınırını aşıyor.");
  }
  if (bytes.byteLength === 0) throw new SoapXmlError("SOAP yanıtı boş.");
  let offset = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) offset = 3;
  else if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe)) {
    throw new SoapXmlError("Yalnızca UTF-8 kodlu SOAP yanıtı kabul edilir.");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(offset));
  } catch {
    throw new SoapXmlError("SOAP yanıtı geçerli UTF-8 değil.");
  }
  if (INVALID_XML_CHAR.test(text)) throw new SoapXmlError("SOAP yanıtı XML 1.0 dışı karakter içeriyor.");

  let body = text;
  if (body.startsWith("<?xml")) {
    const declaration = XML_DECLARATION.exec(body);
    if (!declaration) throw new SoapXmlError("XML bildirimi geçersiz.");
    const encoding = declaration[3];
    if (encoding !== undefined && encoding.toLowerCase() !== "utf-8") {
      throw new SoapXmlError("Yalnızca UTF-8 kodlu SOAP yanıtı kabul edilir.");
    }
    body = body.slice(declaration[0].length);
  }
  if (body.includes("<!")) {
    throw new SoapXmlError("SOAP yanıtında DOCTYPE, ENTITY, yorum veya CDATA kabul edilmez.");
  }
  if (body.includes("<?")) throw new SoapXmlError("SOAP yanıtında işleme talimatı kabul edilmez.");
  for (let index = body.indexOf("&"); index !== -1; index = body.indexOf("&", index + 1)) {
    const end = body.indexOf(";", index);
    const ref = end === -1 || end - index > 12 ? null : body.slice(index + 1, end);
    if (ref === null) throw new SoapXmlError("SOAP yanıtında geçersiz varlık referansı.");
    if (["lt", "gt", "amp", "quot", "apos"].includes(ref)) continue;
    const numeric = /^#(?:([0-9]{1,7})|x([0-9A-Fa-f]{1,6}))$/.exec(ref);
    if (!numeric) throw new SoapXmlError("SOAP yanıtında tanımsız varlık referansı kabul edilmez.");
    const cp = numeric[1] !== undefined ? Number(numeric[1]) : parseInt(numeric[2], 16);
    if (!isValidXmlCodePoint(cp)) throw new SoapXmlError("SOAP yanıtında geçersiz karakter referansı.");
  }
  return body;
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/** xmldom'u fail-closed modda çalıştırır; tek kök ve DOM sınırlarını doğrular. */
export function parseSoapDocument(bytes: Uint8Array): Element {
  const text = prescanSoapXml(bytes);
  const problems: string[] = [];
  let document: Document;
  try {
    document = new DOMParser({
      locator: {},
      errorHandler: {
        warning: (message: string) => problems.push(message),
        error: (message: string) => problems.push(message),
        fatalError: (message: string) => problems.push(message),
      },
    }).parseFromString(text, "text/xml") as unknown as Document;
  } catch {
    throw new SoapXmlError("SOAP yanıtı geçerli XML değil.");
  }
  if (problems.length > 0) throw new SoapXmlError("SOAP yanıtı geçerli XML değil.");
  const root = document?.documentElement;
  if (!root) throw new SoapXmlError("SOAP yanıtında kök öğe yok.");

  for (let node = document.firstChild; node; node = node.nextSibling) {
    if (node === root) continue;
    if (node.nodeType === TEXT_NODE && (node.nodeValue ?? "").trim() === "") continue;
    throw new SoapXmlError("SOAP yanıtında kök öğe dışında içerik var.");
  }

  // Yinelemeli değil, açık yığınla dolaşılır: derinlik/düğüm/metin sınırları.
  let nodes = 0;
  const stack: { node: Element; depth: number }[] = [{ node: root, depth: 1 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    nodes += 1;
    if (nodes > SOAP_XML_LIMITS.maxNodes) throw new SoapXmlError("SOAP yanıtı düğüm sınırını aşıyor.");
    if (depth > SOAP_XML_LIMITS.maxDepth) throw new SoapXmlError("SOAP yanıtı derinlik sınırını aşıyor.");
    if (FORBIDDEN_NAMES.has(node.localName ?? "")) throw new SoapXmlError("SOAP yanıtında izin verilmeyen öğe adı.");
    if (node.prefix && !node.namespaceURI) throw new SoapXmlError(`Tanımsız namespace öneki: ${node.prefix}`);
    if (node.attributes.length > SOAP_XML_LIMITS.maxAttributes) {
      throw new SoapXmlError("SOAP yanıtı öznitelik sınırını aşıyor.");
    }
    for (let i = 0; i < node.attributes.length; i++) {
      const attribute = node.attributes.item(i)!;
      if (attribute.prefix && attribute.prefix !== "xmlns" && !attribute.namespaceURI) {
        throw new SoapXmlError(`Tanımsız namespace öneki: ${attribute.prefix}`);
      }
      if (FORBIDDEN_NAMES.has(attribute.localName ?? "")) throw new SoapXmlError("SOAP yanıtında izin verilmeyen öznitelik adı.");
      if (attribute.value.length > SOAP_XML_LIMITS.maxTextLength) throw new SoapXmlError("SOAP yanıtı metin sınırını aşıyor.");
    }
    let hasElementChild = false;
    let hasText = false;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === ELEMENT_NODE) {
        hasElementChild = true;
        stack.push({ node: child as Element, depth: depth + 1 });
      } else if (child.nodeType === TEXT_NODE) {
        const value = child.nodeValue ?? "";
        if (value.length > SOAP_XML_LIMITS.maxTextLength) throw new SoapXmlError("SOAP yanıtı metin sınırını aşıyor.");
        if (value.trim() !== "") hasText = true;
      } else {
        throw new SoapXmlError("SOAP yanıtında beklenmeyen düğüm türü.");
      }
    }
    if (hasElementChild && hasText) throw new SoapXmlError("SOAP yanıtında karışık içerik kabul edilmez.");
  }
  return root;
}

function elementChildren(node: Element): Element[] {
  const result: Element[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === ELEMENT_NODE) result.push(child as Element);
  }
  return result;
}

function leafText(node: Element): string {
  return (node.textContent ?? "").trim();
}

function sanitize(value: string, max = 200): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, " ").trim().slice(0, max) || "(boş)";
}

function soapNamespace(version: SoapVersion): string {
  return version === "1.1" ? SOAP11_ENVELOPE_NS : SOAP12_ENVELOPE_NS;
}

function parseFault(fault: Element, ns: string, version: SoapVersion): SoapFaultError {
  const children = elementChildren(fault);
  const one = (predicate: (element: Element) => boolean, label: string): Element => {
    const matches = children.filter(predicate);
    if (matches.length !== 1) throw new SoapXmlError(`SOAP Fault biçimi geçersiz (${label}).`);
    return matches[0];
  };
  if (version === "1.1") {
    // SOAP 1.1: faultcode/faultstring niteliksiz (namespace'siz) öğelerdir.
    const code = one((e) => e.localName === "faultcode" && !e.namespaceURI, "faultcode");
    const text = one((e) => e.localName === "faultstring" && !e.namespaceURI, "faultstring");
    return new SoapFaultError(sanitize(leafText(code), 100), sanitize(leafText(text)));
  }
  const code = one((e) => e.localName === "Code" && e.namespaceURI === ns, "Code");
  const values = elementChildren(code).filter((e) => e.localName === "Value" && e.namespaceURI === ns);
  if (values.length !== 1) throw new SoapXmlError("SOAP Fault biçimi geçersiz (Code/Value).");
  const reason = one((e) => e.localName === "Reason" && e.namespaceURI === ns, "Reason");
  const texts = elementChildren(reason).filter((e) => e.localName === "Text" && e.namespaceURI === ns);
  if (texts.length === 0) throw new SoapXmlError("SOAP Fault biçimi geçersiz (Reason/Text).");
  return new SoapFaultError(sanitize(leafText(values[0]), 100), sanitize(leafText(texts[0])));
}

export type SoapBodyResult = { kind: "response"; response: Element } | { kind: "fault"; fault: SoapFaultError };

/**
 * SOAP zarf biçimini kesin denetler: kök `Envelope` (beklenen sürümün
 * namespace'i), isteğe bağlı tek `Header`, ardından tam bir `Body`; Body içinde
 * tam bir öğe: operasyon yanıtı veya Fault.
 */
export function readSoapBody(root: Element, version: SoapVersion): SoapBodyResult {
  const ns = soapNamespace(version);
  if (root.localName !== "Envelope") throw new SoapXmlError("SOAP yanıt kökü Envelope değil.");
  if (root.namespaceURI !== ns) {
    const other = root.namespaceURI === soapNamespace(version === "1.1" ? "1.2" : "1.1");
    throw new SoapXmlError(other ? "SOAP sürümü yapılandırmayla uyuşmuyor." : "SOAP Envelope namespace'i geçersiz.");
  }
  const parts = elementChildren(root);
  for (const part of parts) {
    if (part.namespaceURI !== ns || (part.localName !== "Header" && part.localName !== "Body")) {
      throw new SoapXmlError("SOAP Envelope içinde beklenmeyen öğe var.");
    }
  }
  const headers = parts.filter((part) => part.localName === "Header");
  const bodies = parts.filter((part) => part.localName === "Body");
  if (headers.length > 1) throw new SoapXmlError("SOAP Envelope birden fazla Header içeriyor.");
  if (bodies.length !== 1) throw new SoapXmlError("SOAP Envelope tam olarak bir Body içermeli.");
  if (headers.length === 1 && parts[0] !== headers[0]) throw new SoapXmlError("SOAP Header, Body'den önce gelmeli.");
  if (parts[parts.length - 1] !== bodies[0]) throw new SoapXmlError("SOAP Body son öğe olmalı.");

  const content = elementChildren(bodies[0]);
  if (content.length !== 1) throw new SoapXmlError("SOAP Body tam olarak bir yanıt öğesi içermeli.");
  const [only] = content;
  if (only.localName === "Fault" && only.namespaceURI === ns) {
    return { kind: "fault", fault: parseFault(only, ns, version) };
  }
  if (only.namespaceURI === ns) throw new SoapXmlError("SOAP Body içinde beklenmeyen zarf öğesi var.");
  return { kind: "response", response: only };
}

type Plain = string | null | { [key: string]: Plain | Plain[] };

/** Kayıt öğesini düz nesneye çevirir: yaprak → metin, xsi:nil → null, öznitelik → `@ad`. */
export function elementToPlain(element: Element): Plain {
  const children = elementChildren(element);
  const attributes: [string, string][] = [];
  let nil = false;
  for (let i = 0; i < element.attributes.length; i++) {
    const attribute = element.attributes.item(i)!;
    if (attribute.namespaceURI === XMLNS_NS || attribute.name === "xmlns" || attribute.prefix === "xmlns") continue;
    if (attribute.namespaceURI === XSI_NS) {
      if (attribute.localName === "nil" && (attribute.value === "true" || attribute.value === "1")) nil = true;
      continue;
    }
    attributes.push([`@${attribute.localName}`, attribute.value]);
  }
  if (children.length === 0 && attributes.length === 0) return nil ? null : leafText(element);
  const result: { [key: string]: Plain | Plain[] } = Object.create(null);
  for (const [name, value] of attributes) result[name] = value;
  if (children.length === 0) result["#text"] = nil ? null : leafText(element);
  for (const child of children) {
    const key = child.localName ?? "";
    const value = elementToPlain(child);
    const existing = result[key];
    if (existing === undefined) result[key] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else result[key] = [existing, value];
  }
  return result;
}

/**
 * `recordsPath` (yanıt öğesinin altındaki yerel ad yolu, ör. `Customers.Customer`)
 * ile kayıt öğelerini seçer. Yanıt öğesinin adı `responseElement` ile birebir
 * eşleşmelidir; ara öğeler en fazla bir kez bulunmalıdır (belirsiz yapı reddedilir);
 * son seviye sıfır veya daha fazla kayıt olabilir.
 */
export function selectSoapRecords(response: Element, responseElement: string, recordsPath: string): Element[] {
  if (response.localName !== responseElement) {
    throw new SoapXmlError(`Beklenen yanıt öğesi '${responseElement}', gelen '${sanitize(response.localName ?? "", 80)}'.`);
  }
  const segments = recordsPath.split(".");
  let current = response;
  for (let i = 0; i < segments.length - 1; i++) {
    const matches = elementChildren(current).filter((child) => child.localName === segments[i]);
    if (matches.length === 0) return [];
    if (matches.length > 1) throw new SoapXmlError(`SOAP yanıtında '${segments[i]}' öğesi birden fazla; yapı belirsiz.`);
    current = matches[0];
  }
  const last = segments[segments.length - 1];
  return elementChildren(current).filter((child) => child.localName === last);
}

/**
 * Yanıt öğesinin altındaki tek bir yaprak öğeyi okur (ör. sayfalama imleci
 * `Paging.NextCursor`). Öğe veya ara öğelerden biri yoksa `{ found: false }`
 * döner; çağıran bunu "son sayfa" ile karıştırmamalıdır. Öğe var ama boş veya
 * `xsi:nil` ise `{ found: true, text: null }`. Aynı adlı birden fazla öğe veya
 * yaprak yerine yapı fail-closed reddedilir.
 */
export type SoapLeaf = { found: false } | { found: true; text: string | null };

export function selectSoapLeaf(response: Element, path: string): SoapLeaf {
  let current = response;
  for (const segment of path.split(".")) {
    const matches = elementChildren(current).filter((child) => child.localName === segment);
    if (matches.length === 0) return { found: false };
    if (matches.length > 1) throw new SoapXmlError(`SOAP yanıtında '${sanitize(segment, 80)}' öğesi birden fazla; yapı belirsiz.`);
    current = matches[0];
  }
  if (elementChildren(current).length > 0) {
    throw new SoapXmlError(`SOAP yanıtında '${sanitize(path, 120)}' metin değil, yapı içeriyor.`);
  }
  for (let i = 0; i < current.attributes.length; i++) {
    const attribute = current.attributes.item(i)!;
    if (attribute.namespaceURI === XSI_NS && attribute.localName === "nil" && (attribute.value === "true" || attribute.value === "1")) {
      return { found: true, text: null };
    }
  }
  const text = leafText(current);
  return { found: true, text: text.length > 0 ? text : null };
}
