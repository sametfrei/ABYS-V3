"use strict";

/**
 * Masaüstü AI sağlayıcı yapılandırması — Electron'dan bağımsız, saf yardımcılar.
 * main.cjs tarafından kullanılır; vitest içinden createRequire ile test edilir.
 *
 * Seçenekler:
 * - "evren": EVREN LLM API (AI_POLICY=EVREN_ONLY). API anahtarı zorunlu.
 * - "ollama": bu bilgisayarda veya yerel ağda çalışan Ollama (AI_POLICY=LOCAL_ONLY).
 * - "demo": deterministik demo sağlayıcısı (AI_POLICY=DEMO_DETERMINISTIC); model çağrılmaz.
 *
 * Güvenlik:
 * - API anahtarı bu modülde hiçbir zaman dosyaya yazılacak biçimde döndürülmez;
 *   saklanacak kayıt yalnızca işletim sistemi tarafından şifrelenmiş anahtarı
 *   (Electron safeStorage → Windows DPAPI / macOS Keychain) base64 olarak taşır.
 * - Hizmet ortamı kurulurken üst süreçten gelen AI değişkenleri temizlenir;
 *   yalnızca kullanıcının seçtiği sağlayıcının değişkenleri aktarılır.
 */

/** src/lib/ai/providers/evren.ts ile aynı varsayılanlar (testle eşitliği doğrulanır). */
const EVREN_DEFAULT_BASE_URL = "https://evren-llmapi.ssyz.org.tr/v1";
const EVREN_DEFAULT_MODEL = "deepseek-v4.1-flash";
/** src/lib/ai/providers/ollama.ts ile aynı varsayılanlar. */
const OLLAMA_DEFAULT_URL = "http://localhost:11434";
const OLLAMA_DEFAULT_MODEL = "qwen3:4b-instruct";

const AI_PROVIDERS = ["evren", "ollama", "demo"];
const STORED_CONFIG_VERSION = 1;

/** Hizmete üst süreçten sızmaması gereken AI değişkenleri; seçilen sağlayıcı yeniden yazar. */
const AI_ENV_KEYS = [
  "AI_POLICY",
  "AI_PROVIDER",
  "EVREN_API_KEY",
  "EVREN_BASE_URL",
  "EVREN_MODEL",
  "OLLAMA_URL",
  "OLLAMA_MODEL",
  "GEMINI_API_KEY",
  "OPENAI_COMPATIBLE_API_KEY",
  "OPENAI_COMPATIBLE_BASE_URL",
  "OPENAI_COMPATIBLE_MODEL",
];

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/;

function cleanUrl(value) {
  return String(value ?? "").trim().replace(/\/+$/, "");
}

function isLoopbackHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
}

/**
 * Adres doğrulaması. EVREN yalnızca https kabul eder (anahtar ağda açık metin
 * gitmez); Ollama yerel/ağ içi bir hizmet olduğu için http de kabul edilir.
 * Kullanıcı adı/parola içeren adresler reddedilir (anahtar URL'ye gömülmez).
 */
function validateUrl(value, { requireHttps }) {
  const raw = cleanUrl(value);
  if (!raw) return { ok: false, error: "urlRequired" };
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: "urlInvalid" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return { ok: false, error: "urlInvalid" };
  if (parsed.username || parsed.password) return { ok: false, error: "urlCredentials" };
  if (requireHttps && parsed.protocol !== "https:" && !isLoopbackHost(parsed.hostname)) {
    return { ok: false, error: "urlHttpsRequired" };
  }
  return { ok: true, value: raw };
}

function validateModel(value) {
  const model = String(value ?? "").trim();
  if (!model) return { ok: false, error: "modelRequired" };
  if (!MODEL_PATTERN.test(model)) return { ok: false, error: "modelInvalid" };
  return { ok: true, value: model };
}

/** API anahtarı: boşluk içermeyen 8–512 karakter. */
function validateApiKey(value) {
  const key = String(value ?? "").trim();
  if (!key) return { ok: false, error: "apiKeyRequired" };
  if (key.length < 8 || key.length > 512 || /\s/.test(key)) return { ok: false, error: "apiKeyInvalid" };
  return { ok: true, value: key };
}

