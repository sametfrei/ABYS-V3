const DEFAULT_BASE_URL = "https://apigwdev.mkk.com.tr/api/vyk";
const REQUEST_TIMEOUT_MS = 20_000;
/** Sunucu çok uzun Retry-After dönerse istemci süresiz beklemez; çağıran yeniden dener. */
export const MAX_RETRY_WAIT_MS = 120_000;

export class MkkApiError extends Error {
  constructor(
    message: string,
    readonly code:
      | "credentials_missing"
      | "rate_limited"
      | "http_error"
      | "api_error"
      | "invalid_response"
      | "network_error"
      | "timeout",
    readonly status?: number
  ) {
    super(message);
    this.name = "MkkApiError";
  }
}

export interface MkkApiClientOptions {
  username?: string;
  password?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  minIntervalMs?: number;
}

/** Ağ/zaman aşımı hatalarını sınıflandırılmış MkkApiError'a çevirir (kimlik bilgisi içermez). */
async function guardedFetch(fetchImpl: typeof fetch, url: string | URL, init: RequestInit): Promise<Response> {
  try {
    return await fetchImpl(url, init);
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      throw new MkkApiError("MKK API isteği zaman aşımına uğradı.", "timeout");
    }
    throw new MkkApiError("MKK API'ye ağ üzerinden erişilemedi.", "network_error");
  }
}

/** Retry-After (saniye) değerini güvenli bekleme süresine çevirir. */
export function retryWaitMs(header: string | null): number {
  const seconds = Number(header);
  const waitMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : 60_000;
  return Math.min(waitMs, MAX_RETRY_WAIT_MS);
}

type MkkFault = {
  fault?: {
    faultCode?: string;
    faultString?: string;
    faultStatusCode?: string;
  };
};

/**
 * MKK VYK API client.
 * Requests are serialized at 10/minute initially. A 429 switches this
 * instance to 6/minute and honours Retry-After; without that header it waits
 * one full minute before retrying once.
 */
export class MkkApiClient {
  private readonly username: string;
  private readonly password: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private nextRequestAt = 0;
  private intervalMs: number;
  private queue: Promise<void> = Promise.resolve();
  private rateFallbackApplied = false;

  constructor(options: MkkApiClientOptions = {}) {
    this.username = options.username ?? process.env.MKK_API_EMAIL ?? process.env.MKK_API_USERNAME ?? "";
    this.password = options.password ?? process.env.MKK_API_PASSWORD ?? "";
    this.baseUrl = (options.baseUrl ?? process.env.MKK_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.intervalMs = options.minIntervalMs ?? 6_000;
  }

  get rateLimitPerMinute(): number {
    return Math.round(60_000 / this.intervalMs);
  }

  get usedFallbackRate(): boolean {
    return this.rateFallbackApplied;
  }

  private async reserveSlot(): Promise<void> {
    let release!: () => void;
    const previous = this.queue;
    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      const waitMs = Math.max(0, this.nextRequestAt - Date.now());
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      this.nextRequestAt = Date.now() + this.intervalMs;
    } finally {
      release();
    }
  }

  private async request<T>(path: string, params?: Record<string, string>): Promise<T> {
    if (!this.username || !this.password) {
      throw new MkkApiError(
        "MKK API kimlik bilgileri eksik. MKK_API_EMAIL ve MKK_API_PASSWORD tanımlanmalı.",
        "credentials_missing"
      );
    }

    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);

    const send = async (): Promise<Response> => {
      await this.reserveSlot();
      return guardedFetch(this.fetchImpl, url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Basic ${Buffer.from(`${this.username}:${this.password}`).toString("base64")}`,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
    };

    let response = await send();
    if (response.status === 429) {
      this.intervalMs = 10_000;
      this.rateFallbackApplied = true;
      const waitMs = retryWaitMs(response.headers.get("retry-after"));
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      response = await send();
    }

    const raw = await response.text();
    let body: unknown;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      throw new MkkApiError("MKK API geçerli JSON döndürmedi.", "invalid_response", response.status);
    }

    if (!response.ok) {
      const fault = body as MkkFault;
      const message = fault.fault?.faultString ?? `MKK API isteği başarısız (HTTP ${response.status}).`;
      const code = response.status === 429 ? "rate_limited" : "http_error";
      throw new MkkApiError(message, code, response.status);
    }
    if (body && typeof body === "object" && "fault" in body) {
      const fault = (body as MkkFault).fault;
      throw new MkkApiError(
        fault?.faultString ?? "MKK API hata yanıtı döndürdü.",
        "api_error",
        Number(fault?.faultStatusCode) || undefined
      );
    }
    return body as T;
  }

  getMembers<T = unknown>(): Promise<T> {
    return this.request<T>("/members");
  }

  getMemberSecurities<T = unknown>(): Promise<T> {
    return this.request<T>("/memberSecurities");
  }

  getMemberDetail<T = unknown>(id: string): Promise<T> {
    return this.request<T>(`/memberDetail/${encodeURIComponent(id)}`);
  }

  getLastDisclosureIndex<T = unknown>(): Promise<T> {
    return this.request<T>("/lastDisclosureIndex");
  }

  getDisclosures<T = unknown>(options: {
    disclosureIndex: string | number;
    disclosureTypes?: string;
    disclosureClass?: string;
    companyId?: string;
  }): Promise<T> {
    const params: Record<string, string> = { disclosureIndex: String(options.disclosureIndex) };
    if (options.disclosureTypes) params.disclosureTypes = options.disclosureTypes;
    if (options.disclosureClass) params.disclosureClass = options.disclosureClass;
    if (options.companyId) params.companyId = options.companyId;
    return this.request<T>("/disclosures", params);
  }

  getDisclosureDetail<T = unknown>(
    disclosureIndex: string | number,
    options: { fileType?: "html" | "data"; subReportList?: string } = {}
  ): Promise<T> {
    const params: Record<string, string> = { fileType: options.fileType ?? "data" };
    if (options.subReportList) params.subReportList = options.subReportList;
    return this.request<T>(`/disclosureDetail/${encodeURIComponent(String(disclosureIndex))}`, params);
  }

  async downloadAttachment(id: string): Promise<Uint8Array> {
    if (!this.username || !this.password) {
      throw new MkkApiError("MKK API kimlik bilgileri eksik.", "credentials_missing");
    }
    const url = `${this.baseUrl}/downloadAttachment/${encodeURIComponent(id)}`;
    await this.reserveSlot();
    const response = await guardedFetch(this.fetchImpl, url, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.username}:${this.password}`).toString("base64")}`,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      throw new MkkApiError(`Ek dosya indirilemedi (HTTP ${response.status}).`, response.status === 429 ? "rate_limited" : "http_error", response.status);
    }
    return new Uint8Array(await response.arrayBuffer());
  }
}
