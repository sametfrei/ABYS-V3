import { describe, expect, it } from "vitest";
import { loadSavedReports } from "@/lib/reports/load-saved";
import { t } from "@/lib/i18n";

const report = { id: "r1", title: "T", reportType: "daily", roleId: "ceo", content: "c", createdAt: "2026-12-07T00:00:00Z", createdByName: "A" };
const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as typeof fetch;

describe("kayıtlı rapor yüklemesi", () => {
  it("başarılı yanıt: raporlar; sıfır sonuç boş liste (boş durum yalnız burada)", async () => {
    expect(await loadSavedReports(respond(200, { reports: [report] }))).toEqual({ ok: true, reports: [report] });
    expect(await loadSavedReports(respond(200, { reports: [] }))).toEqual({ ok: true, reports: [] });
  });

  it("HTTP hatası, ağ hatası ve beklenmeyen gövde boş liste değil, hata döner", async () => {
    expect(await loadSavedReports(respond(500, { error: "x" }))).toEqual({ ok: false });
    expect(await loadSavedReports(respond(401, { reports: [] }))).toEqual({ ok: false });
    expect(await loadSavedReports((async () => { throw new TypeError("network"); }) as typeof fetch)).toEqual({ ok: false });
    expect(await loadSavedReports(respond(200, { items: [] }))).toEqual({ ok: false });
    expect(await loadSavedReports(respond(200, "not json"))).toEqual({ ok: false });
  });

  it("iptal sinyali fetch'e iletilir; iptal edilen istek sonuç yazmaz (çağıran aborted'ı kontrol eder)", async () => {
    let seen: AbortSignal | undefined;
    const controller = new AbortController();
    const fetchImpl = ((_: RequestInfo | URL, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    }) as typeof fetch;
    const pending = loadSavedReports(fetchImpl, controller.signal);
    controller.abort();
    expect(seen).toBe(controller.signal);
    expect(await pending).toEqual({ ok: false });
    expect(controller.signal.aborted).toBe(true);
  });

  it("yükleniyor/hata/yeniden dene metinleri TR ve EN'de var ve boş durumdan farklı", () => {
    for (const locale of ["tr", "en"] as const) {
      for (const key of ["reports.loading", "reports.loadFailed", "reports.retry", "dashboard.routeLoading"] as const) {
        expect(t(locale, key).trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
      expect(t(locale, "reports.loadFailed")).not.toBe(t(locale, "reports.empty"));
    }
  });
});
