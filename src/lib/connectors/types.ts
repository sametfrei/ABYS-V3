/**
 * Kurumsal konnektör SDK'sı — sağlayıcıdan bağımsız sözleşme.
 *
 * Bu katman bir sistemin "desteklendiğini" yalnızca adaptörü gerçekten veri
 * çekebildiğinde iddia eder. Kayıt defterindeki her tanım bir durum taşır:
 * - ready: adaptör mevcut ve yerel testlerle doğrulandı
 * - requires-credentials: adaptör hazır, yalnızca müşteri kimliği/anahtarı gerekir
 * - planned: yalnızca yol haritası kaydı; adaptör yok
 *
 * Sırlar asla veritabanına/yanıta yazılmaz: konfigürasyon yalnızca ortam
 * değişkeni ADINI taşır; değer çalışma anında `resolveSecret` ile okunur.
 */

export type ConnectorStatus = "ready" | "requires-credentials" | "planned";

export type ConnectorAuthType =
  | "none"
  | "api_key"
  | "bearer_token"
  | "basic"
  | "oauth2_client_credentials";

export interface ConnectorDefinition {
  id: string;
  label: string;
  category: "erp" | "crm" | "generic";
  status: ConnectorStatus;
  authType: ConnectorAuthType;
  /** Bu adaptörün doldurabildiği kanonik varlıklar. */
  entities: CanonicalEntity[];
  docsUrl?: string;
  note: string;
  /** EN arayüz için ad ve açıklama (TR alanlarla aynı anlam). */
  labelEn?: string;
  noteEn?: string;
}

/**
 * Sistemden bağımsız kanonik varlık modeli (unified business context).
 * Tek kaynak: API şemaları ve adaptörler bu listeyi kullanır. Sektör
 * varlıkları (production_batch … budget_line) eklemelidir; mevcut adlar
 * değişmez.
 */
export const CANONICAL_ENTITY_NAMES = [
  "customer",
  "supplier",
  "employee",
  "product",
  "order",
  "invoice",
  "payment",
  "account",
  "project",
  "inventory",
  "order_line",
  "production_run",
  "resource_usage",
  "shipment",
  "asset_failure",
  "cash_movement",
  "shift",
  "measurement",
  "zone_balance",
  "price_history",
  "event",
  // Sektör kanonik modelleri (toplulaştırma motoru girdileri)
  "production_batch",
  "trip",
  "flight_leg",
  "aircraft_turnaround",
  "care_unit_period",
  "service_request",
  "procurement_process",
  "budget_line",
] as const;

export type CanonicalEntity = (typeof CANONICAL_ENTITY_NAMES)[number];

export interface CanonicalRecord {
  entity: CanonicalEntity;
  externalId: string;
  sourceUpdatedAt: string | null;
  fields: Record<string, string | number | boolean | null>;
}

export interface FieldMapping {
  /** Kanonik alan adı → kaynak JSON içindeki nokta yolu. */
  [canonicalField: string]: string;
}

