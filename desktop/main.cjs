"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net: electronNet, Notification, powerMonitor, safeStorage, screen, shell, Tray } = require("electron");
const backups = require("./backup.cjs");
const updates = require("./update.cjs");
const background = require("./background.cjs");
const os = require("node:os");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { execFile, spawn, spawnSync } = require("node:child_process");
const {
  APP_DISPLAY_NAME,
  buildServiceEnv,
  createBootstrapToken,
  isFreshDataDirectory,
  isUninitializedHealth,
  parseDesktopState,
  resolveUserDataDir,
  SERVICE_START_TIMEOUT_MS,
  initialWindowBounds,
  gpuCrashStatePatch,
  shouldDisableHardwareAcceleration,
  isLowMemoryMachine,
  SERVICE_NODE_FLAGS,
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
const erpConfig = require("./erp-config.cjs");

// Görünen ad "ABYS". Veri dizini ise uyumluluk için açıkça seçilir: eski
// "%APPDATA%\TAIS ABYS" varsa (mevcut kurulum) o kullanılmaya devam eder,
// yoksa "%APPDATA%\ABYS". Tek örnek kilidi de bu dizine bağlıdır; bu yüzden
// setPath, requestSingleInstanceLock'tan önce çağrılır.
app.setName(APP_DISPLAY_NAME);
// Windows bildirimleri kurulumun Başlat menüsü kısayoluyla eşleşen kimliği ister (package.json build.appId).
app.setAppUserModelId("tr.com.tais.abys.demo");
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
let erpSetupWindow = null;
let desktopToken = null;
let tray = null;
let serviceUrl = null;
let windowIcon = null;
let serviceRestarts = 0;

/** Pencere kapalıyken (arka plan) de çalışan iletişim kutuları. */
function openWindow() {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}
function showBox(options) {
  const parent = openWindow();
  return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
}
function showOpenFolder(options) {
  const parent = openWindow();
  return parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options);
}

const LOG_ROTATE_BYTES = 5 * 1024 * 1024;
let logBytes = -1;

function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    if (!logFile) return;
    // Günlük 5 MB'ı geçince bir öncekine (desktop.log.1) döner: eski diskte sınırsız büyümez.
    if (logBytes < 0) logBytes = existsSync(logFile) ? statSync(logFile).size : 0;
    if (logBytes > LOG_ROTATE_BYTES) {
      renameSync(logFile, `${logFile}.1`);
      logBytes = 0;
    }
    appendFileSync(logFile, line, "utf8");
    logBytes += Buffer.byteLength(line);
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

