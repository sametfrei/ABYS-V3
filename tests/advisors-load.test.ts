import { describe, expect, it } from "vitest";
import {
  advisorsAfterLoad,
  advisorsErrorMessage,
  advisorsLoadStart,
  isAdvisorMetrics,
  isTimelineEntry,
  loadAdvisors,
  loadTimeline,
  timelineAfterLoad,
  timelineLoadStart,
  timelineUrl,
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

  it("401, 403, 429 ve diğer HTTP hataları ayrı hata türleri; boş liste değil; string API metni korunur", async () => {
    expect(await loadAdvisors(respond(401, { error: "Yetki gerekli" }))).toEqual({ ok: false, aborted: false, error: { kind: "unauthorized", message: "Yetki gerekli" } });
    expect(await loadAdvisors(respond(403, { error: "x" }))).toEqual({ ok: false, aborted: false, error: { kind: "forbidden", message: "x" } });
    expect(await loadAdvisors(respond(429, { error: "Çok fazla istek" }))).toEqual({ ok: false, aborted: false, error: { kind: "rateLimited", message: "Çok fazla istek" } });
    expect(await loadAdvisors(respond(500, empty))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 500 } });
    expect(await loadAdvisors(respond(502, "<html>"))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 502 } });
    expect(await loadAdvisors(respond(503, { error: { code: "X" } }))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 503 } });
    expect(await loadAdvisors(respond(401, { error: "   " }))).toEqual({ ok: false, aborted: false, error: { kind: "unauthorized" } });
    expect(await loadAdvisors(respond(429, { error: 42 }))).toEqual({ ok: false, aborted: false, error: { kind: "rateLimited" } });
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
      { ...row, spanMinutes: -1 },
      { ...row, activeMinutes: -0.5 },
      { ...row, idleMinutes: -3 },
      { ...row, idleThresholdMinutes: 15.5 },
      { ...row, idleThresholdMinutes: -15 },
      { ...row, abandonedCount: 0.5 },
      { ...row, unknownMinutes: -1 },
      { ...row, avgFirstResponseMinutes: -2 },
      { ...row, counts: { "lead.opened": 1.5 } },
      { ...row, counts: { "lead.opened": -1 } },
    ];
    for (const item of bad) {
      expect(await loadAdvisors(respond(200, { advisors: [row, item] }))).toEqual(failed);
    }
    const { counts: _c, ...noCounts } = row;
    void _c;
    expect(isAdvisorMetrics(noCounts)).toBe(false);
    expect(isAdvisorMetrics({ ...row, unknownMinutes: 12.5, avgNoteAfterCallMinutes: 3, firstEventAt: null, lastEventAt: null, counts: {} })).toBe(true);
    expect(isAdvisorMetrics({ ...row, activeMinutes: Number.NaN })).toBe(false);
    // JSON'da temsil edilemeyen değerler doğrudan doğrulayıcıyla sınanır.
    expect(isAdvisorMetrics({ ...row, gapMinutes: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isAdvisorMetrics({ ...row, avgSaleCycleMinutes: Number.NaN })).toBe(false);
    expect(isAdvisorMetrics({ ...row, counts: new Map() })).toBe(false);
    expect(isAdvisorMetrics({ ...row, counts: Object.create(null) })).toBe(true);
  });
});

const entry = { at: "2026-12-07T08:00:00.000Z", eventType: "lead.opened", subjectRef: "lead-9", gapMinutesBefore: null, isIdleGap: false };
const idleEntry = { at: "2026-12-07T09:00:00.000Z", eventType: "call.started", subjectRef: null, gapMinutesBefore: 60, isIdleGap: true };
const timelineBody = (advisorRef: string, timeline: unknown = [entry, idleEntry]) => ({ advisorRef, timeline });

