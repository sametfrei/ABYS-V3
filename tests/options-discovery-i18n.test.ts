import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { t, type ShellKey } from "../src/lib/i18n";

/**
 * Seçenekler ve keşif ekranları: sunucu `error` alanı göndermediğinde gösterilen
 * HTTP yedek hata metinleri TR/EN sözlükten gelir. Değerlendirme/optimizasyon
 * mantığı, varsayılan düzenlenebilir değerler ve API istekleri bu kapsamda değildir.
 */

const read = (rel: string) => readFileSync(path.resolve(__dirname, "..", rel), "utf8");
const options = read("src/app/dashboard/options/page.tsx");
const discovery = read("src/app/dashboard/discovery/page.tsx");

const HTTP_KEYS = [
  "options.evaluateFailedHttp",
  "options.optimizeFailedHttp",
  "discovery.loadFailedHttp",
  "discovery.confirmFailedHttp",
  "discovery.draftFailedHttp",
] as ShellKey[];

describe("seçenekler/keşif HTTP yedek hata metinleri TR/EN", () => {
  it("her anahtarın iki dilde ayrı metni ve {status} yer tutucusu var", () => {
    for (const key of HTTP_KEYS) {
      const tr = t("tr", key, { status: 503 });
      const en = t("en", key, { status: 503 });
      expect(tr, key).not.toBe(key);
      expect(en, key).not.toBe(key);
      expect(tr, key).not.toBe(en);
      expect(tr, key).toContain("HTTP 503");
      expect(en, key).toContain("HTTP 503");
      expect(en, key).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
    }
  });

  it("503 ile iki dilde gerçek çıktı doğrudur", () => {
    const expected: Record<string, { tr: string; en: string }> = {
      "options.evaluateFailedHttp": { tr: "Değerlendirme başarısız (HTTP 503).", en: "Evaluation failed (HTTP 503)." },
      "options.optimizeFailedHttp": { tr: "Optimizasyon başarısız (HTTP 503).", en: "Optimization failed (HTTP 503)." },
      "discovery.loadFailedHttp": { tr: "Keşif analizi yüklenemedi (HTTP 503).", en: "Discovery analysis could not be loaded (HTTP 503)." },
      "discovery.confirmFailedHttp": { tr: "Onaylama başarısız (HTTP 503).", en: "Confirmation failed (HTTP 503)." },
      "discovery.draftFailedHttp": { tr: "Taslak oluşturulamadı (HTTP 503).", en: "Could not create the draft (HTTP 503)." },
    };
    for (const key of HTTP_KEYS) {
      expect(t("tr", key, { status: 503 })).toBe(expected[key].tr);
      expect(t("en", key, { status: 503 })).toBe(expected[key].en);
    }
  });

  it("sayfalar yedek metni locale üzerinden çözer; sunucu hatası önce gelir", () => {
    expect(options).toContain('body.error ?? formatMessage(readLocale(), "options.evaluateFailedHttp", { status: res.status })');
    expect(options).toContain('body.error ?? formatMessage(readLocale(), "options.optimizeFailedHttp", { status: res.status })');
    expect(discovery).toContain('body.error ?? formatMessage(readLocale(), "discovery.loadFailedHttp", { status: res.status })');
    expect(discovery).toContain('body.error ?? formatMessage(readLocale(), "discovery.confirmFailedHttp", { status: res.status })');
    expect(discovery).toContain('body.error ?? formatMessage(readLocale(), "discovery.draftFailedHttp", { status: res.status })');
    for (const page of [options, discovery]) expect(page).not.toMatch(/`[^`]*\(HTTP \$\{res\.status\}\)[^`]*`/);
    for (const old of ["`Değerlendirme başarısız (HTTP", "`Optimizasyon başarısız (HTTP"]) expect(options).not.toContain(old);
    for (const old of ["`Keşif analizi yüklenemedi (HTTP", "`Onaylama başarısız (HTTP", "`Taslak oluşturulamadı (HTTP"]) expect(discovery).not.toContain(old);
  });

  it("keşif ekranında yorum dışı Türkçe sabit metin yok; seçeneklerde yalnızca düzenlenebilir varsayılan değerler kalır", () => {
    const literals = (page: string) =>
      page
        .split("\n")
        .filter((line) => /[çğışöüÇĞİŞÖÜ]/.test(line))
        .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
        .filter((line) => !/t\(locale|t\(readLocale|formatMessage\(/.test(line));
    expect(literals(discovery)).toEqual([]);
    // Bunlar kullanıcının düzenlediği giriş alanlarının başlangıç değerleri ve API'ye giden
    // hedef etiketi; arayüz metni değil, bu dilimde bilerek değiştirilmedi.
    const remaining = literals(options).map((line) => line.trim());
    expect(remaining.length).toBeGreaterThan(0);
    expect(remaining.every((line) => /^\{ id: |^label: "|^objectiveLabel: "/.test(line))).toBe(true);
  });

  it("yeni eklenen seçenek/tahsis satırının varsayılan etiketi locale'den gelir; kimlik ve puanlar değişmez", () => {
    expect(options).toContain('label: formatMessage(readLocale(), "options.newOptionLabel", { letter: String.fromCharCode(65 + list.length) })');
    expect(options).toContain('label: formatMessage(readLocale(), "options.newAllocationLabel", { n: list.length + 1 })');
    expect(options).not.toContain("`Seçenek ${");
    expect(options).not.toContain("`Tahsis ${");
    expect(t("tr", "options.newOptionLabel", { letter: "C" })).toBe("Seçenek C");
    expect(t("en", "options.newOptionLabel", { letter: "C" })).toBe("Option C");
    expect(t("tr", "options.newAllocationLabel", { n: 3 })).toBe("Tahsis 3");
    expect(t("en", "options.newAllocationLabel", { n: 3 })).toBe("Allocation 3");
  });
});