/**
 * Kullanıcı formunu doğrular.
 * @param {{ provider?: string, evrenBaseUrl?: string, evrenModel?: string, apiKey?: string,
 *   ollamaUrl?: string, ollamaModel?: string }} input
 * @param {{ hasStoredKey?: boolean }} [options] Kayıtlı anahtar varsa yeni anahtar isteğe bağlıdır.
 * @returns {{ ok: true, config: object, apiKey: string | null } | { ok: false, errors: Record<string, string> }}
 */
function validateAiSetup(input, options = {}) {
  const provider = String(input?.provider ?? "");
  if (!AI_PROVIDERS.includes(provider)) return { ok: false, errors: { provider: "providerInvalid" } };
  if (provider === "demo") return { ok: true, config: { provider: "demo" }, apiKey: null };

  const errors = {};
  if (provider === "evren") {
    const url = validateUrl(input.evrenBaseUrl || EVREN_DEFAULT_BASE_URL, { requireHttps: true });
    const model = validateModel(input.evrenModel || EVREN_DEFAULT_MODEL);
    const typedKey = String(input.apiKey ?? "").trim();
    let apiKey = null;
    if (typedKey) {
      const key = validateApiKey(typedKey);
      if (key.ok) apiKey = key.value;
      else errors.apiKey = key.error;
    } else if (!options.hasStoredKey) {
      errors.apiKey = "apiKeyRequired";
    }
    if (!url.ok) errors.evrenBaseUrl = url.error;
    if (!model.ok) errors.evrenModel = model.error;
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, config: { provider, evren: { baseUrl: url.value, model: model.value } }, apiKey };
  }

  const url = validateUrl(input.ollamaUrl || OLLAMA_DEFAULT_URL, { requireHttps: false });
  const model = validateModel(input.ollamaModel || OLLAMA_DEFAULT_MODEL);
  if (!url.ok) errors.ollamaUrl = url.error;
  if (!model.ok) errors.ollamaModel = model.error;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, config: { provider, ollama: { url: url.value, model: model.value } }, apiKey: null };
}

/**
 * Diske yazılacak kayıt. Anahtar yalnızca şifrelenmiş (base64) olarak bulunur.
 * EVREN dışındaki sağlayıcılarda şifreli anahtar korunur ki kullanıcı geri
 * döndüğünde yeniden girmesi gerekmesin; hizmete yine de aktarılmaz.
 */
function buildStoredConfig(config, encryptedApiKeyBase64, now = new Date()) {
  return {
    version: STORED_CONFIG_VERSION,
    provider: config.provider,
    evren: config.evren ?? null,
    ollama: config.ollama ?? null,
    encryptedApiKey: encryptedApiKeyBase64 || null,
    updatedAt: now.toISOString(),
  };
}

