import {
  createChatCompletionsProvider,
  normalizeReasoningEffort,
  type ChatCompletionsProfile,
} from "./chat-completions";

/**
 * EVREN LLM profili — OpenAI uyumlu çekirdeğin bir yapılandırmasıdır.
 * Yalnızca AI_POLICY=EVREN_ONLY seçildiğinde kullanılır; ABYS'nin varsayılan
 * yolu (LOCAL_ONLY) veya diğer sağlayıcılar EVREN'e bağımlı değildir.
 *
 * Ortam: EVREN_API_KEY (zorunlu), EVREN_BASE_URL, EVREN_MODEL, EVREN_MAX_TOKENS,
 * EVREN_REASONING_EFFORT (varsayılan "low": düşünme token'ları ücretli çıktı
 * token'larıdır; ABYS'nin kısa yapılandırılmış analizleri için düşük efor yeterli).
 */
export const EVREN_DEFAULT_BASE_URL = "https://evren-llmapi.ssyz.org.tr/v1";
// 2026-12-05: varsayılan DeepSeek. GET /v1/models ile doğrulandı (task=chat,
// response_format ve reasoning_effort destekli; 1M bağlam). Fiyat 2026-12-05:
// istem 5,67e-7, tamamlama/düşünme 2,268e-6 CR/token, hafta içi 09–18 ×2.
// EVREN_MODEL ortam değişkeni her zaman önceliklidir.
export const EVREN_DEFAULT_MODEL = "deepseek-v4.1-flash";
// Alternatif model: otomatik yedek DEĞİLDİR (sessiz model değişimi yok);
// yalnızca EVREN_MODEL=qwen3.8-flash-next ile açıkça seçilir.
export const EVREN_ALTERNATIVE_MODEL = "qwen3.8-flash-next";
const DEFAULT_MAX_TOKENS = 8192;
export const EVREN_DEFAULT_REASONING_EFFORT = "low";

export const evrenProfile: ChatCompletionsProfile = {
  id: "evren",
  label: "EVREN",
  baseUrl: () => (process.env.EVREN_BASE_URL || EVREN_DEFAULT_BASE_URL).trim().replace(/\/+$/, ""),
  model: () => process.env.EVREN_MODEL?.trim() || EVREN_DEFAULT_MODEL,
  apiKey: () => {
    const key = process.env.EVREN_API_KEY?.trim();
    if (!key) {
      throw new Error(
        "EVREN_API_KEY tanımlı değil. ABYS EVREN preview sürecini ~/.config/evren/env dosyasını yükleyerek başlatın."
      );
    }
    return key;
  },
  maxTokens: () => Number(process.env.EVREN_MAX_TOKENS || DEFAULT_MAX_TOKENS),
  // EVREN platform önerisi: reasoning + yanıt ortak bütçesi 4096'nın altına inmez.
  // max_tokens bir tavandır; gerçek tüketim yanıttaki usage alanından kaydedilir.
  minTokens: 4096,
  reasoningEffort: () =>
    process.env.EVREN_REASONING_EFFORT === undefined
      ? EVREN_DEFAULT_REASONING_EFFORT
      : normalizeReasoningEffort(process.env.EVREN_REASONING_EFFORT),
};

export const evrenProvider = createChatCompletionsProvider(evrenProfile);
