import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { t } from "../src/lib/i18n";

/** Kurumsal hafıza: belge erişim kısıtı seçenekleri TR/EN sözlükten gelir; değerler değişmez. */

const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/memory/page.tsx"), "utf8");
const OPTIONS = [
  ["", "memory.docs.roleAny", "Tüm roller erişebilir", "All roles can access"],
  ["ceo", "memory.docs.roleCeo", "Yalnızca CEO", "CEO only"],
  ["sys_admin", "memory.docs.roleSysAdmin", "Yalnızca sistem yöneticisi", "System administrator only"],
  ["auditor", "memory.docs.roleAuditor", "Yalnızca denetçi", "Auditor only"],
] as const;

describe("kurumsal hafıza belge rol kısıtı i18n", () => {
  it("her seçenek aynı değeri korur ve etiketi sözlük anahtarından alır", () => {
    for (const [value, key] of OPTIONS) {
      expect(page, key).toContain(`<option value="${value}">{t(locale, "${key}")}</option>`);
    }
  });

  it("eski sabit Türkçe etiketler sayfada kalmaz", () => {
    for (const [, , tr] of OPTIONS) expect(page, tr).not.toContain(`>${tr}</option>`);
  });

  it("anahtarlar TR ve EN etiket döndürür", () => {
    for (const [, key, tr, en] of OPTIONS) {
      expect(t("tr", key)).toBe(tr);
      expect(t("en", key)).toBe(en);
    }
  });

  it("belgeler sekmesi 401 mesajı TR/EN sözlükten gelir ve aynı hata alanında gösterilir", () => {
    expect(t("tr", "memory.docs.sessionRequired")).toBe("Belgeler kurumsal oturum gerektirir.");
    expect(t("en", "memory.docs.sessionRequired")).toBe("Documents require an organization session.");
    expect(page).toMatch(/if \(r\.status === 401\) \{\n\s+setError\(t\(readLocale\(\), "memory\.docs\.sessionRequired"\)\);\n\s+setDocs\(\[\]\);/);
    expect(page).not.toContain('setError("Belgeler kurumsal oturum gerektirir.")');
    // Hata, DocumentsTab'in kendi `error` durumundan render edilir.
    expect(page).toContain('{error && <p className="text-sm text-abys-critical">{error}</p>}');
  });

  it("set*/throw çağrılarında sabit ASCII Türkçe mesaj kalmaz", () => {
    expect(page).not.toMatch(/set(Error|FileError|FileOkMsg)\(\s*"[^"]+"/);
  });
});