/** Kayıtlı dosyayı okur; bozuk veya tanınmayan kayıt null döner (yeniden kurulum istenir). */
function parseStoredConfig(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || raw.version !== STORED_CONFIG_VERSION) return null;
  if (!AI_PROVIDERS.includes(raw.provider)) return null;
  if (raw.encryptedApiKey !== null && typeof raw.encryptedApiKey !== "string") return null;
  if (raw.provider === "evren") {
    const url = validateUrl(raw.evren?.baseUrl, { requireHttps: true });
    const model = validateModel(raw.evren?.model);
    if (!url.ok || !model.ok || !raw.encryptedApiKey) return null;
  }
  if (raw.provider === "ollama") {
    const url = validateUrl(raw.ollama?.url, { requireHttps: false });
    const model = validateModel(raw.ollama?.model);
    if (!url.ok || !model.ok) return null;
  }
  return {
    version: STORED_CONFIG_VERSION,
    provider: raw.provider,
    evren: raw.evren ?? null,
    ollama: raw.ollama ?? null,
    encryptedApiKey: raw.encryptedApiKey ?? null,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

/**
 * Seçilen sağlayıcının hizmet ortamı değişkenleri.
 * @param {{ provider: string, evren?: { baseUrl: string, model: string } | null,
 *   ollama?: { url: string, model: string } | null } | null} config
 * @param {string | null} apiKey Şifresi çözülmüş anahtar (yalnızca bellekte).
 */
function aiConfigToEnv(config, apiKey) {
  if (config?.provider === "evren" && config.evren && apiKey) {
    return {
      AI_POLICY: "EVREN_ONLY",
      EVREN_BASE_URL: config.evren.baseUrl,
      EVREN_MODEL: config.evren.model,
      EVREN_API_KEY: apiKey,
    };
  }
  if (config?.provider === "ollama" && config.ollama) {
    return { AI_POLICY: "LOCAL_ONLY", OLLAMA_URL: config.ollama.url, OLLAMA_MODEL: config.ollama.model };
  }
  // Yapılandırma yok, eksik ya da anahtar çözülemedi: güvenli varsayılan demo.
  return { AI_POLICY: "DEMO_DETERMINISTIC" };
}

/** Kurulum ekranına gönderilen görünüm; anahtarın kendisi asla gönderilmez. */
function setupViewModel(stored, { encryptionAvailable, firstRun }) {
  return {
    firstRun: Boolean(firstRun),
    encryptionAvailable: Boolean(encryptionAvailable),
    provider: stored?.provider ?? "evren",
    evrenBaseUrl: stored?.evren?.baseUrl ?? EVREN_DEFAULT_BASE_URL,
    evrenModel: stored?.evren?.model ?? EVREN_DEFAULT_MODEL,
    ollamaUrl: stored?.ollama?.url ?? OLLAMA_DEFAULT_URL,
    ollamaModel: stored?.ollama?.model ?? OLLAMA_DEFAULT_MODEL,
    hasStoredKey: Boolean(stored?.encryptedApiKey),
  };
}

/**
 * Bağlantı denemesi isteği. EVREN: GET {base}/models (model listesi; tamamlama
 * çağrısı yapılmaz, kredi harcanmaz). Ollama: GET {url}/api/tags.
 */
function connectionTestRequest(config, apiKey) {
  if (config.provider === "evren") {
    return { url: `${config.evren.baseUrl}/models`, headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } };
  }
  if (config.provider === "ollama") {
    return { url: `${config.ollama.url}/api/tags`, headers: { Accept: "application/json" } };
  }
  return null;
}

function listedModels(provider, body) {
  if (provider === "evren") {
    return Array.isArray(body?.data) ? body.data.map((m) => (m && typeof m.id === "string" ? m.id : null)).filter(Boolean) : null;
  }
  return Array.isArray(body?.models)
    ? body.models.map((m) => (m && typeof m.name === "string" ? m.name : m && typeof m.model === "string" ? m.model : null)).filter(Boolean)
    : null;
}

function modelMatches(provider, wanted, available) {
  if (available.includes(wanted)) return true;
  // Ollama "model" ile "model:latest" aynı modeldir.
  return provider === "ollama" && !wanted.includes(":") && available.includes(`${wanted}:latest`);
}

/**
 * Bağlantı denemesi yanıtını yorumlar. Yanıt gövdesi veya anahtar sonuca/günlüğe kopyalanmaz.
 * @returns {{ ok: boolean, code: string, status?: number, available?: string[] }}
 */
function interpretConnectionTest(config, status, bodyText) {
  if (status === 401 || status === 403) return { ok: false, code: "unauthorized", status };
  if (status < 200 || status >= 300) return { ok: false, code: "http", status };
  let body;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return { ok: false, code: "invalidResponse", status };
  }
  const available = listedModels(config.provider, body);
  if (!available) return { ok: false, code: "invalidResponse", status };
  const wanted = config.provider === "evren" ? config.evren.model : config.ollama.model;
  if (!modelMatches(config.provider, wanted, available)) {
    return { ok: false, code: "modelMissing", status, available: available.slice(0, 20) };
  }
  return { ok: true, code: "ok", status };
}

module.exports = {
  AI_ENV_KEYS,
  AI_PROVIDERS,
  EVREN_DEFAULT_BASE_URL,
  EVREN_DEFAULT_MODEL,
  OLLAMA_DEFAULT_MODEL,
  OLLAMA_DEFAULT_URL,
  STORED_CONFIG_VERSION,
  aiConfigToEnv,
  buildStoredConfig,
  connectionTestRequest,
  interpretConnectionTest,
  parseStoredConfig,
  setupViewModel,
  validateAiSetup,
};
