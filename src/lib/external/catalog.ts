import { EXTERNAL_PROVIDERS, type ExternalProviderId } from "./types";

/**
 * Dış kaynak kataloğu: her kaynak için erişim, kota, lisans ve kapsam bilgileri. "Ücretsiz erişim" ile "ticari kullanım
 * izni" AYRI alanlardır. Şartları belirsiz veya ticari kullanım için izin gerektiren kaynaklar `review_required` olarak
 * işaretlenir ve operatör hukuki onayı (`ABYS_EXTERNAL_LICENSE_APPROVED`) olmadan etkinleştirilemez. Ticari olmayan
 * kapsamlı servisler `blocked`'dır. Bilgiler resmî sayfalardan okunmuştur (verifiedAt); hukuki doğrulama operatöre aittir.
 */

export type CommercialUse = "allowed" | "allowed_with_conditions" | "internal_only" | "permission_required" | "non_commercial" | "unclear";
export type Activation = "available" | "review_required" | "internal_only" | "blocked" | "candidate";
/**
 * Lisans statüsü (kanıt bağlantısı `evidence`, doğrulama tarihi `verifiedAt`):
 * commercial_free = ücretsiz + ticari kullanım resmî kaynakla doğrulandı; free_test_only = yalnızca kişisel/test/ticari olmayan;
 * paid = ticari kullanım ücretli plan ister; business_license_required = ayrı lisans/yazılı izin; legal_review = koşullar belirsiz;
 * not_relevant = ABYS için yeterli karar değeri yok.
 */
export type SourceStatus = "commercial_free" | "free_test_only" | "paid" | "business_license_required" | "legal_review" | "internal_only" | "not_relevant";
export type SourceDomain = "trade" | "procurement" | "agriculture" | "industry" | "energy" | "disaster" | "cyber" | "regulation" | "weather" | "news" | "macro" | "fx" | "health";

export interface SourceCatalogEntry {
  id: string;
  name: string;
  domain: SourceDomain;
  /** ABYS'de adaptörü var mı (FX kaynakları kur modülündedir). */
  implementation: "adapter" | "fx_module" | "none";
  activation: Activation;
  status: SourceStatus;
  access: {
    free: "yes" | "free_tier" | "no";
    keyRequired: "no" | "optional" | "yes" | "account_token";
    keyEnv: string[];
    freeQuota: string;
    rateLimit: string;
    cost: string;
    /** Kota uygulaması için sayısal sınırlar (bilinmiyorsa null; temkinli varsayılan kullanılır). */
    dailyLimit: number | null;
    monthlyLimit: number | null;
  };
  license: {
    commercialUse: CommercialUse;
    licenseName: string;
    attribution: string;
    caching: string;
    storage: string;
    redistribution: "allowed" | "allowed_with_attribution" | "restricted" | "not_allowed" | "unclear";
  };
  updateFrequency: string;
  coverage: { countries: string; period: string };
  verifiedAt: string;
  evidence: string[];
  notes: string;
}

const V = "2026-12-02";

