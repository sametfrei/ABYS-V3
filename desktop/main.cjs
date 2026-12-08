"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, safeStorage } = require("electron");
const { randomBytes } = require("node:crypto");
const {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const {
  APP_DISPLAY_NAME,
  buildServiceEnv,
  createBootstrapToken,
  isFreshDataDirectory,
  isUninitializedHealth,
  parseDesktopState,
  resolveUserDataDir,
} = require("./desktop-config.cjs");
const {
  aiConfigToEnv,
  buildStoredConfig,
  connectionTestRequest,
  interpretConnectionTest,
  parseStoredConfig,
  setupViewModel,
  validateAiSetup,
} = require("./ai-config.cjs");

// Görünen ad "ABYS". Veri dizini ise uyumluluk için açıkça seçilir: eski
// "%APPDATA%\TAIS ABYS" varsa (mevcut kurulum) o kullanılmaya devam eder,
// yoksa "%APPDATA%\ABYS". Tek örnek kilidi de bu dizine bağlıdır; bu yüzden
// setPath, requestSingleInstanceLock'tan önce çağrılır.
app.setName(APP_DISPLAY_NAME);
const userDataSelection = resolveUserDataDir({
  appDataDir: app.getPath("appData"),
  override: process.env.ABYS_DESKTOP_USER_DATA_DIR,
  exists: existsSync,
});
app.setPath("userData", userDataSelection.dir);

const lock = app.requestSingleInstanceLock();
if (!lock) {
  app.quit();
}

let mainWindow = null;
let serverProcess = null;
let serverPort = null;
let quitting = false;
let logFile = null;
let bootstrapToken = null;
let restartingServer = false;
let aiSetupWindow = null;
let initialAiSetupActive = false;

function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    if (logFile) appendFileSync(logFile, line, "utf8");
  } catch {
    // Logging must never prevent the desktop application from starting.
  }
}

function parseEnvExample(file) {
  const values = {};
  const content = readFileSync(file, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].replace(/\s+#.*$/, "").trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function getRuntimePaths() {
  const root = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, "..");
  return {
    serverEntry: app.isPackaged
      ? path.join(root, "app-server", "server.js")
      : path.join(root, "desktop", "runtime", "app-server", "server.js"),
    nodeExecutable: app.isPackaged
      ? path.join(root, "node", "node.exe")
      : process.execPath,
    envExample: app.isPackaged
      ? path.join(root, "config", ".env.example")
      : path.join(root, ".env.example"),
    icon: app.isPackaged
      ? path.join(process.resourcesPath, "app.asar", "desktop", "assets", "abys.ico")
      : path.join(root, "desktop", "assets", "abys.ico"),
  };
}

function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function waitForHealth(port, child, timeoutMs = 60000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (child.exitCode !== null) {
        reject(new Error(`Yerel ABYS hizmeti erken kapandı (kod ${child.exitCode}).`));
        return;
      }
      const request = http.get(
        { hostname: "127.0.0.1", port, path: "/api/health", timeout: 1500 },
        (response) => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk) => {
            if (body.length < 4096) body += chunk;
          });
          response.on("end", () => {
            // Taze kurulum: sağlık ucu boş veri dizininde dosya oluşturmaz ve 503
            // db:"missing" döner. Hizmet ayaktadır; veritabanı ilk kurulum isteğiyle açılır.
            if (response.statusCode === 200 || isUninitializedHealth(response.statusCode, body)) {
              resolve();
            } else {
              retry();
            }
          });
        }
      );
      request.once("timeout", () => request.destroy());
      request.once("error", retry);
    };
    const retry = () => {
      if (Date.now() - started >= timeoutMs) {
        reject(new Error("Yerel ABYS hizmeti 60 saniye içinde hazır olmadı."));
      } else {
        setTimeout(check, 300);
      }
    };
    check();
  });
}

function stopServer() {
  if (!serverProcess || serverProcess.exitCode !== null) return;
  const pid = serverProcess.pid;
  log(`Stopping local service pid=${pid}`);
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
  } else {
    serverProcess.kill("SIGTERM");
  }
  serverProcess = null;
}

