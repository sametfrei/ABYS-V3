import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");
const require = createRequire(import.meta.url);

type ServiceEnv = Record<string, string | undefined>;
const desktopConfig = require("../desktop/desktop-config.cjs") as {
  APP_DISPLAY_NAME: string;
  LEGACY_APP_NAME: string;
  STRIPPED_DEMO_ENV: string[];
  resolveUserDataDir: (input: {
    appDataDir: string;
    override?: string | null;
    exists: (p: string) => boolean;
  }) => { dir: string; source: "override" | "legacy" | "default" };
  buildServiceEnv: (input: {
    baseEnv: ServiceEnv;
    port: number;
    dataDirectory: string;
    nodePath: string;
    config: Record<string, string>;
    bootstrapToken: string;
  }) => ServiceEnv;
  createBootstrapToken: (randomBytes: (size: number) => Buffer) => string;
};

// Literaller parçalı tutulur; bu test dosyası da aranan değerleri içermemelidir.
const KNOWN_DEMO_PASSWORD = ["abys", "demo", "2026"].join("-");
const KNOWN_DEMO_EMAIL = ["ceo", "tais.demo"].join("@");

const pkg = JSON.parse(read("package.json")) as {
  main: string;
  scripts: Record<string, string>;
  build: {
    appId: string;
    productName: string;
    files: string[];
    win: { artifactName: string };
    nsis: Record<string, unknown>;
  };
  overrides?: Record<string, string>;
};

const ownedDeliveryFiles = [
  "desktop/main.cjs",
  "desktop/desktop-config.cjs",
  "package.json",
  ".env.example",
  "README.md",
  "KURULUM-VE-GIRIS-BILGILERI.txt",
  "FINAL-QA-REPORT.txt",
  ...readdirSync(path.join(root, "scripts/windows")).map((f) => `scripts/windows/${f}`),
  ...readdirSync(root)
    .filter((f) => f.endsWith(".cmd"))
    .map((f) => f),
];

