import type { ExternalContextInput } from "@/lib/db/repos/external-context";

/** Dış veri sağlayıcıları. Hepsi MEVCUT external_context_* altyapısına yazar (ikinci mimari yok). */
export const EXTERNAL_PROVIDERS = [
  "weatherapi", "gdelt", "worldbank",
  "usgs", "eonet", "gdacs",
  "cisa_kev", "nvd", "osv",
  "eurostat", "eia", "faostat",
  "ted", "eurlex",
  "comtrade", "wto", "openfda", "pink_sheet",
] as const;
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
export type ExternalEvidenceLevel =
  | "official_statistic"
  | "official_alert"
  | "official_record"
  | "observation"
  | "forecast"
  | "unverified_headline";

export const PROVIDER_LABELS: Record<ExternalProviderId, string> = {
  weatherapi: "WeatherAPI.com (hava durumu ve tahmin)",
  gdelt: "GDELT Project DOC 2.0 (haber / jeopolitik risk)",
  worldbank: "World Bank Indicators API v2 (makroekonomik göstergeler)",
  usgs: "USGS Earthquake Hazards (deprem akışı)",
  eonet: "NASA EONET v3 (doğal olaylar)",
  gdacs: "GDACS (küresel afet uyarıları)",
  cisa_kev: "CISA Known Exploited Vulnerabilities (aktif istismar)",
  nvd: "NIST NVD CVE API 2.0 (kritik açıklar)",
  osv: "OSV.dev (açık kaynak bileşen açıkları)",
  eurostat: "Eurostat Statistics API (AB sanayi/fiyat göstergeleri)",
  eia: "U.S. EIA API v2 (enerji fiyatları)",
  faostat: "FAOSTAT (tarım üretimi)",
  ted: "TED Search API v3 (AB kamu ihaleleri)",
  eurlex: "EUR-Lex / CELLAR SPARQL (AB mevzuatı)",
  comtrade: "UN Comtrade API (uluslararası ticaret)",
  wto: "WTO Timeseries API (ticaret istatistikleri)",
  openfda: "openFDA Drug Shortages (ABD ilaç tedarik durumu)",
  pink_sheet: "World Bank Commodity Price Data / Pink Sheet (aylık emtia fiyatları)",
};