// ---------------------------------------------------------------------------
// AI sağlayıcı yapılandırması (ilk açılış ve menüden yeniden yapılandırma).
// Kayıt: userData/ai-config.json. API anahtarı yalnızca safeStorage ile
// (Windows DPAPI / macOS Keychain) şifrelenmiş olarak saklanır; düz metin
// anahtar diske, günlüğe veya kurulum sayfasına hiçbir zaman yazılmaz.
// ---------------------------------------------------------------------------

function aiConfigPath() {
  return path.join(app.getPath("userData"), "ai-config.json");
}

function readStoredAiConfig() {
  const file = aiConfigPath();
  if (!existsSync(file)) return null;
  try {
    return parseStoredConfig(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeStoredAiConfig(record) {
  const file = aiConfigPath();
  const temp = `${file}.tmp`;
  writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temp, file);
}

function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function decryptStoredKey(stored) {
  if (!stored?.encryptedApiKey || !encryptionAvailable()) return null;
  try {
    return safeStorage.decryptString(Buffer.from(stored.encryptedApiKey, "base64"));
  } catch {
    return null;
  }
}

/** Hizmete aktarılacak AI ortamı; kayıt yoksa null (.env.example varsayılanı korunur). */
function resolveAiEnv() {
  const stored = readStoredAiConfig();
  if (!stored) return null;
  const apiKey = stored.provider === "evren" ? decryptStoredKey(stored) : null;
  if (stored.provider === "evren" && !apiKey) {
    log("AI config: EVREN key could not be decrypted; falling back to demo provider");
  }
  const env = aiConfigToEnv(stored, apiKey);
  log(`AI config: provider=${stored.provider} policy=${env.AI_POLICY}`);
  return env;
}

async function testAiConnection(form) {
  const stored = readStoredAiConfig();
  const validated = validateAiSetup(form, { hasStoredKey: Boolean(stored?.encryptedApiKey) });
  if (!validated.ok) return { ok: false, errors: validated.errors };
  if (validated.config.provider === "demo") return { ok: true, code: "ok" };
  let apiKey = validated.apiKey;
  if (validated.config.provider === "evren" && !apiKey) {
    apiKey = decryptStoredKey(stored);
    if (!apiKey) return { ok: false, code: "noKey" };
  }
  const request = connectionTestRequest(validated.config, apiKey);
  try {
    const response = await fetch(request.url, {
      headers: request.headers,
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const body = (await response.text()).slice(0, 1_000_000);
    const result = interpretConnectionTest(validated.config, response.status, body);
    log(`AI connection test provider=${validated.config.provider} result=${result.code}`);
    return result;
  } catch (error) {
    const code = error?.name === "TimeoutError" ? "timeout" : "network";
    log(`AI connection test provider=${validated.config.provider} result=${code}`);
    return { ok: false, code };
  }
}

function saveAiConfig(form) {
  const stored = readStoredAiConfig();
  const validated = validateAiSetup(form, { hasStoredKey: Boolean(stored?.encryptedApiKey) });
  if (!validated.ok) return { ok: false, errors: validated.errors };
  let encrypted = stored?.encryptedApiKey ?? null;
  if (validated.apiKey) {
    if (!encryptionAvailable()) return { ok: false, code: "encryptionUnavailable" };
    encrypted = safeStorage.encryptString(validated.apiKey).toString("base64");
  }
  writeStoredAiConfig(buildStoredConfig(validated.config, encrypted));
  log(`AI config saved provider=${validated.config.provider}`);
  return { ok: true };
}

/**
 * Kurulum penceresini açar; pencere kapanınca "saved" veya "cancelled" döner.
 * @param {{ firstRun: boolean }} options
 */
function runAiSetup({ firstRun }) {
  if (aiSetupWindow && !aiSetupWindow.isDestroyed()) {
    aiSetupWindow.focus();
    return Promise.resolve("cancelled");
  }
  return new Promise((resolve) => {
    let outcome = "cancelled";
    const window = new BrowserWindow({
      width: 620,
      height: 720,
      resizable: true,
      minimizable: false,
      maximizable: false,
      title: "ABYS — AI sağlayıcısı",
      backgroundColor: "#f3efe6",
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      modal: Boolean(mainWindow && !mainWindow.isDestroyed()),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "ai-setup-preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    aiSetupWindow = window;
    window.setMenu(null);
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());

    const handlers = {
      "abys-ai-setup:load": () =>
        setupViewModel(readStoredAiConfig(), { encryptionAvailable: encryptionAvailable(), firstRun }),
      "abys-ai-setup:test": (_event, form) => testAiConnection(form),
      "abys-ai-setup:save": (_event, form) => {
        const result = saveAiConfig(form);
        if (result.ok) {
          outcome = "saved";
          setImmediate(() => !window.isDestroyed() && window.close());
        }
        return result;
      },
      "abys-ai-setup:cancel": () => {
        setImmediate(() => !window.isDestroyed() && window.close());
        return true;
      },
    };
    for (const [channel, handler] of Object.entries(handlers)) {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, (event, ...args) => {
        // Yalnızca kurulum penceresinden gelen çağrılar kabul edilir.
        if (event.sender !== window.webContents) throw new Error("unauthorized sender");
        return handler(event, ...args);
      });
    }
    window.once("closed", () => {
      for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
      aiSetupWindow = null;
      resolve(outcome);
    });
    window.loadFile(path.join(__dirname, "ai-setup.html"));
  });
}

function waitForExit(child, timeoutMs = 15000) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Yeni AI ayarlarıyla yerel hizmeti yeniden başlatır ve pencereyi yeniler. */
async function restartServerWithNewAiConfig() {
  restartingServer = true;
  try {
    const previous = serverProcess;
    stopServer();
    await waitForExit(previous);
    const { url } = await startServer();
    if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(`${url}/dashboard/settings`);
  } finally {
    restartingServer = false;
  }
}

async function reconfigureAi() {
  const outcome = await runAiSetup({ firstRun: false });
  if (outcome !== "saved") return;
  try {
    await restartServerWithNewAiConfig();
  } catch (error) {
    log(`AI reconfigure restart failed: ${error?.stack || error}`);
    dialog.showErrorBox(
      "ABYS yeniden başlatılamadı",
      "Yeni AI ayarlarıyla yerel hizmet başlatılamadı. Ayrıntılar uygulama günlüklerindedir."
    );
    app.quit();
  }
}

function buildApplicationMenu() {
  const template = [
    {
      label: APP_DISPLAY_NAME,
      submenu: [
        { label: "AI sağlayıcısını yapılandır…", click: () => void reconfigureAi() },
        { type: "separator" },
        { label: "Çıkış", role: "quit" },
      ],
    },
    {
      label: "Düzen",
      submenu: [
        { role: "undo", label: "Geri al" },
        { role: "redo", label: "Yinele" },
        { type: "separator" },
        { role: "cut", label: "Kes" },
        { role: "copy", label: "Kopyala" },
        { role: "paste", label: "Yapıştır" },
        { role: "selectAll", label: "Tümünü seç" },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

function desktopStatePath() {
  return path.join(app.getPath("userData"), "desktop-state.json");
}

function readDesktopState() {
  const file = desktopStatePath();
  return existsSync(file) ? parseDesktopState(readFileSync(file, "utf8")) : {};
}

function writeDesktopState(patch) {
  const next = { ...readDesktopState(), ...patch };
  const file = desktopStatePath();
  writeFileSync(`${file}.tmp`, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  renameSync(`${file}.tmp`, file);
}

/**
 * Migration 18 onayı. Yeni (boş) veritabanında kendiliğinden verilir. Verisi olan
 * kurulumda hizmet başlamadan önce (soğuk) yedek alınır ve kullanıcıya sorulur;
 * onay bir kez kaydedilir. QA modunda soru sorulmaz, onay da verilmez.
 */
async function resolveMigration18Approval(dataDirectory) {
  const state = readDesktopState();
  if (state.migration18Approved === true) return true;
  if (isFreshDataDirectory(dataDirectory, { exists: existsSync, list: readdirSync })) {
    writeDesktopState({ migration18Approved: true, migration18ApprovedAt: new Date().toISOString(), migration18Reason: "fresh-database" });
    log("Migration 18 approved automatically: fresh database");
    return true;
  }
  if (process.env.ABYS_DESKTOP_QA_FILE) return false;
  const { response } = await dialog.showMessageBox({
    type: "question",
    buttons: ["Yedek al ve güncelle", "Şimdi değil"],
    defaultId: 0,
    cancelId: 1,
    title: "ABYS veritabanı güncellemesi",
    message: "ABYS veritabanının yapısı güncellenecek (kurum hiyerarşisi ve para birimi).",
    detail:
      "Güncellemeden önce mevcut veritabanının tam bir yedeği alınır. " +
      "Güncelleme yapılmazsa bazı ekranlar ve ilk kurulum çalışmaz.",
  });
  if (response !== 0) {
    log("Migration 18 approval declined by user");
    return false;
  }
  const backup = path.join(
    app.getPath("userData"),
    "backups",
    `abys-db-before-m18-${new Date().toISOString().replace(/[:.]/g, "-")}`
  );
  mkdirSync(path.dirname(backup), { recursive: true });
  cpSync(dataDirectory, backup, { recursive: true });
  writeDesktopState({
    migration18Approved: true,
    migration18ApprovedAt: new Date().toISOString(),
    migration18Reason: "user-approved-after-backup",
    migration18Backup: backup,
  });
  log(`Migration 18 approved by user after cold backup to ${backup}`);
  return true;
}

async function startServer() {
  const paths = getRuntimePaths();
  const config = parseEnvExample(paths.envExample);

  serverPort = await getAvailablePort();
  const userData = app.getPath("userData");
  const dataDirectory = path.join(userData, "data", "abys-db");
  // Onay kararı dizin oluşturulmadan önce verilir: boş dizin = yeni kurulum.
  const migration18Approved = await resolveMigration18Approval(dataDirectory);
  mkdirSync(dataDirectory, { recursive: true });

  // Demo bootstrap/reset kapalıdır ve hiçbir hesap bilgisi aktarılmaz. Bu
  // oturuma özgü rastgele anahtar yalnızca boş veritabanında çalışan mevcut
  // /setup (ABYS_BOOTSTRAP_TOKEN) akışını açar; günlüğe yazılmaz.
  bootstrapToken = createBootstrapToken(randomBytes);
  const env = buildServiceEnv({
    baseEnv: process.env,
    port: serverPort,
    dataDirectory,
    nodePath: path.join(path.dirname(paths.serverEntry), "runtime-modules"),
    config,
    bootstrapToken,
    aiEnv: resolveAiEnv(),
    migration18Approved,
  });

  serverProcess = spawn(paths.nodeExecutable, [paths.serverEntry], {
    cwd: path.dirname(paths.serverEntry),
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProcess.stdout.on("data", (chunk) => log(`[service] ${chunk.toString().trimEnd()}`));
  serverProcess.stderr.on("data", (chunk) => log(`[service:error] ${chunk.toString().trimEnd()}`));
  serverProcess.once("exit", (code, signal) => {
    log(`Local service exited code=${code} signal=${signal || "none"}`);
    if (!quitting && !restartingServer && mainWindow && !mainWindow.isDestroyed()) {
      if (!process.env.ABYS_DESKTOP_QA_FILE) {
        dialog.showErrorBox(
          "ABYS hizmet hatası",
          "Yerel ABYS hizmeti beklenmedik biçimde kapandı. Ayrıntılar uygulama günlüklerindedir."
        );
      }
      app.quit();
    }
  });

  log(`Local service started pid=${serverProcess.pid} port=${serverPort}`);
  await waitForHealth(serverPort, serverProcess);
  return { url: `http://127.0.0.1:${serverPort}`, icon: paths.icon };
}

/** Mevcut GET /api/auth/bootstrap: ilk kurum kurulumu açık mı (boş veritabanı)? */
function isInitialSetupAvailable(port) {
  return new Promise((resolve) => {
    const request = http.get(
      { hostname: "127.0.0.1", port, path: "/api/auth/bootstrap", timeout: 5000 },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          try {
            resolve(response.statusCode === 200 && JSON.parse(body).available === true);
          } catch {
            resolve(false);
          }
        });
      }
    );
    request.once("timeout", () => request.destroy());
    request.once("error", () => resolve(false));
  });
}

/**
 * İlk çalıştırmada (boş veritabanı) kullanıcı kendi kurumunu ve yöneticisini
 * /setup ekranında oluşturur. Tek kullanımlık anahtar yalnızca bu yerel
 * pencerede gösterilir; günlüğe veya dosyaya yazılmaz.
 */
async function showInitialSetupToken() {
  if (process.env.ABYS_DESKTOP_QA_FILE || !mainWindow || !bootstrapToken) return;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: "info",
    title: "ABYS ilk kurulum",
    message: "İlk kurum ve sistem yöneticisi kurulumu",
    detail:
      "Bu kurulumda henüz kullanıcı yok. Açılan \"İlk kurum kurulumu\" ekranında kendi " +
      "kurumunuzu, yönetici e-postanızı ve güçlü bir parolayı belirleyin.\n\n" +
      "Ekranın istediği tek kullanımlık kurulum anahtarı:\n\n" +
      `${bootstrapToken}\n\n` +
      "Anahtar yalnızca bu açılış için geçerlidir ve kurulum tamamlandıktan sonra işe yaramaz. " +
      "Hazır kullanıcı adı veya parola yoktur.",
    buttons: ["Anahtarı panoya kopyala", "Kapat"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response === 0) clipboard.writeText(bootstrapToken);
}

async function runQaIfRequested() {
  const reportPath = process.env.ABYS_DESKTOP_QA_FILE;
  if (!reportPath || !mainWindow) return;
  const mode = process.env.ABYS_DESKTOP_QA_MODE || "login";
  // QA girişi yalnızca test operatörünün açıkça verdiği hesapla yapılır;
  // pakette gömülü/bilinen bir demo parolası yoktur.
  const qaEmail = process.env.ABYS_DESKTOP_QA_EMAIL || "";
  const qaPassword = process.env.ABYS_DESKTOP_QA_PASSWORD || "";
  const loginQa = mode === "login" && qaEmail && qaPassword;
  const logoSizes = [];
  for (const [width, height] of [
    [1440, 960],
    [1024, 720],
  ]) {
    mainWindow.setSize(width, height);
    await new Promise((resolve) => setTimeout(resolve, 200));
    logoSizes.push(
      await mainWindow.webContents.executeJavaScript(
        `(() => {
          const logo = document.querySelector('img[alt="ABYS"]');
          const rect = logo?.getBoundingClientRect();
          return {
            window: { width: innerWidth, height: innerHeight },
            visible: Boolean(rect && rect.width > 0 && rect.height > 0),
            objectFit: logo ? getComputedStyle(logo).objectFit : null
          };
        })()`,
        true
      )
    );
  }
  const script =
    loginQa
      ? `(${async function qaLogin(email, password) {
          const waitFor = async (test, timeout = 30000) => {
            const started = Date.now();
            while (!test()) {
              if (Date.now() - started > timeout) throw new Error("QA timeout");
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
          };
          await waitFor(() => document.querySelector("form"));
          const emailInput = document.querySelector('input[name="email"]');
          const passwordInput = document.querySelector('input[name="password"]');
          const setValue = (element, value) => {
            const setter = Object.getOwnPropertyDescriptor(
              window.HTMLInputElement.prototype,
              "value"
            ).set;
            setter.call(element, value);
            element.dispatchEvent(new Event("input", { bubbles: true }));
          };
          setValue(emailInput, email);
          setValue(passwordInput, "yanlis-parola");
          document.querySelector("form").requestSubmit();
          await waitFor(() => document.querySelector('[role="alert"]'));
          const invalidMessage = document.querySelector('[role="alert"]').textContent.trim();
          const retainedEmail = emailInput.value;
          const retainedPassword = passwordInput.value;
          setValue(passwordInput, password);
          document.querySelector("form").requestSubmit();
          await waitFor(() => location.pathname === "/dashboard", 60000);
          const logo = document.querySelector('img[alt="ABYS"]');
          const logoStyle = logo ? getComputedStyle(logo) : null;
          return {
            invalidStatus: invalidMessage.includes("hatalı") ? "passed" : "failed",
            invalidMessage,
            inputsRetained: retainedEmail === email && retainedPassword === "yanlis-parola",
            validStatus: location.pathname === "/dashboard" ? "passed" : "failed",
            dashboardPath: location.pathname,
            logoVisible: Boolean(
              logo && logo.getBoundingClientRect().width > 0 && logo.getBoundingClientRect().height > 0
            ),
            logoObjectFit: logoStyle?.objectFit || null,
            windowSize: { width: innerWidth, height: innerHeight },
          };
        }.toString()})(${JSON.stringify(qaEmail)}, ${JSON.stringify(qaPassword)})`
      : mode === "login"
        ? `Promise.resolve({ status: "skipped", reason: "ABYS_DESKTOP_QA_EMAIL/ABYS_DESKTOP_QA_PASSWORD verilmedi", path: location.pathname })`
        : `Promise.resolve({ status: "passed", path: location.pathname, title: document.title })`;

  const result = await mainWindow.webContents.executeJavaScript(script, true);
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        ...result,
        logoSizes,
        servicePid: serverProcess?.pid ?? null,
        servicePort: serverPort,
        timestamp: new Date().toISOString(),
      },
      null,
      2
    ),
    "utf8"
  );
  log(`QA report written to ${reportPath}`);
  if (process.env.ABYS_DESKTOP_QA_AUTO_QUIT === "1") app.quit();
}

async function createWindow() {
  // İlk açılış: AI sağlayıcısı henüz seçilmediyse hizmetten önce sorulur.
  // Pencere seçim yapılmadan kapatılırsa bu oturum demo sağlayıcıyla açılır
  // ve bir sonraki açılışta yeniden sorulur.
  if (!process.env.ABYS_DESKTOP_QA_FILE && !existsSync(aiConfigPath())) {
    initialAiSetupActive = true;
    try {
      const outcome = await runAiSetup({ firstRun: true });
      log(`Initial AI setup outcome=${outcome}`);
    } finally {
      initialAiSetupActive = false;
    }
  }
  const { url, icon } = await startServer();
  Menu.setApplicationMenu(buildApplicationMenu());
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1024,
    minHeight: 720,
    show: false,
    title: APP_DISPLAY_NAME,
    backgroundColor: "#f3efe6",
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, navigationUrl) => {
    if (!navigationUrl.startsWith(url)) event.preventDefault();
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  const setupAvailable = await isInitialSetupAvailable(serverPort);
  await mainWindow.loadURL(`${url}${setupAvailable ? "/setup" : "/login"}`);
  log(`Desktop window loaded ${mainWindow.webContents.getURL()} initialSetup=${setupAvailable}`);
  if (setupAvailable) await showInitialSetupToken();
  await runQaIfRequested();
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on("before-quit", () => {
  quitting = true;
  stopServer();
});

app.on("window-all-closed", () => {
  // İlk açılış kurulum penceresi ana pencereden önce tek başına açılır;
  // kapanması uygulamayı kapatmamalı (ardından ana pencere açılır).
  if (!initialAiSetupActive) app.quit();
});

if (lock) {
  app.whenReady().then(async () => {
    const logs = path.join(app.getPath("userData"), "logs");
    mkdirSync(logs, { recursive: true });
    logFile = path.join(logs, "desktop.log");
    log(
      `ABYS desktop starting packaged=${app.isPackaged} userData=${userDataSelection.source}`
    );
    try {
      await createWindow();
    } catch (error) {
      log(`Startup failed: ${error?.stack || error}`);
      if (!process.env.ABYS_DESKTOP_QA_FILE) {
        dialog.showErrorBox(
          "ABYS başlatılamadı",
          error instanceof Error ? error.message : String(error)
        );
      }
      app.quit();
    }
  });
}
