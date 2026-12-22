import { getDb, migrate } from "@/lib/db/client";
import type { Row, ToolResult } from "./tools";
import { FxConverter, type FxMeta, type FxSummary } from "@/lib/fx/converter";
import { roundMoney } from "@/lib/fx/service";
import { buildOperationalRows, isOpsTool, OPS_REQUIREMENTS, OPS_TOOL_IDS } from "./connected-data-ops";
import { EXCLUDED_STATUS, num, parseDay, status, str, type Rec } from "./connected-util";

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

const COMMERCIAL_TOOL_IDS = ["receivables_risk", "customer_churn", "supplier_concentration", "product_profitability", "inventory_health"] as const;
export const CONNECTED_TOOL_IDS = [...COMMERCIAL_TOOL_IDS, ...OPS_TOOL_IDS] as const;
export type ConnectedToolId = (typeof CONNECTED_TOOL_IDS)[number];

export function supportsConnectedData(toolId: string): toolId is ConnectedToolId {
  return (CONNECTED_TOOL_IDS as readonly string[]).includes(toolId);
}

/** Araç → gereken kanonik varlıklar (arayüz ve API için açıklama). */
export const CONNECTED_REQUIREMENTS: Record<ConnectedToolId, { entities: readonly string[]; description: string }> = {
  ...OPS_REQUIREMENTS,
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
  /** Girdinin kanıtı: kur dönüşümü özeti (kaynak, bülten tarihleri, kurlar, dışlananlar). */
  provenance?: { fx?: FxSummary };
}

interface RecordRow {
  config_id: string;
  entity: string;
  external_id: string;
  data: { fields?: Record<string, unknown> };
  synced_at: string | Date;
  canonical_entity_id: string | null;
}

const PURCHASE = new Set(["purchase", "buy", "inbound", "satin_alma", "satınalma", "satın alma", "alim", "alım"]);
const isPurchase = (f: Record<string, unknown>) => PURCHASE.has(str(f.direction).toLocaleLowerCase("tr-TR"));
const FAILED_PAYMENT = new Set(["failed", "cancelled", "canceled", "reversed", "refunded", "iptal", "başarısız", "basarisiz"]);
const SETTLED_INVOICE = new Set(["paid", "closed", "settled", "ödendi", "odendi", "kapandı", "kapandi"]);
const MAX_PER_ENTITY = 20_000;


