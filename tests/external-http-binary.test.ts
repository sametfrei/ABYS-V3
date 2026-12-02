import { describe, expect, it, vi } from "vitest";
import { fetchBinary } from "../src/lib/external/http";
import { ExternalApiError } from "../src/lib/external/types";

const xlsxHeaders = { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
const zipSignature = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]);

describe("güvenli ikili dış kaynak indirme", () => {
  it("geçerli XLSX/ZIP yanıtını döndürür", async () => {
    const result = await fetchBinary("https://source.test/monthly.xlsx", {
      provider: "Pink Sheet",
      fetchImpl: vi.fn(async () => new Response(zipSignature, { status: 200, headers: xlsxHeaders })) as unknown as typeof fetch,
      maxBytes: 100,
    });
    expect([...result]).toEqual([...zipSignature]);
  });

  it("HTML hata sayfasını XLSX olarak kabul etmez", async () => {
    const fetchImpl = vi.fn(async () => new Response("<html>error</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    })) as unknown as typeof fetch;
    await expect(fetchBinary("https://source.test/monthly.xlsx", { provider: "Pink Sheet", fetchImpl }))
      .rejects.toMatchObject({ code: "bad_content" });
  });

  it("yanıt gövdesini okurken boyut sınırını uygular", async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array(64).fill(0x50), {
      status: 200,
      headers: { "content-type": "application/octet-stream" },
    })) as unknown as typeof fetch;
    await expect(fetchBinary("https://source.test/monthly.xlsx", {
      provider: "Pink Sheet", fetchImpl, maxBytes: 16,
    })).rejects.toMatchObject({ code: "bad_content" });
  });

  it("gövde akışı zaman aşımını timeout olarak sınıflandırır", async () => {
    const fetchImpl = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        const error = new Error("aborted");
        error.name = "TimeoutError";
        controller.error(error);
      },
    }), { status: 200, headers: xlsxHeaders })) as unknown as typeof fetch;
    try {
      await fetchBinary("https://source.test/monthly.xlsx", { provider: "Pink Sheet", fetchImpl });
      throw new Error("timeout hatası bekleniyordu");
    } catch (error) {
      expect(error).toBeInstanceOf(ExternalApiError);
      expect((error as ExternalApiError).code).toBe("timeout");
    }
  });
});
