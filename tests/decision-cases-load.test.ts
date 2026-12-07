import { describe, expect, it } from "vitest";
import { defaultShowAnalyzer, loadDecisionCases, showNoOpenCases } from "@/lib/decision-cases-load";
import { t } from "@/lib/i18n";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;

describe("karar vakaları yüklemesi", () => {
  it("başarılı yanıt vakaları ve kalibrasyonu tek istekte döner; sıfır vaka boş liste", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ cases: [{ id: "c1" }], calibration: { bands: [] } }), { status: 200 });
    }) as typeof fetch;
    expect(await loadDecisionCases(fetchImpl)).toEqual({ ok: true, rows: [{ id: "c1" }], calibration: { bands: [] } });
    expect(calls).toEqual(["/api/decision-cases"]);
    expect(await loadDecisionCases(respond(200, { cases: [] }))).toEqual({ ok: true, rows: [], calibration: null });
  });

  it("401, 500, ağ hatası, beklenmeyen gövde ve iptal boş liste değil hata döner", async () => {
    expect(await loadDecisionCases(respond(401, { cases: [] }))).toEqual({ ok: false });
    expect(await loadDecisionCases(respond(500, { error: "x" }))).toEqual({ ok: false });
    expect(await loadDecisionCases((async () => { throw new TypeError("network"); }) as typeof fetch)).toEqual({ ok: false });
    expect(await loadDecisionCases(respond(200, { items: [] }))).toEqual({ ok: false });
    expect(await loadDecisionCases(respond(200, "not json"))).toEqual({ ok: false });
    const controller = new AbortController();
    const pending = loadDecisionCases(((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false });
  });

  it("analiz aracı yalnız başarılı ve vakasız yüklemede kendiliğinden açılır", () => {
    expect(defaultShowAnalyzer("ready", 0)).toBe(true);
    expect(defaultShowAnalyzer("ready", 2)).toBe(false);
    expect(defaultShowAnalyzer("loading", 0)).toBe(false);
    expect(defaultShowAnalyzer("error", 0)).toBe(false);
  });

  it("'Açık karar vakası yok' yalnız başarılı yüklemede ve analiz aracı kapalıyken", () => {
    expect(showNoOpenCases("ready", 0, false)).toBe(true);
    expect(showNoOpenCases("ready", 0, true)).toBe(false);
    expect(showNoOpenCases("ready", 1, false)).toBe(false);
    expect(showNoOpenCases("loading", 0, false)).toBe(false);
    expect(showNoOpenCases("error", 0, false)).toBe(false);
  });

  it("yükleniyor/hata/yeniden dene metinleri TR ve EN'de var, boş durumdan farklı", () => {
    for (const locale of ["tr", "en"] as const) {
      for (const key of ["decisions.casesLoading", "decisions.casesLoadFailed", "decisions.casesRetry"] as const) expect(t(locale, key).trim()).not.toBe("");
      expect(t(locale, "decisions.casesLoadFailed")).not.toBe(t(locale, "decisions.noOpenCases"));
    }
  });
});