export const SOURCE_CATALOG: SourceCatalogEntry[] = [
  // --- Mevcut kaynaklar ---
  {
    id: "tcmb", name: "TCMB gösterge kurları", domain: "fx", implementation: "fx_module", activation: "available", status: "legal_review",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (günlük XML bülten)", rateLimit: "Yayımlanmamış; günde bir bülten", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "TCMB kamuya açık veri", attribution: "Kaynak: TCMB", caching: "Bülten değişmez; saklanabilir", storage: "Bülten kaydı saklanır", redistribution: "allowed_with_attribution" },
    updateFrequency: "İş günleri 15:30", coverage: { countries: "TRY karşısında ~20 döviz", period: "1996–" }, verifiedAt: V,
    evidence: ["https://www.tcmb.gov.tr/kurlar/today.xml", "https://evds3.tcmb.gov.tr/igmevdsms-dis/documents/showDocument?docId=18", "https://evds3.tcmb.gov.tr/igmevdsms-dis/documents/showDocument?docId=21", "https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB%2BTR/Bottom%2BMenu/Diger"],
    notes: "TRY içeren çiftler için otomatik seçilir (docs/FX_CONVERSION.md). EVDS koşulları, kaynak belirtilerek veri yayımlanmasına izin verir; ancak kullanıcı/aboneye yalnızca bu veri için ilave ücret yansıtılamaz ve EVDS'deki dış kaynaklı veriler kendi haklarına tabidir. Mevcut FX adaptörü EVDS yerine TCMB günlük XML bültenini okur; EVDS koşullarının bu ayrı dosya uç noktasını otomatik kapsadığı varsayılmaz. Ticari yeniden kullanım kapsamı günlük XML kaynağı için ayrıca teyit edilene kadar lisans statüsü legal_review kalır."
  },
  {
    id: "frankfurter", name: "Frankfurter (ECB referans kurları)", domain: "fx", implementation: "fx_module", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (makul kullanım)", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "ECB verisi (kaynak gösterilerek yeniden kullanım)", attribution: "Kaynak: ECB referans kurları (Frankfurter üzerinden)", caching: "Günlük kur saklanabilir", storage: "Saklanır", redistribution: "allowed_with_attribution" },
    updateFrequency: "TARGET iş günleri ~16:00 CET", coverage: { countries: "~30 döviz", period: "1999–" }, verifiedAt: "2026-12-01",
    evidence: ["https://frankfurter.dev/"], notes: "TRY içermeyen çiftler için otomatik seçilir; kur türü yalnızca 'reference'.",
  },
  {
    id: "weatherapi", name: "WeatherAPI.com", domain: "weather", implementation: "adapter", activation: "review_required", status: "legal_review",
    access: { free: "free_tier", keyRequired: "yes", keyEnv: ["WEATHERAPI_API_KEY"], freeQuota: "Ücretsiz plan: 100.000 çağrı/ay (plan değişebilir)", rateLimit: "Plana bağlı", cost: "Ücretsiz katman + ücretli planlar", dailyLimit: null, monthlyLimit: 100_000 },
    license: { commercialUse: "allowed_with_conditions", licenseName: "WeatherAPI.com Terms", attribution: "Weather data by WeatherAPI.com", caching: "Anlık ≤60 dk, tahmin ≤24 sa", storage: "Önbellek sınırları; kanıt saklama hukuken teyit edilmeli", redistribution: "not_allowed" },
    updateFrequency: "Anlık 15 dk; tahmin saatlik", coverage: { countries: "Küresel (lokasyon bazlı)", period: "Güncel + 3–14 gün tahmin" }, verifiedAt: "2026-12-02",
    evidence: ["https://www.weatherapi.com/terms"], notes: "Güncel şartlar ücretsiz API kullanıcısına da kullanım hakkı verir; adla atıf gerekir. Ancak anlık veri en fazla 60 dk, tahmin en fazla 24 sa cache edilebilir ve abonelik süresi sonrasında saklanamaz. ABYS gözlemleri değiştirilemez aday kayıt olarak tuttuğundan retention/expiry düzenlemesi tamamlanana kadar etkinleştirme review_required tutulur. Son kullanıcıya gösterilirse zorunlu hava güvenliği feragat metni görünmelidir.",
  },
  {
    id: "gdelt", name: "GDELT DOC 2.0", domain: "news", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (makul kullanım)", rateLimit: "≥5 sn/istek (429 düz metin)", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "GDELT açık veri (atıf)", attribution: "GDELT Project + bağlantı", caching: "Serbest", storage: "Yalnızca başlık/metaveri (haber metni yayıncıya ait)", redistribution: "allowed_with_attribution" },
    updateFrequency: "15 dk", coverage: { countries: "Küresel", period: "Son 3 ay (DOC API)" }, verifiedAt: "2026-12-01",
    evidence: ["https://www.gdeltproject.org/about.html"], notes: "Haberler doğrulanmamıştır; yayıncı ülkesi olay ülkesi değildir. Lisans ticari kullanıma atıfla izin verir; 2026-12-02 canlı uç testi HTTP 429 döndürdü, bu erişim/hız sınırı sorunudur, lisans engeli değildir.",
  },
  {
    id: "worldbank", name: "World Bank Indicators API v2", domain: "macro", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (makul kullanım)", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "CC BY 4.0", attribution: "The World Bank: WDI (CC BY 4.0)", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Yıllık (çeyreklik revizyon)", coverage: { countries: "~217 ekonomi", period: "1960–" }, verifiedAt: "2026-12-01",
    evidence: ["https://datacatalog.worldbank.org/public-licenses#cc-by"], notes: "Göstergeler yıllıktır; gerçek zamanlı değildir.",
  },
  // --- Doğal afet ve çevre ---
  {
    id: "usgs", name: "USGS Earthquake API / GeoJSON feeds", domain: "disaster", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (akış dosyaları)", rateLimit: "Yayımlanmamış; akış dakikada güncellenir", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "ABD kamu malı (USGS)", attribution: "Credit: U.S. Geological Survey", caching: "Serbest", storage: "Serbest (ilk değerler revize edilebilir)", redistribution: "allowed_with_attribution" },
    updateFrequency: "Dakikalık", coverage: { countries: "Küresel (M4.5+ küresel, ABD daha düşük eşik)", period: "Son 30 gün (akış)" }, verifiedAt: V,
    evidence: ["https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits", "https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php"], notes: "Ölçülmüş gözlem; büyüklük/konum sonradan revize edilebilir.",
  },
  {
    id: "eonet", name: "NASA EONET API v3", domain: "disaster", implementation: "adapter", activation: "internal_only", status: "internal_only",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (makul kullanım)", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "internal_only", licenseName: "NASA EONET metaverisi; olay kaynakları kayıt bazında", attribution: "NASA EONET + her olayın özgün kaynağı", caching: "Yalnızca iç test; kaynak kayıtlarının şartlarına uy", storage: "Yalnızca tek iç kurum; görsel/katman indirme yok", redistribution: "restricted" },
    updateFrequency: "Sürekli (olay bazlı)", coverage: { countries: "Küresel (koordinat)", period: "Açık olaylar + geçmiş" }, verifiedAt: V,
    evidence: ["https://eonet.gsfc.nasa.gov/what-is-eonet", "https://eonet.gsfc.nasa.gov/docs/v3"], notes: "Yalnızca ABYS iç kurumunda, olay metaverisi ve kaynak bağlantılarıyla test edilir; EONET kayıtlarındaki her özgün kaynak kendi şartlarına tabidir. Görsel/layer verisi alınmaz veya yeniden dağıtılmaz. Olay zamanı/konumu ve kaynağı ayrıca doğrulanır; NASA onayı ima edilmez.",
  },
  {
    id: "gdacs", name: "GDACS API", domain: "disaster", implementation: "adapter", activation: "internal_only", status: "internal_only",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Yayımlanmamış", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: 200, monthlyLimit: null },
    license: { commercialUse: "internal_only", licenseName: "GDACS Terms of Use (March 2025) + API quickstart", attribution: "Global Disaster Awareness and Coordination System, GDACS", caching: "İç test için kısa süreli cache", storage: "Yalnızca tek iç kurum; üçüncü tarafa aktarım yok", redistribution: "restricted" },
    updateFrequency: "Olay bazlı (dakikalar)", coverage: { countries: "Küresel", period: "Güncel + arşiv" }, verifiedAt: V,
    evidence: ["https://www.gdacs.org/About/termofuse.aspx", "https://www.gdacs.org/documents/2025/GDACS_Terms_of_use_Mar_25.pdf", "https://www.gdacs.org/Documents/2025/GDACS_API_quickstart_v2.pdf"], notes: "Yalnızca tek ABYS iç kurumunda deneysel kullanım. Kaynak adı tam olarak Global Disaster Awareness and Coordination System, GDACS şeklinde belirtilir. Otomatik uyarılar hatalı/gecikmeli olabilir; resmî yerel makam uyarısı yerine geçmez ve karar öncesi doğrulanır. Bu iç-test statüsü ticari kullanım veya yeniden dağıtım izni değildir.",
  },
  // --- Siber güvenlik ---
  {
    id: "cisa_kev", name: "CISA Known Exploited Vulnerabilities", domain: "cyber", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (JSON akışı)", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "CC0 1.0", attribution: "CISA KEV Catalog (atıf zorunlu değil, önerilir)", caching: "Serbest", storage: "Serbest", redistribution: "allowed" },
    updateFrequency: "Hafta içi düzensiz (yeni istismar eklendikçe)", coverage: { countries: "Küresel yazılım/ürün", period: "2021–" }, verifiedAt: V,
    evidence: ["https://www.cisa.gov/known-exploited-vulnerabilities-catalog", "https://www.cisa.gov/sites/default/files/licenses/kev/license.txt"], notes: "Yalnızca kurumun tanımladığı satıcı/ürünlerle eşleşen veya fidye yazılımında kullanılan yeni kayıtlar sinyale dönüşür.",
  },
  {
    id: "nvd", name: "NIST NVD CVE API 2.0", domain: "cyber", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "optional", keyEnv: ["NVD_API_KEY"], freeQuota: "Anahtarsız 5 istek/30 sn; anahtarla 50 istek/30 sn", rateLimit: "Aşımda HTTP 403; ≥6 sn önerilir", cost: "Ücretsiz", dailyLimit: 2000, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "NVD API Terms of Use", attribution: "This product uses the NVD API but is not endorsed or certified by the NVD.", caching: "Önbellek önerilir", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Sürekli", coverage: { countries: "Küresel yazılım", period: "1999–; sorgu aralığı ≤120 gün" }, verifiedAt: V,
    evidence: ["https://nvd.nist.gov/developers/terms-of-use", "https://nvd.nist.gov/developers/start-here"], notes: "Kurumun yazılım satıcı/ürün anahtar kelimeleriyle yalnızca KRİTİK (CVSS v3) açıklar sorgulanır.",
  },
  {
    id: "osv", name: "OSV.dev API", domain: "cyber", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınır yok (FAQ)", rateLimit: "Yayımlanmamış; yanıt ≤32 MiB (HTTP/1.1)", cost: "Ücretsiz", dailyLimit: 5000, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "Kaynak bazında (CC-BY 4.0, CC0, Apache-2.0, MIT…)", attribution: "OSV.dev + kaynak veritabanı", caching: "Serbest", storage: "Kaynak lisansına göre", redistribution: "allowed_with_attribution" },
    updateFrequency: "Sürekli", coverage: { countries: "Açık kaynak ekosistemleri (npm, PyPI, Maven, Go, …)", period: "Güncel" }, verifiedAt: V,
    evidence: ["https://google.github.io/osv.dev/faq/", "https://google.github.io/osv.dev/data/"], notes: "Ubuntu/Alpine (CC-BY-SA) ve Chainguard/Wolfi (CC-BY-NC-ND) kayıtları alınmaz.",
  },
  // --- Sanayi, fiyat, enerji, tarım ---
  {
    id: "eurostat", name: "Eurostat Statistics API", domain: "industry", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Sınırsız (makul kullanım)", rateLimit: "Yayımlanmamış; büyük sorgular asenkron", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "CC BY 4.0 (Eurostat telif bildirimi)", attribution: "Source: Eurostat + değişiklik bildirimi", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Aylık (veri setine göre)", coverage: { countries: "AB/EFTA/aday ülkeler (ticari kullanım için)", period: "Veri setine göre (2000–)" }, verifiedAt: V,
    evidence: ["https://ec.europa.eu/eurostat/web/main/help/copyright-notice"], notes: "AB/EFTA/aday dışı ülke verileri ve üçüncü taraf verileri yalnızca ticari olmayan kullanım içindir; ABYS bu ülke kodlarını reddeder.",
  },
  {
    id: "unido", name: "UNIDO Statistics Portal API (INDSTAT)", domain: "industry", implementation: "none", activation: "review_required", status: "business_license_required",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Kayıtsız erişim (2022'den beri)", rateLimit: "Yayımlanmamış; otomatik istemcileri engelleyebilir", cost: "Görüntüleme ücretsiz; ikincil yayım lisansı ücretli", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "permission_required", licenseName: "UNIDO kullanım şartları", attribution: "UNIDO Statistics", caching: "Belirsiz", storage: "Belirsiz", redistribution: "restricted" },
    updateFrequency: "Yıllık", coverage: { countries: "~170 ülke", period: "1963–" }, verifiedAt: V,
    evidence: ["https://stat.unido.org/unido-statistics-portal-api"], notes: "İkincil yayım (müşterilere gösterme) lisanslı veritabanı gerektiriyor görünüyor; veri seti kimlikleri değişkendir. Lisans netleşmeden adaptör yazılmadı.",
  },
  {
    id: "eia", name: "U.S. EIA API v2", domain: "energy", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "yes", keyEnv: ["EIA_API_KEY"], freeQuota: "Ücretsiz anahtar; ~9.000 istek/saat (yayımlanmamış tolerans)", rateLimit: "<5 istek/sn önerilir; aşımda geçici askı", cost: "Ücretsiz", dailyLimit: 5000, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "ABD kamu malı (EIA)", attribution: "Source: U.S. Energy Information Administration", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Günlük/haftalık (seriye göre)", coverage: { countries: "ABD + küresel referans fiyatlar (Brent, WTI)", period: "1986–" }, verifiedAt: V,
    evidence: ["https://www.eia.gov/about/copyrights_reuse.php", "https://www.eia.gov/opendata/documentation/APIv2.1.0.pdf"], notes: "Brent, WTI, ABD Körfezi jet yakıtı ve dizel spot fiyatları.",
  },
  {
    id: "faostat", name: "FAOSTAT API", domain: "agriculture", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "account_token", keyEnv: ["FAOSTAT_ACCESS_TOKEN"], freeQuota: "Ücretsiz hesap", rateLimit: "Yayımlanmamış (~2 istek/sn üçüncü taraf bildirimi)", cost: "Ücretsiz", dailyLimit: 1000, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "CC BY 4.0 + FAO İstatistik Veritabanı Kullanım Şartları", attribution: "FAO. FAOSTAT … Licence: CC-BY-4.0", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Yıllık (alanlara göre)", coverage: { countries: "~245 ülke/bölge", period: "1961–" }, verifiedAt: V,
    evidence: ["https://www.fao.org/contact-us/terms/db-terms-of-use/en/"], notes: "Jeton alma akışı (kullanıcı/parola ile) operatör tarafından yapılır; ABYS yalnızca jetonu sunucu ortamından okur. Canlı biçim bu ortamda doğrulanmadı.",
  },
  {
    id: "openfda", name: "openFDA Drug Shortages API", domain: "health", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "optional", keyEnv: ["OPENFDA_API_KEY"], freeQuota: "Anahtarsız 240/dk ve 1.000/gün/IP; ücretsiz anahtarla 120.000/gün", rateLimit: "Anahtarsız kota IP bazlı; anahtarla artırılır", cost: "Ücretsiz", dailyLimit: 1000, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "CC0 1.0 (varsayılan openFDA veri lisansı)", attribution: "Source: U.S. FDA openFDA Drug Shortages API", caching: "6 saat", storage: "CC0 veri saklanabilir; FDA feragat metni korunur", redistribution: "allowed" },
    updateFrequency: "Günlük (FDA kayıt güncellemelerine bağlı)", coverage: { countries: "ABD ilaç tedariki", period: "2012–güncel" }, verifiedAt: V,
    evidence: ["https://open.fda.gov/apis/drug/shortages/", "https://open.fda.gov/apis/authentication/", "https://open.fda.gov/license/", "https://open.fda.gov/terms/"],
    notes: "Yalnızca status=Current ve availability=Unavailable/Limited Availability kayıtları sinyale dönüşür. 2026-12-02 canlı uç testi JSON döndürdü; 450 aktif sınırlı/yok bulunabilirlik kaydı sorgu sonucunda bulundu. openFDA verisi doğrulanmamış olabilir; tıbbi bakım/tedavi kararı için kullanılmamalı, FDA onayı ima edilmemelidir.",
  },
  {
    id: "pink_sheet", name: "World Bank Commodity Price Data (The Pink Sheet)", domain: "industry", implementation: "adapter", activation: "review_required", status: "legal_review",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Aylık XLSX dosyası; tek indirme", rateLimit: "Günlük tek yenileme", cost: "Ücretsiz", dailyLimit: 10, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "World Bank Dataset Terms (CC BY 4.0 default; third-party series exclusions)", attribution: "The World Bank: Commodity Price Data (The Pink Sheet) + series data source", caching: "Ham XLSX kalıcı önbelleğe alınmaz", storage: "Yalnızca seçilmiş ve izin kapısını geçen seri gözlemleri saklanır", redistribution: "unclear" },
    updateFrequency: "Aylık", coverage: { countries: "Küresel emtia gösterge fiyatları ve endeksler", period: "1960–güncel; bazı serilerde son iki ay tahmin" }, verifiedAt: V,
    evidence: ["https://www.worldbank.org/en/research/commodity-markets", "https://www.worldbank.org/ext/en/legal/terms-conditions/datasets", "https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx"],
    notes: "XLSX Monthly Prices ve Description sayfaları ayrıştırılır; birim her seri için çalışma kitabından okunur. Natural gas index 2010=100 bazlı endekstir, USD birim fiyatı değildir. Varsayılan yalnızca Description sayfasında World Bank tek kaynak görünen crude oil average, natural gas index ve tea average serileridir. Bloomberg/USDA/Green Markets/Platts/Reuters vb. kaynaklı seriler için hem ABYS_EXTERNAL_LICENSE_APPROVED=pink_sheet hem de ABYS_EXTERNAL_PINK_SHEET_SERIES_APPROVED listesinde ayrı seri onayı gerekir. World Bank genel veri şartları CC BY 4.0 dese de üçüncü taraf seri hakları istisnadır. Dosya bağlantısı sürümlüdür ve yeni aylık sürümde güncellenmelidir.",
  },
  // --- Ticaret ve tedarik ---
  {
    id: "comtrade", name: "UN Comtrade API", domain: "trade", implementation: "adapter", activation: "internal_only", status: "internal_only",
    access: { free: "free_tier", keyRequired: "yes", keyEnv: ["COMTRADE_API_KEY"], freeQuota: "500 çağrı/gün, ≤100.000 kayıt/çağrı", rateLimit: "1 çağrı/sn", cost: "Ücretsiz + Premium (yıllık ücretli)", dailyLimit: 500, monthlyLimit: null },
    license: { commercialUse: "internal_only", licenseName: "UN Comtrade Data Use Policy + License Agreement", attribution: "Source: UN Comtrade", caching: "Yalnızca kurumsal iç kullanım", storage: "Yalnızca kurum personeli; dışarıya veri aktarımı yok", redistribution: "not_allowed" },
    updateFrequency: "Aylık/yıllık (raporlayan ülkeye göre)", coverage: { countries: "~200 raporlayan ülke", period: "1962–" }, verifiedAt: V,
    evidence: ["https://uncomtrade.org/docs/policy-on-comtrade-data-use/", "https://uncomtrade.org/docs/re-dissemination-of-data/", "https://comtrade.un.org/en/license-agreement", "https://comtradeplus.un.org/Subscriptions"], notes: "UNSD iç kullanımı yalnızca aynı kurumsal birimin personeli için tanımlar; kurum dışına veri yayımı bu tanıma girmez. Kaynağa UN Comtrade diye atıf verin. Dışa aktarım, müşteriye gösterim veya ticari ürüne katma öncesinde UNSD yazılı izni gerekir.",
  },
  {
    id: "wto", name: "WTO Timeseries API", domain: "trade", implementation: "adapter", activation: "internal_only", status: "internal_only",
    access: { free: "yes", keyRequired: "yes", keyEnv: ["WTO_API_KEY"], freeQuota: "Ücretsiz anahtar (Standard ürün)", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: 500, monthlyLimit: null },
    license: { commercialUse: "internal_only", licenseName: "WTO Tariff and Trade Data Platform Terms of Use", attribution: "Source: World Trade Organization. WTO Tariff and Trade Data. Accessed on [date]. https://ttd.wto.org", caching: "Yalnızca iç ve ticari olmayan kullanım; üçüncü taraf kaynak koşulları ayrıca geçerli", storage: "Yalnızca tek iç kurum; yeniden dağıtım yok", redistribution: "not_allowed" },
    updateFrequency: "Yıllık/çeyreklik/aylık (göstergeye göre)", coverage: { countries: "WTO üyeleri + diğer ekonomiler", period: "1948–" }, verifiedAt: V,
    evidence: ["https://ttd.wto.org/download-static/terms-of-use", "https://apiportal.wto.org/", "https://timeseries.wto.org/assets/UserGuide/UserGuide_en.pdf"], notes: "WTO şartları ticari kullanımı yalnızca ücret almaya indirgemez; ticari bir ürün/hizmeti desteklemeyi veya geliştirmeyi de kapsayabilir. Yeniden dağıtım önceden yazılı onay olmadan yasaktır. Bu kaynak yalnızca tek ABYS iç kurumunda, ticari olmayan araştırma/test için açılabilir; ABYS ticari ürün geliştirme/dağıtımına geçmeden önce WTO yazılı izni gerekir.",
  },
  {
    id: "ted", name: "TED Public Procurement Search API v3", domain: "procurement", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Anonim arama; ≤250 ilan/sayfa, ≤15.000 ilan/sorgu", rateLimit: "Adil kullanım (yeniden kullanıcı sınırları)", cost: "Ücretsiz", dailyLimit: 1000, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "Komisyon Kararı 2011/833/AB (CC BY 4.0 editoryal)", attribution: "Source: TED, Publications Office of the EU", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Hafta içi günlük", coverage: { countries: "AB/AEA + ilan yayımlayan diğer ülkeler", period: "Son ~5 yıl çevrimiçi" }, verifiedAt: V,
    evidence: ["https://ted.europa.eu/en/legal-notice", "https://docs.ted.europa.eu/api/latest/index.html"], notes: "Kamu ihaleleri FIRSAT sinyalidir. Canlı yanıt biçimi bu ortamda doğrulanmadı.",
  },
  // --- Mevzuat ---
  {
    id: "eurlex", name: "EUR-Lex / CELLAR SPARQL", domain: "regulation", implementation: "adapter", activation: "available", status: "commercial_free",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Anonim SPARQL; ≤10.000 satır/sorgu", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: 500, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "Komisyon Kararı 2011/833/AB", attribution: "© European Union, https://eur-lex.europa.eu", caching: "Serbest", storage: "Metaveri saklanır", redistribution: "allowed_with_attribution" },
    updateFrequency: "Günlük (OJ yayımı)", coverage: { countries: "AB mevzuatı", period: "1952–" }, verifiedAt: V,
    evidence: ["https://eur-lex.europa.eu/content/help/data-reuse/reuse-contents-eurlex-details.html", "https://eur-lex.europa.eu/eli/dec/2011/833/oj/eng"], notes: "Yalnızca başlık/CELEX/tarih saklanır; konu sınıflandırması başlık anahtar kelimeleriyledir. Canlı SPARQL yanıtı bu ortamda doğrulanmadı.",
  },
  // --- Engellenen (ticari olmayan kapsam) ---
  {
    id: "opensky", name: "OpenSky Network API", domain: "disaster", implementation: "none", activation: "blocked", status: "free_test_only",
    access: { free: "yes", keyRequired: "optional", keyEnv: [], freeQuota: "Kredi tabanlı", rateLimit: "Kredi tabanlı", cost: "Ticari kullanım için ayrı anlaşma", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "non_commercial", licenseName: "OpenSky araştırma/ticari olmayan kullanım şartları", attribution: "—", caching: "—", storage: "—", redistribution: "not_allowed" },
    updateFrequency: "Gerçek zamanlı", coverage: { countries: "Küresel uçuş verisi", period: "—" }, verifiedAt: V,
    evidence: ["https://opensky-network.org/about/terms-of-use"], notes: "Ticari ABYS'ye otomatik dahil edilmez.",
  },
  {
    id: "open_meteo", name: "Open-Meteo ücretsiz API", domain: "weather", implementation: "none", activation: "blocked", status: "free_test_only",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Ticari olmayan kullanım", rateLimit: "10.000/gün (ticari olmayan)", cost: "Ticari kullanım ücretli abonelik", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "non_commercial", licenseName: "Open-Meteo ücretsiz katman şartları", attribution: "—", caching: "—", storage: "—", redistribution: "not_allowed" },
    updateFrequency: "Saatlik", coverage: { countries: "Küresel", period: "—" }, verifiedAt: V,
    evidence: ["https://open-meteo.com/en/terms"], notes: "Ücretsiz katman ticari kullanımda kullanılmaz; hava için WeatherAPI kullanılır.",
  },
  {
    id: "acled", name: "ACLED", domain: "news", implementation: "none", activation: "blocked", status: "business_license_required",
    access: { free: "free_tier", keyRequired: "yes", keyEnv: [], freeQuota: "Hesap gerekli", rateLimit: "—", cost: "Ticari lisans", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "permission_required", licenseName: "ACLED Terms (AI/embedding için yazılı ön izin)", attribution: "—", caching: "—", storage: "—", redistribution: "not_allowed" },
    updateFrequency: "Haftalık", coverage: { countries: "Küresel çatışma olayları", period: "—" }, verifiedAt: "2026-12-01",
    evidence: ["https://acleddata.com/terms-of-use/"], notes: "Yazılı izin olmadan entegre edilmez.",
  },
  // --- Keşfedilen aday kaynaklar (henüz adaptör yok) ---
  {
    id: "oecd", name: "OECD Data API (SDMX)", domain: "macro", implementation: "none", activation: "candidate", status: "legal_review",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Anonim", rateLimit: "60 veri isteği/saat/istemci (üçüncü taraf bildirimi)", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "OECD Terms and Conditions (veri: ticari kullanım dahil, atıfla; üçüncü taraf verisi hariç)", attribution: "OECD (yıl), veri seti, DOI/URL", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Aylık/çeyreklik", coverage: { countries: "OECD + ortak ekonomiler", period: "Veri setine göre" }, verifiedAt: V,
    evidence: ["https://www.oecd.org/en/about/terms-conditions.html"], notes: "Öncü göstergeler (CLI) ve sanayi üretimi için sonraki dalga adayı.",
  },
  {
    id: "ecb_data", name: "ECB Data Portal API", domain: "macro", implementation: "none", activation: "candidate", status: "legal_review",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Anonim", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed_with_conditions", licenseName: "ECB yeniden kullanım (kaynak gösterilerek)", attribution: "Source: ECB", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Günlük/aylık", coverage: { countries: "Euro bölgesi", period: "1999–" }, verifiedAt: V,
    evidence: ["https://data.ecb.europa.eu/"], notes: "Faiz ve kredi göstergeleri için aday; şartlar adaptör öncesi yeniden doğrulanmalı.",
  },
  {
    id: "noaa_nws", name: "NOAA National Weather Service API", domain: "weather", implementation: "none", activation: "candidate", status: "legal_review",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Anonim (User-Agent gerekli)", rateLimit: "Yayımlanmamış", cost: "Ücretsiz", dailyLimit: null, monthlyLimit: null },
    license: { commercialUse: "allowed", licenseName: "ABD kamu malı", attribution: "Source: NOAA/NWS", caching: "Serbest", storage: "Serbest", redistribution: "allowed_with_attribution" },
    updateFrequency: "Sürekli", coverage: { countries: "Yalnızca ABD", period: "Güncel" }, verifiedAt: V,
    evidence: ["https://www.weather.gov/documentation/services-web-api"], notes: "ABD operasyonu olan kurumlar için resmî uyarı adayı.",
  },
  {
    id: "reliefweb", name: "ReliefWeb API (UN OCHA)", domain: "disaster", implementation: "none", activation: "review_required", status: "legal_review",
    access: { free: "yes", keyRequired: "no", keyEnv: [], freeQuota: "Uygulama adı (appname) gerekli", rateLimit: "1.000 çağrı/gün", cost: "Ücretsiz", dailyLimit: 1000, monthlyLimit: null },
    license: { commercialUse: "unclear", licenseName: "İçerik kaynağın lisansına tabi", attribution: "ReliefWeb + kaynak", caching: "Belirsiz", storage: "Belirsiz", redistribution: "unclear" },
    updateFrequency: "Sürekli", coverage: { countries: "Küresel insani durumlar", period: "1996–" }, verifiedAt: V,
    evidence: ["https://apidoc.reliefweb.int/"], notes: "İçerik lisansları kaynak bazında değişir; hukuki değerlendirme gerekir.",
  },
];

