import { ExternalApiError } from "./types";

/**
 * Dış sağlayıcılara güvenli HTTP: zaman aşımı, boyut sınırı, yönlendirme yok, Content-Type + gövde doğrulaması
 * (HTTP 200 ile gelen düz metin hata sayfası JSON gibi ayrıştırılmaz), 429 ayrımı ve SIR TEMİZLEME
 * (anahtar hiçbir hata mesajına, loga veya yanıta sızmaz).
 */

export const DEFAULT_TIMEOUT_MS = 15_000;
export const MAX_BODY_BYTES = 2_000_000;

/** Verilen gizli değerleri ve `key=` parametrelerini maskeler. */
export function redactSecrets(text: string, secrets: (string | undefined)[] = []): string {
  let out = text.replace(/([?&](?:key|api_key|apikey|token)=)[^&\s"']*/gi, "$1[gizli]");
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join("[gizli]");
  return out;
}

export interface FetchJsonOptions {
  provider: string;
  timeoutMs?: number;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
  /** Maskelenecek gizli değerler (ör. API anahtarı). */
  secrets?: (string | undefined)[];
  /** HTTP durumu/gövdeye göre sağlayıcıya özgü hata sınıflandırması (örn. WeatherAPI kota/anahtar). */
  classifyError?: (status: number, body: unknown) => ExternalApiError | null;
  /** Varsayılan GET. POST gövdesi metin (JSON veya form) olarak verilir. */
  method?: "GET" | "POST";
  body?: string;
  /** Ek başlıklar (ör. sağlayıcı anahtar başlığı). Değerleri hata iletilerine asla yazılmaz. */
  headers?: Record<string, string>;
  /** Kabul edilen içerik türü (varsayılan application/json). */
  accept?: string;
  /** Bu durum kodları hız sınırı sayılır (ör. NVD anahtarsız aşımda 403 döndürür). */
  rateLimitStatuses?: number[];
}


export interface FetchBinaryOptions {
  provider: string;
  timeoutMs?: number;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
  accept?: string;
}

/** Güvenli ikili dosya indirme (ör. resmî XLSX): yönlendirme yok, boyut/kaynak türü/ZIP imzası doğrulanır. */
export async function fetchBinary(url: string, options: FetchBinaryOptions): Promise<Uint8Array> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      method: "GET",
      headers: { accept: options.accept ?? "application/octet-stream", "user-agent": "ABYS-V3 external-context (+server-side)", ...(options.headers ?? {}) },
      redirect: "error",
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") throw new ExternalApiError("timeout", `${options.provider} dosya indirme zaman aşımına uğradı.`);
    throw new ExternalApiError("network", `${options.provider} dosya bağlantı hatası.`);
  }

  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("retry-after"));
    throw new ExternalApiError("rate_limited", `${options.provider} istek sınırı (HTTP 429).`, 429, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined);
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new ExternalApiError("auth", `${options.provider} dosya erişimi reddedildi (HTTP ${res.status}).`, res.status);
    throw new ExternalApiError("http_error", `${options.provider} dosya HTTP ${res.status} döndürdü.`, res.status);
  }

  const maxBytes = options.maxBytes ?? 5_000_000;
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) throw new ExternalApiError("bad_content", `${options.provider} dosyası boyut sınırını aşıyor.`);
  const contentType = res.headers.get("content-type") ?? "";
  if (!/spreadsheetml|application\/octet-stream/i.test(contentType)) throw new ExternalApiError("bad_content", `${options.provider} XLSX dışı içerik döndürdü.`);
  if (!res.body) throw new ExternalApiError("bad_content", `${options.provider} dosya gövdesi boş.`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let bytes: Uint8Array;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value) continue;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ExternalApiError("bad_content", `${options.provider} dosyası boyut sınırını aşıyor.`);
      }
      chunks.push(part.value);
    }
    if (total === 0) throw new ExternalApiError("bad_content", `${options.provider} dosya gövdesi boş.`);
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } catch (err) {
    if (err instanceof ExternalApiError) throw err;
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") throw new ExternalApiError("timeout", `${options.provider} dosya indirme zaman aşımına uğradı.`);
    throw new ExternalApiError("network", `${options.provider} dosya gövdesi okunamadı.`);
  } finally {
    reader.releaseLock();
  }
  // XLSX, ZIP kapsayıcısıdır. HTML hata sayfalarını veya başka ikili dosyaları içeri alma.
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ExternalApiError("bad_content", `${options.provider} dosyası geçerli XLSX/ZIP imzası taşımıyor.`);
  return bytes;
}

export async function fetchJson(url: string, options: FetchJsonOptions): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const secrets = options.secrets ?? [];
  let res: Response;
  try {
    res = await fetchImpl(url, {
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      method: options.method ?? "GET",
      body: options.body,
      headers: { accept: options.accept ?? "application/json", "user-agent": "ABYS-V3 external-context (+server-side)", ...(options.headers ?? {}) },
      redirect: "error",
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") throw new ExternalApiError("timeout", `${options.provider} zaman aşımına uğradı.`);
    throw new ExternalApiError("network", redactSecrets(`${options.provider} bağlantı hatası: ${err instanceof Error ? err.message : "bilinmeyen"}`, secrets));
  }

  let text = "";
  try {
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > (options.maxBytes ?? MAX_BODY_BYTES)) throw new ExternalApiError("bad_content", `${options.provider} yanıtı çok büyük.`);
    text = await res.text();
  } catch (err) {
    if (err instanceof ExternalApiError) throw err;
    throw new ExternalApiError("network", redactSecrets(`${options.provider} yanıtı okunamadı.`, secrets));
  }
  if (text.length > (options.maxBytes ?? MAX_BODY_BYTES)) throw new ExternalApiError("bad_content", `${options.provider} yanıtı çok büyük.`);

  const contentType = res.headers.get("content-type") ?? "";
  const looksJson = /json|javascript/i.test(contentType) || /^[\s]*[\[{]/.test(text);

  if (res.status === 429 || (options.rateLimitStatuses ?? []).includes(res.status)) {
    const retryAfter = Number(res.headers.get("retry-after"));
    throw new ExternalApiError("rate_limited", `${options.provider} istek sınırı (HTTP ${res.status}).`, res.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined);
  }

  let parsed: unknown = undefined;
  if (looksJson) {
    try {
      parsed = text.trim() === "" ? undefined : JSON.parse(text);
    } catch {
      parsed = undefined;
    }
  }

  if (!res.ok) {
    const custom = options.classifyError?.(res.status, parsed);
    if (custom) throw custom;
    if (res.status === 401 || res.status === 403) throw new ExternalApiError("auth", `${options.provider} kimlik doğrulaması reddedildi (HTTP ${res.status}).`, res.status);
    throw new ExternalApiError("http_error", `${options.provider} HTTP ${res.status} döndürdü.`, res.status);
  }
  if (!looksJson || parsed === undefined) {
    // HTTP 200 ama JSON değil (ör. GDELT düz metin hata/uyarısı): gövdeden yalnızca kısa, temizlenmiş bir özet.
    const snippet = redactSecrets(text.replace(/\s+/g, " ").trim().slice(0, 120), secrets);
    throw new ExternalApiError("bad_content", `${options.provider} geçerli JSON döndürmedi${snippet ? ` ("${snippet}")` : ""}.`, res.status);
  }
  const custom = options.classifyError?.(res.status, parsed);
  if (custom) throw custom;
  return parsed;
}
