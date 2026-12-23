import type { ConnectorConfigRow } from "@/lib/db/repos/connectors";
import { createConnectorSyncContext } from "./context";
import { readSqlRows } from "./sql-adapter";
import type { SqlConnectorConfig } from "./types";

/**
 * ERP12'den doğrudan, kayıt yazmayan okumalar: canlı mutabakat ve tablo haritası.
 * İkisi de yalnızca SELECT'tir; eşitlemeyle aynı koruma ve sınırlardan geçer.
 */

const SALE_TYPES = "2, 4, 11, 12, 20, 22, 35";
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export interface Erp12DayTotals {
  day: string;
  net: number;
  gross: number;
  returns: number;
  /** Stok kartı olmayan satırların (hizmet, elle tutar) net toplamı: ABYS ürün satırlarına girmez. */
  withoutProduct: number;
  receipts: number;
  /** İptal edilmiş (AKTIF = 0) satış/iade fişi sayısı; toplamlara girmez. */
  cancelledReceipts: number;
}

/** Aynı gün aralığı ABYS'nin kullandığından bağımsız tek sorguyla ERP12'de toplanır. */
export function erp12RangeTotalsQuery(from: string, to: string): string {
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to)) throw new Error("Geçersiz tarih.");
  const compact = (d: string) => d.replaceAll("-", "");
  const net = "CASE WHEN t.IADE = 1 THEN -d.TOPLAM_KDV_MATRAHI ELSE d.TOPLAM_KDV_MATRAHI END";
  return (
    "SELECT CONVERT(char(8), CAST(f.FIS_TARIHI AS date), 112) AS day, " +
    `SUM(CASE WHEN f.AKTIF = 1 AND d.STOK IS NOT NULL THEN ${net} ELSE 0 END) AS net, ` +
    "SUM(CASE WHEN f.AKTIF = 1 AND d.STOK IS NOT NULL AND ISNULL(t.IADE, 0) = 0 THEN d.TOPLAM_KDV_MATRAHI ELSE 0 END) AS gross, " +
    "SUM(CASE WHEN f.AKTIF = 1 AND d.STOK IS NOT NULL AND t.IADE = 1 THEN d.TOPLAM_KDV_MATRAHI ELSE 0 END) AS returns_total, " +
    `SUM(CASE WHEN f.AKTIF = 1 AND d.STOK IS NULL THEN ${net} ELSE 0 END) AS without_product, ` +
    "COUNT(DISTINCT CASE WHEN f.AKTIF = 1 THEN f.ID END) AS receipts, " +
    "COUNT(DISTINCT CASE WHEN f.AKTIF = 1 THEN NULL ELSE f.ID END) AS cancelled " +
    "FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS JOIN dbo.FIS_TURU t ON t.ID = f.FIS_TURU " +
    `WHERE f.FIS_TURU IN (${SALE_TYPES}) AND f.FIS_TARIHI >= '${compact(from)}' AND f.FIS_TARIHI < DATEADD(day, 1, CAST('${compact(to)}' AS date)) ` +
    "GROUP BY CAST(f.FIS_TARIHI AS date)"
  );
}

