import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildAppMetadata } from "../src/lib/app-metadata";

describe("root metadata TR/EN", () => {
  it("uses Turkish by default and keeps the internal app non-indexable", () => {
    const metadata = buildAppMetadata("tr");
    expect(metadata.description).toContain("Kurumsal farkındalık");
    expect(metadata.description).toContain("30 saniyede netlik");
    expect(metadata.applicationName).toBe("ABYS");
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });

  it("provides a complete English description without Turkish text", () => {
    const metadata = buildAppMetadata("en");
    expect(metadata.description).toBe(
      "Executive decision intelligence: risks, evidence and recommended actions — clarity in 30 seconds.",
    );
    expect(metadata.description).not.toMatch(/[çğışöüÇĞİŞÖÜ]/);
    expect(metadata.title).toEqual({
      default: "ABYS — Awareness & Business Yield System",
      template: "%s · ABYS",
    });
  });

  it("root metadata is selected from the same locale cookie as the html lang", () => {
    const source = readFileSync(path.resolve(__dirname, "../src/app/layout.tsx"), "utf8");
    expect(source).toContain("export async function generateMetadata()");
    expect(source).toContain("parseLocale((await cookies()).get(LOCALE_COOKIE)?.value)");
    expect(source).toContain("return buildAppMetadata(locale)");
  });
});
