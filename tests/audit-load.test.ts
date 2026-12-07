import { describe, expect, it } from "vitest";
import { auditErrorForStatus, auditListView, auditLoadStart, loadAuditEvents } from "@/lib/audit-load";
import { t } from "@/lib/i18n";

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;

describe("denetim olayları yükleyicisi", () => {
  it("geçerli satırlar ve geçerli boş liste; limit URL'de", async () => {
    const urls: string[] = [];
    const rows = [{ id: "e1", actor: "a", type: "t", summary: "s", detail: null, created_at: "2026-12-07" }];
    const fetchImpl = (async (url: RequestInfo | URL) => { urls.push(String(url)); return new Response(JSON.stringify({ events: rows }), { status: 200 }); }) as typeof fetch;
    expect(await loadAuditEvents(25, fetchImpl)).toEqual({ ok: true, events: rows });
    expect(urls).toEqual(["/api/audit?limit=25"]);
    expect(await loadAuditEvents(500, respond(200, { events: [] }))).toEqual({ ok: true, events: [] });
  });

  it("404 ve 500 boş liste değil HTTP hatası; sunucu hata metni korunur", async () => {
    expect(await loadAuditEvents(100, respond(404, { error: "Bulunamadı" }))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 404, serverError: "Bulunamadı" } });
    expect(await loadAuditEvents(100, respond(500, "not json"))).toEqual({ ok: false, aborted: false, error: { kind: "http", status: 500, serverError: undefined } });
    expect(await loadAuditEvents(100, respond(401, {}))).toEqual({ ok: false, aborted: false, error: { kind: "unauthorized" } });
    expect(await loadAuditEvents(100, respond(403, {}))).toEqual({ ok: false, aborted: false, error: { kind: "forbidden" } });
    expect(await loadAuditEvents(100, respond(400, { error: "x" }))).toEqual({ ok: false, aborted: false, error: { kind: "invalidRequest" } });
  });

  it("ağ hatası, geçersiz JSON ve yanlış şekil yükleme hatası", async () => {
    const failed = { ok: false, aborted: false, error: { kind: "loadFailed" } };
    expect(await loadAuditEvents(100, (async () => { throw new TypeError("network"); }) as typeof fetch)).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, "not json"))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: "x" }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { rows: [] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, [{ id: "e" }]))).toEqual(failed);
  });

  it("bozuk satırlar render çökmesi yerine yükleme hatası", async () => {
    const failed = { ok: false, aborted: false, error: { kind: "loadFailed" } };
    const good = { id: "e1", actor: "a", type: "t", summary: "s", detail: null, created_at: "2026-12-07T10:00:00Z" };
    expect(await loadAuditEvents(100, respond(200, { events: null }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: [null] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: [{}] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: ["x"] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: [good, { ...good, id: "e2", created_at: 1733565600000 }] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: [{ ...good, detail: 42 }] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: [{ ...good, detail: undefined }] }))).toEqual(failed);
    const { summary: _omit, ...missingSummary } = good;
    void _omit;
    expect(await loadAuditEvents(100, respond(200, { events: [missingSummary] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: [{ ...good, entry_hash: 7 }] }))).toEqual(failed);
    expect(await loadAuditEvents(100, respond(200, { events: [{ ...good, prev_hash: {} }] }))).toEqual(failed);
  });

  it("hash alanları yoksa, null ya da metinse ve detail metinse satır geçerli", async () => {
    const good = { id: "e1", actor: "a", type: "t", summary: "s", detail: "d", created_at: "2026-12-07T10:00:00Z" };
    for (const row of [good, { ...good, entry_hash: null, prev_hash: null }, { ...good, entry_hash: "ab", prev_hash: "cd" }]) {
      expect(await loadAuditEvents(100, respond(200, { events: [row] }))).toEqual({ ok: true, events: [row] });
    }
  });

  it("iptal edilen istek hata olarak değil iptal olarak işaretlenir", async () => {
    const controller = new AbortController();
    const pending = loadAuditEvents(100, ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ ok: false, aborted: true });
  });

  it("limit değişimi/yeniden deneme yüklemeyi sıfırdan başlatır (eski olay ve hata yok)", () => {
    expect(auditLoadStart()).toEqual({ loading: true, error: null, events: [] });
  });

  it("boş durum yalnız başarılı ve sıfır olaylı yüklemede", () => {
    expect(auditListView(true, false, 0)).toBe("loading");
    expect(auditListView(true, true, 3)).toBe("loading");
    expect(auditListView(false, true, 0)).toBe("failed");
    expect(auditListView(false, false, 0)).toBe("empty");
    expect(auditListView(false, false, 2)).toBe("list");
  });

  it("durum koduna göre hata türü", () => {
    expect(auditErrorForStatus(401)).toEqual({ kind: "unauthorized" });
    expect(auditErrorForStatus(503, "x")).toEqual({ kind: "http", status: 503, serverError: "x" });
  });

  it("yükleniyor/hata/boş/yeniden dene metinleri TR ve EN'de var ve ayrık", () => {
    for (const locale of ["tr", "en"] as const) {
      for (const key of ["audit.loading", "audit.loadFailed", "audit.empty", "audit.retry"] as const) expect(t(locale, key).trim()).not.toBe("");
      expect(t(locale, "audit.loadFailed")).not.toBe(t(locale, "audit.empty"));
    }
    expect(t("tr", "audit.retry")).toBe("Yeniden dene");
    expect(t("en", "audit.retry")).toBe("Try again");
  });
});