export interface RestConnectorConfig {
  kind: "rest";
  baseUrl: string;
  path: string;
  /** Kaynak sistemler salt-okunur; kontrollü write-back ayrı action gateway gerektirir. */
  method?: "GET";
  headers?: Record<string, string>;
  /** Sır değeri değil, ortam değişkeni adı. */
  secretEnvVar?: string;
  authType: ConnectorAuthType;
  /** OAuth2 client-credentials token endpoint'i; yalnızca HTTPS kabul edilir. */
  oauth2TokenUrl?: string;
  /** İstemci kimliğini taşıyan ortam değişkeni adı; değer saklanmaz. */
  oauth2ClientIdEnvVar?: string;
  /** OAuth2 scope; boşsa gönderilmez. */
  oauth2Scope?: string;
  /** OAuth2 audience; boşsa gönderilmez. */
  oauth2Audience?: string;
  /** OAuth2 resource; boşsa gönderilmez. */
  oauth2Resource?: string;
  /** API key için header adı (örn. X-API-Key); bearer/basic için kullanılmaz. */
  apiKeyHeader?: string;
  entity: CanonicalEntity;
  /** Yanıtta kayıt dizisinin bulunduğu nokta yolu (örn. value veya data.items). */
  recordsPath?: string;
  idField: string;
  updatedAtField?: string;
  fieldMap: FieldMapping;
  /** Kanonik sayısal alan → KPI etiketi. Yalnızca açıkça eşlenen alanlar KPI olur. */
  kpiFieldMap?: Record<string, string>;
  /**
   * Kanonik alanlardan deterministik formülle hesaplanan KPI'lar.
   * Anahtar `kpiId` veya `packId:kpiId`; değer org içindeki KPI etiketidir.
   */
  computedKpiMap?: Record<string, string>;
  /** KPI gözlem zamanını taşıyan kanonik alan; yoksa sourceUpdatedAt kullanılır. */
  kpiObservedAtField?: string;
  /** Kanonik alan değerini süreç olayı türüne dönüştürmek için alan adı. */
  eventTypeField?: string;
  /** Süreç örneğini (subject) taşıyan kanonik alan; yoksa externalId kullanılır. */
  eventSubjectField?: string;
  /** Olay zamanını taşıyan kanonik alan; yoksa sourceUpdatedAt kullanılır. */
  eventTimeField?: string;
  pagination:
    | { type: "none" }
    | { type: "page"; pageParam: string; limitParam?: string; pageSize: number; startPage?: number }
    | { type: "cursor"; cursorParam: string; cursorPath: string }
    /**
     * Sunucu güdümlü sayfalama (OData v4 `@odata.nextLink`, v2 `d.__next`):
     * yanıttaki tam/göreli bağlantı izlenir. Yalnızca baseUrl ile aynı köken
     * kabul edilir; her sayfa SSRF denetiminden yeniden geçer.
     */
    | { type: "next_link"; nextLinkPath: string };
  /** Artımlı senkron için gönderilecek parametre adı (checkpoint değeri buraya yazılır). */
  updatedSinceParam?: string;
  maxPages?: number;
  pageSize?: number;
}

export interface SqlConnectorConfig {
  kind: "sql";
  driver: "postgres" | "mssql" | "mysql";
  /** Sır değerinin kendisi değil, bağlantı bilgisini taşıyan ortam değişkeni adı. */
  connectionStringEnvVar: string;
  /** Tek bir salt-okunur SELECT sorgusu. Checkpoint parametresi sürücüye göre $1, @p1 veya ? olur. */
  query: string;
  checkpointParam?: boolean;
  entity: CanonicalEntity;
  idField: string;
  updatedAtField?: string;
  /**
   * Kontrol noktasını taşıyan alan; yoksa updatedAtField kullanılır. Toplulaştırılmış
   * kaynaklarda (ör. ürün-gün satış özeti) iş tarihi kontrol noktasıdır, kayıt sürümü
   * ise okuma zamanıdır: aynı günün satırı gün içinde değişince güncelleme reddedilmez.
   */
  checkpointField?: string;
  fieldMap: FieldMapping;
  kpiFieldMap?: Record<string, string>;
  computedKpiMap?: Record<string, string>;
  kpiObservedAtField?: string;
  eventTypeField?: string;
  eventSubjectField?: string;
  eventTimeField?: string;
  maxRows?: number;
  /**
   * İçeriği değişmeyen kayıt yeniden yazılmaz ve geçmişe eklenmez. Kayıt sürümü
   * okuma zamanı olan (ya da hiç olmayan) kaynaklar içindir; aksi halde her tur
   * aynı satırları yeniden yazar ve veritabanı boşuna büyür.
   */
  skipUnchanged?: boolean;
  /**
   * Gün bazında tam sonuç döndüren kontrol noktalı sorgu (tarihe göre sıralı).
   * batchRows: sorgudaki TOP; bu kadar satır geldiyse devamı vardır.
   * clearMissing: okunan günlerde kaynakta artık bulunmayan satış satırları
   * (iptal edilen fiş) sıfırlanır.
   */
  dayWindow?: { batchRows: number; clearMissing?: boolean };
  /**
   * Sorgu her turda stokun TAMAMINI döndürür: sonuçta artık bulunmayan ürünün
   * (bütün fişleri iptal edilmiş) saklı miktarı sıfırlanır.
   */
  clearMissingStock?: boolean;
}

