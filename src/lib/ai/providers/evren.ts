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
// 2026-12-01 gerçek testlerle seçildi: metin/JSON görevlerini karşıladı, EVREN'in
// hafif katmanı. Fiyat API'de 0 CR (free_until 2026-12-01); sonrası bilinmiyor.
export const EVREN_DEFAULT_MODEL = "qwen3.8-flash-next";
const DEFAULT_MAX_TOKENS = 8192;
export const EVREN_DEFAULT_REASONING_EFFORT = "low";

export const evrenProfile: ChatCompletionsProfile = {
  id: "evren",
  label: "EVREN",
  baseUrl: () => (process.env.EVREN_BASE_URL || EVREN_DEFAULT_BASE_URL).trim().replace(/\/+$/, ""),
  model: () => (process.env.EVREN_MODEL || EVREN_DEFAULT_MODEL).trim(),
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
