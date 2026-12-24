import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTheme } from "@/lib/theme";

const css = readFileSync("src/app/globals.css", "utf8");
const block = (start: string) => {
  const from = css.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  const body = css.slice(from, css.indexOf("}", from));
  return Object.fromEntries([...body.matchAll(/--abys-([a-z-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
};
const light = block("\n:root {");
const dark = block(':root[data-theme="dark"] {');

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("tema", () => {
  it("bilinmeyen çerez değerinde açık temaya döner", () => {
    expect(parseTheme(undefined)).toBe("light");
    expect(parseTheme('"><script>')).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
  });

  it("açık temada dolgu renkleri özgün renklerle aynıdır", () => {
    expect(light["surface"]).toBe("#ffffff");
    expect(light["navy-edge"]).toBe(light["navy"]);
    for (const name of ["navy", "accent", "critical", "healthy"]) expect(light[`${name}-fill`]).toBe(light[name]);
  });

  it("koyu tema her rengi tanımlar ve yazılar okunur", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    for (const text of ["ink", "navy", "muted", "accent", "critical", "warning", "healthy", "info"]) {
      for (const ground of ["bg-glow", "bg-end", "cream", "surface"]) {
        expect(contrast(dark[text], dark[ground]), `${text}/${ground}`).toBeGreaterThanOrEqual(4.5);
      }
      if (dark[`${text}-soft`]) expect(contrast(dark[text], dark[`${text}-soft`]), text).toBeGreaterThanOrEqual(4.5);
    }
    for (const fill of ["navy", "accent", "critical", "healthy"]) {
      expect(contrast("#ffffff", dark[`${fill}-fill`]), fill).toBeGreaterThanOrEqual(4.5);
    }
  });
});
