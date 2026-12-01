import type { ExternalContextInput } from "@/lib/db/repos/external-context";

/** Dış veri sağlayıcıları. Hepsi MEVCUT external_context_* altyapısına yazar (ikinci mimari yok). */
export const EXTERNAL_PROVIDERS = ["weatherapi", "gdelt", "worldbank"] as const;
export type ExternalProviderId = (typeof EXTERNAL_PROVIDERS)[number];

export type ExternalErrorCode =
  | "not_configured"
  | "timeout"
  | "rate_limited"
  | "quota"
  | "auth"
  | "http_error"
  | "bad_content"
  | "network";

/** Anahtar/gizli bilgi içermeyen, kullanıcıya gösterilebilir sağlayıcı hatası. */
export class ExternalApiError extends Error {
  constructor(
    readonly code: ExternalErrorCode,
    message: string,
    readonly status?: number,
    readonly retryAfterSec?: number
  ) {
    super(message);
    this.name = "ExternalApiError";
  }
}

export interface ExternalDraft {
  source: ExternalContextInput["source"];
  observation: ExternalContextInput["observation"];
}

/** Kanıt düzeyi (arayüzde açıkça gösterilir). */
export type ExternalEvidenceLevel = "official_statistic" | "official_alert" | "forecast" | "unverified_headline";

export const PROVIDER_LABELS: Record<ExternalProviderId, string> = {
  weatherapi: "WeatherAPI.com (hava durumu ve tahmin)",
  gdelt: "GDELT Project DOC 2.0 (haber / jeopolitik risk)",
  worldbank: "World Bank Indicators API v2 (makroekonomik göstergeler)",
};

export const DEFAULT_INTERVAL_MINUTES: Record<ExternalProviderId, number> = {
  weatherapi: 60,
  gdelt: 360,
  worldbank: 7 * 24 * 60,
};

/** Kaynak lisans/atıf kayıtları. Sürüm, lisans metni değişirse yeni lisans kimliği = yeni kaynak kaydı demektir. */
export const SOURCE_LICENSES = {
  weatherapi: {
    provider: "weatherapi.com",
    category: "weather",
    name: "WeatherAPI.com Forecast API",
    sourceUri: "https://www.weatherapi.com/",
    licenseId: "weatherapi-terms-2026-12",
    licenseUrl: "https://www.weatherapi.com/terms.aspx",
    termsUrl: "https://www.weatherapi.com/terms.aspx",
    attributionText: "Weather data by WeatherAPI.com (https://www.weatherapi.com/). Forecasts are estimates, not measurements.",
  },
  gdelt: {
    provider: "gdelt",
    category: "news",
    name: "GDELT Project DOC 2.0 API",
    sourceUri: "https://www.gdeltproject.org/",
    licenseId: "gdelt-open-citation-2026-12",
    licenseUrl: "https://www.gdeltproject.org/about.html",
    termsUrl: "https://www.gdeltproject.org/about.html",
    attributionText: "News metadata via the GDELT Project (https://www.gdeltproject.org/). Headlines and links belong to their publishers; article text is not copied.",
  },
  worldbank: {
    provider: "worldbank",
    category: "macro",
    name: "World Bank Indicators API v2 (World Development Indicators)",
    sourceUri: "https://data.worldbank.org/",
    licenseId: "CC-BY-4.0-worldbank-2026-12",
    licenseUrl: "https://datacatalog.worldbank.org/public-licenses#cc-by",
    termsUrl: "https://www.worldbank.org/en/about/legal/terms-of-use-for-datasets",
    attributionText: "The World Bank: World Development Indicators (CC BY 4.0). This use is not endorsed by the World Bank.",
  },
} as const;

/**
 * Lisans durumu (arayüzde gösterilir). "Doğrulanmış kullanım hakkı" iddiası yoktur: şartlar kaynak sayfalarından okunmuş,
 * hukuki doğrulama operatöre aittir.
 */
export const LICENSE_NOTES: Record<ExternalProviderId, string> = {
  weatherapi:
    "WeatherAPI.com şartları (okundu 2026-12-01): ticari kullanım ve adıyla atıf; anlık veri önbelleği ≤60 dk, tahmin ≤24 sa; veri satışı ve anahtar paylaşımı yasak; " +
    "her anahtar tek uygulama içindir. Karar kanıtı olarak saklanan özet gözlemlerin bu önbellek sınırlarıyla uyumu operatör/hukuk tarafından doğrulanmalıdır.",
  gdelt:
    "GDELT veri kümeleri ticari kullanım dahil serbesttir; kullanımda GDELT Project'e atıf ve gdeltproject.org bağlantısı gerekir. Başlık ve bağlantı yayıncılara aittir; " +
    "ABYS haber metnini kopyalamaz. DOC API'ye özel ayrı bir şart belirtilmemiştir (sayfa veri kümelerini kapsar).",
  worldbank:
    "World Bank açık veri varsayılanı CC BY 4.0'dır (ticari kullanım dahil, atıfla); bazı veri kümeleri farklı şartlar taşıyabilir. World Bank'ın onayladığı izlenimi verilmez.",
};
