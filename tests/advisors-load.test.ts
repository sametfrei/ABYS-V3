import { describe, expect, it } from "vitest";
import {
  advisorsAfterLoad,
  advisorsErrorMessage,
  advisorsLoadStart,
  isAdvisorMetrics,
  loadAdvisors,
} from "@/lib/advisors-load";
import { t, type ShellKey } from "@/lib/i18n";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;
const network = (async () => { throw new TypeError("network"); }) as typeof fetch;

const row = {
  advisorRef: "adv-1",
  eventCount: 12,
  firstEventAt: "2026-12-07T08:00:00.000Z",
  lastEventAt: "2026-12-07T10:00:00.000Z",
  spanMinutes: 120,
  activeMinutes: 90.5,
  gapMinutes: 29.5,
  unknownMinutes: null,
  idleMinutes: 29.5,
  avgFirstResponseMinutes: 4.2,
  avgNoteAfterCallMinutes: null,
  avgSaleCycleMinutes: 60,
  abandonedCount: 1,
  counts: { "lead.opened": 3, "call.started": 2 },
  idleThresholdMinutes: 15,
};
const populated = { advisors: [row], window: { from: "son 24 saat", to: "şimdi" }, note: "x" };
const empty = { advisors: [], window: { from: "son 24 saat", to: "şimdi" }, note: "x" };
const failed = { ok: false, aborted: false, error: { kind: "loadFailed" } };

describe("danışman metrik yükleyicisi", () => {
  it("dolu ve geçerli boş yanıtı kabul eder; tek uca istek atar", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: RequestInfo | URL) => { urls.push(String(url)); return new Response(JSON.stringify(populated), { status: 200 }); }) as typeof fetch;
    expect(await loadAdvisors(fetchImpl)).toEqual({ ok: true, advisors: [row] });
    expect(urls).toEqual(["/api/integration/advisors"]);
    expect(await loadAdvisors(respond(200, empty))).toEqual({ ok: true, advisors: [] });
    expect(await loadAdvisors(respond(200, { advisors: [] }))).toEqual({ ok: true, advisors: [] });
  });

  it("401, 403, 429 ve diğer HTTP hataları ayrı hata türleri; boş liste değil", async () => {
    expect(await loadAdvisors(respond(401, { error: "x" }))).toEqual({ ok: false, aborted: false, error: { kind: "unauthorized" } });
    expect(await loadAdvisors(respond(403, { error: "x" }))).toEqual({ ok: false, aborted: false, error: { kind: "forbidden" } });
    expect(await loadAdvisors(respond(429, { error: "x" }))).toEqual({ ok: false, aborted: false, error: { kind: "rateLimited" } });
    expect(await loadAdvisors(respond(500, empty))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 500 } });
    expect(await loadAdvisors(respond(502, "<html>"))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 502 } });
  });

  it("ağ hatası ve geçersiz JSON yükleme hatası; iptal ayrı işaretlenir", async () => {
    expect(await loadAdvisors(network)).toEqual(failed);
    expect(await loadAdvisors(respond(200, "not json"))).toEqual(failed);
    const controller = new AbortController();
    const pending = loadAdvisors(((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false, aborted: true });
  });

  it("yanıt geldikten sonra iptal edilen istek sonuç yazmaz", async () => {
    const controller = new AbortController();
    const fetchImpl = (async () => { controller.abort(); return new Response(JSON.stringify(populated), { status: 200 }); }) as typeof fetch;
    expect(await loadAdvisors(fetchImpl, controller.signal)).toEqual({ ok: false, aborted: true });
  });

  it("eksik veya yanlış advisors dizisi reddedilir", async () => {
    expect(await loadAdvisors(respond(200, { window: {}, note: "x" }))).toEqual(failed);
    expect(await loadAdvisors(respond(200, { advisors: null }))).toEqual(failed);
    expect(await loadAdvisors(respond(200, { advisors: {} }))).toEqual(failed);
    expect(await loadAdvisors(respond(200, { advisors: "[]" }))).toEqual(failed);
    expect(await loadAdvisors(respond(200, { Advisors: [row] }))).toEqual(failed);
    expect(await loadAdvisors(respond(200, [row]))).toEqual(failed);
    expect(await loadAdvisors(respond(200, null))).toEqual(failed);
    expect(await loadAdvisors(respond(200, {}))).toEqual(failed);
  });

  it("AdvisorCard'ın kullandığı alanlara uymayan satırlar reddedilir", async () => {
    const bad: unknown[] = [
      null,
      "adv-1",
      { ...row, advisorRef: 7 },
      { ...row, advisorRef: undefined },
      { ...row, eventCount: "12" },
      { ...row, eventCount: 1.5 },
      { ...row, eventCount: -1 },
      { ...row, activeMinutes: null },
      { ...row, activeMinutes: "90" },
      { ...row, gapMinutes: undefined },
      { ...row, abandonedCount: null },
      { ...row, idleThresholdMinutes: "15" },
      { ...row, spanMinutes: null },
      { ...row, idleMinutes: undefined },
      { ...row, unknownMinutes: "5" },
      { ...row, unknownMinutes: undefined },
      { ...row, avgFirstResponseMinutes: "4" },
      { ...row, avgNoteAfterCallMinutes: undefined },
      { ...row, avgSaleCycleMinutes: {} },
      { ...row, counts: null },
      { ...row, counts: [] },
      { ...row, counts: { "lead.opened": "3" } },
      { ...row, firstEventAt: 0 },
      { ...row, lastEventAt: undefined },
    ];
    for (const item of bad) {
      expect(await loadAdvisors(respond(200, { advisors: [row, item] }))).toEqual(failed);
    }
    const { counts: _c, ...noCounts } = row;
    void _c;
    expect(isAdvisorMetrics(noCounts)).toBe(false);
    expect(isAdvisorMetrics({ ...row, unknownMinutes: 12.5, avgNoteAfterCallMinutes: 3, firstEventAt: null, lastEventAt: null, counts: {} })).toBe(true);
    expect(isAdvisorMetrics({ ...row, activeMinutes: Number.NaN })).toBe(false);
  });
});