/** Statü ↔ etkinleştirme tutarlılığı: yalnızca commercial_free kaynaklar serbestçe etkinleştirilebilir. */
export function expectedActivation(status: SourceStatus, implementation: SourceCatalogEntry["implementation"]): Activation[] {
  // Kur kaynakları bu katalogla değil kur modülüyle yönetilir (docs/FX_CONVERSION.md); burada yalnızca bilgi amaçlıdır.
  if (implementation === "fx_module") return ["available"];
  if (implementation === "none") return status === "free_test_only" || status === "paid" ? ["blocked"] : ["candidate", "review_required", "blocked"];
  if (status === "internal_only") return ["internal_only"];
  if (status === "commercial_free") return ["available"];
  if (status === "legal_review" || status === "business_license_required") return ["review_required"];
  return ["blocked"];
}

export const CATALOG_BY_ID = new Map(SOURCE_CATALOG.map((e) => [e.id, e]));

export function catalogEntry(id: ExternalProviderId): SourceCatalogEntry {
  const e = CATALOG_BY_ID.get(id);
  if (!e) throw new Error(`Katalog kaydı yok: ${id}`);
  return e;
}

/** Operatörün hukuki onayıyla açılan review_required kaynakları (virgüllü liste). */
export function approvedReviewSources(env: Record<string, string | undefined> = process.env): Set<string> {
  return new Set((env.ABYS_EXTERNAL_LICENSE_APPROVED ?? "").split(",").map((s) => s.trim()).filter(Boolean));
}

