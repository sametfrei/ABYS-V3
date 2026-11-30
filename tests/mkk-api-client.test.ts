import { afterEach, describe, expect, it, vi } from "vitest";
import { MkkApiClient, MkkApiError } from "../src/lib/integrations/mkk/client";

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
});
