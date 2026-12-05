import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { t } from "../src/lib/i18n";

/** Organizasyon ekranı: yükleme HTTP yedek hatası TR/EN; 401/403 dalları ve veri akışı değişmez. */

const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/organization/page.tsx"), "utf8");

describe("organizasyon ekranı i18n", () => {
  it("HTTP yedek hatası iki dilde ayrı metin ve {status} ile döner", () => {
    expect(t("tr", "organization.loadFailedHttp", { status: 503 })).toBe("Organizasyon verisi yüklenemedi (HTTP 503).");
    expect(t("en", "organization.loadFailedHttp", { status: 503 })).toBe("Organization data could not be loaded (HTTP 503).");
  });

  it("sayfa metni locale üzerinden çözer; 401/403 dalları korunur; sabit Türkçe yedek kalmaz", () => {
    expect(page).toContain('throw new Error(formatMessage(readLocale(), "organization.loadFailedHttp", { status: orgRes.status }));');
    expect(page).toContain('if (orgRes.status === 401) throw new Error(t(readLocale(), "organization.sessionRequired"));');
    expect(page).toContain('if (orgRes.status === 403) throw new Error(t(readLocale(), "organization.forbidden"));');
    expect(page).not.toContain("`Organizasyon verisi yüklenemedi");
    const literal = page
      .split("\n")
      .filter((line) => /[çğışöüÇĞİŞÖÜ]/.test(line))
      .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
      .filter((line) => !/t\(locale|t\(readLocale|formatMessage\(/.test(line));
    expect(literal).toEqual([]);
  });

  it("dashboard ekranlarında sabit Türkçe `(HTTP ${…})` yedek şablonu kalmaz", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : full.endsWith(".tsx") ? [full] : [];
      });
    const offenders = walk(path.resolve(__dirname, "../src/app/dashboard")).filter((file) =>
      /`[^`]*[çğışöüÇĞİŞÖÜ][^`]*\(HTTP \$\{[^`]*`/.test(readFileSync(file, "utf8"))
    );
    expect(offenders).toEqual([]);
  });
});
