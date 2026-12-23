import type { SqlConnectorConfig } from "../types";

/**
 * ERP12 (Microsoft SQL Server) salt okunur bağlantı şablonu.
 * Şema 2026-12-08'de gerçek bir kurulumda gözlendi; satış toplamları ve stok miktarları
 * işletme sahibince ERP12 raporlarıyla karşılaştırıldı (operatör beyanı, tek kurulum).
 * config/erp12-sqlserver.json bu modülle aynı sorguları kullanır (testle doğrulanır).
 * ERP12'ye hiçbir koşulda yazılmaz.
 *
 * Satış sorguları bugünden ileri tarihli fişleri okumaz: tarihi yanlış girilmiş tek bir fiş
 * (ör. 2062) kontrol noktasını o güne taşıyıp sonraki bütün satışların gelmesini durdururdu.
 */

export const ERP12_CONNECTION_ENV = "ABYS_CONN_ERP12";

export type Erp12TemplateKey = "products" | "inventory" | "summary" | "sales";

export interface Erp12ConnectorTemplate {
  key: Erp12TemplateKey;
  name: string;
  scheduleIntervalMinutes: number;
  config: SqlConnectorConfig;
}

/**
 * Kontrol noktalı sorguların tur başına satır sınırı (sorgudaki TOP ile aynı). Satışta
 * bir satır bir ürün-gündür: 4 günlük yeniden okuma, günde 5.000 farklı ürüne kadar sığar.
 */
export const ERP12_SALES_BATCH_ROWS = 20_000;
export const ERP12_SUMMARY_BATCH_ROWS = 4_000;

/** Yayımlanmış eski sürümlerin sorguları (SHA-256): yalnızca bunlar kendiliğinden güncellenir, elle değiştirilene dokunulmaz. */
export const ERP12_PREVIOUS_QUERY_HASHES: readonly string[] = [
  "1560f2e153811c4f0c039d2714712e459e620705be212b473453cbb59a22d83c",
  "3ea93362fc86c556c9fbc1233c634edd39b8ab4d88790b335caff2ab680ff5e3",
  "4b99c53eb96ffb784aca3947076118a925db1c29cc47b59204701ecfc8ec9283",
  "3104ba0f6cd44431e45abea8eb221b0f7cc6434ec2f0c6817ab75f3aaa28b154",
  "999f19d7cbe7d47d9863206c5c9445aa89aa70498e66b3696bd1734000fb983e",
];

