import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * fetchPinnedWsdlRequest akış sınırı: 2MB, Content-Length yokken veya yanlışken
 * de akış sırasında uygulanır; aşımda yanıt ve istek iptal edilir. `node:https`
 * sahte bir sokete bağlanır — gerçek ağ çağrısı yok. DNS çözümleyici enjekte
 * edilir (genel adres), SSRF denetimi gerçek kodla çalışır.
 */

const LIMIT = 2 * 1024 * 1024;
const CHUNK = 256 * 1024;

interface FakeExchange {
  request: EventEmitter & { destroyed: boolean };
  response: PassThrough & { statusCode: number; headers: Record<string, string> };
  produced: number;
  done: Promise<void>;
}

const { state } = vi.hoisted(() => ({
  state: { plan: { headers: {} as Record<string, string>, total: 0 }, last: null as FakeExchange | null, requests: 0 },
}));

vi.mock("node:https", () => {
  const request = (_options: unknown, callback: (response: unknown) => void) => {
    state.requests += 1;
    const req = Object.assign(new EventEmitter(), {
      destroyed: false,
      setTimeout: () => req,
      destroy(error?: Error) {
        req.destroyed = true;
        if (error) queueMicrotask(() => req.emit("error", error));
        return req;
      },
      end() {
        const response = Object.assign(new PassThrough(), { statusCode: 200, headers: { "content-type": "text/xml; charset=utf-8", ...state.plan.headers } });
        let resolveDone!: () => void;
        const exchange: FakeExchange = { request: req, response, produced: 0, done: new Promise((r) => (resolveDone = r)) };
        state.last = exchange;
        setImmediate(() => {
          callback(response);
          const pump = () => {
            if (response.destroyed || exchange.produced >= state.plan.total) {
              if (!response.destroyed) response.end();
              resolveDone();
              return;
            }
            const size = Math.min(CHUNK, state.plan.total - exchange.produced);
            exchange.produced += size;
            response.write(Buffer.alloc(size, 0x61));
            setImmediate(pump);
          };
          pump();
        });
      },
    });
    return req;
  };
  return { default: { request }, request };
});
vi.mock("dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));

const { fetchPinnedWsdlRequest } = await import("../src/lib/net/pinned-fetch");
const { importWsdl } = await import("../src/lib/connectors/soap-wsdl-import");

const URL_ = "https://erp.example.com/services/Customer.asmx?wsdl";
const publicDns = async () => ["93.184.216.34"];

afterEach(() => {
  state.last = null;
  state.requests = 0;
});

describe("fetchPinnedWsdlRequest: 2MB akış sınırı", () => {
  it.each([
    ["Content-Length yok", {}],
    ["yanlış (küçük) Content-Length", { "content-length": "100" }],
    ["sayısal olmayan Content-Length", { "content-length": "abc" }],
  ])("%s: 8MB akış 2MB'ta kesilir, yanıt ve istek iptal edilir", async (_name, headers) => {
    state.plan = { headers, total: 8 * 1024 * 1024 };
    await expect(fetchPinnedWsdlRequest(URL_, publicDns)).rejects.toThrow(/2MB/);
    const exchange = state.last!;
    await exchange.done;
    expect(exchange.response.destroyed).toBe(true);
    expect(exchange.request.destroyed).toBe(true);
    // Üretici iptalden hemen sonra durur: 8MB'ın tamamı okunmaz.
    expect(exchange.produced).toBeLessThanOrEqual(LIMIT + 2 * CHUNK);
  });

  it("bildirilen Content-Length > 2MB: gövde okunmadan iptal edilir", async () => {
    state.plan = { headers: { "content-length": String(5 * 1024 * 1024) }, total: 5 * 1024 * 1024 };
    await expect(fetchPinnedWsdlRequest(URL_, publicDns)).rejects.toThrow(/2MB/);
    const exchange = state.last!;
    await exchange.done;
    expect(exchange.response.destroyed).toBe(true);
    expect(exchange.request.destroyed).toBe(true);
    expect(exchange.produced).toBeLessThanOrEqual(CHUNK);
  });

  it("tam 2MB gövde (Content-Length yok) sınırın içindedir", async () => {
    state.plan = { headers: {}, total: LIMIT };
    const response = await fetchPinnedWsdlRequest(URL_, publicDns);
    expect(response.status).toBe(200);
    expect((await response.arrayBuffer()).byteLength).toBe(LIMIT);
  });

  it("importWsdl varsayılan sabitlenmiş GET ile: akış aşımı tipli too_large olur", async () => {
    state.plan = { headers: {}, total: 4 * 1024 * 1024 };
    await expect(importWsdl({ wsdlUrl: URL_, env: { ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS: "erp.example.com:443" } })).rejects.toMatchObject({ code: "too_large" });
    expect(state.requests).toBe(1);
    expect(state.last!.request.destroyed).toBe(true);
  });
});