/**
 * Dosya içe aktarma (CSV / TSV / XLSX / XLS / JSON). Veri ağdan çekilmez;
 * yalnızca kullanıcı yüklemesiyle gelir ve diğer konnektörlerle aynı kanonik
 * hattan (doğrulama → karantina → idempotent yazım → KPI → zekâ) geçer.
 */
export interface FileConnectorConfig {
  kind: "file";
  entity: CanonicalEntity;
  idField: string;
  updatedAtField?: string;
  fieldMap: FieldMapping;
  kpiFieldMap?: Record<string, string>;
  computedKpiMap?: Record<string, string>;
  kpiObservedAtField?: string;
  eventTypeField?: string;
  eventSubjectField?: string;
  eventTimeField?: string;
  maxRows?: number;
}

/**
 * Genel SOAP RPC okuma konnektörü (WSDL içe aktarma YOK). Tek bir okuma
 * operasyonu, sabit parametrelerle POST edilir; yanıt zarfından `recordsPath`
 * ile seçilen öğeler yalnızca açık `fieldMap` üzerinden kanonik kayda dönüşür.
 *
 * - Sayfalama isteğe bağlıdır (varsayılan `none` = tek istek): `page` (sayfa
 *   numarası parametresi; veri sonu yalnızca boş sayfa) veya `cursor` (yanıttaki
 *   `cursorPath` yaprağı her yanıtta bulunmalı; yalnızca açıkça boş/`xsi:nil`
 *   imleç bitirir). En fazla `maxPages` istek (varsayılan 10, üst sınır 100) ve
 *   tüm sayfalarda toplam `maxRecords` kayıt; sınıra takılan senkronda checkpoint
 *   ilerlemez.
 * - İsteğe bağlı `wsSecurity`: YALNIZCA OASIS UsernameToken PasswordDigest
 *   (her iletimde taze Nonce + wsu:Created); yalnızca ortam değişkeni adları
 *   saklanır. PasswordText, XML Signature/Encryption, SAML ve diğer WS-Security
 *   mekanizmaları desteklenmez.
 */
export interface SoapConnectorConfig {
  kind: "soap";
  /** HTTPS uç noktası; tam `host:port` `ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS` içinde olmalı. */
  endpointUrl: string;
  soapVersion: "1.1" | "1.2";
  /** SOAP 1.1 `SOAPAction` başlığı / SOAP 1.2 `action` parametresi. */
  soapAction?: string;
  /** Okuma operasyonunun yerel adı (Get/List/Read/Query/Search/Find/Fetch/Retrieve/Select/Export ile başlar). */
  operation: string;
  operationNamespace: string;
  /** Operasyon öğesine metin olarak eklenen sabit parametreler (XML kaçışlı). */
  parameters?: Record<string, string>;
  /** Yanıt öğesinin yerel adı; varsayılan `${operation}Response`. */
  responseElement?: string;
  authType: "none" | "basic" | "bearer_token" | "api_key";
  /** Sır değeri değil, ortam değişkeni adı. */
  secretEnvVar?: string;
  apiKeyHeader?: string;
  entity: CanonicalEntity;
  /** Yanıt öğesinin altındaki yerel ad yolu (ör. `Customers.Customer`). */
  recordsPath: string;
  idField: string;
  updatedAtField?: string;
  fieldMap: FieldMapping;
  kpiFieldMap?: Record<string, string>;
  /** Bu dilimde SOAP için desteklenmez; doluysa doğrulama reddeder. */
  computedKpiMap?: Record<string, string>;
  kpiObservedAtField?: string;
  /** Bu dilimde SOAP için desteklenmez; doluysa doğrulama reddeder. */
  eventTypeField?: string;
  eventSubjectField?: string;
  eventTimeField?: string;
  /** Artımlı senkron: checkpoint değeri bu ada sahip parametre öğesiyle gönderilir. */
  updatedSinceParam?: string;
  /** Tüm sayfalar boyunca toplam kayıt sınırı. */
  maxRecords?: number;
  /**
   * Sayfalama (varsayılan `none`). `page`: sayfa numarası (+isteğe bağlı sayfa
   * boyutu, `pageSizeParam` verilirse `pageSize` değeriyle) parametre öğesi
   * olarak gönderilir; veri sonu yalnızca kayıtsız (boş) sayfadır. `cursor`:
   * yanıt öğesi altındaki `cursorPath` yaprağı bir sonraki istekte
   * `cursorParam` ile gönderilir; öğe her yanıtta bulunmalıdır, son sayfa
   * açıkça boş veya `xsi:nil` imleçle bildirilir (eksik öğe hatadır).
   */
  pagination?: SoapPagination;
  /** En fazla istek (sayfa) sayısı; varsayılan 10, üst sınır 100. */
  maxPages?: number;
  /**
   * İsteğe bağlı mesaj düzeyi kimlik: YALNIZCA OASIS UsernameToken PasswordDigest
   * (nonce + wsu:Created). Yalnızca ortam değişkeni ADLARI saklanır; değerler
   * çağrı anında çözülür. PasswordText, XML Signature/Encryption, SAML vb. yok.
   * Kimliği Authorization başlığında taşıyan `basic`/`bearer_token` ile birlikte
   * kullanılamaz (iki rakip kimlik); `none` veya ağ geçidi anahtarı `api_key` ile kullanılır.
   */
  wsSecurity?: {
    type: "username_token_digest";
    usernameEnvVar: string;
    passwordEnvVar: string;
  };
}

