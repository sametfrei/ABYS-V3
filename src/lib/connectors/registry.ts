import type { ConnectorAdapter, ConnectorDefinition } from "./types";
import { restAdapter } from "./rest-adapter";
import { mysqlAdapter, sqlAdapter, sqlServerAdapter } from "./sql-adapter";
import { fileAdapter } from "./file-adapter";
import { soapAdapter } from "./soap-adapter";

/**
 * Konnektör kayıt defteri.
 *
 * Durum anlamları kesin ve denetlenebilir:
 * - ready: adaptör kodu mevcut ve yerel entegrasyon testleriyle doğrulandı.
 * - requires-credentials: aynı adaptör kullanılabilir; ancak canlı bağlantı
 *   için müşteriye ait uç nokta/anahtar gerekir — bu ortamda doğrulanmadı.
 * - planned: adaptör henüz yok; yalnızca yol haritası kaydı.
 *
 * Vendor uçları çoğunlukla REST/OData sunar; bu nedenle aynı genel REST
 * adaptörü kullanılır. Genel SOAP RPC okuma adaptörü (`soap-generic`) ayrıdır;
 * WSDL içe aktarma yoktur. JDBC/ODBC yerine salt-okunur SQL adaptörleri kullanılır.
 */

const VENDOR_ENTITIES = [
  "customer",
  "supplier",
  "product",
  "order",
  "invoice",
  "payment",
  "employee",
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
] as const;