export const DEFAULT_INTERVAL_MINUTES: Record<ExternalProviderId, number> = {
  weatherapi: 60,
  gdelt: 360,
  worldbank: 7 * 24 * 60,
  usgs: 30,
  eonet: 180,
  gdacs: 60,
  cisa_kev: 720,
  nvd: 360,
  osv: 1440,
  eurostat: 7 * 24 * 60,
  eia: 1440,
  faostat: 30 * 24 * 60,
  ted: 1440,
  eurlex: 1440,
  comtrade: 30 * 24 * 60,
  wto: 30 * 24 * 60,
  openfda: 24 * 60,
  pink_sheet: 30 * 24 * 60,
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
    termsUrl: "https://www.weatherapi.com/terms",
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
  usgs: {
    provider: "usgs",
    category: "disaster",
    name: "USGS Earthquake Hazards Program GeoJSON feeds",
    sourceUri: "https://earthquake.usgs.gov/earthquakes/feed/",
    licenseId: "us-public-domain-usgs-2026-12",
    licenseUrl: "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits",
    termsUrl: "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits",
    attributionText: "Credit: U.S. Geological Survey (public domain). USGS does not endorse ABYS.",
  },
  eonet: {
    provider: "nasa-eonet",
    category: "disaster",
    name: "NASA Earth Observatory Natural Event Tracker (EONET) v3",
    sourceUri: "https://eonet.gsfc.nasa.gov/",
    licenseId: "nasa-open-data-eonet-2026-12",
    licenseUrl: "https://www.nasa.gov/nasa-brand-center/images-and-media/",
    termsUrl: "https://eonet.gsfc.nasa.gov/what-is-eonet",
    attributionText: "Natural event metadata: NASA EONET (https://eonet.gsfc.nasa.gov/). Credit the original source listed on each event; NASA does not endorse ABYS.",
  },
  gdacs: {
    provider: "gdacs",
    category: "disaster",
    name: "Global Disaster Alert and Coordination System (GDACS) API",
    sourceUri: "https://www.gdacs.org/",
    licenseId: "gdacs-terms-review-2026-12",
    licenseUrl: "https://www.gdacs.org/About/termofuse.aspx",
    termsUrl: "https://www.gdacs.org/About/termofuse.aspx",
    attributionText: "Global Disaster Awareness and Coordination System, GDACS (https://www.gdacs.org/). Indicative only; confirm with official authorities before decisions.",
  },
  cisa_kev: {
    provider: "cisa-kev",
    category: "cyber",
    name: "CISA Known Exploited Vulnerabilities Catalog",
    sourceUri: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog",
    licenseId: "CC0-1.0-cisa-kev-2026-12",
    licenseUrl: "https://www.cisa.gov/sites/default/files/licenses/kev/license.txt",
    termsUrl: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog",
    attributionText: "CISA Known Exploited Vulnerabilities Catalog (CC0 1.0). CISA does not endorse ABYS.",
  },
  nvd: {
    provider: "nist-nvd",
    category: "cyber",
    name: "NIST National Vulnerability Database CVE API 2.0",
    sourceUri: "https://nvd.nist.gov/",
    licenseId: "nist-nvd-api-tou-2026-12",
    licenseUrl: "https://nvd.nist.gov/developers/terms-of-use",
    termsUrl: "https://nvd.nist.gov/developers/terms-of-use",
    attributionText: "This product uses the NVD API but is not endorsed or certified by the NVD.",
  },
  osv: {
    provider: "osv-dev",
    category: "cyber",
    name: "OSV.dev Open Source Vulnerabilities API",
    sourceUri: "https://osv.dev/",
    licenseId: "osv-per-source-licenses-2026-12",
    licenseUrl: "https://google.github.io/osv.dev/data/",
    termsUrl: "https://google.github.io/osv.dev/data/",
    attributionText: "Vulnerability data via OSV.dev (https://osv.dev/); each record keeps its source database licence (e.g. GitHub Advisory Database CC-BY 4.0).",
  },
  eurostat: {
    provider: "eurostat",
    category: "macro",
    name: "Eurostat Statistics API (dissemination)",
    sourceUri: "https://ec.europa.eu/eurostat/",
    licenseId: "CC-BY-4.0-eurostat-2026-12",
    licenseUrl: "https://ec.europa.eu/eurostat/web/main/help/copyright-notice",
    termsUrl: "https://ec.europa.eu/eurostat/web/main/help/copyright-notice",
    attributionText: "Source: Eurostat (CC BY 4.0). Values may be summarised by ABYS (e.g. year-on-year change); Eurostat is not responsible for derived figures.",
  },
  eia: {
    provider: "us-eia",
    category: "energy",
    name: "U.S. Energy Information Administration API v2",
    sourceUri: "https://www.eia.gov/opendata/",
    licenseId: "us-public-domain-eia-2026-12",
    licenseUrl: "https://www.eia.gov/about/copyrights_reuse.php",
    termsUrl: "https://www.eia.gov/opendata/",
    attributionText: "Source: U.S. Energy Information Administration (public domain). EIA does not endorse ABYS.",
  },
  faostat: {
    provider: "fao-faostat",
    category: "agriculture",
    name: "FAOSTAT API (FAO statistical databases)",
    sourceUri: "https://www.fao.org/faostat/",
    licenseId: "CC-BY-4.0-faostat-2026-12",
    licenseUrl: "https://www.fao.org/contact-us/terms/db-terms-of-use/en/",
    termsUrl: "https://www.fao.org/contact-us/terms/db-terms-of-use/en/",
    attributionText: "FAO. FAOSTAT: Crops and livestock products. https://www.fao.org/faostat/ Licence: CC-BY-4.0.",
  },
  ted: {
    provider: "ted-europa",
    category: "procurement",
    name: "TED (Tenders Electronic Daily) Search API v3",
    sourceUri: "https://ted.europa.eu/",
    licenseId: "eu-reuse-2011-833-ted-2026-12",
    licenseUrl: "https://ted.europa.eu/en/legal-notice",
    termsUrl: "https://ted.europa.eu/en/legal-notice",
    attributionText: "Source: TED (Tenders Electronic Daily), Publications Office of the European Union, https://ted.europa.eu.",
  },
  eurlex: {
    provider: "eurlex-cellar",
    category: "regulation",
    name: "EUR-Lex / CELLAR SPARQL endpoint (Publications Office of the EU)",
    sourceUri: "https://eur-lex.europa.eu/",
    licenseId: "eu-reuse-2011-833-eurlex-2026-12",
    licenseUrl: "https://eur-lex.europa.eu/content/legal-notice/legal-notice.html",
    termsUrl: "https://eur-lex.europa.eu/content/help/data-reuse/reuse-contents-eurlex-details.html",
    attributionText: "© European Union, https://eur-lex.europa.eu (reuse under Commission Decision 2011/833/EU). Only the authentic OJ edition is legally binding.",
  },
  comtrade: {
    provider: "un-comtrade",
    category: "trade",
    name: "UN Comtrade Database API",
    sourceUri: "https://comtradeplus.un.org/",
    licenseId: "un-comtrade-internal-use-review-2026-12",
    licenseUrl: "https://uncomtrade.org/docs/policy-on-comtrade-data-use/",
    termsUrl: "https://comtrade.un.org/en/license-agreement",
    attributionText: "Source: UN Comtrade Database, United Nations Statistics Division (https://comtradeplus.un.org/).",
  },
  wto: {
    provider: "wto-timeseries",
    category: "trade",
    name: "WTO Timeseries API",
    sourceUri: "https://stats.wto.org/",
    licenseId: "wto-copyright-permission-review-2026-12",
    licenseUrl: "https://ttd.wto.org/download-static/terms-of-use#page=3",
    termsUrl: "https://ttd.wto.org/download-static/terms-of-use",
    attributionText: "Source: World Trade Organization. WTO Tariff and Trade Data. Accessed on the date shown in the record. https://ttd.wto.org. Analyses are the user’s responsibility; no WTO endorsement is implied.",
  },
  openfda: {
    provider: "openfda",
    category: "health",
    name: "openFDA Drug Shortages API",
    sourceUri: "https://open.fda.gov/apis/drug/shortages/",
    licenseId: "CC0-1.0-openfda-2026-12",
    licenseUrl: "https://open.fda.gov/license/",
    termsUrl: "https://open.fda.gov/terms/",
    attributionText: "Source: U.S. Food and Drug Administration, openFDA Drug Shortages API (CC0 1.0). FDA does not endorse ABYS. Do not rely on openFDA for medical-care decisions.",
  },
  pink_sheet: {
    provider: "world-bank-pink-sheet",
    category: "macro",
    name: "World Bank Commodity Price Data (The Pink Sheet), Monthly Prices",
    sourceUri: "https://www.worldbank.org/en/research/commodity-markets",
    licenseId: "world-bank-datasets-cc-by-4.0-with-series-exceptions-2026-12",
    licenseUrl: "https://www.worldbank.org/ext/en/legal/terms-conditions/datasets",
    termsUrl: "https://www.worldbank.org/ext/en/legal/terms-conditions/datasets",
    attributionText: "The World Bank: Commodity Price Data (The Pink Sheet). Data source and third-party contributors are identified per series. This use is not endorsed by the World Bank.",
  },
} as const;