describe("ABYS Windows masaüstü teslim dosyaları", () => {
  it("zorunlu launcher ve giriş bilgi dosyaları doludur; eski adlar ince uyumluluk kabuğudur", () => {
    for (const file of [
      ".env.example",
      "ABYS-ILK-KURULUM.cmd",
      "ABYS-BASLAT.cmd",
      "ABYS-DURDUR.cmd",
      "KURULUM-VE-GIRIS-BILGILERI.txt",
    ]) {
      expect(read(file).trim().length, file).toBeGreaterThan(20);
    }
    for (const [legacy, target] of [
      ["TAIS-ABYS-BASLAT.cmd", "ABYS-BASLAT.cmd"],
      ["TAIS-ABYS-DURDUR.cmd", "ABYS-DURDUR.cmd"],
      ["TAIS-ABYS-ILK-KURULUM.cmd", "ABYS-ILK-KURULUM.cmd"],
    ]) {
      expect(read(legacy), legacy).toContain(`call "%~dp0${target}" %*`);
    }
    expect(read("ABYS-BASLAT.cmd")).toContain("scripts\\windows\\start-abys.ps1");
    expect(read("ABYS-DURDUR.cmd")).toContain("scripts\\windows\\stop-abys.ps1");
  });

  it("örnek ortam deterministik demo AI ve Bitrix24 demo modunda başlar, sır ve demo parolası içermez", () => {
    const env = read(".env.example");
    expect(env).toContain("AI_POLICY=DEMO_DETERMINISTIC");
    expect(env).toContain("BITRIX24_MODE=demo");
    expect(env).toContain("ALLOW_TAIS_DEMO_BOOTSTRAP=false");
    expect(env).toContain("ALLOW_TAIS_DEMO_RESET=false");
    expect(env).not.toMatch(/^TAIS_DEMO_ADMIN_(?:EMAIL|PASSWORD)=\S/m);
    expect(env).not.toMatch(/^ABYS_BOOTSTRAP_TOKEN=\S/m);
    expect(env).not.toMatch(/GEMINI_API_KEY=\S+/);
    expect(env).not.toMatch(/BITRIX24_(?:WEBHOOK_TOKEN|CLIENT_SECRET|REFRESH_TOKEN)=\S+/);
  });

  it("sahip olunan masaüstü/paket/betik/belge dosyalarında bilinen demo kimlik bilgisi yoktur", () => {
    for (const file of ownedDeliveryFiles) {
      const content = read(file);
      expect(content.includes(KNOWN_DEMO_PASSWORD), file).toBe(false);
      expect(content.includes(KNOWN_DEMO_EMAIL), file).toBe(false);
    }
  });

  it("ilk kurulum varsayılan olarak demo bootstrap çalıştırmaz ve demo parolası doğrulamaz", () => {
    const setup = read("scripts/windows/first-setup.ps1");
    expect(setup).not.toMatch(/TAIS_DEMO_ADMIN_PASSWORD"\)\s*\n\s*if \(\$passwordValue -ne/);
    expect(setup).toContain("[switch]$TaisDemo");
    // demo:tais:bootstrap yalnızca açık -TaisDemo bayrağı bloğunun içinde çalışır.
    const optIn = setup.indexOf("if ($TaisDemo) {");
    const demoRun = setup.indexOf("npm.cmd run demo:tais:bootstrap");
    expect(optIn).toBeGreaterThan(0);
    expect(demoRun).toBeGreaterThan(optIn);
    expect(setup.split("demo:tais:bootstrap").length - 1).toBe(1);
    expect(setup).toContain('"$flag=false"');
    expect(setup).not.toContain('"$flag=true"');
    expect(setup).toContain("ABYS_BOOTSTRAP_TOKEN=$newSetupToken");
    expect(setup).toContain("RandomNumberGenerator");
  });

  it("gerçek Electron masaüstü paketi yerel hizmet, tek örnek ve child cleanup içerir", () => {
    const electronMain = read("desktop/main.cjs");
    expect(pkg.main).toBe("desktop/main.cjs");
    expect(pkg.scripts["desktop:package"]).toContain("electron-builder");
    expect(pkg.build.nsis.createDesktopShortcut).toBe(true);
    // Kolay kurulum: soru sormadan kullanıcıya kurar ve uygulamayı açar (yönetici izni gerekmez).
    expect(pkg.build.nsis.oneClick).toBe(true);
    expect(pkg.build.nsis.perMachine).toBe(false);
    expect(pkg.build.nsis.runAfterFinish).toBe(true);
    expect(pkg.build.nsis.deleteAppDataOnUninstall).toBe(false);
    expect(pkg.build.files).toContain("desktop/desktop-config.cjs");
    expect(electronMain).toContain("requestSingleInstanceLock");
    expect(electronMain).toContain("nodeExecutable");
    expect(electronMain).toContain('"node", "node.exe"');
    expect(electronMain).toContain("taskkill.exe");
    expect(electronMain).toContain('path.join(app.getPath("userData"), "logs")');
    // userData, tek örnek kilidinden önce seçilmelidir (kilit dizine bağlıdır).
    expect(electronMain.indexOf('app.setPath("userData"')).toBeGreaterThan(0);
    expect(electronMain.indexOf('app.setPath("userData"')).toBeLessThan(
      electronMain.indexOf("app.requestSingleInstanceLock()")
    );
  });

  it("görünen ad ABYS'dir; NSIS yükseltme kimliği (appId) değişmez", () => {
    expect(pkg.build.productName).toBe("ABYS");
    expect(pkg.build.nsis.shortcutName).toBe("ABYS");
    expect(pkg.build.win.artifactName.startsWith("ABYS-")).toBe(true);
    // appId NSIS kurulum GUID'ini belirler; değişirse yükseltme eski kurulumu tanımaz.
    expect(pkg.build.appId).toBe("tr.com.tais.abys.demo");
    const electronMain = read("desktop/main.cjs");
    expect(electronMain).toContain("app.setName(APP_DISPLAY_NAME)");
    expect(electronMain).not.toMatch(/["'`]TAIS ABYS/);
    expect(desktopConfig.APP_DISPLAY_NAME).toBe("ABYS");
    expect(desktopConfig.LEGACY_APP_NAME).toBe("TAIS ABYS");
  });

  it("masaüstü demo bootstrap/reset açmaz, kimlik bilgisi aktarmaz veya formu doldurmaz", () => {
    const electronMain = read("desktop/main.cjs");
    expect(electronMain).not.toContain("TAIS_DEMO_ADMIN");
    expect(electronMain).not.toMatch(/ALLOW_TAIS_DEMO_\w+:\s*"true"/);
    expect(electronMain).toContain("ABYS_DESKTOP_QA_PASSWORD");

    const env = desktopConfig.buildServiceEnv({
      baseEnv: {
        PATH: "/bin",
        ALLOW_TAIS_DEMO_BOOTSTRAP: "true",
        ALLOW_TAIS_DEMO_RESET: "true",
        TAIS_DEMO_ADMIN_EMAIL: "x@example.test",
        TAIS_DEMO_ADMIN_PASSWORD: "inherited-value",
      },
      port: 4567,
      dataDirectory: "/data/abys-db",
      nodePath: "/srv/runtime-modules",
      config: {},
      bootstrapToken: "a".repeat(64),
    });
    for (const name of desktopConfig.STRIPPED_DEMO_ENV) expect(env[name], name).toBeUndefined();
    expect(env).toMatchObject({
      PATH: "/bin",
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: "4567",
      ABYS_DB_DIR: "/data/abys-db",
      AI_POLICY: "DEMO_DETERMINISTIC",
      BITRIX24_MODE: "demo",
      ABYS_BOOTSTRAP_TOKEN: "a".repeat(64),
    });
  });

  it("kurulum anahtarı rastgele ve /setup akışının 32 bayt alt sınırını karşılar", () => {
    const token = desktopConfig.createBootstrapToken((size) => Buffer.alloc(size, 0xab));
    expect(token).toBe("ab".repeat(32));
    expect(Buffer.byteLength(token, "utf8")).toBeGreaterThanOrEqual(32);
  });

  it("mevcut eski 'TAIS ABYS' veri dizini varsa korunur, yoksa yeni 'ABYS' dizini kullanılır", () => {
    const appData = path.join(path.sep, "Users", "u", "AppData", "Roaming");
    const legacy = path.join(appData, "TAIS ABYS");

    expect(
      desktopConfig.resolveUserDataDir({ appDataDir: appData, exists: (p) => p === legacy })
    ).toEqual({ dir: legacy, source: "legacy" });

    expect(desktopConfig.resolveUserDataDir({ appDataDir: appData, exists: () => false })).toEqual({
      dir: path.join(appData, "ABYS"),
      source: "default",
    });

    const override = path.join(path.sep, "tmp", "qa-user-data");
    expect(
      desktopConfig.resolveUserDataDir({ appDataDir: appData, override, exists: () => true })
    ).toEqual({ dir: override, source: "override" });

    expect(
      desktopConfig.resolveUserDataDir({ appDataDir: appData, override: "  ", exists: () => false })
        .source
    ).toBe("default");
  });

  it("kullanıcı belgesi hazır parola yerine ilk kurum kurulumunu ve demo sınırını açıklar", () => {
    const guide = read("KURULUM-VE-GIRIS-BILGILERI.txt");
    expect(guide).toContain("hazır kullanıcı adı veya parola YOKTUR");
    expect(guide).toContain("%APPDATA%\\TAIS ABYS");
    expect(guide).toContain("parolasını değiştirin");
    expect(guide).toContain("Bitrix24 uyumlu sentetik verilerle");
    expect(guide).toContain("connected=false");
    expect(guide).toContain("node_modules, .git, önbellek, günlük ve eski ZIP bulunmaz");
  });

  it("özgün logonun geyik bölümü, object-contain ve Windows ikonu kullanılır", () => {
    const logo = read("src/components/Logo.tsx");
    expect(logo).toContain("/logo-deer.png");
    expect(existsSync(path.join(process.cwd(), "public/logo-deer.png"))).toBe(true);
    expect(logo).toContain("object-contain");
    expect(read("desktop/main.cjs")).toContain("abys.ico");
  });
});

describe("ilk açılış sağlık kabulü (taze kurulum kilitlenmesi yok)", () => {
  it("200 veya 503 db:missing hizmetin ayakta olduğunu gösterir; diğer 503'ler değil", async () => {
    const { createRequire } = await import("node:module");
    const req = createRequire(import.meta.url);
    const { isUninitializedHealth } = req("../desktop/desktop-config.cjs");
    expect(isUninitializedHealth(503, JSON.stringify({ ok: false, db: "missing" }))).toBe(true);
    expect(isUninitializedHealth(503, JSON.stringify({ ok: false, db: "down" }))).toBe(false);
    expect(isUninitializedHealth(500, JSON.stringify({ db: "missing" }))).toBe(false);
    expect(isUninitializedHealth(503, "not json")).toBe(false);
  });
  it("Windows başlatıcısı da 503 db:missing durumunu kabul eder", async () => {
    const { readFileSync } = await import("node:fs");
    const ps = readFileSync("scripts/windows/_common.ps1", "utf8");
    expect(ps).toMatch(/503/);
    expect(ps).toMatch(/"db"\\s\*:\\s\*"missing"/);
  });
});

describe("Electron paketleme arşiv bağımlılığı", () => {
  it("güvenlik yamalı tar sürümünün Electron Builder create/extract API sözleşmesini korur", async () => {
    const lock = JSON.parse(read("package-lock.json")) as { packages: Record<string, { version?: string }> };
    expect(pkg.overrides?.tar).toBe("8.1.3");
    expect(lock.packages["node_modules/tar"]?.version).toBe("8.1.3");

    const tar = require("tar") as {
      create: (options: Record<string, unknown>, files: string[]) => Promise<void>;
    };
    const electronBuilder = require("app-builder-lib/out/util/electronGet.js") as {
      extractArchive: (file: string, dir: string) => Promise<void>;
    };
    const root = await mkdtemp(path.join(os.tmpdir(), "abys-electron-tar-"));
    try {
      const source = path.join(root, "source");
      const fixture = path.join(source, "fixture");
      const archive = path.join(root, "fixture.tar.gz");
      const destination = path.join(root, "destination");
      await mkdir(fixture, { recursive: true });
      await writeFile(path.join(fixture, "manifest.txt"), "ABYS desktop package fixture\n");
      await tar.create({ file: archive, gzip: true, cwd: source, portable: true }, ["fixture"]);
      await electronBuilder.extractArchive(archive, destination);
      await expect(readFile(path.join(destination, "manifest.txt"), "utf8")).resolves.toBe(
        "ABYS desktop package fixture\n"
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("masaüstü staging yalnızca Windows x64'te çalışır", () => {
  const script = read("scripts/build-desktop.mjs");
  it("platform koruması her build ve dosya işleminden önce gelir", () => {
    const guard = script.indexOf('process.platform !== "win32" || process.arch !== "x64"');
    expect(guard).toBeGreaterThan(-1);
    for (const sideEffect of ["await run(", "await rm(", "await cp(", "copyFile(process.execPath"]) {
      expect(script.indexOf(sideEffect)).toBeGreaterThan(guard);
    }
  });
  it.skipIf(process.platform === "win32" && process.arch === "x64")(
    "Windows x64 dışında hiçbir şey üretmeden exit 1 ile durur",
    async () => {
      const { spawnSync } = await import("node:child_process");
      const result = spawnSync(process.execPath, [path.join(root, "scripts/build-desktop.mjs")], {
        cwd: root,
        encoding: "utf8",
        timeout: 20_000,
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("yalnızca Windows x64");
      expect(result.stdout).not.toContain("Desktop runtime staged");
    }
  );
});
