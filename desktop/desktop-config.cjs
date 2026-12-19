"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

/**
 * Electron'dan bağımsız, saf masaüstü yapılandırma yardımcıları.
 * main.cjs tarafından kullanılır; vitest içinden createRequire ile test edilir.
 *
 * Uyumluluk notu:
 * - Görünen ürün adı "ABYS"tir.
 * - Eski sürümler Electron userData dizinini "TAIS ABYS" adıyla oluşturdu
 *   (%APPDATA%\TAIS ABYS). Bu dizin varsa kullanılmaya devam edilir; böylece
 *   mevcut kurulumların veritabanı, hesapları ve günlükleri yerinde kalır.
 *   Hiçbir şey taşınmaz, kopyalanmaz veya silinmez.
 * - NSIS kurulum/yükseltme kimliği appId'den türetildiği için appId
 *   (tr.com.tais.abys.demo) değiştirilmez; package.json "build" bölümüne bakın.
 */

const path = require("node:path");
const { AI_ENV_KEYS } = require("./ai-config.cjs");

const APP_DISPLAY_NAME = "ABYS";
const LEGACY_APP_NAME = "TAIS ABYS";

/**
 * userData dizinini seçer.
 * Öncelik: açık override (ABYS_DESKTOP_USER_DATA_DIR) > mevcut eski
 * "TAIS ABYS" dizini > yeni "ABYS" dizini.
 *
 * @param {{ appDataDir: string, override?: string | null, exists: (p: string) => boolean }} input
 * @returns {{ dir: string, source: "override" | "legacy" | "default" }}
 */
function resolveUserDataDir({ appDataDir, override, exists }) {
  if (override && override.trim()) {
    return { dir: path.resolve(override.trim()), source: "override" };
  }
  const legacyDir = path.join(appDataDir, LEGACY_APP_NAME);
  if (exists(legacyDir)) return { dir: legacyDir, source: "legacy" };
  return { dir: path.join(appDataDir, APP_DISPLAY_NAME), source: "default" };
}

/** Yerel hizmete hiçbir koşulda aktarılmayan eski TAIS demo değişkenleri. */
const STRIPPED_DEMO_ENV = [
  "ALLOW_TAIS_DEMO_BOOTSTRAP",
  "ALLOW_TAIS_DEMO_RESET",
  "TAIS_DEMO_ADMIN_EMAIL",
  "TAIS_DEMO_ADMIN_PASSWORD",
];

/**
 * Yerel Next.js hizmetinin ortamını kurar. Demo bootstrap/reset kapalıdır ve
 * hiçbir kimlik bilgisi aktarılmaz. bootstrapToken yalnızca boş veritabanında
 * çalışan mevcut /setup akışının (ABYS_BOOTSTRAP_TOKEN) tek kullanımlık anahtarıdır.
 *
 * @param {{ baseEnv: Record<string, string | undefined>, port: number, dataDirectory: string,
 *   nodePath: string, config: Record<string, string>, bootstrapToken: string,
 *   aiEnv?: Record<string, string> | null, migration18Approved?: boolean,
 *   erpEnv?: Record<string, string> | null, desktopToken?: string | null }} input
 *   aiEnv: kullanıcının masaüstünde seçtiği AI sağlayıcısının değişkenleri
 *   (ai-config.cjs aiConfigToEnv). Verildiğinde üst süreçten ve .env.example'dan
 *   gelen tüm AI değişkenleri yok sayılır; yalnızca seçilen sağlayıcı aktarılır.
 */
function buildServiceEnv({
  baseEnv,
  port,
  dataDirectory,
  nodePath,
  config,
  bootstrapToken,
  aiEnv = null,
  migration18Approved = false,
  erpEnv = null,
  desktopToken = null,
}) {
  const env = { ...baseEnv };
  for (const name of STRIPPED_DEMO_ENV) delete env[name];
  if (aiEnv) for (const name of AI_ENV_KEYS) delete env[name];
  const aiPolicy = (aiEnv && aiEnv.AI_POLICY) || env.AI_POLICY || config.AI_POLICY || "DEMO_DETERMINISTIC";
  return {
    ...env,
    NODE_ENV: "production",
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    AUTH_COOKIE_SECURE: "false",
    ABYS_DB_DIR: dataDirectory,
    NODE_PATH: nodePath,
    AI_POLICY: config.AI_POLICY || "DEMO_DETERMINISTIC",
    BITRIX24_MODE: config.BITRIX24_MODE || "demo",
    ABYS_BOOTSTRAP_TOKEN: bootstrapToken,
    // Masaüstü tek kurumludur ve ayrı bir zamanlayıcı süreci yoktur: bağlı veri
    // kaynakları (ERP) uygulama içi zamanlayıcıyla kendiliğinden güncellenir.
    ABYS_INPROCESS_SCHEDULER: env.ABYS_INPROCESS_SCHEDULER || "1",
    // PGlite önbelleği 160 MB yerine 32 MB: aynı hız, ~150 MB daha az bellek.
    ABYS_DB_SHARED_BUFFERS: env.ABYS_DB_SHARED_BUFFERS || "32MB",
    // Yerel performans günlüğü (10 dakikada bir bellek/takılma satırı; dışarı gönderilmez).
    ABYS_PERF_LOG: env.ABYS_PERF_LOG || "1",
    // Migration 18 açık onay ister. Masaüstünde onay ya boş (yeni) veritabanından
    // ya da yedek alındıktan sonra kullanıcının pencerede verdiği onaydan gelir.
    ...(migration18Approved ? { ABYS_MIGRATION_18_APPROVED: "true" } : {}),
    ...(aiEnv || {}),
    // Üretim ön denetimi deterministik demo AI'yı açık izin olmadan reddeder ve hizmet
    // hiç açılmaz. Masaüstünde demo ya kullanıcının bilinçli seçimidir ya da AI anahtarı
    // çözülemediğinde güvenli geri dönüştür; her iki durumda da uygulama açılmalıdır.
    ...(aiPolicy === "DEMO_DETERMINISTIC" ? { ABYS_ALLOW_DEMO_AI: "1" } : {}),
    // Kayıtlı ERP bağlantısı, kullanıcı ortamındaki eski elle ayarlanmış değerlerin önüne geçer.
    ...(erpEnv || {}),
    // Masaüstü ana sürecinin yerel uçlara (ör. /api/desktop/erp12) erişim anahtarı.
    ...(desktopToken ? { ABYS_DESKTOP_TOKEN: desktopToken } : {}),
  };
}

