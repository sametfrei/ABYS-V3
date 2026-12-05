import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appErrorCopy } from "../src/lib/app-error-copy";

describe("application error boundary copy TR/EN", () => {
  it("provides complete English recovery copy without Turkish text", () => {
    const copy = appErrorCopy("en");
    expect(copy.eyebrow).toBe("UNEXPECTED ERROR");
    expect(copy.title).toBe("Something went wrong.");
    expect(copy.description).toContain("Your data is safe.");
    expect(copy.retry).toBe("Try again");
    expect(copy.dashboard).toBe("Return to Command Center");
    expect(copy.reference).toBe("Reference");
    expect(Object.values(copy).join(" ")).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
  });

  it("keeps the complete Turkish recovery copy", () => {
    const copy = appErrorCopy("tr");
    expect(copy.eyebrow).toBe("BEKLENMEYEN HATA");
    expect(copy.title).toBe("Bir şeyler ters gitti.");
    expect(copy.description).toContain("Verileriniz korunuyor.");
    expect(copy.retry).toBe("Yeniden dene");
    expect(copy.dashboard).toBe("Yönetim merkezine dön");
    expect(copy.reference).toBe("Referans");
  });

  it("derives the error boundary language from the rendered root language", () => {
    const source = readFileSync(path.resolve(__dirname, "../src/app/error.tsx"), "utf8");
    expect(source).toContain("parseLocale(document.documentElement.lang)");
    expect(source).toContain("const copy = appErrorCopy(locale)");
    expect(source).toContain("lang={locale}");
  });
});
