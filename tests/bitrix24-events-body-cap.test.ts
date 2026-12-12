import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/integrations/bitrix24/events/route";
import { MAX_EVENT_PAYLOAD_BYTES } from "@/lib/integrations/bitrix24/events";

/** Kimlik doğrulamasından önce büyük gövde belleğe alınmaz (bildirilen veya akışla gelen). */
describe("Bitrix24 olay ucu gövde sınırı", () => {
  const url = "http://127.0.0.1/api/integrations/bitrix24/events?orgId=org-x";

  it("bildirilen uzunluk sınırı aşarsa gövde okunmadan 413", async () => {
    const req = new NextRequest(url, {
      method: "POST",
      headers: { "content-length": String(MAX_EVENT_PAYLOAD_BYTES + 1), "content-type": "application/json" },
      body: "{}",
    });
    expect((await POST(req)).status).toBe(413);
  });

  it("uzunluk bildirilmeyen akış sınırda kesilir ve 413 döner", async () => {
    const chunk = new Uint8Array(64 * 1024).fill(120);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_EVENT_PAYLOAD_BYTES * 4) return controller.close();
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const req = new NextRequest(url, { method: "POST", body: stream, duplex: "half" } as never);
    expect((await POST(req)).status).toBe(413);
    expect(sent).toBeLessThan(MAX_EVENT_PAYLOAD_BYTES * 2);
  });
});
