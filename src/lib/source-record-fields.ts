import { t, type Locale, type ShellKey } from "@/lib/i18n";

/** ERP Verileri ekranı ile CSV indirmesinin ortak alan tanımları. */
const FIELD_KEYS = new Set([
  "name", "sku", "productId", "category", "order_date", "observed_at", "quantity", "unit_cost", "line_amount",
  "currency", "net_sales", "gross_sales", "returns_total", "cogs", "units_sold", "returned_units", "transactions", "metric", "value", "price",
  "customerId", "email",
]);
/** Önemli alanlar başta; geri kalanlar sıklık sırasıyla. */
const FIELD_ORDER = ["name", "productId", "sku", "category", "order_date", "observed_at", "metric", "quantity", "units_sold", "price", "unit_cost", "line_amount", "net_sales", "gross_sales", "returns_total", "cogs", "value", "transactions", "returned_units"];

export const DATE_FIELDS = ["order_date", "observed_at"] as const;
const NUMBER_FIELDS = ["quantity", "units_sold", "price", "unit_cost", "line_amount", "net_sales", "gross_sales", "returns_total", "cogs", "value", "transactions", "returned_units"] as const;
const TEXT_FIELDS = ["name", "sku", "category"] as const;

/** Sıralanabilen alanlar: SQL'e yalnızca bu listedeki adlar girer. */
export const SORTABLE: ReadonlyMap<string, "date" | "number" | "text"> = new Map([
  ...DATE_FIELDS.map((f) => [f, "date"] as const),
  ...NUMBER_FIELDS.map((f) => [f, "number"] as const),
  ...TEXT_FIELDS.map((f) => [f, "text"] as const),
]);

/** Günü olan (tarih aralığıyla süzülebilen) kayıt türleri. */
export const DATED_ENTITIES: ReadonlySet<string> = new Set(["order_line", "order", "measurement"]);

export function fieldLabel(locale: Locale, field: string): string {
  return FIELD_KEYS.has(field) ? t(locale, `erpData.field.${field}` as ShellKey) : field;
}

export function orderFields(counts: Map<string, number>): string[] {
  const rank = (k: string) => (FIELD_ORDER.includes(k) ? FIELD_ORDER.indexOf(k) : FIELD_ORDER.length);
  return [...counts].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}