async function loadEntities(orgId: string, entities: string[]): Promise<Map<string, Rec[]>> {
  await migrate();
  // Sınır TÜR BAŞINA uygulanır: yüz binlerce satış satırı, ürün/stok kayıtlarını sonuçtan düşürmesin.
  const rows: RecordRow[] = [];
  for (const entity of entities) {
    const r = await getDb().query<RecordRow>(
      `SELECT r.config_id, r.entity, r.external_id, r.data, r.synced_at, l.canonical_entity_id
         FROM connector_records r
         LEFT JOIN canonical_entity_links l
           ON l.org_id = r.org_id AND l.source_config_id = r.config_id
          AND l.entity = r.entity AND l.source_external_id = r.external_id
        WHERE r.org_id = $1 AND r.entity = $2
        ORDER BY r.synced_at DESC
        LIMIT $3`,
      [orgId, entity, MAX_PER_ENTITY * entities.length]
    );
    rows.push(...r.rows);
  }
  // Kanonik kimlik başına en son senkronlanan kayıt (ORDER BY synced_at DESC → ilk görülen).
  const seen = new Set<string>();
  const out = new Map<string, Rec[]>(entities.map((e) => [e, []]));
  for (const row of rows) {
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

type Data = Map<string, Rec[]>;
type Ctx = { notes: string[]; counts: Record<string, number>; fx: FxConverter };

export async function buildConnectedRows(orgId: string, toolId: string): Promise<ConnectedDataset | null> {
  if (!supportsConnectedData(toolId)) return null;
  const entities = [...CONNECTED_REQUIREMENTS[toolId].entities];
  const data = await loadEntities(orgId, entities);
  const notes: string[] = [];
  const counts: Record<string, number> = Object.fromEntries(entities.map((e) => [e, data.get(e)?.length ?? 0]));
  const fx = await FxConverter.create(orgId, notes);
  const ctx: Ctx = { notes, counts, fx };
  let ds: ConnectedDataset | null;
  if (isOpsTool(toolId)) ds = await buildOperationalRows(toolId, data, { notes, counts, sourceLabel, fx });
  else if (toolId === "receivables_risk") ds = await buildReceivables(data, ctx);
  else if (toolId === "customer_churn") ds = await buildChurn(data, ctx);
  else if (toolId === "supplier_concentration") ds = await buildSupplierRows(data, ctx);
  else ds = await buildProductRows(toolId as "product_profitability" | "inventory_health", data, ctx);
  if (!ds) return null;
  fx.flushNotes();
  const fxSummary = fx.summary();
  return fxSummary ? { ...ds, provenance: { fx: fxSummary } } : ds;
}

function sourceLabel(counts: Record<string, number>, configs: number): string {
  const parts = Object.entries(counts).map(([e, n]) => `${n} ${e}`).join(", ");
  return `Bağlı veri (${configs} konnektör): ${parts}`.slice(0, 200);
}

const fxMeta = (r: Rec) => r.fields.__fx as FxMeta | undefined;
const dateOr = (...v: unknown[]) => v.map((x) => str(x)).find((x) => x) ?? null;

async function buildReceivables(data: Data, ctx: Ctx): Promise<ConnectedDataset | null> {
  const names = customerNames(data.get("customer") ?? []);
  const invoicesAll = (data.get("invoice") ?? []).filter((i) => !EXCLUDED_STATUS.has(status(i.fields)));
  if (invoicesAll.length === 0) return null;
  // Tahsilat, faturanın KENDİ para biriminde düşülür (farklı para birimli tahsilat eşlenmez).
  const invoiceCurrency = new Map<string, string>();
  for (const i of invoicesAll) for (const k of [i.externalId, str(i.fields.invoice_number)].filter(Boolean)) invoiceCurrency.set(k, str(i.fields.currency).toUpperCase());
  const paidOrig = new Map<string, number>();
  let unlinked = 0;
  let mismatched = 0;
  for (const p of data.get("payment") ?? []) {
    if (FAILED_PAYMENT.has(status(p.fields))) continue;
    const amount = num(p.fields.amount);
    const invoiceId = str(p.fields.invoiceId);
    if (amount === null) continue;
    if (!invoiceId || !invoiceCurrency.has(invoiceId)) { unlinked++; continue; }
    const pc = str(p.fields.currency).toUpperCase();
    const ic = invoiceCurrency.get(invoiceId) ?? "";
    if (pc && ic && pc !== ic) { mismatched++; continue; }
    paidOrig.set(invoiceId, (paidOrig.get(invoiceId) ?? 0) + amount);
  }
  if (unlinked > 0) ctx.notes.push(`${unlinked} tahsilat bilinen bir faturaya bağlı olmadığı için alacaktan düşülemedi.`);
  if (mismatched > 0) ctx.notes.push(`${mismatched} tahsilat faturadan farklı para biriminde olduğu için alacaktan düşülmedi (aynı para biriminde tahsilat kaydı gerekir).`);

  const invoices = await ctx.fx.convertRecs(invoicesAll, { label: "fatura", dateOf: (r) => dateOr(r.fields.invoice_date, r.fields.due_date), amountFields: ["amount"] });
  const configs = new Set<string>();
  let settledByStatus = 0;
  let ambiguous = 0;
  const rows: Row[] = invoices.map((i) => {
    configs.add(i.configId);
    const customerId = str(i.fields.customerId);
    const amount = num(i.fields.amount);
    const origAmount = fxMeta(i)?.original.amount ?? amount;
    const number = str(i.fields.invoice_number);
    const sum = (paidOrig.get(i.externalId) ?? 0) + (number && number !== i.externalId ? paidOrig.get(number) ?? 0 : 0);
    const hasPayment = paidOrig.has(i.externalId) || (number && paidOrig.has(number));
    let paid: number | null = null;
    if (hasPayment) {
      // Dönüştürülen faturada ödenen ORAN korunur (kur farkı yapay kalıntı üretmez).
      paid = fxMeta(i) && origAmount && amount !== null ? roundMoney(amount * (sum / origAmount)) : sum;
    } else if (SETTLED_INVOICE.has(status(i.fields)) && amount !== null) {
      paid = amount;
      settledByStatus++;
    }
    const ref = customerId ? names.get(i.configId, customerId) : null;
    if (ref?.ambiguous) ambiguous++;
    return { customer: ref?.value ?? (customerId || null), invoice_id: number || i.externalId, amount, due_date: str(i.fields.due_date) || null, paid: paid ?? 0 };
  });
  if (ambiguous > 0) ctx.notes.push(`${ambiguous} fatura için müşteri kimliği birden çok konnektörde var; ilk eşleşen ad kullanıldı.`);
  if (settledByStatus > 0) ctx.notes.push(`${settledByStatus} fatura tahsilat kaydı olmadan 'ödendi' durumunda; tamamen tahsil edilmiş sayıldı.`);
  if (rows.length === 0) return null;
  return { rows, sourceName: sourceLabel(ctx.counts, configs.size), counts: ctx.counts, configCount: configs.size, notes: ctx.notes };
}

async function buildChurn(data: Data, ctx: Ctx): Promise<ConnectedDataset | null> {
  const names = customerNames(data.get("customer") ?? []);
  const allOrders = data.get("order") ?? [];
  const ordersAll = allOrders.filter((o) => !EXCLUDED_STATUS.has(status(o.fields)) && !isPurchase(o.fields));
  const purchases = allOrders.filter((o) => isPurchase(o.fields)).length;
  if (purchases > 0) ctx.notes.push(`${purchases} satın alma siparişi müşteri analizine dahil edilmedi.`);
  if (ordersAll.length === 0) return null;
  const orders = await ctx.fx.convertRecs(ordersAll, { label: "sipariş", dateOf: (r) => str(r.fields.order_date), amountFields: ["total_amount"] });
  const configs = new Set<string>();
  const rows: Row[] = orders.map((o) => {
    configs.add(o.configId);
    const customerId = str(o.fields.customerId);
    return { customer: (customerId ? names.get(o.configId, customerId)?.value : undefined) ?? (customerId || null), order_date: str(o.fields.order_date) || null, amount: num(o.fields.total_amount) };
  });
  if (rows.length === 0) return null;
  return { rows, sourceName: sourceLabel(ctx.counts, configs.size), counts: ctx.counts, configCount: configs.size, notes: ctx.notes };
}

async function buildSupplierRows(data: Data, ctx: Ctx): Promise<ConnectedDataset | null> {
  const orders = data.get("order") ?? [];
  const purchasesAll = orders.filter((o) => isPurchase(o.fields) && !EXCLUDED_STATUS.has(status(o.fields)));
  const undirected = orders.filter((o) => !str(o.fields.direction)).length;
  if (undirected > 0) ctx.notes.push(`${undirected} siparişte 'direction' boş olduğu için satın alma sayılmadı (yön alanını eşleyin).`);
  if (purchasesAll.length === 0) return null;
  const purchases = await ctx.fx.convertRecs(purchasesAll, { label: "satın alma", dateOf: (r) => str(r.fields.order_date), amountFields: ["total_amount"] });
  const names = new RefIndex<string>();
  for (const sp of data.get("supplier") ?? []) {
    const n = str(sp.fields.name);
    if (n) names.add(sp.configId, sp.externalId, n);
  }
  const configs = new Set<string>();
  let missingSupplier = 0;
  const rows: Row[] = [];
  for (const o of purchases) {
    configs.add(o.configId);
    const id = str(o.fields.supplierId);
    if (!id) { missingSupplier++; continue; }
    rows.push({ supplier: names.get(o.configId, id)?.value ?? id, item: null, spend: num(o.fields.total_amount) });
  }
  if (missingSupplier > 0) ctx.notes.push(`${missingSupplier} satın alma siparişinde tedarikçi yok; analize alınmadı.`);
  if (rows.length === 0) return null;
  return { rows, sourceName: sourceLabel(ctx.counts, configs.size), counts: ctx.counts, configCount: configs.size, notes: ctx.notes };
}

const DAY = 86_400_000;

async function buildProductRows(toolId: "product_profitability" | "inventory_health", data: Data, ctx: Ctx): Promise<ConnectedDataset | null> {
  const { notes, counts, fx } = ctx;
  const products = new Map<string, { name: string; cost: number | null; price: number | null; lead: number | null; currency: string }>();
  for (const p of data.get("product") ?? []) {
    products.set(p.externalId, { name: str(p.fields.name) || p.externalId, cost: num(p.fields.unit_cost), price: num(p.fields.price), lead: num(p.fields.lead_time_days), currency: str(p.fields.currency).toUpperCase() || fx.baseCurrency });
  }
  const badOrders = new Set((data.get("order") ?? []).filter((o) => EXCLUDED_STATUS.has(status(o.fields))).map((o) => o.externalId));
  const linesAll = (data.get("order_line") ?? []).filter((l) => !EXCLUDED_STATUS.has(status(l.fields)) && !badOrders.has(str(l.fields.orderId)));
  const lines = await fx.convertRecs(linesAll, { label: "sipariş satırı", dateOf: (r) => str(r.fields.order_date), amountFields: ["line_amount", "unit_cost"] });
  const configs = new Set(lines.map((l) => l.configId));

  if (toolId === "product_profitability") {
    if (lines.length === 0) return null;
    const agg = new Map<string, { revenue: number; cost: number; qty: number; costKnownQty: number; qtyTotal: number }>();
    for (const l of lines) {
      const pid = str(l.fields.productId);
      const qty = num(l.fields.quantity);
      const amount = num(l.fields.line_amount);
      if (!pid || amount === null) continue;
      let unitCost = num(l.fields.unit_cost);
      const pr = products.get(pid);
      if (unitCost === null && pr?.cost != null) {
        // Ürün kartındaki maliyet, satırın işlem tarihindeki kurla dönüştürülür.
        unitCost = pr.currency === fx.baseCurrency ? pr.cost : await fx.convertValue(pr.cost, pr.currency, str(l.fields.order_date).slice(0, 10), "ürün maliyeti");
      }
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
      rows.push({ product: products.get(pid)?.name ?? pid, revenue: roundMoney(a.revenue), variable_cost: roundMoney(a.cost), quantity: a.qty });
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
  const today = new Date().toISOString().slice(0, 10);
  let noLead = 0, noCost = 0, noSales = 0;
  const rows: Row[] = [];
  for (const [pid, onHand] of stock) {
    const pr = products.get(pid);
    const unitSold = sold.get(pid) ?? 0;
    if (!pr || pr.lead === null) { noLead++; continue; }
    if (pr.cost === null) { noCost++; continue; }
    // Stok değerleme bugünün durumudur: ürün maliyeti/fiyatı güncel kurla (bugün itibarıyla) dönüştürülür.
    const cost = pr.currency === fx.baseCurrency ? pr.cost : await fx.convertValue(pr.cost, pr.currency, today, "ürün maliyeti");
    const price = pr.price === null ? null : pr.currency === fx.baseCurrency ? pr.price : await fx.convertValue(pr.price, pr.currency, today, "ürün fiyatı");
    if (cost === null) { noCost++; continue; }
    if (unitSold <= 0) noSales++;
    rows.push({ sku: pr.name, on_hand: onHand, avg_daily_sales: unitSold / span, lead_time_days: pr.lead, unit_cost: cost, unit_price: price });
  }
  if (noLead > 0) notes.push(`${noLead} ürün için tedarik süresi (lead_time_days) bilinmediğinden stok analizine alınmadı.`);
  if (noCost > 0) notes.push(`${noCost} ürün için birim maliyet bilinmediğinden stok analizine alınmadı.`);
  if (noSales > 0) notes.push(`${noSales} üründe son ${span} günde satış satırı yok; satışı sıfır görünüyor (satış satırı konnektörünü kontrol edin).`);
  notes.push(`Satış hızı son ${span} günün sipariş satırlarından hesaplandı.`);
  if (rows.length === 0) return null;
  return { rows, sourceName: sourceLabel(counts, configs.size), counts, configCount: configs.size, notes };
}

/** Bağlı veri dönüşüm notlarını ve kur kanıtını araç sonucuna ekler. */
export function withDatasetEvidence(result: ToolResult, dataset: ConnectedDataset): ToolResult {
  return {
    ...result,
    issues: dataset.notes.length > 0 ? [...dataset.notes, ...result.issues] : result.issues,
    ...(dataset.provenance ? { provenance: { ...(result.provenance ?? {}), ...dataset.provenance } } : {}),
  };
}