describe("danışman sayfa durumu", () => {
  it("yükleme ve yeniden deneme eski kartları göstermeden başlar", () => {
    expect(advisorsLoadStart()).toEqual({ status: "loading", advisors: null, error: null });
  });

  it("hata listeyi boş dizi değil null bırakır", () => {
    for (const error of [{ kind: "unauthorized" }, { kind: "forbidden" }, { kind: "rateLimited" }, { kind: "loadFailed" }, { kind: "http", status: 500 }] as const) {
      expect(advisorsAfterLoad({ ok: false, aborted: false, error })).toEqual({ status: "failed", advisors: null, error });
    }
  });

  it("boş liste yalnız geçerli başarılı yanıttan; dolu yanıt satırları korur", () => {
    expect(advisorsAfterLoad({ ok: true, advisors: [] })).toEqual({ status: "ready", advisors: [], error: null });
    expect(advisorsAfterLoad({ ok: true, advisors: [row] })).toEqual({ status: "ready", advisors: [row], error: null });
  });

  it("hata mesajları anahtarlarla eşlenir ve TR/EN'de var", () => {
    expect(advisorsErrorMessage({ kind: "unauthorized" })).toEqual({ key: "advisors.sessionRequired" });
    expect(advisorsErrorMessage({ kind: "forbidden" })).toEqual({ key: "advisors.forbidden" });
    expect(advisorsErrorMessage({ kind: "rateLimited" })).toEqual({ key: "advisors.rateLimited" });
    expect(advisorsErrorMessage({ kind: "http", status: 503 })).toEqual({ key: "advisors.loadFailedHttp", values: { status: 503 } });
    expect(advisorsErrorMessage({ kind: "loadFailed" })).toEqual({ key: "advisors.loadFailed" });
    const keys = [
      "advisors.sessionRequired", "advisors.forbidden", "advisors.rateLimited", "advisors.loadFailed",
      "advisors.loadFailedHttp", "advisors.loading", "advisors.retry", "advisors.empty",
    ] as const;
    for (const locale of ["tr", "en"] as const) {
      for (const key of keys) {
        const text = t(locale, key as ShellKey);
        expect(text.trim()).not.toBe("");
        expect(text).not.toBe(key);
      }
      expect(t(locale, "advisors.loadFailedHttp")).toContain("{status}");
    }
    expect(t("tr", "advisors.retry")).toBe("Yeniden dene");
    expect(t("en", "advisors.retry")).toBe("Try again");
  });
});
