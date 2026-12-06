import { ESLint } from "eslint";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Erişilebilirlik lint kuralları `eslint.config.mjs` içinde zorunlu kalmalı.
 * Gerçek proje yapılandırmasıyla, `src/` altında sanal bir dosya denetlenir.
 */
const eslint = new ESLint({ cwd: process.cwd() });
const virtualFile = path.join(process.cwd(), "src", "components", "__a11y_probe__.tsx");

async function rulesFor(code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: virtualFile });
  return result.messages.map((m) => m.ruleId ?? "").filter((r) => r.startsWith("jsx-a11y/"));
}

describe("jsx-a11y kuralları", () => {
  it("klavye karşılığı olmayan tıklanabilir statik öğe reddedilir", async () => {
    const rules = await rulesFor(`export function X({ f }: { f: () => void }) { return <div onClick={f}>x</div>; }\n`);
    expect(rules).toEqual(expect.arrayContaining(["jsx-a11y/click-events-have-key-events", "jsx-a11y/no-static-element-interactions"]));
  }, 60_000);

  it("autoFocus ve etkileşimsiz öğede tabIndex reddedilir; kaydırılabilir bölge kabul edilir", async () => {
    expect(await rulesFor(`export function X() { return <input aria-label="a" autoFocus />; }\n`)).toContain("jsx-a11y/no-autofocus");
    expect(await rulesFor(`export function X() { return <p tabIndex={0}>x</p>; }\n`)).toContain("jsx-a11y/no-noninteractive-tabindex");
    expect(await rulesFor(`export function X() { return <div role="region" aria-label="t" tabIndex={0}>x</div>; }\n`)).toEqual([]);
  }, 60_000);

  it("modal deseni (presentation arka plan + dialog) temiz geçer", async () => {
    const code = `export function M({ onClose }: { onClose: () => void }) {
  return (
    <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="t" tabIndex={-1}><p id="t">T</p><button type="button" onClick={onClose}>x</button></div>
    </div>
  );
}\n`;
    expect(await rulesFor(code)).toEqual([]);
  }, 60_000);
});
