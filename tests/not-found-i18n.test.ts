import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 404 sayfası: dil kök layout gibi `abys_lang` çerezinden okunur; çerez yoksa
 * veya geçersizse Türkçe. Bağlantı hedefleri (/dashboard, /login) değişmez.
 */

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "abys_lang" && cookie.value !== undefined ? { name, value: cookie.value } : undefined),
  }),
}));

const { default: NotFound } = await import("../src/app/not-found");
const render = async () => renderToStaticMarkup(await NotFound());

describe("404 sayfası TR/EN", () => {
  beforeEach(() => {
    cookie.value = undefined;
  });

  it("EN çerezinde metinlerin tamamı İngilizce; Türkçe metin kalmaz", async () => {
    cookie.value = "en";
    const html = await render();
    expect(html).toContain("This page could not be found.");
    expect(html).toContain("The screen you are looking for may have moved or may never have existed.");
    expect(html).toContain(">Command Center<");
    expect(html).toContain(">Sign in<");
    expect(html).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
  });

  it("TR çerezinde, çerezsiz ve geçersiz çerezde Türkçe", async () => {
    for (const value of ["tr", undefined, "xx"]) {
      cookie.value = value;
      const html = await render();
      expect(html, String(value)).toContain("Bu sayfa bulunamadı.");
      expect(html, String(value)).toContain("Aradığınız ekran taşınmış veya hiç var olmamış olabilir.");
      expect(html, String(value)).toContain(">Yönetim merkezi<");
      expect(html, String(value)).toContain(">Giriş<");
    }
  });

  it("bağlantı hedefleri ve 404 etiketi korunur", async () => {
    cookie.value = "en";
    const html = await render();
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('href="/login"');
    expect(html).toContain(">404<");
  });

  it("kaynakta sabit Türkçe arayüz metni kalmaz", () => {
    const source = readFileSync(path.resolve(__dirname, "../src/app/not-found.tsx"), "utf8");
    const literal = source
      .split("\n")
      .filter((line) => /[çğışöüÇĞİŞÖÜ]/.test(line))
      .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line));
    expect(literal).toEqual([]);
  });
});