/**
 * Lisans durumu (arayüzde gösterilir). "Doğrulanmış kullanım hakkı" iddiası yoktur: şartlar kaynak sayfalarından okunmuş,
 * hukuki doğrulama operatöre aittir.
 */
export const LICENSE_NOTES: Record<ExternalProviderId, string> = {
  weatherapi:
    "WeatherAPI.com şartları (okundu 2026-12-02): ücretsiz API kullanıcısı da veriyi kullanabilir; ücretsiz planda adla atıf gerekir. Anlık cache ≤60 dk, tahmin ≤24 sa; abonelik bitince veri saklanamaz; veri satışı/anahtar paylaşımı yasak; " +
    "her anahtar tek uygulama içindir. ABYS'nin değiştirilemez gözlem kayıtları için expiry/retention çözülmeden kaynak etkinleştirilmez.",
  gdelt:
    "GDELT veri kümeleri ticari kullanım dahil serbesttir; kullanımda GDELT Project'e atıf ve gdeltproject.org bağlantısı gerekir. Başlık ve bağlantı yayıncılara aittir; " +
    "ABYS haber metnini kopyalamaz. DOC API'ye özel ayrı bir şart belirtilmemiştir (sayfa veri kümelerini kapsar).",
  worldbank:
    "World Bank açık veri varsayılanı CC BY 4.0'dır (ticari kullanım dahil, atıfla); bazı veri kümeleri farklı şartlar taşıyabilir. World Bank'ın onayladığı izlenimi verilmez.",
  usgs: "USGS kaynaklı veri ABD kamu malıdır (public domain); 'Credit: U.S. Geological Survey' atfı istenir. USGS onayı ima edilmez. GeoJSON akışı dakikada güncellenir; ABYS 30 dk aralıkla okur.",
  eonet: "İç kullanım modu: yalnızca olay metaverisi ve kaynak bağlantıları; her olayın özgün kaynağı kendi şartlarına tabidir. Görsel/layer içeriği kopyalanmaz. EONET dokümanı metaverinin kendi feragat metnine tabi olduğunu söyler; NASA onayı ima edilmez.",
  gdacs: "İç kullanım modu. API quickstart kaynağın 'Global Disaster Awareness and Coordination System, GDACS' olarak belirtilmesini ister. Otomatik uyarılar hatalı/gecikmeli olabilir; resmî makamların uyarıları yerine geçmez, karar öncesi doğrulanır. Bu teknik iç-kullanım kısıtı ticari kullanım/yeniden dağıtım lisansı değildir.",
  cisa_kev: "CISA KEV kataloğu CC0 1.0 ile dağıtılır (ticari kullanım ve yeniden dağıtım serbest). Bağlantılı üçüncü taraf siteler kendi şartlarına tabidir.",
  nvd: "NVD Kullanım Şartları: uygulamada 'This product uses the NVD API but is not endorsed or certified by the NVD.' bildirimi gösterilmelidir. Anahtarsız 5 istek/30 sn, anahtarla 50 istek/30 sn; sınır tüm örneklerin toplamına uygulanır; anahtar paylaşılamaz.",
  osv: "OSV.dev tek bir veri lisansı kullanmaz; her kayıt kaynak veritabanının lisansını taşır (GitHub Advisory/PyPI/Go: CC-BY 4.0, RustSec: CC0 vb.). Kısıtlayıcı kaynaklar (Ubuntu CC-BY-SA, Chainguard/Wolfi CC-BY-NC-ND, Alpine CC-BY-SA) ABYS'de alınmaz.",
  eurostat: "Eurostat verisi ticari kullanım dahil CC BY 4.0 ile yeniden kullanılabilir (kaynak belirtilerek, değişiklikler işaretlenerek). İSTİSNA: AB/EFTA/aday ülkeler DIŞINDAKİ ülke verileri ve üçüncü taraf kaynaklı veriler yalnızca ticari olmayan kullanım içindir; ABYS yalnızca AB/EFTA/aday ülke kodlarına izin verir.",
  eia: "EIA verisi ABD kamu malıdır; kaynak olarak EIA belirtilmelidir, EIA onayı ima edilmez, EIA logosu kullanılmaz. API anahtarı ücretsizdir (EIA_API_KEY); EIA saniye/saat başı istek sınırı uygular, aşımda anahtar geçici askıya alınır.",
  faostat: "FAOSTAT CC BY 4.0 + FAO İstatistik Veritabanı Kullanım Şartları (ticari kullanım atıfla serbest). Eurostat/UNSD/WTO kaynaklı bazı alanlar ek kısıt taşıyabilir. API artık ücretsiz hesap ve erişim jetonu ister (FAOSTAT_ACCESS_TOKEN).",
  ted: "TED ilanları Komisyon Kararı 2011/833/AB ile ticari/ticari olmayan amaçla serbestçe yeniden kullanılabilir (kaynak belirtilmeli, anlam bozulmamalı, TED logosu kullanılmamalı). Arama API'si anahtar gerektirmez; adil kullanım sınırları uygulanır.",
  eurlex: "EUR-Lex/CELLAR içeriği Karar 2011/833/AB kapsamında ticari kullanım dahil yeniden kullanılabilir ('© European Union' atfı). Yalnızca OJ'nin resmî baskısı hukuken bağlayıcıdır; ABYS yalnızca başlık ve CELEX metaverisini saklar.",
  comtrade: "İç kullanım modu: UNSD, iç kullanımı yalnızca aynı kurumsal birimin personelinin yararına kullanım olarak tanımlar; kurum dışına yayım dahil değildir. Kaynağa 'UN Comtrade' diye atıf verin. Dışa aktarım, müşteriye gösterim veya ticari ürüne katma öncesi UNSD yazılı izni gerekir.",
  wto: "İç ve ticari olmayan araştırma/test modu. WTO şartları ticari kullanımı; ticari bir ürünü/hizmeti desteklemeyi ve geliştirmeyi de kapsayacak şekilde tanımlar. Veri yeniden dağıtımı önceden yazılı izin olmadan yasaktır. ABYS ticari ürün geliştirmesinde, müşteri ekranında veya dış raporda kullanmadan önce WTO yazılı izni alın.",
  openfda: "openFDA Drug Shortages API: varsayılan CC0 1.0; anahtarsız kota 240 istek/dk ve 1.000 istek/gün/IP, ücretsiz API anahtarıyla daha yüksek kota. Yalnızca Current + Unavailable/Limited Availability kayıtları alınır. FDA verisi doğrulanmamış olabilir; tıbbi bakım/tedavi kararı için kullanılmamalıdır. FDA onayı ima edilmez.",
  pink_sheet: "World Bank Commodity Price Data (Pink Sheet) genel olarak CC BY 4.0 veri kümesi koşullarına tabidir; atıf ve veri kaynağının belirtilmesi gerekir. Workbook Description sayfasında çok sayıda seri Bloomberg, Green Markets, USDA, Platts, Reuters ve diğer üçüncü taraflardan türetilmiştir. Bu nedenle tüm dosya/seriler için genel CC BY izni varsayılmaz; seçili seri kaynakları ayrı doğrulanana kadar review_required ve operatör onayı gerekir. Fiyat birimleri seri bazında çalışma kitabından okunur; doğal gaz serisi 2010=100 bazlı endekstir. Son iki ay bazı serilerde tahmin olabilir.",
};