/**
 * Etkinleştirme kapısı. internal_only kaynaklar yalnızca açık iç-kullanım modunda ve tek kurum kimliğinde çalışır.
 * Bu teknik kısıt kaynak lisansının yerine geçmez; dış dağıtım/ticari kullanım için ayrıca yazılı hak gerekir.
 */
export function activationGate(id: string, env: Record<string, string | undefined> = process.env, orgId?: string): { allowed: boolean; reason: string | null } {
  const e = CATALOG_BY_ID.get(id);
  if (!e) return { allowed: false, reason: "Katalogda olmayan kaynak etkinleştirilemez." };
  if (e.implementation !== "adapter") return { allowed: false, reason: "Bu kaynak için ABYS adaptörü yok." };
  if (e.activation === "blocked") return { allowed: false, reason: "Bu kaynak ABYS tarafından engellendi." };
  if (e.activation === "internal_only") {
    if (env.ABYS_EXTERNAL_INTERNAL_MODE !== "1") return { allowed: false, reason: "Bu kaynak yalnızca kurum içi/ticari olmayan test içindir; ABYS_EXTERNAL_INTERNAL_MODE=1 olmadan açılamaz." };
    const internalOrg = env.ABYS_EXTERNAL_INTERNAL_ORG_ID?.trim();
    if (!internalOrg || !orgId || orgId !== internalOrg) return { allowed: false, reason: "Bu kaynak yalnızca ABYS_EXTERNAL_INTERNAL_ORG_ID ile tanımlanan tek iç kuruma açıktır; diğer kurumlar kullanamaz." };
    const allowlist = new Set((env.ABYS_EXTERNAL_INTERNAL_PROVIDERS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    if (!allowlist.has(id)) return { allowed: false, reason: `İç kullanım sağlayıcı listesinde ${id} yok; ABYS_EXTERNAL_INTERNAL_PROVIDERS alanına açıkça ekleyin.` };
    return { allowed: true, reason: null };
  }
  if (e.activation === "review_required" && !approvedReviewSources(env).has(id)) {
    return { allowed: false, reason: "Lisans şartları hukuki değerlendirme gerektiriyor (review_required). Operatör onayı: ABYS_EXTERNAL_LICENSE_APPROVED ortam değişkeni." };
  }
  if (e.activation === "candidate") return { allowed: false, reason: "Aday kaynak: henüz entegre edilmedi." };
  return { allowed: true, reason: null };
}

/** Kayıt bütünlüğü: her adaptör sağlayıcısının katalog kaydı vardır. */
export function catalogCoversProviders(): string[] {
  return EXTERNAL_PROVIDERS.filter((p) => !CATALOG_BY_ID.has(p));
}
