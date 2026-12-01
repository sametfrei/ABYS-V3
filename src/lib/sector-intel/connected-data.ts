import { getDb, migrate } from "@/lib/db/client";
import type { Row } from "./tools";

/**
 * Konnektörle senkronlanmış kanonik kayıtlardan çözüm aracı girdisi üretir.
 * Böylece ERP/CRM/dosya konnektörüyle gelen veri, kullanıcının aynı veriyi
 * tekrar dışa aktarıp yüklemesine gerek kalmadan sektör araçlarına akar.
 *
 * Kurallar (dürüst ve izlenebilir):
 * - Yalnızca oturumdaki kurumun (org_id) kayıtları okunur.
 * - Birden çok kaynakta aynı kanonik varlık varsa (canonical_entity_links)
 *   en son senkronlanan kayıt kullanılır; toplamlar iki kez sayılmaz.
 * - Referanslar (invoice.customerId → customer, payment.invoiceId → invoice)
 *   dış kimlikle çözülür: önce aynı konnektör, yoksa kurumun diğer
 *   konnektörleri (ERP'de müşteri, fatura ve tahsilat ayrı konnektörlerden
 *   gelebilir). Aynı dış kimlik birden çok konnektörde varsa bu bildirilir.
 * - İptal/taslak kayıtlar dışlanır; birden çok para birimi varsa yalnızca en
 *   sık kullanılan para birimi işlenir ve bu açıkça bildirilir.
 * - Yeterli veri yoksa null döner — hiçbir değer uydurulmaz.
 */

export const CONNECTED_TOOL_IDS = ["receivables_risk", "customer_churn", "supplier_concentration", "product_profitability", "inventory_health"] as const;
export type ConnectedToolId = (typeof CONNECTED_TOOL_IDS)[number];

export function supportsConnectedData(toolId: string): toolId is ConnectedToolId {
  return (CONNECTED_TOOL_IDS as readonly string[]).includes(toolId);
}

/** Araç → gereken kanonik varlıklar (arayüz ve API için açıklama). */
export const CONNECTED_REQUIREMENTS: Record<ConnectedToolId, { entities: string[]; description: string }> = {
  receivables_risk: {
    entities: ["invoice", "payment", "customer"],
    description: "Fatura (tutar, vade), tahsilat (faturaya bağlı) ve müşteri kayıtları",
  },
  customer_churn: {
    entities: ["order", "customer"],
    description: "Satış siparişi (müşteri, tarih, tutar; yön 'purchase' olanlar hariç) ve müşteri kayıtları",
  },
  product_profitability: {
    entities: ["order_line", "order", "product"],
    description: "Sipariş satırları (ürün, miktar, satır tutarı, birim maliyet; maliyet yoksa üründen) ve ürün kayıtları",
  },
  inventory_health: {
    entities: ["inventory", "order_line", "order", "product"],
    description: "Stok bakiyesi, son 90 günün sipariş satırları (satış hızı) ve ürün (tedarik süresi, maliyet, fiyat) kayıtları",
  },
  supplier_concentration: {
    entities: ["order", "supplier"],
    description: "Satın alma siparişi (direction='purchase', tedarikçi, tutar) ve tedarikçi kayıtları",
  },
};

export interface ConnectedDataset {
  rows: Row[];
  sourceName: string;
  counts: Record<string, number>;
  configCount: number;
  notes: string[];
}

interface RecordRow {
  config_id: string;
  entity: string;
  external_id: string;
  data: { fields?: Record<string, unknown> };
  synced_at: string | Date;
  canonical_entity_id: string | null;
}

type Rec = { configId: string; externalId: string; fields: Record<string, unknown>; syncedAt: number };

