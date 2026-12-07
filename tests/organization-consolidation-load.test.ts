import { describe, expect, it } from "vitest";
import {
  consolidationAfterLoad,
  consolidationErrorMessage,
  consolidationLoadStart,
  isConsolidationPayload,
  loadConsolidation,
} from "@/lib/organization-consolidation-load";
import { t, type ShellKey } from "@/lib/i18n";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;
const network = (async () => { throw new TypeError("network"); }) as typeof fetch;

const org = { id: "g", name: "Grup", kind: "group", currency: "TRY", openSignals: 2, openDecisions: 1, openActions: 1, overdueActions: 0 };
const decision = { id: "case-1", orgId: "g", orgName: "Grup", title: "Karar", severity: "critical", confidence: 90, createdAt: "2026-12-07T08:00:00.000Z" };
const populated = { rootOrgId: "g", organizations: [org], totals: { openSignals: 2, openDecisions: 1, openActions: 1, overdueActions: 0 }, topDecisions: [decision] };
const empty = { rootOrgId: "g", organizations: [], totals: { openSignals: 0, openDecisions: 0, openActions: 0, overdueActions: 0 }, topDecisions: [] };
const failed = { ok: false, aborted: false, error: { kind: "loadFailed" } };

describe("konsolide görünüm yükleyicisi", () => {
  it("dolu ve geçerli boş yanıtı kabul eder; tek uca istek atar", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: RequestInfo | URL) => { urls.push(String(url)); return new Response(JSON.stringify(populated), { status: 200 }); }) as typeof fetch;
    expect(await loadConsolidation(fetchImpl)).toEqual({ ok: true, value: populated });
    expect(urls).toEqual(["/api/organizations/consolidation"]);
    expect(await loadConsolidation(respond(200, empty))).toEqual({ ok: true, value: empty });
  });

  it("401, 403 ve 503 ayrı hata türleri; sıfır toplam değil", async () => {
    expect(await loadConsolidation(respond(401, { error: "x" }))).toEqual({ ok: false, aborted: false, error: { kind: "unauthorized" } });
    expect(await loadConsolidation(respond(403, { error: "x" }))).toEqual({ ok: false, aborted: false, error: { kind: "forbidden" } });
    expect(await loadConsolidation(respond(503, { error: "migration", code: "MIGRATION_APPROVAL_REQUIRED" }))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 503 } });
    expect(await loadConsolidation(respond(500, empty))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 500 } });
  });

  it("ağ hatası ve geçersiz JSON yükleme hatası; iptal ayrı işaretlenir", async () => {
    expect(await loadConsolidation(network)).toEqual(failed);
    expect(await loadConsolidation(respond(200, "not json"))).toEqual(failed);
    const controller = new AbortController();
    const pending = loadConsolidation(((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false, aborted: true });
  });

  it("eksik veya yanlış toplamlar reddedilir", async () => {
    const { totals: _t, ...noTotals } = populated;
    void _t;
    expect(await loadConsolidation(respond(200, noTotals))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, totals: null }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, totals: { openSignals: 1 } }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, totals: { ...populated.totals, overdueActions: "1" } }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, totals: { ...populated.totals, openDecisions: -1 } }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, totals: { ...populated.totals, openActions: 1.5 } }))).toEqual(failed);
  });

  it("yanlış diziler ve repo çıktısına uymayan satırlar reddedilir", async () => {
    expect(await loadConsolidation(respond(200, { ...populated, organizations: null }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, topDecisions: {} }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, organizations: [{ ...org, openSignals: null }] }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, organizations: [null] }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, organizations: [{ ...org, kind: "holding" }] }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, organizations: [{ ...org, currency: null }] }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, topDecisions: [{ ...decision, title: 7 }] }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, topDecisions: [{ ...decision, confidence: "90" }] }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, topDecisions: [{ ...decision, confidence: 90.5 }] }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, { ...populated, rootOrgId: null }))).toEqual(failed);
    expect(await loadConsolidation(respond(200, [populated]))).toEqual(failed);
    for (const kind of ["group", "company", "branch"]) {
      expect(isConsolidationPayload({ ...populated, organizations: [{ ...org, kind }] })).toBe(true);
    }
  });
});

describe("konsolide görünüm durumu", () => {
  it("yükleme ve yeniden deneme eski toplam/kararları göstermeden başlar", () => {
    expect(consolidationLoadStart()).toEqual({ status: "loading", totals: null, metrics: {}, topDecisions: [], error: null });
  });

  it("hata toplamları sıfır değil boş (null) bırakır; eski kararlar temizlenir", () => {
    expect(consolidationAfterLoad({ ok: false, aborted: false, error: { kind: "forbidden" } })).toEqual({
      status: "failed", totals: null, metrics: {}, topDecisions: [], error: { kind: "forbidden" },
    });
  });

  it("sıfır toplamlar yalnız geçerli başarılı yanıttan; kurum metrikleri id ile eşlenir", () => {
    const ready = consolidationAfterLoad({ ok: true, value: populated as never });
    expect(ready.status).toBe("ready");
    expect(ready.totals).toEqual(populated.totals);
    expect(ready.metrics).toEqual({ g: org });
    expect(ready.topDecisions).toEqual([decision]);
    expect(consolidationAfterLoad({ ok: true, value: empty as never })).toEqual({
      status: "ready", totals: empty.totals, metrics: {}, topDecisions: [], error: null,
    });
  });

  it("hata mesajları mevcut anahtarlarla eşlenir ve TR/EN'de var", () => {
    expect(consolidationErrorMessage({ kind: "unauthorized" })).toEqual({ key: "organization.sessionRequired" });
    expect(consolidationErrorMessage({ kind: "forbidden" })).toEqual({ key: "organization.forbidden" });
    expect(consolidationErrorMessage({ kind: "http", status: 503 })).toEqual({ key: "organization.consolidationLoadFailedHttp", values: { status: 503 } });
    expect(consolidationErrorMessage({ kind: "loadFailed" })).toEqual({ key: "organization.consolidationLoadFailed" });
    const keys = [
      "organization.sessionRequired", "organization.forbidden", "organization.consolidationLoadFailed",
      "organization.consolidationLoadFailedHttp", "organization.consolidationLoading", "organization.retry",
    ] as const;
    for (const locale of ["tr", "en"] as const) {
      for (const key of keys) {
        const text = t(locale, key as ShellKey);
        expect(text.trim()).not.toBe("");
        expect(text).not.toBe(key);
      }
      expect(t(locale, "organization.consolidationLoadFailedHttp")).toContain("{status}");
    }
    expect(t("tr", "organization.retry")).toBe("Yeniden dene");
    expect(t("en", "organization.retry")).toBe("Try again");
  });
});
