import { describe, expect, it } from "vitest";
import { loadKpiDefinitions, loadKpiLabels, loadKpiPoints } from "@/lib/kpi-view-state";
import { casesLoadState } from "@/lib/decision-cases-load";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;
const network = (async () => { throw new TypeError("network"); }) as typeof fetch;

describe("KPI yükleyicileri", () => {
  it("metrik listesi: dizi doğrulanır; 500/ağ/beklenmeyen gövde hata", async () => {
    expect(await loadKpiLabels(respond(200, { labels: [{ label: "x" }] }))).toEqual({ ok: true, value: [{ label: "x" }] });
    expect(await loadKpiLabels(respond(200, { labels: [] }))).toEqual({ ok: true, value: [] });
    expect(await loadKpiLabels(respond(500, { labels: [] }))).toEqual({ ok: false });
    expect(await loadKpiLabels(network)).toEqual({ ok: false });
    expect(await loadKpiLabels(respond(200, { labels: "x" }))).toEqual({ ok: false });
    expect(await loadKpiLabels(respond(200, "not json"))).toEqual({ ok: false });
  });

  it("tanımlar: dizi doğrulanır; yetenekler yoksa null; hata boş liste değil", async () => {
    expect(await loadKpiDefinitions(respond(200, { definitions: [{ id: "d" }], capabilities: { canValidate: true } }))).toEqual({ ok: true, value: { definitions: [{ id: "d" }], capabilities: { canValidate: true } } });
    expect(await loadKpiDefinitions(respond(200, { definitions: [] }))).toEqual({ ok: true, value: { definitions: [], capabilities: null } });
    expect(await loadKpiDefinitions(respond(403, { definitions: [] }))).toEqual({ ok: false });
    expect(await loadKpiDefinitions(respond(200, { items: [] }))).toEqual({ ok: false });
    expect(await loadKpiDefinitions(network)).toEqual({ ok: false });
  });

  it("metrik listesi hatası tanımları etkilemez (bağımsız istekler)", async () => {
    const fetchImpl = (async (url: RequestInfo | URL) =>
      String(url).startsWith("/api/kpi-values") ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ definitions: [] }), { status: 200 })) as typeof fetch;
    const [labels, defs] = await Promise.all([loadKpiLabels(fetchImpl), loadKpiDefinitions(fetchImpl)]);
    expect(labels).toEqual({ ok: false });
    expect(defs).toEqual({ ok: true, value: { definitions: [], capabilities: null } });
  });

  it("noktalar: etiket kodlanır; dizi doğrulanır; hata boş liste değil", async () => {
    const urls: string[] = [];
    const ok = (async (url: RequestInfo | URL) => { urls.push(String(url)); return new Response(JSON.stringify({ points: [{ id: "p" }] }), { status: 200 }); }) as typeof fetch;
    expect(await loadKpiPoints("Net ciro & marj", ok)).toEqual({ ok: true, value: [{ id: "p" }] });
    expect(urls).toEqual(["/api/kpi-values?label=Net%20ciro%20%26%20marj"]);
    expect(await loadKpiPoints("x", respond(200, { points: null }))).toEqual({ ok: false });
    expect(await loadKpiPoints("x", respond(404, { points: [] }))).toEqual({ ok: false });
    expect(await loadKpiPoints("x", network)).toEqual({ ok: false });
  });
});

describe("karar vakaları durum geçişi", () => {
  it("başarısız yükleme vakaları ve kalibrasyonu temizler", () => {
    expect(casesLoadState({ ok: false })).toEqual({ rows: null, calibration: null, status: "error" });
  });

  it("başarılı yanıtta kalibrasyon yoksa null atanır (eski kalibrasyon kalmaz)", () => {
    expect(casesLoadState({ ok: true, rows: [], calibration: null })).toEqual({ rows: [], calibration: null, status: "ready" });
    expect(casesLoadState({ ok: true, rows: [{ id: "c" }], calibration: { bands: [] } })).toEqual({ rows: [{ id: "c" }], calibration: { bands: [] }, status: "ready" });
  });
});

describe("KPI tanımları yükleme geçişi", () => {
  const noCap = { canValidate: false, canApprove: false };

  it("ilk yükleme sürerken 'tanım yok' değil yükleniyor; hatada hata; boş yalnız bitmiş başarılı sıfır tanımda", async () => {
    const { definitionsView } = await import("@/lib/kpi-view-state");
    // Başlangıç: loading=true, failed=false, tanım yok → govEmpty gösterilmez.
    expect(definitionsView(true, false, 0)).toBe("loading");
    expect(definitionsView(true, true, 0)).toBe("loading");
    expect(definitionsView(false, true, 0)).toBe("failed");
    expect(definitionsView(false, true, 3)).toBe("failed");
    expect(definitionsView(false, false, 0)).toBe("empty");
    expect(definitionsView(false, false, 2)).toBe("list");
  });

  it("başarılı yükleme tanımları ve yetkileri atar; yetki yoksa kapalı", async () => {
    const { definitionsAfterLoad } = await import("@/lib/kpi-view-state");
    expect(definitionsAfterLoad({ ok: true, value: { definitions: [{ id: "d1" }], capabilities: { canValidate: true, canApprove: true } } }, noCap))
      .toEqual({ definitions: [{ id: "d1" }], capabilities: { canValidate: true, canApprove: true }, failed: false });
    expect(definitionsAfterLoad({ ok: true, value: { definitions: [], capabilities: null } }, noCap))
      .toEqual({ definitions: [], capabilities: noCap, failed: false });
  });

  it("başarısız yenileme eski tanımları ve yetkileri göstermez", async () => {
    const { definitionsAfterLoad, definitionsView, loadKpiDefinitions } = await import("@/lib/kpi-view-state");
    // Önce başarılı yükleme, sonra 500 ile yenileme.
    const first = definitionsAfterLoad(await loadKpiDefinitions(respond(200, { definitions: [{ id: "eski" }], capabilities: { canValidate: true, canApprove: true } })), noCap);
    expect(first.definitions).toEqual([{ id: "eski" }]);
    const refreshed = definitionsAfterLoad(await loadKpiDefinitions(respond(500, { error: "x" })), noCap);
    expect(refreshed).toEqual({ definitions: [], capabilities: noCap, failed: true });
    expect(definitionsView(false, refreshed.failed, refreshed.definitions.length)).toBe("failed");
  });
});
