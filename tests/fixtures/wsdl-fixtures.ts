/**
 * Statik, sentetik WSDL 1.1 fikstürleri (ağ yok). Önekler ve SOAP sürümü
 * değiştirilebilir; böylece ad çözümünün önek yazımına değil namespace URI'ye
 * dayandığı doğrulanır.
 */
export const NS = {
  wsdl: "http://schemas.xmlsoap.org/wsdl/",
  soap11: "http://schemas.xmlsoap.org/wsdl/soap/",
  soap12: "http://schemas.xmlsoap.org/wsdl/soap12/",
  xs: "http://www.w3.org/2001/XMLSchema",
  tns: "urn:erp:customers",
};

export interface FixtureOptions {
  soap?: "1.1" | "1.2";
  /** Boş dize = varsayılan namespace (yalnızca wsdl için). */
  prefixes?: { wsdl?: string; soap?: string; xs?: string; tns?: string };
  address?: string;
  operations?: string[];
  extraSchema?: string;
  extraBindingOperation?: string;
  extraDefinitions?: string;
  elementFormDefault?: string | null;
  bindingStyle?: string;
}

const q = (prefix: string, local: string) => (prefix ? `${prefix}:${local}` : local);

export const DEFAULT_OPERATIONS = ["GetCustomers", "ListOrders", "GetStatus", "DeleteCustomer"];

export function buildWsdl(options: FixtureOptions = {}): string {
  const p = { wsdl: "wsdl", soap: "soap", xs: "xs", tns: "tns", ...options.prefixes };
  const soapNs = options.soap === "1.2" ? NS.soap12 : NS.soap11;
  const ops = options.operations ?? DEFAULT_OPERATIONS;
  const w = (local: string) => q(p.wsdl, local);
  const s = (local: string) => q(p.soap, local);
  const x = (local: string) => q(p.xs, local);
  const t = (local: string) => q(p.tns, local);
  const efd = options.elementFormDefault === undefined ? ' elementFormDefault="qualified"' : options.elementFormDefault === null ? "" : ` elementFormDefault="${options.elementFormDefault}"`;
  const schema =
    `<${x("schema")} targetNamespace="${NS.tns}"${efd}>` +
    `<${x("element")} name="GetCustomers"><${x("complexType")}><${x("sequence")}><${x("element")} name="Status" type="${x("string")}" minOccurs="0"/></${x("sequence")}></${x("complexType")}></${x("element")}>` +
    `<${x("element")} name="GetCustomersResponse"><${x("complexType")}><${x("sequence")}><${x("element")} name="Customers"><${x("complexType")}><${x("sequence")}>` +
    `<${x("element")} name="Customer" type="${t("Customer")}" minOccurs="0" maxOccurs="unbounded"/></${x("sequence")}></${x("complexType")}></${x("element")}></${x("sequence")}></${x("complexType")}></${x("element")}>` +
    `<${x("complexType")} name="Customer"><${x("sequence")}><${x("element")} name="Name" type="${x("string")}"/></${x("sequence")}><${x("attribute")} name="id" type="${x("string")}"/></${x("complexType")}>` +
    `<${x("element")} name="ListOrders"><${x("complexType")}><${x("sequence")}/></${x("complexType")}></${x("element")}>` +
    `<${x("element")} name="ListOrdersResponse" type="${t("OrderList")}"/>` +
    `<${x("complexType")} name="OrderList"><${x("sequence")}><${x("element")} ref="${t("Order")}" maxOccurs="unbounded"/></${x("sequence")}></${x("complexType")}>` +
    `<${x("element")} name="Order"><${x("complexType")}><${x("sequence")}><${x("element")} name="No" type="${x("string")}"/></${x("sequence")}></${x("complexType")}></${x("element")}>` +
    `<${x("element")} name="GetStatus"><${x("complexType")}><${x("sequence")}/></${x("complexType")}></${x("element")}>` +
    `<${x("element")} name="GetStatusResponse"><${x("complexType")}><${x("sequence")}><${x("element")} name="Status" type="${x("string")}"/></${x("sequence")}></${x("complexType")}></${x("element")}>` +
    `<${x("element")} name="DeleteCustomer"><${x("complexType")}><${x("sequence")}><${x("element")} name="Id" type="${x("string")}"/></${x("sequence")}></${x("complexType")}></${x("element")}>` +
    `<${x("element")} name="DeleteCustomerResponse"><${x("complexType")}><${x("sequence")}/></${x("complexType")}></${x("element")}>` +
    (options.extraSchema ?? "") +
    `</${x("schema")}>`;
  const messages = ops
    .map(
      (op) =>
        `<${w("message")} name="${op}In"><${w("part")} name="parameters" element="${t(op)}"/></${w("message")}>` +
        `<${w("message")} name="${op}Out"><${w("part")} name="parameters" element="${t(`${op}Response`)}"/></${w("message")}>`
    )
    .join("");
  const portType =
    `<${w("portType")} name="CustomerPortType">` +
    ops.map((op) => `<${w("operation")} name="${op}"><${w("input")} message="${t(`${op}In`)}"/><${w("output")} message="${t(`${op}Out`)}"/></${w("operation")}>`).join("") +
    `</${w("portType")}>`;
  const binding =
    `<${w("binding")} name="CustomerBinding" type="${t("CustomerPortType")}">` +
    `<${s("binding")} transport="http://schemas.xmlsoap.org/soap/http" style="${options.bindingStyle ?? "document"}"/>` +
    ops
      .map(
        (op) =>
          `<${w("operation")} name="${op}"><${s("operation")} soapAction="urn:erp:customers/${op}"/>` +
          `<${w("input")}><${s("body")} use="literal"/></${w("input")}><${w("output")}><${s("body")} use="literal"/></${w("output")}></${w("operation")}>`
      )
      .join("") +
    (options.extraBindingOperation ?? "") +
    `</${w("binding")}>`;
  const service =
    `<${w("service")} name="CustomerService"><${w("port")} name="CustomerPort" binding="${t("CustomerBinding")}">` +
    `<${s("address")} location="${options.address ?? "https://erp.example.com/services/Customer.asmx"}"/></${w("port")}></${w("service")}>`;
  const wsdlDecl = p.wsdl ? `xmlns:${p.wsdl}="${NS.wsdl}"` : `xmlns="${NS.wsdl}"`;
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<${w("definitions")} ${wsdlDecl} xmlns:${p.soap}="${soapNs}" xmlns:${p.xs}="${NS.xs}" xmlns:${p.tns}="${NS.tns}" targetNamespace="${NS.tns}">` +
    `<${w("types")}>${schema}</${w("types")}>${messages}${portType}${binding}${options.extraDefinitions ?? ""}${service}` +
    `</${w("definitions")}>`
  );
}

export const enc = (text: string) => new TextEncoder().encode(text);