const BASE_DEFINITIONS: ConnectorDefinition[] = [
  {
    id: "rest-generic",
    label: "Genel REST / OData",
    category: "generic",
    status: "ready",
    authType: "bearer_token",
    entities: [...VENDOR_ENTITIES, "account", "event"],
    note: "Sayfalama, alan eşlemesi, artımlı checkpoint ve yeniden deneme desteklenir.",
  },
  {
    id: "file-import",
    label: "Dosya içe aktarma (CSV / Excel / JSON)",
    category: "generic",
    status: "ready",
    authType: "none",
    entities: [...VENDOR_ENTITIES, "account", "event"],
    note: "Yüklenen dosya alan eşlemesi, sözleşme doğrulaması, karantina, idempotent yazım ve KPI/zekâ hattından geçer. Zamanlanamaz; her yükleme bir senkron çalıştırmasıdır.",
  },
  {
    id: "soap-generic",
    label: "Genel SOAP (okuma operasyonu)",
    category: "generic",
    status: "ready",
    authType: "basic",
    entities: [...VENDOR_ENTITIES, "account", "event"],
    note:
      "SOAP 1.1/1.2 tek okuma operasyonu; WSDL içe aktarma yoktur, yalnızca alan ön doldurma için sınırlı WSDL 1.1 keşfi vardır (document/literal wrapped; import, policy, SOAP başlığı, rpc/encoded, MTOM ve WSDL 2.0 reddedilir). Sayfalama (page/cursor) yalnızca API yapılandırmasıyla, maxPages/maxRecords sınırlarıyla desteklenir. WS-Security'den yalnızca UsernameToken PasswordDigest (taze Nonce + Created) desteklenir; PasswordText, XML Signature, şifreleme ve SAML yoktur. Uç nokta HTTPS olmalı ve " +
      "ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS içinde tam host:port olarak izinlenmelidir; yanıt DTD/varlık/CDATA içermeyen katı XML olmalıdır. " +
      "Yerel sahte sunucu testleriyle doğrulandı; canlı SOAP servisinde doğrulanmadı.",
  },
  {
    id: "postgresql",
    label: "PostgreSQL (salt-okunur SQL)",
    category: "generic",
    status: "ready",
    authType: "none",
    entities: [...VENDOR_ENTITIES, "account", "event"],
    note: "Ortam değişkenindeki bağlantı adresiyle SQL sorgusu çalıştırır; salt-okunur transaction ve satır sınırı uygular.",
  },
  {
    id: "sqlserver",
    label: "Microsoft SQL Server (salt-okunur SQL)",
    category: "generic",
    status: "ready",
    authType: "none",
    entities: [...VENDOR_ENTITIES, "account", "event"],
    note: "Ayrıcalığı yalnızca SELECT olan SQL Server kullanıcısıyla sorgu, eşleme ve zamanlanmış senkron.",
  },
  {
    id: "mysql",
    label: "MySQL / MariaDB (salt-okunur SQL)",
    category: "generic",
    status: "ready",
    authType: "none",
    entities: [...VENDOR_ENTITIES, "account", "event"],
    note: "Salt-okunur transaction, parametreli checkpoint ve kanonik veri senkronu.",
  },
  {
    id: "erp12",
    label: "ERP12",
    category: "erp",
    status: "planned",
    authType: "none",
    entities: ["product", "inventory", "order_line", "measurement"],
    note: "ERP12, ABYS masaüstü uygulamasında ABYS menüsü → 'ERP12 bağlantısı…' ile bağlanır (SQL Server'ı otomatik bulur, salt okunur; ürün, stok, günlük satış). Bu ekrandan ayrı adaptör yoktur; sunucu kurulumunda Microsoft SQL Server konnektörü config/erp12-sqlserver.json şablonuyla kullanılır.",
  },
  {
    id: "sap",
    label: "SAP (OData / S/4HANA)",
    category: "erp",
    status: "requires-credentials",
    authType: "basic",
    entities: [...VENDOR_ENTITIES],
    note: "SAP OData servisleri genel REST adaptörüyle bağlanır; müşteri servis yolu ve kimliği gerekir.",
  },
  {
    id: "oracle",
    label: "Oracle Fusion / NetSuite-benzeri REST",
    category: "erp",
    status: "requires-credentials",
    authType: "basic",
    entities: [...VENDOR_ENTITIES],
    note: "REST uçları genel adaptörle bağlanır; Oracle sürümüne göre servis yolu değişir.",
  },
  {
    id: "dynamics",
    label: "Microsoft Dynamics 365",
    category: "erp",
    status: "requires-credentials",
    authType: "oauth2_client_credentials",
    entities: [...VENDOR_ENTITIES],
    note: "OData uçları desteklenir. OAuth2 client-credentials token akışı yerel testlerle doğrulanmıştır; canlı Microsoft kimliği gerekir.",
  },
  {
    id: "salesforce",
    label: "Salesforce",
    category: "crm",
    status: "requires-credentials",
    authType: "bearer_token",
    entities: ["customer", "account", "order", "invoice", "product", "event"],
    note: "REST API sayfalama (nextRecordsUrl) için cursor sayfalaması yapılandırılabilir.",
  },
  {
    id: "hubspot",
    label: "HubSpot",
    category: "crm",
    status: "requires-credentials",
    authType: "bearer_token",
    entities: ["customer", "account", "order", "event"],
    note: "CRM nesneleri `results` ve `paging.next.after` cursor yapısıyla okunur.",
  },
  {
    id: "netsuite",
    label: "NetSuite",
    category: "erp",
    status: "requires-credentials",
    authType: "oauth2_client_credentials",
    entities: [...VENDOR_ENTITIES],
    note: "JSON dönen uçlarda genel adaptör ve OAuth2 client-credentials kullanılabilir; NetSuite canlı kimliği olmadan doğrulanmamıştır.",
  },
  {
    id: "odoo",
    label: "Odoo",
    category: "erp",
    status: "requires-credentials",
    authType: "api_key",
    entities: [...VENDOR_ENTITIES],
    note: "Odoo JSON-RPC/XML-RPC kullanır; JSON dönen özel uç yoksa adaptör uyarlaması gerekir.",
  },
  {
    id: "infor",
    label: "Infor",
    category: "erp",
    status: "requires-credentials",
    authType: "oauth2_client_credentials",
    entities: [...VENDOR_ENTITIES],
    note:
      "Infor ION API Gateway REST uçları genel adaptörle okunur; OAuth2 client-credentials token akışı " +
      "yerel testlerle doğrulanmıştır, canlı Infor kiracısı ve kimliği olmadan doğrulanmamıştır.",
  },
  {
    id: "ifs",
    label: "IFS",
    category: "erp",
    status: "requires-credentials",
    authType: "basic",
    entities: [...VENDOR_ENTITIES],
    note:
      "IFS OData v4 uçları genel REST adaptörüyle bağlanır; müşteri projesi, servis yolu ve kimliği gerekir.",
  },
  {
    id: "sage",
    label: "Sage",
    category: "erp",
    status: "requires-credentials",
    authType: "oauth2_client_credentials",
    entities: [...VENDOR_ENTITIES],
    note:
      "Sage 200 / Intacct REST uçları OAuth2 client-credentials ile okunabilir; ürün sürümüne göre servis " +
      "yolu değişir, canlı kimlik olmadan doğrulanmamıştır.",
  },
];

