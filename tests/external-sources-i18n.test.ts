import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Küresel sektör istihbaratı ekranı: katalog tablosu başlıkları, uygulama türü,
 * kota birimleri, aday rozeti ve kanıt bağlantısı ekranın TR/EN sözlüğünden gelir.
 * Sağlayıcı verisi (alan, etkinleştirme, lisans, sağlayıcı adı) çevrilmez.
 */

const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/external-sources/page.tsx"), "utf8");
const dictEnd = page.indexOf("const L = T[");
const tr = page.slice(page.indexOf("  tr: {"), page.indexOf("  en: {"));
const en = page.slice(page.indexOf("  en: {"), dictEnd);
const render = page.slice(dictEnd);

const NEW_KEYS = ["candidate:", "eventTimeUnknown:", "perDay:", "today:", "perMonth:", "evidenceLink:", "impl: {", "cols: {"];

describe("dış kaynaklar ekranı i18n", () => {
  it("yeni anahtarlar her iki dilde tanımlı; İngilizce metin Türkçe karakter içermez", () => {
    for (const key of NEW_KEYS) {
      expect(tr, key).toContain(key);
      expect(en, key).toContain(key);
    }
    const enLines = en.split("\n").filter((line) => NEW_KEYS.some((key) => line.includes(key)));
    expect(enLines.join("\n")).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
  });

  it("katalog başlıkları, uygulama türü, kota birimleri, aday ve kanıt etiketi sözlükten gelir", () => {
    for (const ref of ["L.cols.source", "L.cols.domain", "L.cols.status", "L.cols.activation", "L.cols.access", "L.cols.commercial", "L.cols.verified",
      "L.impl.adapter", "L.impl.fx_module", "L.impl.none", "L.perDay", "L.today", "L.perMonth", "L.candidate", "L.eventTimeUnknown", "L.evidenceLink"]) {
      expect(render, ref).toContain(ref);
    }
    for (const old of [">Kaynak</th>", ">Ticari kullanım</th>", '"adaptör"', '"kur modülü"', '"entegre değil"', '"aday"', "(olay zamanı bilinmiyor)", ">kanıt</a>", " gün`", '" bugün"']) {
      expect(render, old).not.toContain(old);
    }
  });

  it("sözlük dışında yorum olmayan Türkçe sabit metin kalmaz; sağlayıcı alanları veri olarak basılır", () => {
    const literal = render
      .split("\n")
      .filter((line) => /[çğışöüÇĞİŞÖÜ]/.test(line))
      .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line));
    expect(literal).toEqual([]);
    for (const dataField of ["{c.domain}", "{c.activation}", "{c.license.commercialUse}", "{c.name}"]) expect(render).toContain(dataField);
  });
});