export const ERP12_TEMPLATES: Erp12ConnectorTemplate[] = [
  {
    key: "products",
    name: "ERP12 ürünler",
    scheduleIntervalMinutes: 1440,
    config: {
      "kind": "sql",
      "driver": "mssql",
      "connectionStringEnvVar": ERP12_CONNECTION_ENV,
      "query": "SELECT CAST(s.ID AS nvarchar(20)) AS id, s.AD AS name, s.KOD AS sku, g.AD AS category, s.SON_ALIS_FIYAT AS unit_cost, 'TRY' AS currency FROM dbo.STOK s LEFT JOIN dbo.STOK_GRUP g ON g.ID = s.STOK_GRUP",
      "checkpointParam": false,
      "entity": "product",
      "maxRows": 100000,
      "skipUnchanged": true,
      "idField": "id",
      "fieldMap": {
        "name": "name",
        "sku": "sku",
        "category": "category",
        "unit_cost": "unit_cost",
        "currency": "currency"
      }
    },
  },
  {
    key: "inventory",
    name: "ERP12 stok bakiyeleri",
    scheduleIntervalMinutes: 60,
    config: {
      "kind": "sql",
      "driver": "mssql",
      "connectionStringEnvVar": ERP12_CONNECTION_ENV,
      "query": "SELECT CAST(d.STOK AS nvarchar(20)) AS id, CAST(d.STOK AS nvarchar(20)) AS product_id, SUM(d.MIKTAR_GIRIS - d.MIKTAR_CIKIS) AS quantity, MAX(s.SON_ALIS_FIYAT) AS unit_cost, 'TRY' AS currency FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS JOIN dbo.STOK s ON s.ID = d.STOK WHERE f.AKTIF = 1 AND f.FIS_STOK_HAREKETLERINI_ETKILER = 1 GROUP BY d.STOK",
      "checkpointParam": false,
      "entity": "inventory",
      "maxRows": 100000,
      "skipUnchanged": true,
      "clearMissingStock": true,
      "idField": "id",
      "fieldMap": {
        "productId": "product_id",
        "quantity": "quantity",
        "unit_cost": "unit_cost",
        "currency": "currency"
      }
    },
  },
  {
    key: "summary",
    name: "ERP12 günlük satış özeti",
    scheduleIntervalMinutes: 30,
    config: {
      "kind": "sql",
      "driver": "mssql",
      "connectionStringEnvVar": ERP12_CONNECTION_ENV,
      "query": "SELECT TOP (4000) CONVERT(char(8), CAST(f.FIS_TARIHI AS date), 112) AS id, N'Günlük net satış' AS metric, CAST(CAST(f.FIS_TARIHI AS date) AS datetime) AS observed_at, SUM(CASE WHEN t.IADE = 1 THEN -d.TOPLAM_KDV_MATRAHI ELSE d.TOPLAM_KDV_MATRAHI END) AS value, SUM(CASE WHEN t.IADE = 1 THEN -d.TOPLAM_KDV_MATRAHI ELSE d.TOPLAM_KDV_MATRAHI END) AS net_sales, SUM(CASE WHEN t.IADE = 1 THEN 0 ELSE d.TOPLAM_KDV_MATRAHI END) AS gross_sales, SUM(CASE WHEN t.IADE = 1 THEN d.TOPLAM_KDV_MATRAHI ELSE 0 END) AS returns_total, SUM((d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) * d.BELGE_TARIHINDEKI_SON_ALIS_FIYATI) AS cogs, SUM(CASE WHEN t.IADE = 1 THEN 0 ELSE d.MIKTAR_CIKIS - d.MIKTAR_GIRIS END) AS units_sold, SUM(CASE WHEN t.IADE = 1 THEN d.MIKTAR_GIRIS - d.MIKTAR_CIKIS ELSE 0 END) AS returned_units, COUNT(DISTINCT CASE WHEN t.IADE = 1 THEN NULL ELSE f.ID END) AS transactions, 'TRY' AS currency, SYSDATETIME() AS read_at FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS JOIN dbo.FIS_TURU t ON t.ID = f.FIS_TURU WHERE f.AKTIF = 1 AND d.STOK IS NOT NULL AND f.FIS_TURU IN (2, 4, 11, 12, 20, 22, 35) AND f.FIS_TARIHI < DATEADD(day, 1, CAST(GETDATE() AS date)) AND f.FIS_TARIHI >= CASE WHEN @p1 IS NULL THEN CAST(DATEADD(month, -12, GETDATE()) AS date) WHEN @p1 < DATEADD(day, -10, GETDATE()) THEN @p1 ELSE DATEADD(day, -3, @p1) END GROUP BY CAST(f.FIS_TARIHI AS date) ORDER BY CAST(f.FIS_TARIHI AS date)",
      "checkpointParam": true,
      "entity": "measurement",
      "skipUnchanged": true,
      "dayWindow": { "batchRows": ERP12_SUMMARY_BATCH_ROWS },
      "idField": "id",
      "updatedAtField": "read_at",
      "checkpointField": "observed_at",
      "kpiObservedAtField": "observed_at",
      "kpiFieldMap": { "net_sales": "Günlük net satış" },
      "fieldMap": {
        "metric": "metric",
        "observed_at": "observed_at",
        "value": "value",
        "net_sales": "net_sales",
        "gross_sales": "gross_sales",
        "returns_total": "returns_total",
        "cogs": "cogs",
        "units_sold": "units_sold",
        "returned_units": "returned_units",
        "transactions": "transactions",
        "currency": "currency"
      }
    },
  },
  {
    key: "sales",
    name: "ERP12 günlük ürün satışları",
    scheduleIntervalMinutes: 30,
    config: {
      "kind": "sql",
      "driver": "mssql",
      "connectionStringEnvVar": ERP12_CONNECTION_ENV,
      "query": "SELECT TOP (20000) CONCAT(CAST(d.STOK AS nvarchar(20)), '-', CONVERT(char(8), CAST(f.FIS_TARIHI AS date), 112)) AS id, CAST(d.STOK AS nvarchar(20)) AS product_id, CAST(CAST(f.FIS_TARIHI AS date) AS datetime) AS order_date, SUM(d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) AS quantity, SUM(CASE WHEN t.IADE = 1 THEN -d.TOPLAM_KDV_MATRAHI ELSE d.TOPLAM_KDV_MATRAHI END) AS line_amount, CASE WHEN SUM(d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) <> 0 THEN SUM((d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) * d.BELGE_TARIHINDEKI_SON_ALIS_FIYATI) / SUM(d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) END AS unit_cost, 'TRY' AS currency, SYSDATETIME() AS read_at FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS JOIN dbo.FIS_TURU t ON t.ID = f.FIS_TURU WHERE f.AKTIF = 1 AND d.STOK IS NOT NULL AND f.FIS_TURU IN (2, 4, 11, 12, 20, 22, 35) AND f.FIS_TARIHI < DATEADD(day, 1, CAST(GETDATE() AS date)) AND f.FIS_TARIHI >= CASE WHEN @p1 IS NULL THEN CAST(DATEADD(month, -12, GETDATE()) AS date) WHEN @p1 < DATEADD(day, -10, GETDATE()) THEN @p1 ELSE DATEADD(day, -3, @p1) END GROUP BY d.STOK, CAST(f.FIS_TARIHI AS date) ORDER BY CAST(f.FIS_TARIHI AS date)",
      "checkpointParam": true,
      "entity": "order_line",
      "maxRows": 100000,
      "skipUnchanged": true,
      "dayWindow": { "batchRows": ERP12_SALES_BATCH_ROWS, "clearMissing": true },
      "idField": "id",
      "updatedAtField": "read_at",
      "checkpointField": "order_date",
      "fieldMap": {
        "productId": "product_id",
        "order_date": "order_date",
        "quantity": "quantity",
        "line_amount": "line_amount",
        "unit_cost": "unit_cost",
        "currency": "currency"
      }
    },
  },
];