/** EN arayüz metinleri; TR `label`/`note` ile birebir aynı iddiayı taşır. */
const DEFINITIONS_EN: Record<string, { labelEn?: string; noteEn: string }> = {
  "rest-generic": { labelEn: "Generic REST / OData", noteEn: "Pagination, field mapping, incremental checkpoints and retries are supported." },
  "file-import": {
    labelEn: "File import (CSV / Excel / JSON)",
    noteEn: "Uploaded files go through field mapping, contract validation, quarantine, idempotent writes and the KPI/intelligence pipeline. Cannot be scheduled; each upload is one sync run.",
  },
  "soap-generic": {
    labelEn: "Generic SOAP (read operation)",
    noteEn:
      "Single SOAP 1.1/1.2 read operation; no WSDL import, only a bounded WSDL 1.1 discovery to prefill fields (document/literal wrapped; imports, policy, SOAP headers, rpc/encoded, MTOM and WSDL 2.0 are rejected). Pagination (page/cursor) is supported via API configuration only, bounded by maxPages/maxRecords. Of WS-Security only UsernameToken PasswordDigest (fresh Nonce + Created) is supported; no PasswordText, XML Signature, encryption or SAML. The endpoint must be HTTPS and allowed as an exact host:port in " +
      "ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS; responses must be strict XML without DTD/entities/CDATA. Verified with local mock " +
      "server tests; not verified against a live SOAP service.",
  },
  postgresql: { labelEn: "PostgreSQL (read-only SQL)", noteEn: "Runs a SQL query using the connection URL from an environment variable; applies a read-only transaction and a row limit." },
  sqlserver: { labelEn: "Microsoft SQL Server (read-only SQL)", noteEn: "Query, mapping and scheduled sync with a SQL Server user that has SELECT-only privileges." },
  mysql: { labelEn: "MySQL / MariaDB (read-only SQL)", noteEn: "Read-only transaction, parameterized checkpoint and canonical data sync." },
  erp12: { noteEn: "ERP12 connects from the ABYS desktop app: ABYS menu → 'ERP12 bağlantısı…' (finds SQL Server automatically, read-only; products, stock, daily sales). There is no separate adapter on this screen; on a server install use the Microsoft SQL Server connector with the config/erp12-sqlserver.json template." },
  sap: { noteEn: "SAP OData services connect through the generic REST adapter; the customer's service path and credentials are required." },
  oracle: { labelEn: "Oracle Fusion / NetSuite-like REST", noteEn: "REST endpoints connect through the generic adapter; the service path varies by Oracle version." },
  dynamics: { noteEn: "OData endpoints are supported. The OAuth2 client-credentials token flow is verified by local tests; a live Microsoft identity is required." },
  salesforce: { noteEn: "Cursor pagination can be configured for REST API pagination (nextRecordsUrl)." },
  hubspot: { noteEn: "CRM objects are read with the `results` and `paging.next.after` cursor structure." },
  netsuite: { noteEn: "Endpoints returning JSON can use the generic adapter and OAuth2 client credentials; NetSuite is not verified without live credentials." },
  odoo: { noteEn: "Odoo uses JSON-RPC/XML-RPC; without a custom JSON endpoint the adapter needs adaptation." },
  infor: { noteEn: "Infor ION API Gateway REST endpoints are read with the generic adapter; the OAuth2 client-credentials token flow is verified by local tests, and is not verified without a live Infor tenant and credentials." },
  ifs: { noteEn: "IFS OData v4 endpoints connect through the generic REST adapter; the customer project, service path and credentials are required." },
  sage: { noteEn: "Sage 200 / Intacct REST endpoints can be read with OAuth2 client credentials; the service path varies by product version and is not verified without live credentials." },
};

export const CONNECTOR_DEFINITIONS: ConnectorDefinition[] = BASE_DEFINITIONS.map((definition) => ({
  ...definition,
  ...DEFINITIONS_EN[definition.id],
}));

const ADAPTERS: Record<string, ConnectorAdapter> = {
  "rest-generic": restAdapter,
  "file-import": fileAdapter,
  "soap-generic": soapAdapter,
  postgresql: sqlAdapter,
  sqlserver: sqlServerAdapter,
  mysql: mysqlAdapter,
  // Vendor tanımları aynı adaptörü kullanır; canlı kimlik bilgisi olmadan
  // "ready" sayılmazlar (definition.status ile ayrışır).
  sap: restAdapter,
  oracle: restAdapter,
  dynamics: restAdapter,
  salesforce: restAdapter,
  hubspot: restAdapter,
  netsuite: restAdapter,
  odoo: restAdapter,
  infor: restAdapter,
  ifs: restAdapter,
  sage: restAdapter,
};

export function listDefinitions(): ConnectorDefinition[] {
  return CONNECTOR_DEFINITIONS;
}

export function getDefinition(id: string): ConnectorDefinition | undefined {
  return CONNECTOR_DEFINITIONS.find((d) => d.id === id);
}

export function getAdapter(id: string): ConnectorAdapter | undefined {
  return ADAPTERS[id];
}