export async function readErp12RangeTotals(sales: ConnectorConfigRow, from: string, to: string): Promise<Erp12DayTotals[]> {
  const rows = await readSqlRows(sales.config as SqlConnectorConfig, erp12RangeTotalsQuery(from, to), createConnectorSyncContext(sales, null));
  return rows
    .map((r) => {
      const day = String(r.day);
      return {
        day: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
        net: num(r.net),
        gross: num(r.gross),
        returns: num(r.returns_total),
        withoutProduct: num(r.without_product),
        receipts: num(r.receipts),
        cancelledReceipts: num(r.cancelled),
      };
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

const COLUMNS_QUERY =
  "SELECT c.TABLE_NAME AS table_name, c.COLUMN_NAME AS column_name, c.DATA_TYPE AS data_type, c.ORDINAL_POSITION AS position " +
  "FROM INFORMATION_SCHEMA.COLUMNS c JOIN INFORMATION_SCHEMA.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME " +
  "WHERE c.TABLE_SCHEMA = 'dbo' AND t.TABLE_TYPE = 'BASE TABLE'";
const ROW_COUNTS_QUERY =
  "SELECT o.name AS table_name, SUM(p.rows) AS row_count FROM sys.partitions p JOIN sys.tables o ON o.object_id = p.object_id WHERE p.index_id IN (0, 1) GROUP BY o.name";
const RELATIONS_QUERY =
  "SELECT OBJECT_NAME(k.parent_object_id) AS from_table, COL_NAME(k.parent_object_id, k.parent_column_id) AS from_column, " +
  "OBJECT_NAME(k.referenced_object_id) AS to_table, COL_NAME(k.referenced_object_id, k.referenced_column_id) AS to_column FROM sys.foreign_key_columns k";
const RECEIPT_KINDS_QUERY = "SELECT * FROM dbo.FIS_TURU";
const RECEIPT_COUNTS_QUERY =
  "SELECT f.FIS_TURU AS kind, COUNT(*) AS receipts FROM dbo.FIS f WHERE f.AKTIF = 1 AND f.FIS_TARIHI >= DATEADD(month, -12, GETDATE()) GROUP BY f.FIS_TURU";

/** Henüz okunmayan veri grupları için aday tablo adları (yalnızca ipucu; eşleme değildir). */
export const ERP12_GROUP_HINTS: Record<string, RegExp> = {
  "cari / müşteri / tedarikçi": /CAR[Iİ]|MUSTER|TEDARIK|FIRMA|HESAP/i,
  "tahsilat / ödeme / kasa / banka": /TAHSIL|ODEME|KASA|BANKA|CEK|SENET|POS|KREDI/i,
  "alış / satın alma": /ALIS|ALIM|SIPARIS|IRSALIYE|FATURA/i,
  "şube / depo": /SUBE|DEPO|MAGAZA|ISYERI/i,
  "gider / masraf": /GIDER|MASRAF|PERSONEL|MAAS/i,
};

export interface Erp12SchemaMap {
  format: "abys-erp12-schema/1";
  createdAt: string;
  note: string;
  candidates: Record<string, string[]>;
  tables: { name: string; rows: number | null; columns: string[] }[];
  relations: string[];
  receiptKinds: Record<string, unknown>[];
}

/**
 * Tablo ve sütun adları, satır sayıları, ilişkiler ve fiş türü tanımları. Müşteri adı,
 * tutar veya fiş içeriği OKUNMAZ; amaç cari/alış/tahsilat/şube eşlemesini tahmin etmeden yazabilmektir.
 */
export async function readErp12SchemaMap(row: ConnectorConfigRow): Promise<Erp12SchemaMap> {
  const read = (query: string) => readSqlRows(row.config as SqlConnectorConfig, query, createConnectorSyncContext(row, null));
  const columns = await read(COLUMNS_QUERY);
  // Yan bilgiler yetki yüzünden okunamazsa tablo listesi yine üretilir.
  const optional = (query: string) => read(query).catch(() => [] as Record<string, unknown>[]);
  const counts = new Map((await optional(ROW_COUNTS_QUERY)).map((r) => [String(r.table_name), num(r.row_count)]));
  const relations = (await optional(RELATIONS_QUERY)).map((r) => `${r.from_table}.${r.from_column} -> ${r.to_table}.${r.to_column}`).sort();
  const usage = new Map((await optional(RECEIPT_COUNTS_QUERY)).map((r) => [String(r.kind), num(r.receipts)]));
  const kinds = (await optional(RECEIPT_KINDS_QUERY)).map((r) => ({
    ...Object.fromEntries(Object.entries(r).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))),
    son12AyFis: usage.get(String(r.ID)) ?? 0,
  }));

  const tables = new Map<string, { position: number; text: string }[]>();
  for (const c of columns) {
    const list = tables.get(String(c.table_name)) ?? [];
    list.push({ position: num(c.position), text: `${c.column_name} ${c.data_type}` });
    tables.set(String(c.table_name), list);
  }
  const names = [...tables.keys()].sort();
  return {
    format: "abys-erp12-schema/1",
    createdAt: new Date().toISOString(),
    note: "Yalnızca tablo/sütun adları, satır sayıları, ilişkiler ve fiş türü tanımları. Müşteri bilgisi, tutar ve parola içermez.",
    candidates: Object.fromEntries(Object.entries(ERP12_GROUP_HINTS).map(([group, re]) => [group, names.filter((n) => re.test(n) && (counts.get(n) ?? 1) > 0)])),
    tables: names.map((name) => ({ name, rows: counts.get(name) ?? null, columns: tables.get(name)!.sort((a, b) => a.position - b.position).map((c) => c.text) })),
    relations,
    receiptKinds: kinds,
  };
}
