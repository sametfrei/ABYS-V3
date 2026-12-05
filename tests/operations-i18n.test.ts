import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { t } from "../src/lib/i18n";

/**
 * Operasyon ekranı: durum yükleme ve AI bağlantı testi HTTP yedek hatası TR/EN.
 * Sunucunun daha özgül alanları (issueCode → issue → error → state) önceliğini korur;
 * yoklama, test, durum ve yetki mantığı değişmez.
 */

const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/operations/page.tsx"), "utf8");

describe("operasyon ekranı HTTP yedek hatası i18n", () => {
  it("ops.httpError iki dilde ayrı metin ve {status} ile döner", () => {
    expect(t("tr", "ops.httpError", { status: 503 })).toBe("Sunucu HTTP 503 döndürdü");
    expect(t("en", "ops.httpError", { status: 503 })).toBe("Server returned HTTP 503");
  });

  it("opsCopy(locale) yedek metni durum koduyla sunar", () => {
    expect(page).toContain('httpError: (status: number) => t(locale, "ops.httpError", { status }),');
  });

  it("durum yükleme çağrısı yedek metni locale'den üretir; useCallback bağımlılıkları değişmez", () => {
    expect(page).toContain('const res = await fetch("/api/operations/status", { cache: "no-store" });');
    expect(page).toContain("if (!res.ok) throw new Error(opsCopy(readLocale() as Locale).httpError(res.status));");
    expect(page).toMatch(/setLoading\(false\);\n\s+\}\n\s+\}, \[\]\);/);
  });

  it("AI testi: issueCode/issue/error/state önceliği korunur, yalnızca son yedek yerelleşir", () => {
    expect(page).toContain('const res = await fetch("/api/operations/ai-test", { method: "POST" });');
    expect(page).toContain('? t(locale, `ops.issue.${body.issueCode}` as ShellKey, body.issueParams)');
    expect(page).toContain(": (body.issue ?? body.error ?? body.state ?? c.httpError(res.status))");
  });

  it("dashboard ve bileşenlerde sabit `HTTP ${…}` şablonu kalmaz", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : full.endsWith(".tsx") ? [full] : [];
      });
    const files = [...walk(path.resolve(__dirname, "../src/app/dashboard")), ...walk(path.resolve(__dirname, "../src/components"))];
    const offenders = files.filter((file) => /`[^`]*HTTP \$\{[^`]*`/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