describe("danışman zaman çizelgesi yükleyicisi", () => {
  it("dolu ve geçerli boş çizelgeyi kabul eder; danışman referansı URL'de kodlanır", async () => {
    const urls: string[] = [];
    const ref = "Ayşe & Ali/#1?x=y";
    const fetchImpl = (async (url: RequestInfo | URL) => { urls.push(String(url)); return new Response(JSON.stringify(timelineBody(ref)), { status: 200 }); }) as typeof fetch;
    expect(await loadTimeline(ref, fetchImpl)).toEqual({ ok: true, advisorRef: ref, timeline: [entry, idleEntry] });
    expect(urls).toEqual([timelineUrl(ref)]);
    expect(urls[0]).toBe("/api/integration/advisors?timeline=1&advisor=Ay%C5%9Fe%20%26%20Ali%2F%231%3Fx%3Dy");
    expect(new URL(urls[0], "http://x").searchParams.get("advisor")).toBe(ref);
    expect(new URL(urls[0], "http://x").searchParams.get("timeline")).toBe("1");
    expect(await loadTimeline("adv-1", respond(200, timelineBody("adv-1", [])))).toEqual({ ok: true, advisorRef: "adv-1", timeline: [] });
  });

  it("başka danışmana ait yanıt reddedilir", async () => {
    expect(await loadTimeline("adv-1", respond(200, timelineBody("adv-2")))).toEqual(failed);
    expect(await loadTimeline("adv-1", respond(200, timelineBody("ADV-1")))).toEqual(failed);
    expect(await loadTimeline("adv-1", respond(200, { timeline: [entry] }))).toEqual(failed);
    expect(await loadTimeline("adv-1", respond(200, { advisorRef: null, timeline: [entry] }))).toEqual(failed);
  });

  it("eksik veya yanlış timeline dizisi boş çizelgeye çevrilmez", async () => {
    for (const body of [{ advisorRef: "adv-1" }, timelineBody("adv-1", null), timelineBody("adv-1", {}), timelineBody("adv-1", "[]"), [entry], null, {}]) {
      expect(await loadTimeline("adv-1", respond(200, body))).toEqual(failed);
    }
  });

  it("bozuk satırlar reddedilir", async () => {
    const bad: unknown[] = [
      null,
      "x",
      { ...entry, at: undefined },
      { ...entry, at: 1733558400000 },
      { ...entry, at: "dün" },
      { ...entry, at: "2026-12-07" },
      { ...entry, at: "2026-13-45T99:00:00Z" },
      { ...entry, eventType: null },
      { ...entry, eventType: 3 },
      { ...entry, subjectRef: undefined },
      { ...entry, subjectRef: 9 },
      { ...entry, gapMinutesBefore: "60" },
      { ...entry, gapMinutesBefore: undefined },
      { ...entry, isIdleGap: "false" },
      { ...entry, isIdleGap: undefined },
    ];
    for (const item of bad) {
      expect(isTimelineEntry(item)).toBe(false);
      expect(await loadTimeline("adv-1", respond(200, timelineBody("adv-1", [entry, item])))).toEqual(failed);
    }
    expect(isTimelineEntry({ ...entry, at: "2026-12-07T08:00:00+03:00", gapMinutesBefore: 0 })).toBe(true);
    expect(isTimelineEntry({ ...entry, gapMinutesBefore: Number.NaN })).toBe(false);
    expect(isTimelineEntry({ ...entry, gapMinutesBefore: Number.POSITIVE_INFINITY })).toBe(false);
  });

  it("HTTP, ağ ve JSON hataları; API metni korunur", async () => {
    expect(await loadTimeline("adv-1", respond(401, { error: "Yetki gerekli" }))).toEqual({ ok: false, aborted: false, error: { kind: "unauthorized", message: "Yetki gerekli" } });
    expect(await loadTimeline("adv-1", respond(403, {}))).toEqual({ ok: false, aborted: false, error: { kind: "forbidden" } });
    expect(await loadTimeline("adv-1", respond(429, { error: "Yavaş" }))).toEqual({ ok: false, aborted: false, error: { kind: "rateLimited", message: "Yavaş" } });
    expect(await loadTimeline("adv-1", respond(400, { error: "Danışman gerekli" }))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 400, message: "Danışman gerekli" } });
    expect(await loadTimeline("adv-1", respond(500, "<html>"))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 500 } });
    expect(await loadTimeline("adv-1", network)).toEqual(failed);
    expect(await loadTimeline("adv-1", respond(200, "not json"))).toEqual(failed);
  });

  it("iptal edilen istek (uçuşta veya yanıttan sonra) sonuç değil iptal döndürür", async () => {
    const controller = new AbortController();
    const pending = loadTimeline("adv-1", ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false, aborted: true });
    const late = new AbortController();
    const fetchImpl = (async () => { late.abort(); return new Response(JSON.stringify(timelineBody("adv-1")), { status: 200 }); }) as typeof fetch;
    expect(await loadTimeline("adv-1", fetchImpl, late.signal)).toEqual({ ok: false, aborted: true });
    const lateError = new AbortController();
    const errorImpl = (async () => { lateError.abort(); return new Response(JSON.stringify({ error: "x" }), { status: 500 }); }) as typeof fetch;
    expect(await loadTimeline("adv-1", errorImpl, lateError.signal)).toEqual({ ok: false, aborted: true });
  });
});

