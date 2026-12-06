import { SsrfError } from "../net/ssrf";
import { fetchPinnedWsdlRequest, WsdlRedirectError } from "../net/pinned-fetch";
import { soapHostAllowed } from "./soap-adapter";
import { SOAP_XML_LIMITS } from "./soap-xml";
import { discoverWsdl, WsdlDiscoveryError, type WsdlDiscovery } from "./soap-wsdl";

/**
 * WSDL URL'sinden keşif: URL ve tam `host:port` allowlist denetimi AĞDAN ÖNCE,
 * ardından sabitlenmiş HTTPS GET (SSRF/DNS sabitleme, yönlendirme yok), katı
 * durum/içerik türü/boyut denetimi ve saf `discoverWsdl`. WSDL içeriği veya
 * URL'si saklanmaz; çağırana yalnızca güvenli üst veri döner.
 */

export type WsdlFetch = (url: URL) => Promise<Response>;

const ACCEPTED_CONTENT_TYPES = new Set(["text/xml", "application/xml", "application/wsdl+xml"]);

function contentTypeAllowed(value: string | null): boolean {
  if (!value) return false;
  const [type, ...params] = value.split(";").map((part) => part.trim().toLowerCase());
  if (!ACCEPTED_CONTENT_TYPES.has(type)) return false;
  const charset = params.find((param) => param.startsWith("charset="));
  return !charset || charset.replace(/^charset=/, "").replace(/"/g, "") === "utf-8";
}

export function validateWsdlUrl(raw: unknown, env: Record<string, string | undefined> = process.env): URL {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2000) {
    throw new WsdlDiscoveryError("invalid_url", "WSDL adresi gerekli.");
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new WsdlDiscoveryError("invalid_url", "WSDL adresi geçerli bir URL değil.");
  }
  if (url.protocol !== "https:") throw new WsdlDiscoveryError("invalid_url", "WSDL adresi HTTPS olmalı.");
  if (url.username || url.password) throw new WsdlDiscoveryError("invalid_url", "WSDL adresi kimlik bilgisi içeremez.");
  if (url.hash || raw.includes("#")) throw new WsdlDiscoveryError("invalid_url", "WSDL adresi parça (#) içeremez.");
  if (!soapHostAllowed(url, env)) throw new WsdlDiscoveryError("host_not_allowed", "WSDL hostu ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS içinde izinli değil.");
  return url;
}

export async function importWsdl(params: {
  wsdlUrl: unknown;
  service?: string;
  port?: string;
  fetchWsdl?: WsdlFetch;
  env?: Record<string, string | undefined>;
}): Promise<WsdlDiscovery> {
  const url = validateWsdlUrl(params.wsdlUrl, params.env);
  const fetchWsdl = params.fetchWsdl ?? ((target: URL) => fetchPinnedWsdlRequest(target));
  let response: Response;
  try {
    response = await fetchWsdl(url);
  } catch (err) {
    if (err instanceof WsdlRedirectError) throw new WsdlDiscoveryError("redirect_rejected", "WSDL adresi yönlendirme döndürdü.");
    if (err instanceof SsrfError) throw new WsdlDiscoveryError("host_not_allowed", "WSDL hostu ağ politikasınca reddedildi.");
    if (err instanceof Error && /2MB/.test(err.message)) throw new WsdlDiscoveryError("too_large", "WSDL 2MB sınırını aşıyor.");
    throw new WsdlDiscoveryError("fetch_failed", "WSDL alınamadı.");
  }
  if (response.status >= 300 && response.status < 400) throw new WsdlDiscoveryError("redirect_rejected", "WSDL adresi yönlendirme döndürdü.");
  if (response.status !== 200) throw new WsdlDiscoveryError("fetch_failed", `WSDL alınamadı (HTTP ${response.status}).`);
  if (!contentTypeAllowed(response.headers.get("content-type"))) {
    throw new WsdlDiscoveryError("invalid_content_type", "WSDL yanıtının içerik türü XML değil veya UTF-8 değil.");
  }
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > SOAP_XML_LIMITS.maxBytes) throw new WsdlDiscoveryError("too_large", "WSDL 2MB sınırını aşıyor.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > SOAP_XML_LIMITS.maxBytes) throw new WsdlDiscoveryError("too_large", "WSDL 2MB sınırını aşıyor.");
  return discoverWsdl(bytes, url, { service: params.service, port: params.port });
}
