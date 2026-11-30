import {
  createChatCompletionsProvider,
  normalizeReasoningEffort,
  type ChatCompletionsProfile,
} from "./chat-completions";

/**
 * Genel OpenAI uyumlu sağlayıcı (AI_POLICY=OPENAI_COMPATIBLE).
 *
 * Kurumun kendi seçtiği `/chat/completions` uç noktası: OpenAI, Azure OpenAI
 * uyumlu ağ geçitleri, vLLM, LM Studio, OpenRouter vb. Hiçbir adres veya model
 * varsayılan olarak SABİT DEĞİLDİR: yapılandırılmamış bir model ile istek
 * gönderilmez (doğrulanmamış model adı uydurulmaz).
 *
 * Ortam:
 *   AI_OPENAI_BASE_URL   zorunlu, ör. https://api.openai.com/v1
 *   AI_OPENAI_MODEL      zorunlu, sağlayıcıda erişilebilir model kimliği
 *   AI_OPENAI_API_KEY    isteğe bağlı (yerel sunucular anahtarsız olabilir)
 *   AI_OPENAI_MAX_TOKENS isteğe bağlı, varsayılan 4096
 *   AI_OPENAI_REASONING_EFFORT isteğe bağlı (none|minimal|low|medium|high|xhigh);
 *                        tanımsızsa parametre gönderilmez
 * Not: uç noktanın `response_format: json_schema` desteklemesi gerekir.
 */
const DEFAULT_MAX_TOKENS = 4096;

export interface OpenAiCompatibleConfig {
  baseUrl: string | null;
  model: string | null;
  apiKeyConfigured: boolean;
}

/** Saf: yapılandırmayı okur; anahtar değerini döndürmez. */
export function readOpenAiCompatibleConfig(
  env: Record<string, string | undefined> = process.env
): OpenAiCompatibleConfig {
  const baseUrl = env.AI_OPENAI_BASE_URL?.trim().replace(/\/+$/, "") || null;
  const model = env.AI_OPENAI_MODEL?.trim() || null;
  return { baseUrl, model, apiKeyConfigured: Boolean(env.AI_OPENAI_API_KEY?.trim()) };
}

export const openAiCompatibleProfile: ChatCompletionsProfile = {
  id: "openai_compatible",
  label: "OpenAI uyumlu sağlayıcı",
  baseUrl: () => {
    const { baseUrl } = readOpenAiCompatibleConfig();
    if (!baseUrl) throw new Error("OpenAI uyumlu sağlayıcı: AI_OPENAI_BASE_URL tanımlı değil.");
    return baseUrl;
  },
  model: () => {
    const { model } = readOpenAiCompatibleConfig();
    if (!model) throw new Error("OpenAI uyumlu sağlayıcı: AI_OPENAI_MODEL tanımlı değil.");
    return model;
  },
  apiKey: () => process.env.AI_OPENAI_API_KEY?.trim() || null,
  maxTokens: () => Number(process.env.AI_OPENAI_MAX_TOKENS || DEFAULT_MAX_TOKENS),
  minTokens: 256,
  reasoningEffort: () => normalizeReasoningEffort(process.env.AI_OPENAI_REASONING_EFFORT),
};

export const openAiCompatibleProvider = createChatCompletionsProvider(openAiCompatibleProfile);