describe("zaman çizelgesi durumu", () => {
  const ok = { ok: true as const, advisorRef: "adv-1", timeline: [entry] };

  it("açılış ve yeniden deneme eski olayları ve hatayı temizler", () => {
    expect(timelineLoadStart("adv-1")).toEqual({ advisorRef: "adv-1", status: "loading", timeline: null, error: null });
  });

  it("açık danışmanın sonucu uygulanır; boş liste yalnız geçerli yanıttan", () => {
    expect(timelineAfterLoad(timelineLoadStart("adv-1"), "adv-1", ok)).toEqual({ advisorRef: "adv-1", status: "ready", timeline: [entry], error: null });
    expect(timelineAfterLoad(timelineLoadStart("adv-1"), "adv-1", { ok: true, advisorRef: "adv-1", timeline: [] })).toEqual({ advisorRef: "adv-1", status: "ready", timeline: [], error: null });
    expect(timelineAfterLoad(timelineLoadStart("adv-1"), "adv-1", { ok: false, aborted: false, error: { kind: "loadFailed" } })).toEqual({ advisorRef: "adv-1", status: "failed", timeline: null, error: { kind: "loadFailed" } });
  });

  it("başka danışmana geçildiyse, modal kapandıysa veya istek iptal edildiyse geç yanıt yok sayılır", () => {
    const other = timelineLoadStart("adv-2");
    expect(timelineAfterLoad(other, "adv-1", ok)).toBe(other);
    expect(timelineAfterLoad(null, "adv-1", ok)).toBeNull();
    const loading = timelineLoadStart("adv-1");
    expect(timelineAfterLoad(loading, "adv-1", { ok: false, aborted: true })).toBe(loading);
    const ready = timelineAfterLoad(loading, "adv-1", ok);
    expect(timelineAfterLoad(ready, "adv-1", { ok: false, aborted: false, error: { kind: "loadFailed" } })).toBe(ready);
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

  it("API'nin string hata metni yerelleştirilmiş yedeğin önüne geçer", () => {
    expect(advisorsErrorMessage({ kind: "unauthorized", message: "Oturum yok" })).toEqual({ text: "Oturum yok" });
    expect(advisorsErrorMessage({ kind: "http", status: 400, message: "Danışman gerekli" }, "timeline")).toEqual({ text: "Danışman gerekli" });
    expect(advisorsErrorMessage({ kind: "http", status: 500 }, "timeline")).toEqual({ key: "advisors.timelineFailedHttp", values: { status: 500 } });
    expect(advisorsErrorMessage({ kind: "loadFailed" }, "timeline")).toEqual({ key: "advisors.timelineFailed" });
    expect(advisorsErrorMessage({ kind: "forbidden" }, "timeline")).toEqual({ key: "advisors.forbidden" });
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
      "advisors.timelineFailed", "advisors.timelineFailedHttp", "advisors.timelineRetry", "advisors.modalEmpty",
    ] as const;
    for (const locale of ["tr", "en"] as const) {
      for (const key of keys) {
        const text = t(locale, key as ShellKey);
        expect(text.trim()).not.toBe("");
        expect(text).not.toBe(key);
      }
      expect(t(locale, "advisors.loadFailedHttp")).toContain("{status}");
      expect(t(locale, "advisors.timelineFailedHttp")).toContain("{status}");
    }
    expect(t("tr", "advisors.retry")).toBe("Yeniden dene");
    expect(t("en", "advisors.retry")).toBe("Try again");
    expect(t("tr", "advisors.timelineRetry")).toBe("Zaman çizelgesini yeniden dene");
    expect(t("en", "advisors.timelineRetry")).toBe("Retry timeline");
  });
});