const PURCHASE = new Set(["purchase", "buy", "inbound", "satin_alma", "satınalma", "satın alma", "alim", "alım"]);
const isPurchase = (f: Record<string, unknown>) => PURCHASE.has(str(f.direction).toLocaleLowerCase("tr-TR"));
const EXCLUDED_STATUS = new Set(["cancelled", "canceled", "void", "voided", "draft", "iptal", "taslak", "deleted"]);
const FAILED_PAYMENT = new Set(["failed", "cancelled", "canceled", "reversed", "refunded", "iptal", "başarısız", "basarisiz"]);
const SETTLED_INVOICE = new Set(["paid", "closed", "settled", "ödendi", "odendi", "kapandı", "kapandi"]);
const MAX_PER_ENTITY = 20_000;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const status = (f: Record<string, unknown>) => str(f.status).toLocaleLowerCase("tr-TR");

async function loadEntities(orgId: string, entities: string[]): Promise<Map<string, Rec[]>> {
  await migrate();
  const r = await getDb().query<RecordRow>(
    `SELECT r.config_id, r.entity, r.external_id, r.data, r.synced_at, l.canonical_entity_id
       FROM connector_records r
       LEFT JOIN canonical_entity_links l
         ON l.org_id = r.org_id AND l.source_config_id = r.config_id
        AND l.entity = r.entity AND l.source_external_id = r.external_id
      WHERE r.org_id = $1 AND r.entity = ANY($2)
      ORDER BY r.synced_at DESC
      LIMIT $3`,
    [orgId, entities, MAX_PER_ENTITY * entities.length]
  );
  // Kanonik kimlik başına en son senkronlanan kayıt (ORDER BY synced_at DESC → ilk görülen).
  const seen = new Set<string>();
  const out = new Map<string, Rec[]>(entities.map((e) => [e, []]));
  for (const row of r.rows) {
    const identity = row.canonical_entity_id ? `${row.entity}#${row.canonical_entity_id}` : `${row.entity}@${row.config_id}:${row.external_id}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    out.get(row.entity)?.push({
      configId: row.config_id,
      externalId: row.external_id,
      fields: row.data?.fields ?? {},
      syncedAt: new Date(row.synced_at).getTime(),
    });
  }
  return out;
}

function dominantCurrency(recs: Rec[]): { currency: string | null; excluded: number } {
  const counts = new Map<string, number>();
  for (const r of recs) {
    const c = str(r.fields.currency).toUpperCase();
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  if (counts.size <= 1) return { currency: [...counts.keys()][0] ?? null, excluded: 0 };
  const [currency] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const excluded = recs.filter((r) => {
    const c = str(r.fields.currency).toUpperCase();
    return c && c !== currency;
  }).length;
  return { currency, excluded };
}

/** Dış kimlik → değer; aynı konnektör öncelikli, yoksa kurumun diğer konnektörleri. */
class RefIndex<T> {
  private byScoped = new Map<string, T>();
  private byId = new Map<string, T[]>();
  add(configId: string, externalId: string, value: T) {
    this.byScoped.set(`${configId}:${externalId}`, value);
    this.byId.set(externalId, [...(this.byId.get(externalId) ?? []), value]);
  }
  get(configId: string, externalId: string): { value: T; ambiguous: boolean } | null {
    const scoped = this.byScoped.get(`${configId}:${externalId}`);
    if (scoped !== undefined) return { value: scoped, ambiguous: false };
    const any = this.byId.get(externalId);
    return any && any.length > 0 ? { value: any[0], ambiguous: any.length > 1 } : null;
  }
}

function customerNames(customers: Rec[]): RefIndex<string> {
  const idx = new RefIndex<string>();
  for (const c of customers) {
    const name = str(c.fields.name);
    if (name) idx.add(c.configId, c.externalId, name);
  }
  return idx;
}

export async function buildConnectedRows(orgId: string, toolId: string): Promise<ConnectedDataset | null> {
  if (!supportsConnectedData(toolId)) return null;
  const entities = CONNECTED_REQUIREMENTS[toolId].entities;
  const data = await loadEntities(orgId, entities);
  const notes: string[] = [];
  const configIds = new Set<string>();
  const counts: Record<string, number> = Object.fromEntries(entities.map((e) => [e, data.get(e)?.length ?? 0]));
  const names = customerNames(data.get("customer") ?? []);

  if (toolId === "receivables_risk") {
    const invoicesAll = (data.get("invoice") ?? []).filter((i) => !EXCLUDED_STATUS.has(status(i.fields)));
    if (invoicesAll.length === 0) return null;
    const { currency, excluded } = dominantCurrency(invoicesAll);
    if (excluded > 0) notes.push(`${excluded} fatura farklı para biriminde olduğu için dışlandı; yalnızca ${currency} işlendi.`);
    const invoices = invoicesAll.filter((i) => !currency || !str(i.fields.currency) || str(i.fields.currency).toUpperCase() === currency);
    // Tahsilatlar faturanın dış kimliğine (veya fatura numarasına) göre toplanır.
    const invoiceKeys = new Set(invoices.flatMap((i) => [i.externalId, str(i.fields.invoice_number)].filter(Boolean)));
    const paidByInvoice = new Map<string, number>();
    let unlinkedPayments = 0;
    for (const p of data.get("payment") ?? []) {
      if (FAILED_PAYMENT.has(status(p.fields))) continue;
      const amount = num(p.fields.amount);
      const invoiceId = str(p.fields.invoiceId);
      if (amount === null) continue;
      if (!invoiceId || !invoiceKeys.has(invoiceId)) { unlinkedPayments++; continue; }
      paidByInvoice.set(invoiceId, (paidByInvoice.get(invoiceId) ?? 0) + amount);
    }
    if (unlinkedPayments > 0) notes.push(`${unlinkedPayments} tahsilat bilinen bir faturaya bağlı olmadığı için alacaktan düşülemedi.`);
    let settledByStatus = 0;
    let ambiguous = 0;
    const rows: Row[] = invoices.map((i) => {
      configIds.add(i.configId);
      const customerId = str(i.fields.customerId);
      const amount = num(i.fields.amount);
      const number = str(i.fields.invoice_number);
      const paidSum = (paidByInvoice.get(i.externalId) ?? 0) + (number && number !== i.externalId ? paidByInvoice.get(number) ?? 0 : 0);
      let paid: number | null = paidByInvoice.has(i.externalId) || (number && paidByInvoice.has(number)) ? paidSum : null;
      if (paid === null && SETTLED_INVOICE.has(status(i.fields)) && amount !== null) {
        paid = amount;
        settledByStatus++;
      }
      const ref = customerId ? names.get(i.configId, customerId) : null;
      if (ref?.ambiguous) ambiguous++;
      return {
        customer: ref?.value ?? (customerId || null),
        invoice_id: str(i.fields.invoice_number) || i.externalId,
        amount,
        due_date: str(i.fields.due_date) || null,
        paid: paid ?? 0,
      };
    });
    if (ambiguous > 0) notes.push(`${ambiguous} fatura için müşteri kimliği birden çok konnektörde var; ilk eşleşen ad kullanıldı.`);
    if (settledByStatus > 0) notes.push(`${settledByStatus} fatura tahsilat kaydı olmadan 'ödendi' durumunda; tamamen tahsil edilmiş sayıldı.`);
    return { rows, sourceName: sourceLabel(counts, configIds.size), counts, configCount: configIds.size, notes };
  }

  // customer_churn
  if (toolId === "product_profitability" || toolId === "inventory_health") return buildProductRows(toolId, data, counts, notes);
  const allOrders = data.get("order") ?? [];
  if (toolId === "supplier_concentration") return buildSupplierRows(allOrders, data.get("supplier") ?? [], counts, notes);
  const ordersAll = allOrders.filter((o) => !EXCLUDED_STATUS.has(status(o.fields)) && !isPurchase(o.fields));
  if (allOrders.length - ordersAll.length > 0) {
    const purchases = allOrders.filter((o) => isPurchase(o.fields)).length;
    if (purchases > 0) notes.push(`${purchases} satın alma siparişi müşteri analizine dahil edilmedi.`);
  }
  if (ordersAll.length === 0) return null;
  const { currency, excluded } = dominantCurrency(ordersAll);
  if (excluded > 0) notes.push(`${excluded} sipariş farklı para biriminde olduğu için dışlandı; yalnızca ${currency} işlendi.`);
  const orders = ordersAll.filter((o) => !currency || !str(o.fields.currency) || str(o.fields.currency).toUpperCase() === currency);
  const rows: Row[] = orders.map((o) => {
    configIds.add(o.configId);
    const customerId = str(o.fields.customerId);
    return {
      customer: (customerId ? names.get(o.configId, customerId)?.value : undefined) ?? (customerId || null),
      order_date: str(o.fields.order_date) || null,
      amount: num(o.fields.total_amount),
    };
  });
  return { rows, sourceName: sourceLabel(counts, configIds.size), counts, configCount: configIds.size, notes };
}

function sourceLabel(counts: Record<string, number>, configs: number): string {
  const parts = Object.entries(counts).map(([e, n]) => `${n} ${e}`).join(", ");
  return `Bağlı veri (${configs} konnektör): ${parts}`.slice(0, 200);
}

function buildSupplierRows(orders: Rec[], suppliers: Rec[], counts: Record<string, number>, notes: string[]): ConnectedDataset | null {
  const purchases = orders.filter((o) => isPurchase(o.fields) && !EXCLUDED_STATUS.has(status(o.fields)));
  const undirected = orders.filter((o) => !str(o.fields.direction)).length;
  if (undirected > 0) notes.push(`${undirected} siparişte 'direction' boş olduğu için satın alma sayılmadı (yön alanını eşleyin).`);
  if (purchases.length === 0) return null;
  const { currency, excluded } = dominantCurrency(purchases);
  if (excluded > 0) notes.push(`${excluded} satın alma farklı para biriminde olduğu için dışlandı; yalnızca ${currency} işlendi.`);
  const names = new RefIndex<string>();
  for (const sp of suppliers) {
    const n = str(sp.fields.name);
    if (n) names.add(sp.configId, sp.externalId, n);
  }
  const configs = new Set<string>();
  let missingSupplier = 0;
  const rows: Row[] = [];
  for (const o of purchases.filter((x) => !currency || !str(x.fields.currency) || str(x.fields.currency).toUpperCase() === currency)) {
    configs.add(o.configId);
    const id = str(o.fields.supplierId);
    if (!id) { missingSupplier++; continue; }
    rows.push({ supplier: names.get(o.configId, id)?.value ?? id, item: null, spend: num(o.fields.total_amount) });
  }
  if (missingSupplier > 0) notes.push(`${missingSupplier} satın alma siparişinde tedarikçi yok; analize alınmadı.`);
  if (rows.length === 0) return null;
  return { rows, sourceName: sourceLabel(counts, configs.size), counts, configCount: configs.size, notes };
}

const DAY = 86_400_000;
const parseDay = (v: unknown) => {
  const t = Date.parse(str(v));
  return Number.isFinite(t) ? t : null;
};

function buildProductRows(toolId: "product_profitability" | "inventory_health", data: Map<string, Rec[]>, counts: Record<string, number>, notes: string[]): ConnectedDataset | null {
  const products = new Map<string, { name: string; cost: number | null; price: number | null; lead: number | null }>();
  for (const p of data.get("product") ?? []) {
    products.set(p.externalId, { name: str(p.fields.name) || p.externalId, cost: num(p.fields.unit_cost), price: num(p.fields.price), lead: num(p.fields.lead_time_days) });
  }
  const badOrders = new Set((data.get("order") ?? []).filter((o) => EXCLUDED_STATUS.has(status(o.fields))).map((o) => o.externalId));
  const linesAll = (data.get("order_line") ?? []).filter((l) => !EXCLUDED_STATUS.has(status(l.fields)) && !badOrders.has(str(l.fields.orderId)));
  const { currency, excluded } = dominantCurrency(linesAll);
  if (excluded > 0) notes.push(`${excluded} sipariş satırı farklı para biriminde olduğu için dışlandı; yalnızca ${currency} işlendi.`);
  const lines = linesAll.filter((l) => !currency || !str(l.fields.currency) || str(l.fields.currency).toUpperCase() === currency);
  const configs = new Set(lines.map((l) => l.configId));

  if (toolId === "product_profitability") {
    if (lines.length === 0) return null;
    const agg = new Map<string, { revenue: number; cost: number; qty: number; costKnownQty: number; qtyTotal: number }>();
    for (const l of lines) {
      const pid = str(l.fields.productId);
      const qty = num(l.fields.quantity);
      const amount = num(l.fields.line_amount);
      if (!pid || amount === null) continue;
      const unitCost = num(l.fields.unit_cost) ?? products.get(pid)?.cost ?? null;
      const a = agg.get(pid) ?? { revenue: 0, cost: 0, qty: 0, costKnownQty: 0, qtyTotal: 0 };
      a.revenue += amount;
      a.qtyTotal += qty ?? 0;
      if (unitCost !== null && qty !== null) { a.cost += unitCost * qty; a.costKnownQty += qty; }
      a.qty += qty ?? 0;
      agg.set(pid, a);
    }
    const rows: Row[] = [];
    let noCost = 0;
    for (const [pid, a] of agg) {
      // Maliyet yalnızca satırların tamamında biliniyorsa kullanılır; kısmi maliyetle kâr uydurulmaz.
      if (a.qtyTotal === 0 || a.costKnownQty < a.qtyTotal) { noCost++; continue; }
      rows.push({ product: products.get(pid)?.name ?? pid, revenue: a.revenue, variable_cost: a.cost, quantity: a.qty });
    }
    if (noCost > 0) notes.push(`${noCost} ürün için birim maliyet bilinmediğinden kârlılığa alınmadı (satırda veya üründe unit_cost eşleyin).`);
    if (rows.length === 0) return null;
    return { rows, sourceName: sourceLabel(counts, configs.size), counts, configCount: configs.size, notes };
  }

  // inventory_health: stok bakiyesi (depolar toplanır) + son 90 günlük satış hızı
  const now = Date.now();
  const windowStart = now - 90 * DAY;
  const sold = new Map<string, number>();
  let firstSale = now;
  for (const l of lines) {
    const t = parseDay(l.fields.order_date);
    const qty = num(l.fields.quantity);
    const pid = str(l.fields.productId);
    if (t === null || qty === null || !pid || t < windowStart || t > now) continue;
    sold.set(pid, (sold.get(pid) ?? 0) + qty);
    firstSale = Math.min(firstSale, t);
  }
  const span = Math.max(30, Math.min(90, Math.ceil((now - firstSale) / DAY)));
  const stock = new Map<string, number>();
  for (const inv of data.get("inventory") ?? []) {
    const pid = str(inv.fields.productId);
    const q = num(inv.fields.quantity);
    if (!pid || q === null) continue;
    stock.set(pid, (stock.get(pid) ?? 0) + q);
    configs.add(inv.configId);
  }
  if (stock.size === 0) return null;
  let noLead = 0, noCost = 0, noSales = 0;
  const rows: Row[] = [];
  for (const [pid, onHand] of stock) {
    const pr = products.get(pid);
    const unitSold = sold.get(pid) ?? 0;
    if (!pr || pr.lead === null) { noLead++; continue; }
    if (pr.cost === null) { noCost++; continue; }
    if (unitSold <= 0) { noSales++; }
    rows.push({ sku: pr.name, on_hand: onHand, avg_daily_sales: unitSold / span, lead_time_days: pr.lead, unit_cost: pr.cost, unit_price: pr.price });
  }
  if (noLead > 0) notes.push(`${noLead} ürün için tedarik süresi (lead_time_days) bilinmediğinden stok analizine alınmadı.`);
  if (noCost > 0) notes.push(`${noCost} ürün için birim maliyet bilinmediğinden stok analizine alınmadı.`);
  if (noSales > 0) notes.push(`${noSales} üründe son ${span} günde satış satırı yok; satışı sıfır görünüyor (satış satırı konnektörünü kontrol edin).`);
  notes.push(`Satış hızı son ${span} günün sipariş satırlarından hesaplandı.`);
  if (rows.length === 0) return null;
  return { rows, sourceName: sourceLabel(counts, configs.size), counts, configCount: configs.size, notes };
}
