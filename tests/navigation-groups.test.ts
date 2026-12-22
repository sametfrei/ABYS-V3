import { describe, expect, it } from "vitest";
import { arrangeNav, DASHBOARD_NAV, NAV_GROUPS, QUICK_NAV_HREFS } from "../src/lib/navigation";
import { t } from "../src/lib/i18n";

describe("kenar çubuğu grupları", () => {
  it("her gezinme öğesi hızlı erişimde ya da tam olarak bir grupta bulunur", () => {
    const placed = [...QUICK_NAV_HREFS, ...NAV_GROUPS.flatMap((g) => g.hrefs)];
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual(DASHBOARD_NAV.map((i) => i.href).sort());
  });

  it("hızlı erişim kısa kalır ve başlangıç ekranıyla başlar", () => {
    expect(QUICK_NAV_HREFS[0]).toBe("/dashboard");
    expect(QUICK_NAV_HREFS.length).toBeLessThanOrEqual(7);
    expect(QUICK_NAV_HREFS).toContain("/dashboard/data");
  });

  it("grup başlıkları iki dilde dolu ve farklı", () => {
    for (const g of NAV_GROUPS) {
      expect(t("tr", g.labelKey).length).toBeGreaterThan(2);
      expect(t("en", g.labelKey)).not.toBe(t("tr", g.labelKey));
    }
  });

  it("yetkiyle gizlenen öğeler düzenden düşer, boş grup gösterilmez", () => {
    const visible = DASHBOARD_NAV.filter((i) => !["/dashboard/organization", "/dashboard/operations", "/dashboard/advisors", "/dashboard/audit", "/dashboard/settings"].includes(i.href));
    const { quick, groups } = arrangeNav(visible);
    expect(quick.map((i) => i.href)).toEqual(QUICK_NAV_HREFS);
    expect(groups.map((g) => g.id)).not.toContain("admin");
  });
});
