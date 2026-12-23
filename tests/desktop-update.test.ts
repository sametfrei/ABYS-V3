import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const u = req("../desktop/update.cjs") as {
  CHECK_INTERVAL_MS: number;
  compareVersions: (a: string, b: string) => number | null;
  downloadVerified: (update: unknown, dir: string, fetchImpl: (url: string) => Promise<Response>) => Promise<string>;
  installerName: (v: string) => string;
  parseChecksum: (text: string, name: string) => string | null;
  pickUpdate: (release: unknown, current: string) => null | { version: string; installer: { name: string; url: string; size: number }; checksumUrl: string };
  releaseApiUrl: (c: unknown) => string | null;
  shouldCheck: (state: unknown, now: number, env?: Record<string, string>) => boolean;
};

const HEX = "a".repeat(64);
function release(version: string, extra: Record<string, unknown> = {}) {
  const name = u.installerName(version);
  return {
    tag_name: `v${version}`,
    draft: false,
    prerelease: false,
    body: "Yenilikler",
    assets: [
      { name, size: 150_000_000, browser_download_url: `https://github.com/o/r/releases/download/v${version}/${name}` },
      { name: `${name}.sha256`, size: 90, browser_download_url: `https://github.com/o/r/releases/download/v${version}/${name}.sha256` },
    ],
    ...extra,
  };
}

