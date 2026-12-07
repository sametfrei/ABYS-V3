import { describe, expect, it } from "vitest";
import { anomaliesView, isAnomalySeries, loadAnomalies } from "@/lib/forecast-anomalies-load";
import { t } from "@/lib/i18n";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as typeof fetch;
const series = { label: "Ciro", points: 30, anomalies: [{ score: 4.2, direction: "above", timestamp: "2026-12-01T00:00:00.000Z" }] };

describe("erken uyarı yükleyicisi", () => {
  it("geçerli seriler ve geçerli boş liste", async () => {
    expect(await loadAnomalies(respond(200, { results: [series], flaggedSeries: 1 }))).toEqual({ ok: true, results: [series] });
    expect(await loadAnomalies(respond(200, { results: [] }))).toEqual({ ok: true, results: [] });
  });

  it("HTTP, ağ, geçersiz JSON ve yanlış şekil 'uyarı yok' değil hata", async () => {
    const failed = { ok: false, aborted: false };
    expect(await loadAnomalies(respond(401, { results: [] }))).toEqual(failed);
    expect(await loadAnomalies(respond(500, { results: [] }))).toEqual(failed);
    expect(await loadAnomalies((async () => { throw new TypeError("network"); }) as typeof fetch)).toEqual(failed);
    expect(await loadAnomalies(respond(200, "not json"))).toEqual(failed);
    expect(await loadAnomalies(respond(200, { results: null }))).toEqual(failed);
    expect(await loadAnomalies(respond(200, {}))).toEqual(failed);
  });

  it("render çökmesine yol açacak satırlar reddedilir", () => {
    expect(isAnomalySeries({ ...series, anomalies: [] })).toBe(false);
    expect(isAnomalySeries({ ...series, anomalies: [{ score: "4", direction: "above", timestamp: null }] })).toBe(false);
    expect(isAnomalySeries({ ...series, anomalies: [{ score: 4, direction: "up", timestamp: null }] })).toBe(false);
    expect(isAnomalySeries({ ...series, anomalies: [{ score: 4, direction: "below", timestamp: 5 }] })).toBe(false);
    expect(isAnomalySeries({ ...series, label: null })).toBe(false);
    expect(isAnomalySeries({ ...series, anomalies: [{ score: 4, direction: "below", timestamp: null }] })).toBe(true);
  });

  it("iptal ayrı işaretlenir", async () => {
    const controller = new AbortController();
    const pending = loadAnomalies(((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false, aborted: true });
  });

  it("görünüm: yükleniyor / hata / uyarı yok / uyarılar", () => {
    expect(anomaliesView(null, false)).toBe("loading");
    expect(anomaliesView(null, true)).toBe("failed");
    expect(anomaliesView([series as never], true)).toBe("failed");
    expect(anomaliesView([], false)).toBe("none");
    expect(anomaliesView([series as never], false)).toBe("alerts");
  });

  it("TR/EN metinleri", () => {
    for (const locale of ["tr", "en"] as const) {
      expect(t(locale, "forecast.anomaliesLoadFailed").trim()).not.toBe("");
      expect(t(locale, "forecast.retry").trim()).not.toBe("");
    }
  });
});
