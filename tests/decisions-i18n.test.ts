import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CAUSAL_METHOD_LABELS } from "../src/lib/causal-evidence";
import { t, type ShellKey } from "../src/lib/i18n";

/** Kararlar ekranı: kök neden durum/yöntem etiketleri yalnızca TR/EN sözlükten gelir. */

const page = readFileSync(path.resolve(__dirname, "../src/app/dashboard/decisions/page.tsx"), "utf8");
const block = (start: string, end: string) => page.slice(page.indexOf(start), page.indexOf(end, page.indexOf(start)));
const codesIn = (text: string) => [...text.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);

describe("kararlar ekranı i18n", () => {
  const relationCodes = codesIn(block("const RELATION_STATUSES", "] as const;"));
  const methodCodes = codesIn(block("const CAUSAL_METHODS = [", "] as const;"));

  it("her ilişki durumu ve yöntem kodunun iki dilde ayrı etiketi var", () => {
    expect(relationCodes).toHaveLength(5);
    expect(methodCodes).toHaveLength(7);
    for (const key of [
      ...relationCodes.map((code) => `decisions.relation.${code}`),
      ...methodCodes.map((code) => `decisions.causalMethod.${code}`),
    ] as ShellKey[]) {
      expect(t("tr", key), key).not.toBe(key);
      expect(t("en", key), key).not.toBe(key);
      expect(t("en", key), key).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
    }
  });

  it("ekrandaki yöntem seçenekleri sunucunun bildiği yöntemlerdir ('unknown' seçilemez)", () => {
    const serverMethods = Object.keys(CAUSAL_METHOD_LABELS).filter((code) => code !== "unknown");
    expect([...methodCodes].sort()).toEqual(serverMethods.sort());
  });

  it("etiketler render sırasında sözlükten çözülür; sayfada yorum dışı Türkçe sabit metin yok", () => {
    expect(page).toContain("{relationText(locale, l.relationStatus)}");
    expect(page).toContain("{causalMethodText(locale, value)}");
    const literal = page
      .split("\n")
      .filter((line) => /[çğışöüÇĞİŞÖÜ]/.test(line))
      .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
      .filter((line) => !/t\(locale|formatMessage\(|t\(effectLocale/.test(line))
      // Sunucunun ürettiği "Önerilen:" başlık önekini temizleyen düzenli ifade (veri, arayüz metni değil).
      .filter((line) => !line.includes("/^Önerilen:\\s*/u"));
    expect(literal).toEqual([]);
  });
});
