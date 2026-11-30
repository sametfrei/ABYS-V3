import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_RETRY_WAIT_MS, MkkApiClient, MkkApiError, retryWaitMs } from "../src/lib/integrations/mkk/client";

afterEach(() => vi.unstubAllGlobals());

describe("MKK VYK API istemcisi", () => {
  it("kimlik bilgisi yoksa ağ isteği yapmadan hata verir", async () => {
    const fetchMock = vi.fn();
    const client = new MkkApiClient({ username: "", password: "", fetchImpl: fetchMock as typeof fetch });
    await expect(client.getMembers()).rejects.toMatchObject({ code: "credentials_missing" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Basic Auth ile üyeleri alır", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ id: "1", title: "Örnek A.Ş.", stockCode: "ORNEK" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const client = new MkkApiClient({
      username: "api-user",
      password: "api-pass",
      fetchImpl: fetchMock as typeof fetch,
      minIntervalMs: 0,
    });

    const result = await client.getMembers<{ id: string }[]>();
    expect(result[0].id).toBe("1");
    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Basic ${Buffer.from("api-user:api-pass").toString("base64")}`
    );
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://apigwdev.mkk.com.tr/api/vyk/members");
  });

  it("disclosure detayında data formatını ve alt rapor filtresini kullanır", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const client = new MkkApiClient({
      username: "u",
      password: "p",
      fetchImpl: fetchMock as typeof fetch,
      minIntervalMs: 0,
    });
    await client.getDisclosureDetail("12345", { fileType: "data", subReportList: "A,B" });
    const requested = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requested.pathname).toBe("/api/vyk/disclosureDetail/12345");
    expect(requested.searchParams.get("fileType")).toBe("data");
    expect(requested.searchParams.get("subReportList")).toBe("A,B");
  });

  it("API fault yanıtını başarılı HTTP kodunda da hata kabul eder", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ fault: { faultCode: "OI001", faultString: "Authentication failed" } }), {
        status: 200,
      })
    );
    const client = new MkkApiClient({ username: "u", password: "p", fetchImpl: fetchMock as typeof fetch, minIntervalMs: 0 });
    await expect(client.getLastDisclosureIndex()).rejects.toBeInstanceOf(MkkApiError);
  });

  it("ağ hatasını kimlik bilgisi sızdırmadan network_error olarak sınıflandırır", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed user:secret-pass"));
    const client = new MkkApiClient({ username: "u", password: "secret-pass", fetchImpl: fetchMock as typeof fetch, minIntervalMs: 0 });
    const error = await client.getMembers().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MkkApiError);
    expect(error).toMatchObject({ code: "network_error" });
    expect((error as Error).message).not.toContain("secret-pass");
  });

  it("zaman aşımını timeout olarak sınıflandırır", async () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const fetchMock = vi.fn().mockRejectedValue(timeout);
    const client = new MkkApiClient({ username: "u", password: "p", fetchImpl: fetchMock as typeof fetch, minIntervalMs: 0 });
    await expect(client.getLastDisclosureIndex()).rejects.toMatchObject({ code: "timeout" });
  });

  it("Retry-After beklemesini üst sınırla kısıtlar", () => {
    expect(retryWaitMs("5")).toBe(5_000);
    expect(retryWaitMs(null)).toBe(60_000);
    expect(retryWaitMs("abc")).toBe(60_000);
    expect(retryWaitMs("3600")).toBe(MAX_RETRY_WAIT_MS);
  });
});
