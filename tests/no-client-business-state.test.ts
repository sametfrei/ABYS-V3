import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "..", "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

function code(file: string): string {
  return readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

/** UI tercihleri (iş varlığı değil) için izinli localStorage kullanıcıları. */
const UI_PREF_WHITELIST = new Set(["lib/i18n.ts"]);

describe("istemci tarafı iş verisi yok (WP9)", () => {
  it("dashboard ve components localStorage'ı iş varlıkları için kullanmaz", () => {
    const files = [...walk(path.join(SRC, "app", "dashboard")), ...walk(path.join(SRC, "components"))];
    const offenders = files.filter((f) => {
      const rel = path.relative(SRC, f).split(path.sep).join("/");
      return !UI_PREF_WHITELIST.has(rel) && /localStorage|sessionStorage|abys\.entities/.test(code(f));
    });
    expect(offenders).toEqual([]);
  });

  it("istemci iş modülleri tarayıcı deposuna yazmaz", () => {
    for (const mod of ["signals", "decisions", "profile", "entities", "constraints"]) {
      expect(code(path.join(SRC, "lib", `${mod}.ts`)), mod).not.toMatch(/localStorage/);
    }
    expect(existsSync(path.join(SRC, "lib", "use-stored.ts"))).toBe(false);
  });

  it("signals.ts tohum/sahte sinyal üretmez", () => {
    const s = readFileSync(path.join(SRC, "lib", "signals.ts"), "utf8");
    expect(s).not.toMatch(/seedSignalsForSector|getActiveSignals|SEVERITY_CYCLE|outputExample/);
  });

  it("uyarılar sayfası sunucu sinyallerini demo diye etiketlemez", () => {
    const page = readFileSync(path.join(SRC, "app", "dashboard", "alerts", "page.tsx"), "utf8");
    expect(page).not.toMatch(/isReal:\s*false/);
  });
});
