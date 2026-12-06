import { describe, expect, it } from "vitest";
import { loadSignalRows, showAlertsEmpty, signalLoadState } from "@/lib/alerts-load";
import { secondaryFailures, showIntelEmpty } from "@/lib/external-intel-view";
import { t } from "@/lib/i18n";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;

describe("uyarılar: sinyal yüklemesi", () => {
  it("başarılı yanıt satırları ve asOf'u döner; sıfır sonuç boş liste", async () => {
    expect(await loadSignalRows(respond(200, { signals: [{ id: "s1" }], asOf: "2026-12-07T00:00:00Z" }))).toEqual({ ok: true, signals: [{ id: "s1" }], asOf: "2026-12-07T00:00:00Z" });
    expect(await loadSignalRows(respond(200, { signals: [] }))).toEqual({ ok: true, signals: [], asOf: null });
  });

  it("401, 500, ağ hatası ve beklenmeyen gövde boş liste değil hata döner", async () => {
    expect(await loadSignalRows(respond(401, { signals: [] }))).toEqual({ ok: false });
    expect(await loadSignalRows(respond(500, { error: "x" }))).toEqual({ ok: false });
    expect(await loadSignalRows((async () => { throw new TypeError("network"); }) as typeof fetch)).toEqual({ ok: false });
    expect(await loadSignalRows(respond(200, { rows: [] }))).toEqual({ ok: false });
    expect(await loadSignalRows(respond(200, "not json"))).toEqual({ ok: false });
  });

  it("iptal sinyali iletilir; iptal edilen istek hata olarak biter", async () => {
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    const fetchImpl = ((_: RequestInfo | URL, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    }) as typeof fetch;
    const pending = loadSignalRows(fetchImpl, controller.signal);
    controller.abort();
    expect(seen).toBe(controller.signal);
    expect(await pending).toEqual({ ok: false });
  });

  it("başarısız yükleme önceki satırları ve zaman damgasını temizler (eski veri güncel gibi gösterilmez)", () => {
    expect(signalLoadState({ ok: true, signals: [{ id: "s1" }], asOf: "2026-12-07T00:00:00Z" })).toEqual({ rows: [{ id: "s1" }], asOf: "2026-12-07T00:00:00Z", status: "ready" });
    expect(signalLoadState({ ok: false })).toEqual({ rows: null, asOf: null, status: "error" });
  });

  it("'Sinyal bulunamadı.' yalnız başarılı ve sıfır sonuçlu yüklemede", () => {
    expect(showAlertsEmpty("ready", 0)).toBe(true);
    expect(showAlertsEmpty("ready", 2)).toBe(false);
    expect(showAlertsEmpty("loading", 0)).toBe(false);
    expect(showAlertsEmpty("error", 0)).toBe(false);
  });

  it("yükleniyor/hata/yeniden dene metinleri TR ve EN'de var, boş durumdan farklı", () => {
    for (const locale of ["tr", "en"] as const) {
      for (const key of ["alerts.loading", "alerts.loadFailed", "alerts.retry"] as const) expect(t(locale, key).trim()).not.toBe("");
      expect(t(locale, "alerts.loadFailed")).not.toBe(t(locale, "alerts.empty"));
    }
  });
});

describe("küresel sektör istihbaratı: görünüm kuralları", () => {
  it("'gelişme yok' yalnız yükleme bittiyse ve hata yoksa", () => {
    expect(showIntelEmpty({ loaded: true, loadError: null, count: 0 })).toBe(true);
    expect(showIntelEmpty({ loaded: false, loadError: null, count: 0 })).toBe(false);
    expect(showIntelEmpty({ loaded: true, loadError: "Veri okunamadı.", count: 0 })).toBe(false);
    expect(showIntelEmpty({ loaded: false, loadError: "Veri okunamadı.", count: 0 })).toBe(false);
    expect(showIntelEmpty({ loaded: true, loadError: null, count: 3 })).toBe(false);
  });

  it("ikincil istek hataları sessizce yutulmaz", () => {
    expect(secondaryFailures({ scenarios: true, catalog: true, exposure: true })).toEqual([]);
    expect(secondaryFailures({ scenarios: false, catalog: true, exposure: false })).toEqual(["scenarios", "exposure"]);
  });
});
