import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("bağımlılık sabitleme (M7)", () => {
  it("URL ile kurulan bağımlılıklar sabit sürüm gösterir, 'latest' yoktur", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    const lock = readFileSync("package-lock.json", "utf8");
    for (const [name, spec] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }) as [string, string][]) {
      if (/^https?:/.test(spec)) expect(spec, name).not.toMatch(/latest/i);
    }
    expect(pkg.dependencies.xlsx).toBe("https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz");
    expect(lock).not.toMatch(/xlsx-latest/);
  });
});
