import { describe, expect, it } from "vitest";
import { listView } from "@/lib/kpi-view-state";
import { t } from "@/lib/i18n";

describe("KPI liste görünüm durumu", () => {
  it("başarısız yükleme boş ya da sonsuz yükleniyor değil, hata", () => {
    expect(listView(null, true)).toBe("failed");
    expect(listView([], true)).toBe("failed");
    expect(listView([1], true)).toBe("failed");
  });

  it("boş durum yalnız başarılı ve sıfır sonuçlu yüklemede", () => {
    expect(listView(null, false)).toBe("loading");
    expect(listView([], false)).toBe("empty");
    expect(listView([{ id: 1 }], false)).toBe("list");
  });

  it("hata metni boş durum metinlerinden farklı (TR/EN)", () => {
    for (const locale of ["tr", "en"] as const) {
      const failed = t(locale, "kpi.loadFailed");
      for (const empty of ["kpi.emptyLabels", "kpi.emptyPoints", "kpi.govEmpty"] as const) expect(failed).not.toBe(t(locale, empty));
    }
  });
});
