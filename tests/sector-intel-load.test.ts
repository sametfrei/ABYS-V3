import { describe, expect, it } from "vitest";
import { isSectorViewShape, loadSectorCatalog, loadSectorView, sectorViewState } from "@/lib/sector-intel-load";
import { t } from "@/lib/i18n";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;
const network = (async () => { throw new TypeError("network"); }) as typeof fetch;

const view = () => ({
  node: { code: "C10", nameTr: "Gıda", nameEn: "Food", level: "division" },
  scope: "specific",
  scopeFrom: null,
  children: [],
  dossier: { summary: "s", problems: [], questions: [], unmetNeeds: [], opportunities: [], risks: [], outlook: [], kpis: [], costDrivers: [], decisions: [] },
  evidence: { verified: 0, inference: 0, hypothesis: 0 },
  sources: [],
  tools: [],
});

describe("sektör görünümü yükleyicisi", () => {
  it("başarılı yanıtı döner ve kodu URL'de kodlar", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: RequestInfo | URL) => { urls.push(String(url)); return new Response(JSON.stringify(view()), { status: 200 }); }) as typeof fetch;
    const result = await loadSectorView("C/10 & ğ", fetchImpl);
    expect(result.ok).toBe(true);
    expect(urls).toEqual(["/api/sector-intel/C%2F10%20%26%20%C4%9F"]);
  });

  it("404, 500, ağ hatası, geçersiz JSON boş/önceki veri değil hata döner", async () => {
    expect(await loadSectorView("C10", respond(404, { error: "x" }))).toEqual({ ok: false });
    expect(await loadSectorView("C10", respond(500, view()))).toEqual({ ok: false });
    expect(await loadSectorView("C10", network)).toEqual({ ok: false });
    expect(await loadSectorView("C10", respond(200, "not json"))).toEqual({ ok: false });
    expect(await loadSectorView("C10", respond(200, null))).toEqual({ ok: false });
  });

  it("iptal edilen istek hata döner", async () => {
    const controller = new AbortController();
    const pending = loadSectorView("C10", ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false });
  });

  it("dossier.problems eksik veya dizi değilse ve zorunlu alanlar yoksa şekil reddedilir", async () => {
    const noProblems = view() as Record<string, unknown>;
    delete (noProblems.dossier as Record<string, unknown>).problems;
    expect(isSectorViewShape(noProblems)).toBe(false);
    expect(await loadSectorView("C10", respond(200, noProblems))).toEqual({ ok: false });
    expect(isSectorViewShape({ ...view(), dossier: { ...view().dossier, problems: "x" } })).toBe(false);
    expect(isSectorViewShape({ ...view(), sources: undefined })).toBe(false);
    expect(isSectorViewShape({ ...view(), node: null })).toBe(false);
    expect(isSectorViewShape(view())).toBe(true);
  });
});

describe("sektör kataloğu yükleyicisi", () => {
  it("catalog dizisi zorunlu; isteğe bağlı diziler eksikse boş, odak yoksa null", async () => {
    expect(await loadSectorCatalog(respond(200, { catalog: [{ code: "A" }] }))).toEqual({
      ok: true,
      value: { catalog: [{ code: "A" }], focus: null, recentRuns: [], measurableBaselines: [] },
    });
    expect(await loadSectorCatalog(respond(200, { catalog: [], focus: { naceCode: "C10" }, recentRuns: [{ id: "r" }], measurableBaselines: [{ runId: "b" }] })))
      .toEqual({ ok: true, value: { catalog: [], focus: { naceCode: "C10" }, recentRuns: [{ id: "r" }], measurableBaselines: [{ runId: "b" }] } });
  });

  it("geçersiz katalog, HTTP ve ağ hataları hata döner", async () => {
    expect(await loadSectorCatalog(respond(200, { catalog: "x" }))).toEqual({ ok: false });
    expect(await loadSectorCatalog(respond(200, { items: [] }))).toEqual({ ok: false });
    expect(await loadSectorCatalog(respond(200, [1, 2]))).toEqual({ ok: false });
    expect(await loadSectorCatalog(respond(500, { catalog: [] }))).toEqual({ ok: false });
    expect(await loadSectorCatalog(network)).toEqual({ ok: false });
  });
});

describe("sektör görünümü durumu", () => {
  it("yükleniyor ve başarısız durumda önceki görünüm gösterilmez; hazır yalnız görünüm varken", () => {
    expect(sectorViewState("loading", true)).toBe("loading");
    expect(sectorViewState("failed", true)).toBe("failed");
    expect(sectorViewState("failed", false)).toBe("failed");
    expect(sectorViewState("ready", true)).toBe("ready");
    expect(sectorViewState("ready", false)).toBe("failed");
    expect(sectorViewState("idle", false)).toBe("idle");
  });

  it("yükleniyor/hata/yeniden dene metinleri TR ve EN'de var ve birbirinden farklı", () => {
    for (const locale of ["tr", "en"] as const) {
      for (const key of ["si.loading", "si.loadFailed", "si.retry"] as const) expect(t(locale, key).trim()).not.toBe("");
      expect(t(locale, "si.loadFailed")).not.toBe(t(locale, "si.loading"));
    }
    expect(t("tr", "si.retry")).toBe("Yeniden dene");
    expect(t("en", "si.retry")).toBe("Try again");
  });
});