function waitForHealth(port, child, timeoutMs = SERVICE_START_TIMEOUT_MS) {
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
        reject(new Error(`Yerel ABYS hizmeti ${Math.round(timeoutMs / 1000)} saniye içinde hazır olmadı.`));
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

// ---------------------------------------------------------------------------
// ERP12 bağlantısı. Kayıt: userData/erp-config.json. SQL parolası yalnızca
// safeStorage ile şifreli saklanır; bağlantı dizesi yalnızca yerel hizmetin
// ortamına bellekte aktarılır, diske/günlüğe/sayfaya yazılmaz.
// ---------------------------------------------------------------------------

function erpConfigPath() {
  return path.join(app.getPath("userData"), "erp-config.json");
}

function readStoredErpConfig() {
  const file = erpConfigPath();
  if (!existsSync(file)) return null;
  try {
    return erpConfig.parseStoredErpConfig(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function resolveErpEnv() {
  const stored = readStoredErpConfig();
  if (!stored || !encryptionAvailable()) return null;
  try {
    const password = safeStorage.decryptString(Buffer.from(stored.encryptedPassword, "base64"));
    log(`ERP config: erp12 method=${stored.method} database=${stored.database}`);
    return erpConfig.erpConfigToEnv(stored, password);
  } catch {
    log("ERP config: password could not be decrypted; ERP12 connection disabled");
    return null;
  }
}

function saveErpConfig(config, password) {
  if (!encryptionAvailable()) throw new Error("Bu bilgisayarda güvenli parola saklama kullanılamıyor.");
  const encrypted = safeStorage.encryptString(password).toString("base64");
  const record = erpConfig.buildStoredErpConfig(config, encrypted);
  const file = erpConfigPath();
  writeFileSync(`${file}.tmp`, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(`${file}.tmp`, file);
  log(`ERP config saved method=${config.method} database=${config.database}`);
}

function runTool(file, args, { input, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const child = execFile(
      file,
      args,
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({ ok: !error, stdout: String(stdout), stderr: String(stderr), error })
    );
    if (input !== undefined) {
      child.stdin.end(input);
    }
  });
}

/** sqlcmd: PATH'te yoksa SQL Server'ın bilinen kurulum dizinlerinde aranır. */
function findSqlcmd() {
  const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean);
  const candidates = [];
  for (const root of roots) {
    const base = path.join(root, "Microsoft SQL Server");
    if (!existsSync(base)) continue;
    const odbc = path.join(base, "Client SDK", "ODBC");
    if (existsSync(odbc)) {
      for (const v of readdirSync(odbc)) candidates.push(path.join(odbc, v, "Tools", "Binn", "SQLCMD.EXE"));
    }
    for (const v of readdirSync(base)) candidates.push(path.join(base, v, "Tools", "Binn", "SQLCMD.EXE"));
  }
  return candidates.find((c) => existsSync(c)) || "sqlcmd";
}

/** Windows oturumuyla (yerel yönetici) T-SQL çalıştırır; betik stdin'den verilir (parola komut satırında görünmez). */
async function sqlcmd(tool, server, sql) {
  const result = await runTool(tool, ["-S", server, "-E", "-b", "-h", "-1", "-W", "-l", "15"], {
    input: `${sql}\nGO\n`,
  });
  if (!result.ok) {
    const detail = erpConfig.outputLines(`${result.stdout}\n${result.stderr}`).slice(-2).join(" ");
    throw new Error(detail || (result.error && result.error.code === "ENOENT" ? "sqlcmd bulunamadı" : "sqlcmd hatası"));
  }
  return erpConfig.outputLines(result.stdout);
}

function erpProgress(kind, text) {
  if (erpSetupWindow && !erpSetupWindow.isDestroyed()) erpSetupWindow.webContents.send("abys-erp:progress", { kind, text });
}

/**
 * Bu bilgisayardaki SQL Server'da ERP12 veritabanını bulur ve yalnızca okuma yetkili
 * abys_okuma girişini (yeni rastgele parolayla) hazırlar. ERP12 verisine dokunulmaz.
 */
async function autoDetectErp12(selected) {
  if (process.platform !== "win32") {
    return { ok: false, error: "Otomatik bulma yalnızca Windows'ta çalışır.", suggestManual: true };
  }
  erpProgress("info", "SQL Server hizmetleri aranıyor…");
  const services = await runTool("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "Get-Service -Name 'MSSQL*' | Where-Object { $_.Status -eq 'Running' } | ForEach-Object { $_.Name }",
  ]);
  const instances = erpConfig.parseServiceNames(services.stdout);
  if (!instances.length) {
    return { ok: false, error: "Bu bilgisayarda çalışan SQL Server bulunamadı.", suggestManual: true };
  }
  const tool = findSqlcmd();
  const candidates = [];
  const failures = [];
  for (const { instance } of instances) {
    const server = erpConfig.localServerSpec(instance);
    try {
      const databases = await sqlcmd(tool, server, erpConfig.LIST_DATABASES_SQL);
      for (const database of databases) {
        try {
          const [count] = await sqlcmd(tool, server, erpConfig.erp12TableCheckSql(database));
          if (Number(count) !== erpConfig.ERP12_REQUIRED_TABLES.length) continue;
          const [activity] = await sqlcmd(tool, server, erpConfig.erp12ActivitySql(database));
          candidates.push({ instance, database, ...erpConfig.parseErp12Activity(activity) });
        } catch {
          // Erişilemeyen veritabanı atlanır.
        }
      }
    } catch (error) {
      failures.push(`${server}: ${error.message}`);
    }
  }
  // Kullanıcının seçimi yalnızca bu taramada bulunan veritabanlarından biri olabilir.
  const wanted = selected && candidates.find((c) => c.database === selected.database && c.instance === (selected.instance ?? null));
  const ambiguous = wanted ? [] : erpConfig.ambiguousErp12Candidates(candidates);
  if (ambiguous.length) {
    log(`ERP12 auto-detect: ${ambiguous.length} active databases; asking the user`);
    return { ok: false, choices: ambiguous, error: "Bu bilgisayarda birden fazla ERP12 veritabanı var. İşletmenizin veritabanını seçin." };
  }
  const chosen = wanted || erpConfig.pickErp12Candidate(candidates);
  if (!chosen) {
    log(`ERP12 auto-detect: no database found (${failures.join(" | ").slice(0, 300)})`);
    return {
      ok: false,
      error:
        failures.length && failures.length === instances.length
          ? "SQL Server'a Windows oturumuyla bağlanılamadı. Bilgisayarı yöneten Windows hesabıyla deneyin veya elle bağlanın."
          : "SQL Server'da ERP12 veritabanı bulunamadı.",
      suggestManual: true,
    };
  }
  erpProgress("ok", `ERP12 veritabanı bulundu: ${chosen.database} (son fiş ${chosen.latest}).`);
  const server = erpConfig.localServerSpec(chosen.instance);
  const [integratedOnly] = await sqlcmd(tool, server, erpConfig.INTEGRATED_ONLY_SQL);
  if (Number(integratedOnly) === 1) {
    return {
      ok: false,
      error: "SQL Server yalnızca Windows kimlik doğrulamasına açık; ABYS'nin okuma kullanıcısı için karma kimlik doğrulama gerekir.",
      suggestManual: true,
    };
  }
  const [canCreate] = await sqlcmd(tool, server, erpConfig.CAN_CREATE_LOGIN_SQL);
  if (!(Number(canCreate) > 0)) {
    return {
      ok: false,
      error: "Bu Windows hesabının SQL Server'da kullanıcı açma yetkisi yok. Yönetici hesabıyla deneyin veya elle bağlanın.",
      suggestManual: true,
    };
  }
  let port = null;
  try {
    port = erpConfig.parseListeningPort((await sqlcmd(tool, server, erpConfig.LISTENING_PORT_SQL)).join("\n"));
  } catch {
    port = null;
  }
  if (!port && !chosen.instance) port = 1433;
  const password = erpConfig.generatePassword(randomBytes);
  erpProgress("info", `Salt okunur kullanıcı (${erpConfig.ERP_LOGIN}) hazırlanıyor…`);
  await sqlcmd(tool, server, erpConfig.provisionReadOnlyLoginSql(chosen.database, password));
  const [extra] = await sqlcmd(tool, server, erpConfig.extraPrivilegeCountSql(chosen.database));
  if (Number(extra) !== 0) {
    log(`ERP12 auto-detect: ${erpConfig.ERP_LOGIN} has ${extra} non-read privileges; stopped`);
    return {
      ok: false,
      error:
        `SQL Server'daki ${erpConfig.ERP_LOGIN} kullanıcısında okuma dışında yetkiler var. Güvenlik için kurulum durduruldu; ` +
        "SQL yöneticinizden bu kullanıcının yalnızca okuma (db_datareader) yetkisiyle kalmasını isteyin.",
      suggestManual: false,
    };
  }
  return {
    ok: true,
    config: {
      method: "auto",
      host: "127.0.0.1",
      instance: chosen.instance,
      port,
      useInstanceName: Boolean(chosen.instance && !port),
      database: chosen.database,
      user: erpConfig.ERP_LOGIN,
    },
    password,
  };
}

const ERP_INSTALL_ERRORS = {
  no_org: "Önce ABYS ilk kurulumunu (kurum ve yönetici hesabı) tamamlayın, sonra yeniden deneyin.",
  multiple_orgs: "Bu kurulumda birden fazla kurum var; otomatik ERP12 kurulumu tek kurumlu masaüstü içindir.",
  invalid_template: "ERP12 bağlantı şablonu bu sürümde doğrulanamadı. Ayrıntılar uygulama günlüklerindedir.",
  erp12_install_failed: "ERP12 kurulumu başlatılamadı. Ayrıntılar uygulama günlüklerindedir.",
  not_connected: "Önce ERP12 bağlantısını kurun.",
  erp12_source_failed: "ERP12 kaynağının kimliği okunamadı. Bağlantıyı ve uygulama günlüklerini kontrol edin.",
  source_changed: "Bağlanılan veritabanı bu arada değişti. Yeniden bağlanıp tekrar kontrol edin.",
  not_same_business: "Kayıtlı satış geçmişi bu veritabanında yok; mevcut kayıtların üstüne aktarılamaz.",
  invalid_decision: "Onay isteği eksik.",
  erp12_schema_failed: "ERP12 tablo listesi okunamadı. Bağlantıyı ve uygulama günlüklerini kontrol edin.",
};

async function desktopApi(method, part = "", timeoutMs = 60000, payload = undefined) {
  const response = await fetch(`http://127.0.0.1:${serverPort}/api/desktop/erp12${part}`, {
    method,
    headers: { "x-abys-desktop-token": desktopToken, ...(payload ? { "content-type": "application/json" } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(ERP_INSTALL_ERRORS[body.error] || `ABYS yerel hizmeti yanıt vermedi (HTTP ${response.status}).`);
  return body;
}

/**
 * Bağlantıyı kaydeder, hizmeti yeni ortamla yeniden başlatır ve ilk aktarımı başlatır.
 * İlk okuma (ürünler) başarılı olmadan "bağlandı" denmez. Elle girilen bilgi çalışmazsa
 * önceki kayıt geri konur; çalışan bağlantı yanlış bir parola yüzünden kaybolmaz.
 */
async function applyErpConnection(config, password) {
  const file = erpConfigPath();
  const previous = { text: existsSync(file) ? readFileSync(file, "utf8") : null, stored: readStoredErpConfig() };
  const before = previous.stored;
  const sameDatabase = Boolean(before) && before.database === config.database && (before.instance || null) === (config.instance || null) && before.host === (config.host || "127.0.0.1");
  pendingErpSource = null;
  try {
    erpProgress("info", "ABYS yeni bağlantıyla yeniden başlatılıyor…");
    await withServiceStopped(async () => {
      // Başka bir veritabanına ilk bağlanmadan önce yedek: yanlış işletme seçildiyse dönülebilsin.
      if (!sameDatabase) {
        const saved = await backups.createBackup(dataDirectoryPath(), backupRootPath(), { kind: "manual" });
        await backups.pruneBackups(backupRootPath());
        if (saved.reason === "disk-full") throw new Error("Bağlantı öncesi yedek için diskte yeterli boş alan yok.");
        log(`Pre-ERP12 backup ${saved.status}`);
      }
      saveErpConfig(config, password);
    }, "/dashboard");
    refreshMenus();
    erpProgress("info", "Bağlanılan işletme kontrol ediliyor…");
    // Kimlik okunamazsa aşağıdaki aktarım da başlamaz (hizmet kendi denetler) ve asıl hatayı gösterir.
    const { review } = await desktopApi("GET", "/source", 300000).catch(() => ({ review: null }));
    if (review) {
      log(`ERP12 source needs approval database=${review.connected.database} canContinue=${review.canContinue}`);
      await restorePreviousErpConnection(config, password, previous);
      pendingErpSource = { config, password, review };
      return { ok: false, review };
    }
    return await startErpImport();
  } catch (error) {
    if (config.method === "manual" || (before && !sameDatabase)) await restorePreviousErpConnection(config, password, previous);
    throw error;
  }
}

/** İlk aktarımı başlatır; ürünler okunmadan "bağlandı" denmez. */
async function startErpImport() {
  let progress = await desktopApi("POST");
  erpProgress("info", "Bağlantı deneniyor, ürünler okunuyor…");
  for (let i = 0; i < 300 && progress.state === "running" && ["pending", "running"].includes(progress.steps.products.status); i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    progress = await desktopApi("GET");
  }
  if (progress.steps.products.status === "failed") throw new Error(progress.error || "ERP12 verisi okunamadı.");
  return { ok: true, progress };
}

/** Yeni bağlantı kabul edilmediyse önceki bağlantı bilgisi geri konur ve hizmet onunla açılır. */
async function restorePreviousErpConnection(config, password, previous) {
  const file = erpConfigPath();
  const before = previous.stored;
  log("ERP12 connection not accepted; previous connection settings restored");
  try {
    if (previous.text === null) rmSync(file, { force: true });
    else if (config.method === "auto" && before?.method === "auto" && (before.instance || null) === (config.instance || null)) {
      // Otomatik kurulum abys_okuma parolasını yeniledi; eski veritabanı ayarı yeni parolayla geri konur.
      saveErpConfig(before, password);
    } else {
      writeFileSync(`${file}.tmp`, previous.text, { encoding: "utf8", mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    }
    refreshMenus();
    await restartServerWithNewAiConfig("/dashboard");
  } catch (restoreError) {
    log(`ERP12 settings restore failed: ${restoreError?.message || restoreError}`);
  }
}

/** Yalnızca QA modunda dolar: yerel onay kutusuna test betiğinin verdiği yanıtlar. */
const qaAnswers = [];

/** Onay bekleyen kaynak: { config, password, review }. Parola yalnızca bellekte durur. */
let pendingErpSource = null;

/** Kayıtlı bağlantının arkasındaki veritabanı değişmişse onay bekleyen durumu döner (aktarım zaten durmuştur). */
async function reviewCurrentErpSource() {
  const stored = readStoredErpConfig();
  if (!stored) return null;
  const { review } = await desktopApi("GET", "/source", 300000);
  if (review) pendingErpSource = { config: stored, password: safeStorage.decryptString(Buffer.from(stored.encryptedPassword, "base64")), review };
  return review;
}

/**
 * Kullanıcının açık kararı. İkisinde de önce doğrulanmış (SHA-256) yedek alınır:
 *  - "continue": aynı işletme; hizmet geçmiş satışları kendisi de doğrulamadan kabul etmez.
 *  - "separate": başka işletme; önceki veritabanı olduğu gibi kenara alınır, yenisi boş başlar.
 */
async function decideErpSource(decision) {
  const pending = pendingErpSource;
  if (!pending) throw new Error("Onay bekleyen bir ERP12 kaynağı yok. Yeniden bağlanın.");
  const { config, password, review } = pending;
  if (decision === "continue" && !review.canContinue) throw new Error(ERP_INSTALL_ERRORS.not_same_business);
  const file = erpConfigPath();
  const previous = { text: existsSync(file) ? readFileSync(file, "utf8") : null, stored: readStoredErpConfig() };
  erpProgress("info", "Mevcut veriler yedekleniyor ve yedek doğrulanıyor…");
  const saved = await withServiceStopped(() => backups.createVerifiedBackup(dataDirectoryPath(), backupRootPath()), "/dashboard");
  log(`ERP12 source decision=${decision} database=${config.database} backup=${saved.name} verified`);
  const answer = { decision, key: review.key, backup: saved.name, actor: `Masaüstü kullanıcısı (${os.userInfo().username})`.slice(0, 120) };
  if (decision === "separate") {
    await desktopApi("POST", "/source", 60000, answer);
    let aside = null;
    await withServiceStopped(async () => {
      saveErpConfig(config, password);
      try {
        aside = await backups.setAsideDatabase(dataDirectoryPath());
      } catch (error) {
        if (previous.text === null) rmSync(file, { force: true });
        else writeFileSync(file, previous.text, { encoding: "utf8", mode: 0o600 });
        throw error;
      }
    }, "/setup");
    pendingErpSource = null;
    refreshMenus();
    log(`Previous business database kept at ${path.basename(aside)}`);
    setImmediate(() => void showInitialSetupToken());
    return { ok: true, separated: true, kept: path.basename(aside), backup: saved.name };
  }
  try {
    await withServiceStopped(async () => saveErpConfig(config, password), "/dashboard");
    refreshMenus();
    await desktopApi("POST", "/source", 300000, answer);
    const started = await startErpImport();
    pendingErpSource = null;
    return started;
  } catch (error) {
    await restorePreviousErpConnection(config, password, previous);
    throw error;
  }
}

/** ERP12 tablo haritasını masaüstüne yazar; içerik değil yalnızca yapı. Hiçbir yere gönderilmez. */
async function saveErp12Schema(directory = app.getPath("desktop")) {
  const map = await desktopApi("GET", "/schema", 300000);
  const file = path.join(directory, `ABYS-ERP12-tablolar-${background.localDay(new Date())}.json`);
  writeFileSync(file, `${JSON.stringify(map, null, 1)}\n`, "utf8");
  return { ok: true, file, tables: map.tables.length };
}

async function connectManualErp12(form) {
  const validated = erpConfig.validateManualErp(form);
  if (!validated.ok) return { ok: false, errors: validated.errors };
  return applyErpConnection(validated.config, validated.password);
}

function runErpSetup() {
  if (erpSetupWindow && !erpSetupWindow.isDestroyed()) {
    erpSetupWindow.focus();
    return;
  }
  const window = new BrowserWindow({
    width: 640,
    height: 680,
    minimizable: false,
    maximizable: false,
    title: "ABYS — ERP12 bağlantısı",
    backgroundColor: "#f3efe6",
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "erp-setup-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  erpSetupWindow = window;
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  const guard = async (work) => {
    try {
      return await work();
    } catch (error) {
      log(`ERP12 setup failed: ${error?.message || error}`);
      return { ok: false, error: String(error?.message || error).slice(0, 300), suggestManual: true };
    }
  };
  const handlers = {
    "abys-erp:load": async () => {
      const stored = readStoredErpConfig();
      let progress = null;
      try {
        progress = await desktopApi("GET");
      } catch {
        progress = null;
      }
      return {
        configured: Boolean(stored),
        summary: stored ? `${stored.database} (${stored.instance || stored.host})` : null,
        progress,
      };
    },
    "abys-erp:auto": (_event, selected) =>
      guard(async () => {
        const detected = await autoDetectErp12(selected);
        if (!detected.ok) return detected;
        return applyErpConnection(detected.config, detected.password);
      }),
    "abys-erp:manual": (_event, form) =>
      guard(() => connectManualErp12(form)),
    "abys-erp:review": () => guard(async () => ({ ok: true, review: await reviewCurrentErpSource() })),
    "abys-erp:decide": (_event, decision) =>
      guard(async () => {
        if (decision !== "continue" && decision !== "separate") throw new Error("Geçersiz karar.");
        const target = pendingErpSource ? `${pendingErpSource.config.database} (${pendingErpSource.review.connected.server})` : "";
        const { response } = qaAnswers.length ? { response: qaAnswers.shift() } : await showBox({
          type: "warning",
          buttons: [decision === "continue" ? "Aynı işletme, onaylıyorum" : "Başka işletme, ayrı başlat", "Vazgeç"],
          defaultId: 1,
          cancelId: 1,
          title: "ERP12 kaynağı onayı",
          message: decision === "continue" ? `${target} mevcut kayıtlarınızın işletmesi mi?` : `${target} için boş bir ABYS açılsın mı?`,
          detail:
            decision === "continue"
              ? "Önce doğrulanmış yedek alınır, sonra bu veritabanındaki satışlar mevcut kayıtlarınızın üstüne aktarılır."
              : "Önce doğrulanmış yedek alınır. Şu anki veritabanınız silinmez, olduğu gibi saklanır; ABYS boş açılır ve yeni işletme için ilk kurulum istenir. " +
                "Eski işletmeye 'Yedekten geri yükle' ile dönebilirsiniz.",
        });
        if (response !== 0) return { ok: false, cancelled: true };
        return decideErpSource(decision);
      }),
    "abys-erp:status": () => guard(() => desktopApi("GET")),
    "abys-erp:schema": () =>
      guard(async () => {
        const saved = await saveErp12Schema();
        shell.showItemInFolder(saved.file);
        return { ok: true, file: path.basename(saved.file), tables: saved.tables };
      }),
    "abys-erp:close": () => {
      setImmediate(() => !window.isDestroyed() && window.close());
      return true;
    },
  };
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== window.webContents) throw new Error("unauthorized sender");
      return handler(event, ...args);
    });
  }
  window.once("closed", () => {
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
    erpSetupWindow = null;
  });
  window.loadFile(path.join(__dirname, "erp-setup.html"));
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
async function restartServerWithNewAiConfig(page = "/dashboard/settings") {
  restartingServer = true;
  try {
    const previous = serverProcess;
    stopServer();
    await waitForExit(previous);
    const { url } = await startServer();
    if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(`${url}${page}`);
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
        { label: "ERP12 bağlantısı…", click: () => runErpSetup() },
        { type: "separator" },
        {
          label: "Yedekler",
          submenu: [
            { label: "Şimdi yedek al", click: () => void backupNow() },
            { label: "Yedekten geri yükle…", click: () => void restoreFromBackup() },
            { label: "Yedekleri denetle", click: () => void verifyBackups() },
            { label: "Yedek klasörünü aç", click: () => void shell.openPath(backupRootPath()) },
            { type: "separator" },
            { label: "İkinci yedek konumu (USB / ağ)…", click: () => void configureExternalBackup() },
          ],
        },
        { label: "Güncellemeleri denetle…", click: () => void checkForUpdates({ manual: true }) },
        { type: "separator" },
        ...backgroundMenuItems(),
        { label: "Tanı dosyası oluştur", click: () => void createDiagnostics() },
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

// ---------------------------------------------------------------------------
// Arka planda çalışma: pencere kapanınca (belleği boşalır) yerel hizmet görev
// çubuğundaki simgeyle sürer; ERP eşitlemesi ve günlük yedek aksamaz.
// ---------------------------------------------------------------------------
const QA = Boolean(process.env.ABYS_DESKTOP_QA_FILE);

function keepsRunning() {
  return background.staysInBackground(readDesktopState(), { erpConfigured: Boolean(readStoredErpConfig()), lowMemory, qa: QA });
}

function startsWithWindows() {
  return process.platform === "win32" && app.getLoginItemSettings({ args: [background.HIDDEN_ARG] }).openAtLogin;
}

function setStartWithWindows(on) {
  app.setLoginItemSettings({ openAtLogin: on, args: [background.HIDDEN_ARG] });
  log(`Start with Windows=${on}`);
}

function refreshMenus() {
  Menu.setApplicationMenu(buildApplicationMenu());
  updateTray();
}

function backgroundMenuItems() {
  if (!readStoredErpConfig()) return [];
  const state = readDesktopState();
  return [
    { label: "Pencere kapalıyken veri almayı sürdür", type: "checkbox", checked: keepsRunning(), click: (item) => { writeDesktopState({ runInBackground: item.checked }); refreshMenus(); } },
    ...(process.platform === "win32" ? [{ label: "Windows açılınca arka planda başlat", type: "checkbox", checked: startsWithWindows(), click: (item) => { setStartWithWindows(item.checked); refreshMenus(); } }] : []),
    { label: "Günlük bildirim göster", type: "checkbox", checked: state.dailyNotification !== false, click: (item) => { writeDesktopState({ dailyNotification: item.checked }); refreshMenus(); } },
    { type: "separator" },
  ];
}

function updateTray() {
  if (QA || !windowIcon) return;
  if (!keepsRunning()) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    try {
      tray = new Tray(windowIcon);
    } catch (error) {
      log(`Tray unavailable: ${error?.message || error}`);
      return;
    }
    tray.setToolTip("ABYS — ERP verisi güncel tutuluyor");
    tray.on("click", () => void showMainWindow());
    tray.on("double-click", () => void showMainWindow());
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "ABYS'yi aç", click: () => void showMainWindow() },
    { type: "separator" },
    ...backgroundMenuItems(),
    { label: "Tamamen kapat", click: () => app.quit() },
  ]));
}

/** Pencere ilk kez kapatıldığında ne olduğunu anlatır; seçim hatırlanır. */
async function explainBackgroundOnce() {
  if (readDesktopState().backgroundExplained) return;
  const { response, checkboxChecked } = await dialog.showMessageBox({
    type: "info",
    buttons: ["Tamam", "Tamamen kapat"],
    defaultId: 0,
    cancelId: 0,
    title: "ABYS çalışmayı sürdürüyor",
    message: "ABYS arka planda ERP12 verisini almaya devam ediyor.",
    detail: "Açmak için saatin yanındaki ABYS simgesine tıklayın. Bu ayarı ABYS menüsünden değiştirebilirsiniz.",
    ...(process.platform === "win32" ? { checkboxLabel: "Windows açılınca arka planda başlat", checkboxChecked: startsWithWindows() } : {}),
  });
  writeDesktopState({ backgroundExplained: true, ...(response === 1 ? { runInBackground: false } : {}) });
  if (process.platform === "win32") setStartWithWindows(response !== 1 && checkboxChecked);
  if (response === 1 && !openWindow()) app.quit();
  else refreshMenus();
}

async function desktopSummary(query = "") {
  const response = await fetch(`http://127.0.0.1:${serverPort}/api/desktop/summary${query}`, {
    headers: { "x-abys-desktop-token": desktopToken },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function dailyNotificationTick() {
  const now = new Date();
  if (QA || restartingServer || quitting || !keepsRunning() || !Notification.isSupported() || !background.notificationDue(readDesktopState(), now)) return;
  try {
    const text = background.notificationFor(await desktopSummary(), now);
    if (!text) return;
    writeDesktopState({ lastNotificationDay: background.localDay(now) });
    // Pencere önündeyse kullanıcı özeti zaten görüyordur.
    if (openWindow()?.isFocused()) return;
    const notification = new Notification({ ...text, icon: windowIcon });
    notification.on("click", () => void showMainWindow("/dashboard/profit"));
    notification.show();
  } catch (error) {
    log(`Daily notification skipped: ${error?.message || error}`);
  }
}

/** Hiç kapatılmayan bilgisayar: günlük yedek, kullanıcı yokken ve eşitleme sürmüyorken alınır. */
async function idleBackupTick() {
  if (QA || restartingServer || quitting || erpSetupWindow || aiSetupWindow) return;
  if (!backups.needsDailyBackup(backups.listBackups(backupRootPath()), Date.now())) return;
  if (openWindow() && powerMonitor.getSystemIdleTime() < 30 * 60) return;
  try {
    if ((await desktopSummary("?part=status")).busy) return;
    // Yedek, hizmet yeniden başlatılırken (startServer) alınır.
    await withServiceStopped(async () => undefined, "/login");
  } catch (error) {
    log(`Idle backup failed: ${error?.message || error}`);
  }
}

/** Destek için tek dosya; hiçbir yere gönderilmez, masaüstüne yazılır. */
async function createDiagnostics() {
  const attempt = async (work) => {
    try {
      return await work();
    } catch (error) {
      return `alınamadı: ${error?.message || error}`;
    }
  };
  try {
    const state = readDesktopState();
    const text = background.buildDiagnostics({
      Uygulama: { surum: app.getVersion(), paketli: app.isPackaged, arkaPlan: keepsRunning(), windowsIleBasla: startsWithWindows() },
      Bilgisayar: { sistem: `${os.type()} ${os.release()} ${os.arch()}`, bellekMB: Math.round(os.totalmem() / 1048576), bosBellekMB: Math.round(os.freemem() / 1048576), islemci: os.cpus()[0]?.model, cekirdek: os.cpus().length },
      Hizmet: await attempt(async () => (await fetch(`http://127.0.0.1:${serverPort}/api/health`, { signal: AbortSignal.timeout(10000) })).json()),
      Esitleme: await attempt(() => desktopSummary("?part=status")),
      Yedekler: backups.listBackups(backupRootPath()).slice(0, 5).map((b) => ({ tur: b.kind, tarih: new Date(b.createdAt).toISOString(), bayt: b.bytes })),
      Durum: { sonYedek: state.lastBackupAt, yedekSorunu: state.lastBackupProblem, ikinciYedekSorunu: state.lastExternalBackupProblem, sonGuncellemeDenetimi: state.lastUpdateCheckAt, ekranKartiCokmesi: state.gpuCrashReason },
      Gunluk: existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").slice(-600).join("\n") : "",
    });
    const file = path.join(app.getPath("desktop"), `ABYS-tani-${background.localDay(new Date())}.txt`);
    writeFileSync(file, text, "utf8");
    shell.showItemInFolder(file);
  } catch (error) {
    dialog.showErrorBox("Tanı dosyası oluşturulamadı", error instanceof Error ? error.message : String(error));
  }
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

function dataDirectoryPath() {
  return path.join(app.getPath("userData"), "data", "abys-db");
}

function backupRootPath() {
  return path.join(app.getPath("userData"), "backups");
}

function formatBytes(n) {
  return n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
}

/**
 * Günlük otomatik yedek: hizmet çalışmıyorken ve son otomatik yedek 20 saatten
 * eskiyse alınır. Hata açılışı engellemez; yalnızca günlüğe yazılır.
 */
async function runDailyBackupIfDue(reason) {
  const dataDirectory = dataDirectoryPath();
  if (process.env.ABYS_DESKTOP_DISABLE_BACKUP === "1" || !existsSync(dataDirectory)) return;
  const root = backupRootPath();
  if (!backups.needsDailyBackup(backups.listBackups(root), Date.now())) return;
  const started = Date.now();
  try {
    const result = await backups.createBackup(dataDirectory, root, { kind: "auto" });
    const removed = await backups.pruneBackups(root);
    log(`Daily backup (${reason}) ${result.status}${result.reason ? ` reason=${result.reason}` : ""} files=${result.files ?? 0} bytes=${result.bytes ?? 0} ms=${Date.now() - started} pruned=${removed.length}`);
    if (result.reason === "disk-full") writeDesktopState({ lastBackupProblem: "disk-full", lastBackupProblemAt: new Date().toISOString() });
    else if (result.status === "created") writeDesktopState({ lastBackupAt: new Date().toISOString(), lastBackupProblem: null });
  } catch (error) {
    log(`Daily backup (${reason}) failed: ${error?.message || error}`);
    writeDesktopState({ lastBackupProblem: "failed", lastBackupProblemAt: new Date().toISOString() });
  }
}

/** Hizmeti durdurur, işi yapar, hizmeti yeniden başlatıp pencereyi yeniler. */
async function withServiceStopped(task, page) {
  restartingServer = true;
  try {
    const previous = serverProcess;
    stopServer();
    await waitForExit(previous);
    serverProcess = null;
    let outcome;
    try {
      outcome = await task();
    } finally {
      const { url } = await startServer();
      if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(`${url}${page}`);
    }
    return outcome;
  } finally {
    restartingServer = false;
  }
}

let externalBackupRunning = null;

/**
 * En yeni yerel yedeği kullanıcının seçtiği ikinci konuma kopyalar. Aynı anda
 * tek kopya çalışır; hata uygulamayı etkilemez, duruma ve günlüğe yazılır.
 */
function syncExternalBackup(reason) {
  externalBackupRunning ??= (async () => {
    const dir = readDesktopState().externalBackupDir;
    if (!dir) return { status: "skipped", reason: "off" };
    const newest = backups.newestForExternal(backups.listBackups(backupRootPath()));
    if (!newest) return { status: "skipped", reason: "empty" };
    let result;
    try {
      result = await backups.copyToExternal(newest, dir, os.hostname());
    } catch (error) {
      log(`External backup (${reason}) failed: ${error?.message || error}`);
      result = { status: "skipped", reason: "failed" };
    }
    if (result.status !== "exists") log(`External backup (${reason}) ${result.status}${result.reason ? ` reason=${result.reason}` : ""} bytes=${result.bytes ?? 0}`);
    if (result.status === "created") writeDesktopState({ lastExternalBackupAt: new Date().toISOString(), lastExternalBackupProblem: null });
    else if (result.reason) writeDesktopState({ lastExternalBackupProblem: result.reason });
    return result;
  })().finally(() => {
    externalBackupRunning = null;
  });
  return externalBackupRunning;
}

const EXTERNAL_PROBLEMS = {
  unavailable: "Klasöre ulaşılamıyor (USB takılı değil ya da ağ bağlantısı yok).",
  "disk-full": "İkinci konumda yeterli boş alan yok.",
  failed: "Kopyalama tamamlanamadı; ayrıntılar uygulama günlüklerindedir.",
  empty: "Henüz kopyalanacak yedek yok; ilk yedek alınınca kopyalanır.",
};

/** Arka plan denemesi: USB sonradan takılırsa saatlik denemede yakalanır. */
async function externalBackupTick(reason) {
  try {
    await syncExternalBackup(reason);
    const state = readDesktopState();
    if (process.env.ABYS_DESKTOP_QA_FILE || !mainWindow || mainWindow.isDestroyed()) return;
    if (!backups.externalBackupStale(state, Date.now())) return;
    writeDesktopState({ externalBackupWarnedAt: new Date().toISOString() });
    await showBox({
      type: "warning",
      title: "İkinci yedek alınamıyor",
      message: "Yedekler birkaç gündür ikinci konuma kopyalanamadı.",
      detail:
        `${EXTERNAL_PROBLEMS[state.lastExternalBackupProblem] ?? "Yeni yedek oluşmadı."}\nKonum: ${state.externalBackupDir}\n\n` +
        "Bu bilgisayardaki yedekler etkilenmez. Konumu ABYS > Yedekler menüsünden değiştirebilirsiniz.",
    });
  } catch (error) {
    log(`External backup tick failed: ${error?.message || error}`);
  }
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

async function configureExternalBackup() {
  try {
    const state = readDesktopState();
    if (state.externalBackupDir) {
      const problem = EXTERNAL_PROBLEMS[state.lastExternalBackupProblem];
      const { response } = await showBox({
        type: "info",
        buttons: ["Kapat", "Konumu değiştir…", "İkinci yedeği durdur"],
        defaultId: 0,
        cancelId: 0,
        title: "İkinci yedek konumu",
        message: state.externalBackupDir,
        detail:
          `Son kopya: ${state.lastExternalBackupAt ? new Date(state.lastExternalBackupAt).toLocaleString("tr-TR") : "henüz alınmadı"}` +
          (problem ? `\n${problem}` : ""),
      });
      if (response === 2) {
        writeDesktopState({ externalBackupDir: null, lastExternalBackupProblem: null });
        await showBox({ type: "info", title: "İkinci yedek durduruldu", message: "Yeni yedekler artık ikinci konuma kopyalanmayacak. Oradaki eski yedekler silinmedi." });
      }
      if (response !== 1) return;
    }
    const choice = await showOpenFolder({
      title: "Yedeklerin ayrıca kopyalanacağı USB veya ağ klasörünü seçin",
      properties: ["openDirectory", "createDirectory"],
    });
    const dir = choice.filePaths[0];
    if (choice.canceled || !dir) return;
    if (isInside(dir, app.getPath("userData"))) {
      dialog.showErrorBox("Bu klasör kullanılamaz", "ABYS'nin kendi veri klasörü seçilemez. USB bellek veya ağ klasörü seçin.");
      return;
    }
    const sameDisk = statSync(dir).dev === statSync(app.getPath("userData")).dev;
    const { response } = await showBox({
      type: sameDisk ? "warning" : "question",
      buttons: ["Bu klasörü kullan", "Vazgeç"],
      defaultId: sameDisk ? 1 : 0,
      cancelId: 1,
      title: "İkinci yedek konumu",
      message: dir,
      detail:
        (sameDisk ? "Dikkat: bu klasör ABYS verisiyle aynı diskte. Disk bozulursa iki kopya da kaybolur.\n\n" : "") +
        "Her yeni yedek buraya da kopyalanır. Yedekler şifrelenmez ve işletme verilerinizi içerir; " +
        "bu klasöre veya USB belleğe yalnızca güvendiğiniz kişiler erişebilmelidir.",
    });
    if (response !== 0) return;
    // Süren eski kopya bitmeden yeni konum yazılmaz; sonuç doğru konuma işlenir.
    await externalBackupRunning;
    writeDesktopState({ externalBackupDir: dir, externalBackupSetAt: new Date().toISOString(), lastExternalBackupAt: null, lastExternalBackupProblem: null });
    const result = await syncExternalBackup("setup");
    const ok = result.status === "created" || result.status === "exists";
    if (result.status === "exists") writeDesktopState({ lastExternalBackupAt: new Date().toISOString() });
    await showBox({
      type: ok || result.reason === "empty" ? "info" : "warning",
      title: "İkinci yedek konumu",
      message: ok ? "Son yedek ikinci konuma kopyalandı." : "Konum kaydedildi, kopya henüz alınamadı.",
      detail: ok ? backups.externalRoot(dir, os.hostname()) : EXTERNAL_PROBLEMS[result.reason],
    });
  } catch (error) {
    log(`External backup setup failed: ${error?.stack || error}`);
    dialog.showErrorBox("İkinci yedek ayarlanamadı", error instanceof Error ? error.message : String(error));
  }
}

/**
 * Güncelleme kurulmadan önce hizmet durdurulup soğuk yedek alınır. Yedek
 * alınamazsa hizmet yeniden açılır ve kurulum başlatılmaz.
 */
async function backupBeforeUpdate() {
  restartingServer = true;
  try {
    const previous = serverProcess;
    stopServer();
    await waitForExit(previous);
    const result = await backups.createBackup(dataDirectoryPath(), backupRootPath(), { kind: "auto" });
    if (result.status !== "created" && result.reason !== "empty") {
      throw new Error(result.reason === "disk-full" ? "Güncelleme öncesi yedek için diskte yeterli boş alan yok." : "Güncelleme öncesi yedek alınamadı.");
    }
    log(`Pre-update backup ${result.status} files=${result.files ?? 0} bytes=${result.bytes ?? 0}`);
  } catch (error) {
    try {
      const { url } = await startServer();
      if (mainWindow && !mainWindow.isDestroyed()) await mainWindow.loadURL(`${url}/dashboard`);
    } finally {
      restartingServer = false;
    }
    throw error;
  }
}

async function backupNow() {
  try {
    const result = await withServiceStopped(async () => {
      const created = await backups.createBackup(dataDirectoryPath(), backupRootPath(), { kind: "manual" });
      await backups.pruneBackups(backupRootPath());
      return created;
    }, "/dashboard");
    if (result.status === "created") {
      const external = await syncExternalBackup("manual");
      const externalLine =
        external.reason === "off" ? "" : external.reason ? `\n\nİkinci konum: ${EXTERNAL_PROBLEMS[external.reason]}` : "\n\nİkinci konuma da kopyalandı.";
      await showBox({
        type: "info",
        title: "Yedek alındı",
        message: "Veritabanının yedeği alındı.",
        detail: `${formatBytes(result.bytes)}, ${result.files} dosya.\nYedek klasörü: ${backupRootPath()}${externalLine}`,
      });
    } else {
      dialog.showErrorBox(
        "Yedek alınamadı",
        result.reason === "disk-full" ? "Diskte yeterli boş alan yok." : "Yedeklenecek veri bulunamadı."
      );
    }
  } catch (error) {
    log(`Manual backup failed: ${error?.stack || error}`);
    dialog.showErrorBox("Yedek alınamadı", error instanceof Error ? error.message : String(error));
  }
}

/** Bütün yedekleri (ikinci konum dahil) dosya dosya özetiyle denetler; hizmeti durdurmaz, hiçbir şeyi değiştirmez. */
async function verifyBackups() {
  try {
    const external = readDesktopState().externalBackupDir;
    const roots = [["Bu bilgisayar", backupRootPath()], ...(external ? [["İkinci konum", backups.externalRoot(external, os.hostname())]] : [])];
    const lines = [];
    let damaged = 0;
    for (const [label, root] of roots) {
      const list = backups.listBackups(root);
      if (!list.length) lines.push(`${label}: yedek bulunamadı.`);
      for (const b of list) {
        const status = await backups.verifyBackup(b.dir);
        if (status === "damaged") damaged += 1;
        lines.push(`${label} — ${new Date(b.createdAt).toLocaleString("tr-TR")}: ${{ ok: "sağlam", "size-only": "boyutlar tutuyor (eski biçim)", damaged: "BOZUK" }[status]}`);
      }
    }
    log(`Backup verification: ${lines.length} checked, ${damaged} damaged`);
    await showBox({
      type: damaged ? "warning" : "info",
      title: "Yedek denetimi",
      message: damaged ? `${damaged} yedek bozuk; geri yüklemede kullanılamaz.` : "Yedeklerde sorun bulunmadı.",
      detail: `${lines.join("\n")}${damaged ? "\n\n'Şimdi yedek al' ile yeni bir yedek alın." : ""}`,
    });
  } catch (error) {
    log(`Backup verification failed: ${error?.message || error}`);
    dialog.showErrorBox("Yedekler denetlenemedi", error instanceof Error ? error.message : String(error));
  }
}

async function restoreFromBackup() {
  const root = backupRootPath();
  const choice = await showOpenFolder({
    title: "Geri yüklenecek yedeği seçin",
    defaultPath: existsSync(root) ? root : app.getPath("userData"),
    properties: ["openDirectory"],
  });
  if (choice.canceled || !choice.filePaths[0]) return;
  const selected = choice.filePaths[0];
  const info = backups.listBackups(path.dirname(selected)).find((b) => b.dir === selected);
  if (!info) {
    dialog.showErrorBox("Geçersiz yedek", "Seçilen klasör bir ABYS yedeği değil (yedek klasörlerinin adı abys-db- ile başlar).");
    return;
  }
  const confirm = await showBox({
    type: "warning",
    buttons: ["Geri yükle", "Vazgeç"],
    defaultId: 1,
    cancelId: 1,
    title: "Yedekten geri yükle",
    message: `${new Date(info.createdAt).toLocaleString("tr-TR")} tarihli yedek geri yüklenecek.`,
    detail:
      "Bu tarihten sonra girilen veriler ekranda görünmez. Mevcut veritabanı silinmez; " +
      "\"geri yükleme öncesi\" yedeği olarak saklanır ve gerekirse aynı yolla geri alınabilir.",
  });
  if (confirm.response !== 0) return;
  let restored = null;
  try {
    const result = await withServiceStopped(async () => {
      restored = await backups.restoreBackup(selected, dataDirectoryPath(), root);
      return restored;
    }, "/login");
    log(`Restored backup ${result.restored}; previous kept as ${result.previous}`);
    await backups.pruneBackups(root);
    await showBox({ type: "info", title: "Geri yüklendi", message: "Yedek geri yüklendi. Lütfen yeniden giriş yapın." });
  } catch (error) {
    log(`Restore failed: ${error?.stack || error}`);
    const detail = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox(
      restored ? "Yedek geri yüklendi, ABYS yeniden açılamadı" : "Geri yükleme yapılamadı",
      restored
        ? `${detail}\nÖnceki veritabanı "${restored.previous}" yedeği olarak saklandı; ayrıntılar uygulama günlüklerindedir.`
        : `${detail}\nMevcut veritabanı değiştirilmedi.`
    );
  }
}

// ---------------------------------------------------------------------------
// Güncelleme denetimi: günde bir kez GitHub'daki son sürüme bakılır. Kullanıcı
// onay verirse kurulum dosyası indirilir, SHA-256 özeti doğrulanır ve kurulum
// sihirbazı başlatılır. Hiçbir şey sessizce kurulmaz.
// ---------------------------------------------------------------------------
function updateConfig() {
  try {
    return require("../package.json").abysUpdate ?? null;
  } catch {
    return null;
  }
}

async function fetchJson(url) {
  const res = await electronNet.fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "ABYS-Desktop" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Windows Authenticode imzası: { status, subject } (imzasızsa status "NotSigned"). */
function authenticode(file) {
  if (process.platform !== "win32") return { status: "NotSigned", subject: "" };
  const script = "$s = Get-AuthenticodeSignature -LiteralPath $env:ABYS_SIG_FILE; " +
    "Write-Output ($s.Status.ToString() + '|' + $(if ($s.SignerCertificate) { $s.SignerCertificate.Subject } else { '' }))";
  const out = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, ABYS_SIG_FILE: file },
    windowsHide: true,
    encoding: "utf8",
    timeout: 30000,
  });
  const [status = "Unknown", subject = ""] = String(out.stdout || "").trim().split("|");
  return { status, subject };
}

async function checkForUpdates({ manual }) {
  const apiUrl = updates.releaseApiUrl(updateConfig());
  if (!apiUrl) {
    if (manual) dialog.showErrorBox("Güncelleme denetlenemedi", "Güncelleme kaynağı yapılandırılmamış.");
    return;
  }
  // Arka plandayken iş ortasında soru penceresi açılmaz; pencere açılınca denetlenir.
  if (!manual && !openWindow()) return;
  if (!manual && !updates.shouldCheck(readDesktopState(), Date.now())) return;
  let update;
  try {
    const release = await fetchJson(apiUrl);
    writeDesktopState({ lastUpdateCheckAt: new Date().toISOString() });
    update = updates.pickUpdate(release, app.getVersion());
  } catch (error) {
    log(`Update check failed: ${error?.message || error}`);
    if (manual) dialog.showErrorBox("Güncelleme denetlenemedi", "İnternet bağlantısını kontrol edip daha sonra yeniden deneyin.");
    return;
  }
  if (!update) {
    log(`Update check: up to date (${app.getVersion()})`);
    if (manual) await showBox({ type: "info", title: "ABYS güncel", message: `ABYS güncel (sürüm ${app.getVersion()}).` });
    return;
  }
  if (!manual && readDesktopState().skippedUpdateVersion === update.version) return;
  const answer = await showBox({
    type: "info",
    buttons: ["İndir ve kur", "Daha sonra", "Bu sürümü atla"],
    defaultId: 0,
    cancelId: 1,
    title: "Yeni ABYS sürümü",
    message: `ABYS ${update.version} hazır (kullandığınız sürüm ${app.getVersion()}).`,
    detail: `${update.notes ? `${update.notes}\n\n` : ""}Kurulumdan önce verilerinizin yedeği alınır. Kurulum sırasında ABYS kapanır.`,
  });
  if (answer.response === 2) writeDesktopState({ skippedUpdateVersion: update.version });
  if (answer.response !== 0) return;
  let serviceStopped = false;
  try {
    const file = await updates.downloadVerified(update, path.join(app.getPath("temp"), "abys-update"), (url, init) => electronNet.fetch(url, init));
    const own = authenticode(process.execPath);
    if (own.status === "Valid") {
      const incoming = authenticode(file);
      if (incoming.status !== "Valid" || incoming.subject !== own.subject) {
        throw new Error("Yeni kurulum dosyası aynı yayıncı tarafından imzalanmamış; kurulum başlatılmadı.");
      }
    }
    await backupBeforeUpdate();
    serviceStopped = true;
    log(`Starting installer for ${update.version}`);
    const installer = spawn(file, updates.INSTALLER_ARGS, { detached: true, stdio: "ignore", windowsHide: false });
    // Antivirüs dosyayı engellerse burada hata alınır; ABYS kapanmadan eski sürümle sürer.
    await once(installer, "spawn");
    installer.unref();
    // Yedek az önce alındı; kurulum ABYS'nin kapanmasını beklediği için kapanışta yinelenmez.
    quitBackupDone = true;
    app.quit();
  } catch (error) {
    log(`Update install failed: ${error?.message || error}`);
    if (serviceStopped) {
      await withServiceStopped(async () => undefined, "/dashboard").catch((restartError) => log(`Service restart after failed update: ${restartError?.message || restartError}`));
    }
    dialog.showErrorBox("Güncelleme kurulamadı", error instanceof Error ? error.message : String(error));
  }
}

async function startServer() {
  const paths = getRuntimePaths();
  const config = parseEnvExample(paths.envExample);

  serverPort = await getAvailablePort();
  const dataDirectory = dataDirectoryPath();
  const recovered = await backups.recoverInterruptedRestore(dataDirectory, backupRootPath());
  if (recovered) log(`Interrupted restore undone; database put back from ${recovered}`);
  await runDailyBackupIfDue("startup");
  // Onay kararı dizin oluşturulmadan önce verilir: boş dizin = yeni kurulum.
  const migration18Approved = await resolveMigration18Approval(dataDirectory);
  mkdirSync(dataDirectory, { recursive: true });

  // Demo bootstrap/reset kapalıdır ve hiçbir hesap bilgisi aktarılmaz. Bu
  // oturuma özgü rastgele anahtar yalnızca boş veritabanında çalışan mevcut
  // /setup (ABYS_BOOTSTRAP_TOKEN) akışını açar; günlüğe yazılmaz.
  bootstrapToken = createBootstrapToken(randomBytes);
  // Ana sürecin yerel masaüstü uçlarına erişim anahtarı (sayfaya verilmez, günlüğe yazılmaz).
  desktopToken = createBootstrapToken(randomBytes);
  const env = buildServiceEnv({
    baseEnv: process.env,
    port: serverPort,
    dataDirectory,
    nodePath: path.join(path.dirname(paths.serverEntry), "runtime-modules"),
    config,
    bootstrapToken,
    aiEnv: resolveAiEnv(),
    migration18Approved,
    erpEnv: resolveErpEnv(),
    desktopToken,
  });

  serverProcess = spawn(paths.nodeExecutable, [...SERVICE_NODE_FLAGS, paths.serverEntry], {
    cwd: path.dirname(paths.serverEntry),
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  // Hizmetin işlemci önceliği normalin altında: aynı bilgisayardaki ERP/kasa
  // programı her zaman önce gelir; ABYS hesapları boş işlemci zamanında çalışır.
  try {
    os.setPriority(serverProcess.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch (error) {
    log(`Service priority not lowered: ${error?.code || "unknown"}`);
  }
  serverProcess.stdout.on("data", (chunk) => log(`[service] ${chunk.toString().trimEnd()}`));
  serverProcess.stderr.on("data", (chunk) => log(`[service:error] ${chunk.toString().trimEnd()}`));
  serverProcess.once("exit", (code, signal) => {
    log(`Local service exited code=${code} signal=${signal || "none"}`);
    if (quitting || restartingServer) return;
    // Çöken hizmet kendiliğinden yeniden açılır (oturum başına en fazla 3 kez).
    if ((tray || openWindow()) && !QA && serviceRestarts < 3) {
      serviceRestarts++;
      setTimeout(() => {
        if (quitting || restartingServer) return;
        void withServiceStopped(async () => undefined, "/dashboard").catch((error) => {
          log(`Service restart failed: ${error?.message || error}`);
          if (openWindow()) dialog.showErrorBox("ABYS hizmet hatası", "Yerel ABYS hizmeti yeniden başlatılamadı. Ayrıntılar uygulama günlüklerindedir.");
          app.quit();
        });
      }, openWindow() ? 1000 : 5000);
      return;
    }
    if (openWindow() || tray) {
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
  const healthStarted = Date.now();
  await waitForHealth(serverPort, serverProcess);
  log(`[perf] service_ready_ms=${Date.now() - healthStarted}`);
  serviceUrl = `http://127.0.0.1:${serverPort}`;
  windowIcon = paths.icon;
  return { url: serviceUrl, icon: paths.icon };
}

/** Mevcut GET /api/auth/bootstrap: ilk kurum kurulumu açık mı (boş veritabanı)? */
function isInitialSetupAvailable(port) {
  // İlk istek boş veritabanını kurar; yavaş bilgisayarda saniyeler sürer. Erken vazgeçilirse
  // yeni kullanıcı kurulum yerine giriş ekranını görür. (agent: false: hazır bağlantının 4 sn sınırı uygulanmaz.)
  const started = Date.now();
  return new Promise((done) => {
    const resolve = (available, reason) => {
      if (!available) log(`Initial setup not available ${reason} ms=${Date.now() - started}`);
      done(available);
    };
    const request = http.get(
      { hostname: "127.0.0.1", port, path: "/api/auth/bootstrap", timeout: 60000, agent: false },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          try {
            resolve(response.statusCode === 200 && JSON.parse(body).available === true, `status=${response.statusCode}`);
          } catch {
            resolve(false, `status=${response.statusCode} unreadable`);
          }
        });
      }
    );
    request.once("timeout", () => request.destroy());
    request.once("error", (error) => resolve(false, `error=${error?.code || error?.message}`));
  });
}

/**
 * İlk çalıştırmada (boş veritabanı) kullanıcı kendi kurumunu ve yöneticisini
 * /setup ekranında oluşturur. Tek kullanımlık anahtar yalnızca bu yerel
 * pencerede gösterilir; günlüğe veya dosyaya yazılmaz.
 */
async function showInitialSetupToken() {
  if (process.env.ABYS_DESKTOP_QA_FILE || !mainWindow || !bootstrapToken) return;
  const { response } = await showBox({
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

/** QA: "Otomatik kur" düğmesinin yaptığı işin aynısı; sonuç parolasız raporlanır. */
async function qaErp12Auto() {
  try {
    // İki ERP12 veritabanı var: biri eski olsa da tahmin edilmez, kullanıcıya sorulur.
    const asked = await autoDetectErp12();
    if (asked.ok || asked.choices?.length !== 2) return { status: "failed", error: asked.error || "Birden fazla veritabanı varken sorulmadı.", choices: asked.choices };
    const detected = await autoDetectErp12(asked.choices[0]);
    if (!detected.ok) return { status: "failed", error: detected.error };
    const connected = await applyErpConnection(detected.config, detected.password);
    if (!connected.ok) return { status: "failed", error: "İlk kurulum gereksiz yere engellendi.", review: connected.review };
    let { progress } = connected;
    for (let i = 0; progress.state === "running" && i < 300; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      progress = await desktopApi("GET");
    }
    if (progress.state !== "done") return { status: "failed", error: progress.error, progress };
    // Yanlış parolayla elle bağlanma reddedilmeli ve çalışan kayıt olduğu gibi kalmalı.
    const saved = readFileSync(erpConfigPath(), "utf8");
    const { host, instance, port, database, user } = detected.config;
    const wrong = await connectManualErp12({ host, instance, port, database, user, password: createBootstrapToken(randomBytes) }).then(() => "accepted", (error) => String(error?.message || error));
    const kept = readFileSync(erpConfigPath(), "utf8") === saved;
    const schema = await saveErp12Schema(path.dirname(process.env.ABYS_DESKTOP_QA_FILE));
    // Diğer veritabanı: ürün adları aynı, fişler farklı. Onaysız hiçbir şey yazılmamalı, bağlantı korunmalı.
    const other = await autoDetectErp12(asked.choices[1]);
    if (!other.ok) return { status: "failed", error: other.error };
    const switched = await applyErpConnection(other.config, other.password);
    const source = { blocked: switched.ok === false && Boolean(switched.review), canContinue: switched.review?.canContinue ?? null, previousDatabase: readStoredErpConfig()?.database ?? null };
    source.forced = await decideErpSource("continue").then(() => "accepted", (error) => String(error?.message || error));
    source.stillTrusted = (await reviewCurrentErpSource()) === null;
    pendingErpSource = switched.review ? { config: other.config, password: other.password, review: switched.review } : null;
    source.separated = await decideErpSource("separate");
    source.setupOpen = await isInitialSetupAvailable(serverPort);
    source.newDatabase = readStoredErpConfig()?.database ?? null;
    const safe = source.blocked && source.canContinue === false && source.previousDatabase === detected.config.database && source.forced !== "accepted" && source.stillTrusted && source.separated.ok && source.setupOpen;
    return { status: wrong !== "accepted" && kept && safe ? "passed" : "failed", error: safe ? null : "Kaynak koruması beklenen gibi değil.", erp: detected.config, progress, wrongPassword: { result: wrong, previousKept: kept }, schema, source };
  } catch (error) {
    return { status: "failed", error: String(error?.message || error) };
  }
}

/** ERP12 bağlanır ve ilk aktarım biter; betik sonra veritabanını aynı adla yeniden kurar. */
async function qaErp12Connect() {
  const asked = await autoDetectErp12();
  const detected = asked.choices ? await autoDetectErp12(asked.choices[0]) : asked;
  if (!detected.ok) return { status: "failed", error: detected.error };
  let { progress } = await applyErpConnection(detected.config, detected.password);
  for (let i = 0; progress?.state === "running" && i < 300; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    progress = await desktopApi("GET");
  }
  return { status: progress?.state === "done" ? "passed" : "failed", error: progress?.error ?? null };
}

/** Kullanıcının yaptığı gibi: gerçek pencere açılır, önce vazgeçilir, sonra "Aynı işletme, devam et" onaylanır. */
async function qaErp12Approve() {
  const steps = {};
  runErpSetup();
  const page = erpSetupWindow.webContents;
  const until = async (expression, seconds) => {
    for (let i = 0; i < seconds * 2; i++) {
      if (!page.isLoading() && (await page.executeJavaScript(`Boolean(${expression})`))) return true;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return false;
  };
  const visible = '!document.getElementById("review").hidden && !document.getElementById("reviewContinue").hidden && !document.getElementById("reviewContinue").disabled';
  steps.asked = await until(visible, 120);
  steps.window = await page.executeJavaScript('document.getElementById("review").innerText');
  if (!steps.asked) return { status: "failed", error: "Onay penceresi çıkmadı.", steps };
  const click = () => page.executeJavaScript('document.getElementById("reviewContinue").click()');
  qaAnswers.push(1);
  await click();
  steps.cancelKeepsAsking = (await until(visible, 30)) && qaAnswers.length === 0 && (await desktopApi("GET", "/source", 300000)).review !== null;
  qaAnswers.push(0);
  await click();
  steps.approved = await until('document.getElementById("log").innerText.includes("Kaynak onaylandı")', 300);
  steps.log = await page.executeJavaScript('document.getElementById("log").innerText');
  let progress = await desktopApi("GET");
  for (let i = 0; progress.state === "running" && i < 300; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    progress = await desktopApi("GET");
  }
  steps.trusted = (await desktopApi("GET", "/source", 300000)).review === null;
  const ok = steps.cancelKeepsAsking && steps.approved && steps.trusted && progress.state === "done";
  return { status: ok ? "passed" : "failed", error: ok ? null : progress.error || "Onay akışı tamamlanmadı.", steps, progress };
}

const QA_ERP12 = { "erp12-auto": qaErp12Auto, "erp12-connect": qaErp12Connect, "erp12-approve": qaErp12Approve };

async function runQaIfRequested() {
  const reportPath = process.env.ABYS_DESKTOP_QA_FILE;
  if (!reportPath || !mainWindow) return;
  const mode = process.env.ABYS_DESKTOP_QA_MODE || "login";
  // QA girişi yalnızca test operatörünün açıkça verdiği hesapla yapılır;
  // pakette gömülü/bilinen bir demo parolası yoktur.
  const qaEmail = process.env.ABYS_DESKTOP_QA_EMAIL || "";
  const qaPassword = process.env.ABYS_DESKTOP_QA_PASSWORD || "";
  const loginQa = mode === "login" && qaEmail && qaPassword;
  // Düşük donanım kontrolü: QA pencereyi yeniden boyutlandırmadan önceki gerçek açılış durumu.
  const initialWindow = {
    version: app.getVersion(),
    maximized: mainWindow.isMaximized(),
    size: mainWindow.getSize(),
    workArea: screen.getPrimaryDisplay().workAreaSize,
    hardwareAccelerationDisabled,
    lowMemory,
    totalMemoryMb: Math.round(os.totalmem() / 1048576),
    backups: backups.listBackups(backupRootPath()).map((b) => ({ kind: b.kind, files: b.files, bytes: b.bytes })),
  };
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

  const result = QA_ERP12[mode] ? await QA_ERP12[mode]().catch((error) => ({ status: "failed", error: String(error?.message || error) })) : await mainWindow.webContents.executeJavaScript(script, true);
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        ...result,
        initialWindow,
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
  await startServer();
  refreshMenus();
  // Windows ile gizli açılış: yalnızca arka planda çalışacak bir iş varsa penceresiz kalır.
  if (process.argv.includes(background.HIDDEN_ARG) && tray) log("Started hidden");
  else await openMainWindow();
  await runQaIfRequested();
  // İkinci yedek konumu: açılıştan sonra, ardından saatte bir (yeni yedek yoksa iş yapmaz).
  setTimeout(() => void externalBackupTick("startup"), 15_000).unref?.();
  setInterval(() => void idleBackupTick().then(() => externalBackupTick("hourly")), 60 * 60 * 1000).unref?.();
  // İlk eşitleme bitsin diye açılıştan 5 dakika sonra, sonra yarım saatte bir bakılır; günde bir bildirim çıkar.
  setTimeout(() => void dailyNotificationTick(), 5 * 60_000).unref?.();
  setInterval(() => void dailyNotificationTick(), 30 * 60_000).unref?.();
}

let openingWindow = null;
/** Var olan pencereyi öne getirir ya da (arka plandayken) yeniden açar. */
async function showMainWindow(page) {
  const current = openWindow();
  if (current) {
    if (current.isMinimized()) current.restore();
    current.show();
    current.focus();
    if (page) await current.loadURL(`${serviceUrl}${page}`);
    return;
  }
  if (!serviceUrl || quitting) return;
  openingWindow ??= openMainWindow(page).catch((error) => log(`Window could not be opened: ${error?.message || error}`)).finally(() => { openingWindow = null; });
  await openingWindow;
}

async function openMainWindow(page) {
  // Yedek için yeniden başlatılıyorsa hizmetin dönmesi beklenir.
  for (let i = 0; restartingServer && i < 360; i++) await new Promise((resolve) => setTimeout(resolve, 500));
  const bounds = initialWindowBounds(screen.getPrimaryDisplay().workAreaSize);
  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    minWidth: bounds.minWidth,
    minHeight: bounds.minHeight,
    show: false,
    title: APP_DISPLAY_NAME,
    backgroundColor: "#f3efe6",
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Yazım denetimi sözlük indirir ve bellek tutar; iş ekranında gerekmez.
      spellcheck: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, navigationUrl) => {
    // Hizmet yeniden başlayınca port değişir: güncel adresle karşılaştırılır.
    if (!navigationUrl.startsWith(`${serviceUrl}/`)) event.preventDefault();
  });
  mainWindow.once("ready-to-show", () => {
    if (bounds.maximize) mainWindow.maximize();
    mainWindow.show();
  });
  mainWindow.once("closed", () => {
    mainWindow = null;
  });
  const setupAvailable = await isInitialSetupAvailable(serverPort);
  // Kullanıcı yükleme bitmeden pencereyi kapatabilir; bu bir açılış hatası değildir.
  const opened = openWindow();
  try {
    await opened?.loadURL(`${serviceUrl}${setupAvailable ? "/setup" : page ?? "/login"}`);
  } catch (error) {
    if (openWindow()) throw error;
  }
  if (!openWindow()) return;
  log(`Desktop window loaded ${mainWindow.webContents.getURL()} initialSetup=${setupAvailable}`);
  if (setupAvailable) await showInitialSetupToken();
  // Açılışı geciktirmez: arka planda, günde en fazla bir kez.
  setTimeout(() => void checkForUpdates({ manual: false }), 60_000).unref?.();
}

app.on("second-instance", (_event, argv) => {
  if (!argv.includes(background.HIDDEN_ARG)) void showMainWindow();
});

let quitBackupDone = false;
app.on("before-quit", (event) => {
  quitting = true;
  const previous = serverProcess;
  stopServer();
  // Bilgisayarı hiç kapatılmayan dükkânlar için: günlük yedek açılışta
  // alınamadıysa kapanışta, hizmet durduktan sonra alınır (gerekmiyorsa hemen çıkar).
  if (quitBackupDone || process.env.ABYS_DESKTOP_QA_FILE) return;
  quitBackupDone = true;
  if (!backups.needsDailyBackup(backups.listBackups(backupRootPath()), Date.now())) return;
  event.preventDefault();
  void waitForExit(previous)
    .then(() => runDailyBackupIfDue("quit"))
    .finally(() => app.quit());
});

app.on("window-all-closed", () => {
  // İlk açılış kurulum penceresi ana pencereden önce tek başına açılır;
  // kapanması uygulamayı kapatmamalı (ardından ana pencere açılır).
  if (initialAiSetupActive) return;
  if (!quitting && tray) {
    void explainBackgroundOnce();
    return;
  }
  app.quit();
});

// Önceki açılışta GPU süreci çöktüyse donanım hızlandırması kapalı açılır
// (app hazır olmadan çağrılmalıdır). Çökme olursa bir sonraki açılış için kaydedilir.
const lowMemory = isLowMemoryMachine(os.totalmem(), process.env);
const hardwareAccelerationDisabled = Boolean(lock) && shouldDisableHardwareAcceleration(readDesktopState(), lowMemory);
if (hardwareAccelerationDisabled) app.disableHardwareAcceleration();
app.on("child-process-gone", (_event, details) => {
  const patch = gpuCrashStatePatch(details);
  if (!patch) return;
  log(`GPU process gone reason=${patch.gpuCrashReason}; hardware acceleration disabled for next start`);
  try {
    writeDesktopState(patch);
  } catch (error) {
    log(`GPU state not saved: ${error?.code || "unknown"}`);
  }
});

if (lock) {
  app.whenReady().then(async () => {
    const logs = path.join(app.getPath("userData"), "logs");
    mkdirSync(logs, { recursive: true });
    logFile = path.join(logs, "desktop.log");
    log(
      `ABYS desktop starting packaged=${app.isPackaged} userData=${userDataSelection.source} lowMemory=${lowMemory} gpuDisabled=${hardwareAccelerationDisabled}`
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