/**
 * Oturum başına rastgele, en az 32 baytlık (64 hex karakter) kurulum anahtarı.
 * @param {(size: number) => Buffer} randomBytes
 */
function createBootstrapToken(randomBytes) {
  return randomBytes(32).toString("hex");
}

/**
 * Veri dizini boş mu (yeni kurulum)? Boş veritabanında Migration 18'i uygulamak
 * hiçbir mevcut veriyi değiştirmez; bu yüzden onay kendiliğinden verilir.
 * @param {{ exists: (p: string) => boolean, list: (p: string) => string[] }} fs
 */
function isFreshDataDirectory(dir, fs) {
  if (!fs.exists(dir)) return true;
  try {
    return fs.list(dir).length === 0;
  } catch {
    return false;
  }
}

/** desktop-state.json: masaüstüne ait küçük durum kaydı; bozuksa boş kabul edilir. */
function parseDesktopState(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** Taze kurulumda sağlık ucu 503 db:"missing" döner; hizmet ayaktadır. */
function isUninitializedHealth(statusCode, body) {
  if (statusCode !== 503) return false;
  try {
    return JSON.parse(body).db === "missing";
  } catch {
    return false;
  }
}

/** Yerel hizmetin hazır olmasını bekleme süresi; eski diskli/antivirüslü makinelerde ilk açılış uzun sürebilir. */
const SERVICE_START_TIMEOUT_MS = 180_000;

/**
 * Ana pencere boyutu: kullanılabilir ekran alanına sığar (ör. 1366×768 dizüstü).
 * Alan küçükse pencere ekranı kaplayacak biçimde büyütülür.
 */
function initialWindowBounds(workArea) {
  const w = Math.max(800, Math.floor(Number(workArea?.width) || 1440));
  const h = Math.max(600, Math.floor(Number(workArea?.height) || 960));
  const width = Math.min(1440, w);
  const height = Math.min(960, h);
  return {
    width,
    height,
    minWidth: Math.min(960, width),
    minHeight: Math.min(600, height),
    maximize: w < 1440 || h < 960,
  };
}

/**
 * Eski ekran kartı sürücülerinde GPU süreci çöker (siyah/donuk pencere). Çökme
 * kaydedilir ve sonraki açılışta donanım hızlandırması kapatılır; kullanıcıdan
 * ayar istenmez.
 */
function gpuCrashStatePatch(details, now = new Date()) {
  if (!details || details.type !== "GPU") return null;
  if (details.reason === "clean-exit" || details.reason === "killed") return null;
  return { disableHardwareAcceleration: true, gpuCrashReason: String(details.reason || "unknown"), gpuCrashAt: now.toISOString() };
}

/** 6 GB altı (tipik 4 GB ERP bilgisayarı): düşük bellek modu. QA için zorlanabilir. */
const LOW_MEMORY_BYTES = 6 * 1024 ** 3;
function isLowMemoryMachine(totalBytes, env = {}) {
  if (env.ABYS_DESKTOP_FORCE_LOW_MEMORY === "1") return true;
  return Number.isFinite(totalBytes) && totalBytes > 0 && totalBytes < LOW_MEMORY_BYTES;
}

/**
 * Donanım hızlandırması kapatılır: önceki açılışta GPU çöktüyse ya da bellek
 * azsa (GPU süreci ~100 MB tutar; iş ekranları için gerekmez).
 */
function shouldDisableHardwareAcceleration(state, lowMemory = false) {
  return lowMemory || Boolean(state && state.disableHardwareAcceleration === true);
}

/** Yerel hizmetin Node bayrakları: küçük genç nesil yığını, ölçülen ~25 MB tasarruf. */
const SERVICE_NODE_FLAGS = ["--max-semi-space-size=1"];

module.exports = {
  SERVICE_START_TIMEOUT_MS,
  initialWindowBounds,
  gpuCrashStatePatch,
  shouldDisableHardwareAcceleration,
  isLowMemoryMachine,
  SERVICE_NODE_FLAGS,
  isFreshDataDirectory,
  parseDesktopState,
  isUninitializedHealth,
  APP_DISPLAY_NAME,
  LEGACY_APP_NAME,
  STRIPPED_DEMO_ENV,
  resolveUserDataDir,
  buildServiceEnv,
  createBootstrapToken,
};