export type SoapPagination =
  | { type: "none" }
  | { type: "page"; pageParam: string; pageSizeParam?: string; pageSize: number; startPage?: number }
  | { type: "cursor"; cursorParam: string; cursorPath: string };

export type ConnectorConfig = RestConnectorConfig | SqlConnectorConfig | FileConnectorConfig | SoapConnectorConfig;

export interface SyncContext {
  orgId: string;
  configId: string;
  /** Önceki çalıştırmadan kalan checkpoint (örn. son updatedAt). */
  checkpoint: string | null;
  fetchImpl: typeof fetch;
  /** Yalnızca OAuth2 token endpoint'i için POST yapan, redirect izlemeyen istemci. */
  fetchTokenImpl?: typeof fetch;
  /** Yalnızca SOAP okuma operasyonları için POST yapan, redirect izlemeyen istemci. */
  fetchSoapImpl?: typeof fetch;
  resolveHost: (hostname: string) => Promise<string[]>;
  resolveSecret: (envVarName: string) => string | undefined;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  /** Dosya konnektörü: yüklenen dosyadan ayrıştırılmış satırlar (ağ çağrısı yok). */
  inlineRows?: Record<string, unknown>[];
}

export interface SyncPage {
  page: number;
  read: number;
  written: number;
  cursor: string | null;
}

export interface ObservedSourceField {
  path: string;
  types: Record<string, number>;
  observations: number;
}

export interface ConnectorRecordRejection {
  entity: CanonicalEntity;
  sourceRef: string | null;
  code: string;
  reason: string;
}

export interface SyncOutcome {
  records: CanonicalRecord[];
  pages: number;
  readCount: number;
  skipped: number;
  warnings: string[];
  checkpoint: string | null;
  /** Kaynak sistemin yalnızca alan adları ve tipleri; değer içermez. */
  sourceSchema: ObservedSourceField[];
  /** Kanonik sözleşmeye uymayan ve zekâ hattına alınmayan kayıtlar. */
  rejected: ConnectorRecordRejection[];
}

/** Veri yazmadan yapılan gerçek bağlantı testinin sonucu. */
export interface ConnectorProbeResult {
  /** Kimlik doğrulama, ağ, JSON ve kayıt yolu kontrolleri geçti mi? */
  ok: boolean;
  latencyMs: number;
  httpStatus: number | null;
  /** İlk sayfada görülen kayıt sayısı (hiçbir kayıt kalıcılaştırılmaz). */
  recordsSeen: number;
  /** Kaynağın gözlenen alan şeması; değer içermez. */
  observedFields: ObservedSourceField[];
  /** Eşlenmiş ama kaynakta bulunamayan kanonik alanlar. */
  missingMappedFields: string[];
  warnings: string[];
  error: string | null;
}

export interface ConnectorAdapter {
  id: string;
  status: ConnectorStatus;
  validate(config: unknown): string[];
  sync(config: ConnectorConfig, ctx: SyncContext): Promise<SyncOutcome>;
  /** Opsiyonel: veri yazmadan bağlantıyı ve kimliği doğrular. */
  probe?(config: ConnectorConfig, ctx: SyncContext): Promise<ConnectorProbeResult>;
}