describe("masaüstü güncelleme denetimi", () => {
  it("sürümleri sayısal karşılaştırır", () => {
    expect(u.compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(u.compareVersions("v1.0.0", "1.0.0")).toBe(0);
    expect(u.compareVersions("1.0.0", "1.0.1")).toBe(-1);
    expect(u.compareVersions("1.0", "1.0.0")).toBeNull();
  });

  it("yalnızca daha yeni, kararlı ve dosyaları tam sürümü seçer", () => {
    expect(u.pickUpdate(release("1.1.0"), "1.0.0")).toMatchObject({ version: "1.1.0", installer: { name: "ABYS-Desktop-Setup-1.1.0-x64.exe" } });
    expect(u.pickUpdate(release("1.0.0"), "1.0.0")).toBeNull();
    expect(u.pickUpdate(release("0.9.0"), "1.0.0")).toBeNull();
    expect(u.pickUpdate(release("1.1.0", { prerelease: true }), "1.0.0")).toBeNull();
    expect(u.pickUpdate(release("1.1.0", { draft: true }), "1.0.0")).toBeNull();
    const noSum = release("1.1.0");
    noSum.assets = noSum.assets.slice(0, 1);
    expect(u.pickUpdate(noSum, "1.0.0")).toBeNull();
    const http = release("1.1.0");
    http.assets[0].browser_download_url = "http://example.test/x.exe";
    expect(u.pickUpdate(http, "1.0.0")).toBeNull();
    expect(u.pickUpdate(null, "1.0.0")).toBeNull();
  });

  it("özet dosyasını ada göre okur", () => {
    expect(u.parseChecksum(`${HEX}  ABYS-Desktop-Setup-1.1.0-x64.exe\n`, "ABYS-Desktop-Setup-1.1.0-x64.exe")).toBe(HEX);
    expect(u.parseChecksum(HEX.toUpperCase(), "x.exe")).toBe(HEX);
    expect(u.parseChecksum(`${HEX}  baska.exe`, "x.exe")).toBeNull();
    expect(u.parseChecksum("bozuk", "x.exe")).toBeNull();
  });

  it("günde en fazla bir kez denetler; QA ve kapatma ayarında denetlemez", () => {
    const now = Date.UTC(2026, 11, 20);
    expect(u.shouldCheck({}, now, {})).toBe(true);
    expect(u.shouldCheck({ lastUpdateCheckAt: new Date(now - 3600_000).toISOString() }, now, {})).toBe(false);
    expect(u.shouldCheck({ lastUpdateCheckAt: new Date(now - u.CHECK_INTERVAL_MS).toISOString() }, now, {})).toBe(true);
    expect(u.shouldCheck({}, now, { ABYS_DESKTOP_DISABLE_UPDATE_CHECK: "1" })).toBe(false);
    expect(u.shouldCheck({}, now, { ABYS_DESKTOP_QA_FILE: "x" })).toBe(false);
  });

  it("kaynak adresi yalnızca güvenli owner/repo ile üretilir", () => {
    expect(u.releaseApiUrl({ owner: "sametfrei", repo: "ABYS-V3" })).toBe("https://api.github.com/repos/sametfrei/ABYS-V3/releases/latest");
    expect(u.releaseApiUrl({ owner: "../x", repo: "r" })).toBeNull();
    expect(u.releaseApiUrl(null)).toBeNull();
  });

  it("indirilen kurulumu doğrular; bozuk, büyük veya yarıda kopan indirmeyi siler", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "abys-update-"));
    try {
      const good = Buffer.from("yeni kurulum dosyası");
      const update = u.pickUpdate(release("1.1.0"), "1.0.0")!;
      const target = path.join(dir, update.installer.name);
      const sum = `${createHash("sha256").update(good).digest("hex")}  ${update.installer.name}\n`;
      const serve = (body: BodyInit, size = good.length) =>
        u.downloadVerified({ ...update, installer: { ...update.installer, size } }, dir, async (url) => new Response(url.endsWith(".sha256") ? sum : body));
      expect(readFileSync(await serve(good))).toEqual(good);
      await expect(serve(Buffer.from("değiştirilmiş dosya"))).rejects.toThrow(/özeti eşleşmiyor/);
      expect(existsSync(target)).toBe(false);
      await expect(serve(Buffer.alloc(5000))).rejects.toThrow(/beklenenden büyük/);
      const cut = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(good.subarray(0, 4))); }, pull(c) { c.error(new Error("bağlantı koptu")); } });
      await expect(serve(cut)).rejects.toThrow(/koptu/);
      // Yazılamayan disk de yakalanan bir hatadır; uygulamayı düşürmez.
      mkdirSync(target);
      await expect(serve(good)).rejects.toThrow();
      rmSync(target, { recursive: true });
      expect(existsSync(target)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("paketlenir, yapılandırılmıştır ve CI özet dosyası üretip sürüm yayınlar", () => {
    const root = path.join(__dirname, "..");
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    expect(pkg.build.files).toContain("desktop/update.cjs");
    expect(u.releaseApiUrl(pkg.abysUpdate)).not.toBeNull();
    const wf = readFileSync(path.join(root, ".github/workflows/desktop-windows.yml"), "utf8");
    expect(wf).toContain(".exe.sha256");
    expect(wf).toContain("CSC_LINK: ${{ secrets.WINDOWS_CSC_LINK }}");
    expect(wf).toMatch(/publish-release:[\s\S]*startsWith\(github\.ref, 'refs\/tags\/v'\)/);
    const main = readFileSync(path.join(root, "desktop/main.cjs"), "utf8");
    expect(main).toContain("await updates.downloadVerified(");
    expect(main).toContain("aynı yayıncı tarafından imzalanmamış");
    // Kurulum başlatılamazsa (antivirüs) durdurulan hizmet yeniden açılır.
    expect(main).toMatch(/await once\(installer, "spawn"\)/);
    expect(main).toMatch(/if \(serviceStopped\) \{\s+await withServiceStopped/);
  });

  it("electron-builder yapılandırması şemaya uyar (bilinmeyen alan paketlemeyi durdurur)", async () => {
    const root = path.join(__dirname, "..");
    const { validateConfiguration } = req(path.join(root, "node_modules/app-builder-lib/out/util/config/config")) as {
      validateConfiguration: (c: unknown, l: unknown) => Promise<void>;
    };
    const { DebugLogger } = req(path.join(root, "node_modules/builder-util")) as { DebugLogger: new (enabled: boolean) => unknown };
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    await expect(validateConfiguration(pkg.build, new DebugLogger(false))).resolves.toBeUndefined();
  });
});
