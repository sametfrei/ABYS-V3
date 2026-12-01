import type { ConnectedDataset } from "./connected-data";
import { CLOSED_PROJECT, EXCLUDED_STATUS, isoDay, num, parseDay, status, str, weekStart, type Rec } from "./connected-util";
import type { Row } from "./tools";
import type { FxConverter } from "@/lib/fx/converter";

/**
 * Operasyonel / planlama araçları için bağlı veri oluşturucuları. Her oluşturucu:
 * - yalnızca verilen kurumun kayıtlarını (çağıran yükler) kullanır,
 * - gereken alanı olmayan kaydı uydurma değerle doldurmaz; saymayıp bildirir,
 * - yeterli kayıt yoksa null döner (çağıran 422 + gereken veri açıklaması verir).
 */

export const OPS_REQUIREMENTS = {
  production_efficiency: { entities: ["production_run"], description: "Üretim çalışmaları: hat, planlı süre, duruş, ideal çevrim, toplam ve sağlam adet (production_run)" },
  capacity_utilization: { entities: ["resource_usage"], description: "Günlük kapasite ve kullanım (resource_usage: tarih, kapasite, kullanılan; isteğe bağlı gelir)" },
  delivery_reliability: { entities: ["shipment"], description: "Sevkiyatlar: söz verilen ve gerçekleşen teslim tarihi (shipment; açık sevkiyat sayılmaz)" },
  demand_forecast: { entities: ["order"], description: "Satış siparişleri (order: tarih, tutar; direction='purchase' hariç); haftalık toplanır" },
  project_variance: { entities: ["project"], description: "Projeler: bütçe, gerçekleşen maliyet, tamamlanma %, planlanan/tahmini bitiş (project)" },
  workforce_turnover: { entities: ["employee"], description: "Çalışanlar: işe giriş ve ayrılış tarihi (employee.hire_date / termination_date); kişisel ad kullanılmaz, sicil kodu kullanılır" },
  cost_pass_through: { entities: ["price_history"], description: "Ürün/grup için dönemsel birim maliyet ve satış fiyatı (price_history)" },
  asset_reliability: { entities: ["asset_failure"], description: "Ekipman arızaları: başlangıç, onarım bitişi, neden (asset_failure)" },
  cash_flow_runway: { entities: ["cash_movement", "account"], description: "Nakit hareketleri: tarih, yön (inflow/outflow), tutar (cash_movement); açılış nakdi için nakit/banka türünde hesap bakiyesi (account)" },
  shift_coverage: { entities: ["shift"], description: "Vardiyalar: gereken ve planlanan personel (shift)" },
  metric_anomaly: { entities: ["measurement"], description: "Zaman damgalı sayısal ölçümler (measurement: gösterge, zaman, değer); gösterge başına en az 8 gözlem" },
  water_balance: { entities: ["zone_balance"], description: "Bölge (DMA) bazında sisteme giren ve faturalanan su hacmi (zone_balance); bölge başına son dönem kullanılır" },
} as const;

export type OpsToolId = keyof typeof OPS_REQUIREMENTS;
export const OPS_TOOL_IDS = Object.keys(OPS_REQUIREMENTS) as OpsToolId[];
export const isOpsTool = (id: string): id is OpsToolId => id in OPS_REQUIREMENTS;

type Data = Map<string, Rec[]>;
type Ctx = { notes: string[]; counts: Record<string, number>; sourceLabel: (counts: Record<string, number>, configs: number) => string; fx: FxConverter };

const done = (ctx: Ctx, rows: Row[], configs: Set<string>): ConnectedDataset | null =>
  rows.length === 0
    ? null
    : { rows, sourceName: ctx.sourceLabel(ctx.counts, configs.size), counts: ctx.counts, configCount: configs.size, notes: ctx.notes };

const today = () => new Date().toISOString().slice(0, 10);

function requireFields(recs: Rec[], fields: string[], label: string, ctx: Ctx): Rec[] {
  const ok = recs.filter((r) => fields.every((f) => r.fields[f] !== null && r.fields[f] !== undefined && str(r.fields[f]) !== ""));
  if (ok.length < recs.length) ctx.notes.push(`${recs.length - ok.length} ${label} gerekli alan (${fields.join(", ")}) eksik olduğu için analize alınmadı.`);
  return ok;
}

export async function buildOperationalRows(toolId: OpsToolId, data: Data, ctx: Ctx): Promise<ConnectedDataset | null> {
  const get = (e: string) => data.get(e) ?? [];
  const configs = new Set<string>();
  const track = (recs: Rec[]) => recs.forEach((r) => configs.add(r.configId));

  switch (toolId) {
    case "production_efficiency": {
      const recs = requireFields(get("production_run"), ["line", "planned_minutes", "downtime_minutes", "ideal_cycle_seconds", "total_units", "good_units"], "üretim kaydında", ctx);
      track(recs);
      return done(ctx, recs.map((r) => ({ line: str(r.fields.line), planned_minutes: num(r.fields.planned_minutes), downtime_minutes: num(r.fields.downtime_minutes), ideal_cycle_seconds: num(r.fields.ideal_cycle_seconds), total_units: num(r.fields.total_units), good_units: num(r.fields.good_units) })), configs);
    }
    case "capacity_utilization": {
      const recs = await ctx.fx.convertRecs(requireFields(get("resource_usage"), ["usage_date", "capacity", "used"], "kapasite kaydında", ctx), { label: "kapasite kaydı", dateOf: (r) => str(r.fields.usage_date), amountFields: ["revenue"] });
      track(recs);
      return done(ctx, recs.map((r) => ({ date: str(r.fields.usage_date), capacity: num(r.fields.capacity), used: num(r.fields.used), revenue: num(r.fields.revenue) })), configs);
    }
    case "delivery_reliability": {
      const all = get("shipment").filter((s) => !EXCLUDED_STATUS.has(status(s.fields)));
      const open = all.filter((s) => !str(s.fields.delivered_date)).length;
      if (open > 0) ctx.notes.push(`${open} sevkiyat henüz teslim edilmediği için güvenilirlik hesabına alınmadı.`);
      const recs = requireFields(all.filter((s) => str(s.fields.delivered_date)), ["promised_date"], "sevkiyatta", ctx);
      track(recs);
      return done(ctx, recs.map((r) => ({ order_id: str(r.fields.orderId) || r.externalId, promised_date: str(r.fields.promised_date), delivered_date: str(r.fields.delivered_date), carrier: str(r.fields.carrier) || null })), configs);
    }
    case "demand_forecast": {
      const orders = await ctx.fx.convertRecs(
        get("order").filter((o) => !EXCLUDED_STATUS.has(status(o.fields)) && !["purchase", "satın alma", "satin_alma"].includes(str(o.fields.direction).toLocaleLowerCase("tr-TR"))),
        { label: "sipariş", dateOf: (r) => str(r.fields.order_date), amountFields: ["total_amount"] });
      const weeks = new Map<number, number>();
      let undated = 0;
      const thisWeek = weekStart(Date.now());
      let partial = 0;
      for (const o of orders) {
        const t = parseDay(o.fields.order_date);
        const amount = num(o.fields.total_amount);
        if (t === null || amount === null) { undated++; continue; }
        const w = weekStart(t);
        if (w >= thisWeek) { partial++; continue; }
        weeks.set(w, (weeks.get(w) ?? 0) + amount);
        configs.add(o.configId);
      }
      if (undated > 0) ctx.notes.push(`${undated} siparişte tarih veya tutar eksik olduğu için talebe alınmadı.`);
      if (partial > 0) ctx.notes.push(`${partial} sipariş içinde bulunulan (tamamlanmamış) haftaya ait olduğu için tahmine alınmadı.`);
      return done(ctx, [...weeks].sort((a, b) => a[0] - b[0]).map(([w, value]) => ({ date: isoDay(w), value })), configs);
    }
    case "project_variance": {
      const active = get("project").filter((p) => !CLOSED_PROJECT.has(status(p.fields)));
      const closed = get("project").length - active.length;
      if (closed > 0) ctx.notes.push(`${closed} tamamlanmış/iptal proje sapma analizine alınmadı.`);
      const recs = await ctx.fx.convertRecs(requireFields(active, ["budget", "actual_cost", "progress_pct", "end_date"], "projede", ctx), { label: "proje", dateOf: (r) => str(r.fields.start_date) || str(r.fields.end_date), amountFields: ["budget", "actual_cost"] });
      if (recs.some((r) => r.fields.__fx)) ctx.notes.push("Yabancı para birimli projelerde bütçe ve gerçekleşen maliyet toplulaştırılmış olduğundan işlem tarihi bilinmez; proje başlangıç tarihindeki kurla dönüştürüldü (yaklaşık).");
      track(recs);
      return done(ctx, recs.map((r) => ({ project: str(r.fields.name) || r.externalId, budget: num(r.fields.budget), actual_cost: num(r.fields.actual_cost), progress_pct: num(r.fields.progress_pct), planned_end: str(r.fields.end_date), forecast_end: str(r.fields.forecast_end) || null, planned_start: str(r.fields.start_date) || null })), configs);
    }
    case "workforce_turnover": {
      const recs = requireFields(get("employee"), ["hire_date"], "çalışan kaydında", ctx);
      track(recs);
      // Kişisel veri: ad/e-posta kullanılmaz, yalnızca dış sicil kimliği.
      return done(ctx, recs.map((r) => ({ employee: r.externalId, unit: str(r.fields.department) || null, start_date: str(r.fields.hire_date), end_date: str(r.fields.termination_date) || null })), configs);
    }
    case "cost_pass_through": {
      const recs = await ctx.fx.convertRecs(requireFields(get("price_history"), ["product", "period", "unit_cost", "unit_price"], "fiyat/maliyet kaydında", ctx), { label: "fiyat/maliyet kaydı", dateOf: (r) => str(r.fields.period), amountFields: ["unit_cost", "unit_price"] });
      track(recs);
      return done(ctx, recs.map((r) => ({ product: str(r.fields.product), period: str(r.fields.period), unit_cost: num(r.fields.unit_cost), unit_price: num(r.fields.unit_price) })), configs);
    }
    case "asset_reliability": {
      const recs = requireFields(get("asset_failure"), ["asset", "failure_start", "failure_end"], "arıza kaydında", ctx);
      track(recs);
      return done(ctx, recs.map((r) => ({ asset: str(r.fields.asset), failure_start: str(r.fields.failure_start), failure_end: str(r.fields.failure_end), cause: str(r.fields.cause) || null })), configs);
    }
    case "cash_flow_runway": {
      const moves = await ctx.fx.convertRecs(requireFields(get("cash_movement"), ["movement_date", "direction", "amount"], "nakit hareketinde", ctx), { label: "nakit hareketi", dateOf: (r) => str(r.fields.movement_date), amountFields: ["amount"] });
      const IN = new Set(["inflow", "in", "giris", "giriş", "tahsilat", "credit"]);
      const OUT = new Set(["outflow", "out", "cikis", "çıkış", "odeme", "ödeme", "debit"]);
      const weeks = new Map<number, { inflow: number; outflow: number }>();
      let unknown = 0;
      for (const m of moves) {
        const t = parseDay(m.fields.movement_date);
        const amount = num(m.fields.amount);
        const dir = str(m.fields.direction).toLocaleLowerCase("tr-TR");
        if (t === null || amount === null || (!IN.has(dir) && !OUT.has(dir))) { unknown++; continue; }
        const w = weekStart(t);
        const b = weeks.get(w) ?? { inflow: 0, outflow: 0 };
        if (IN.has(dir)) b.inflow += Math.abs(amount); else b.outflow += Math.abs(amount);
        weeks.set(w, b);
        configs.add(m.configId);
      }
      if (unknown > 0) ctx.notes.push(`${unknown} nakit hareketinde yön 'inflow/outflow' olarak tanınmadığı veya tarih/tutar geçersiz olduğu için alınmadı.`);
      const cashAccounts = await ctx.fx.convertRecs(get("account").filter((a) => /cash|bank|kasa|banka/i.test(str(a.fields.type))), { label: "hesap bakiyesi", dateOf: () => today(), amountFields: ["balance"] });
      const opening = cashAccounts.map((a) => num(a.fields.balance)).filter((v): v is number => v !== null);
      const sorted = [...weeks].sort((a, b) => a[0] - b[0]);
      const rows: Row[] = sorted.map(([w, v], i) => ({ date: isoDay(w), inflow: v.inflow, outflow: v.outflow, opening_cash: i === 0 && opening.length > 0 ? opening.reduce((x, y) => x + y, 0) : null }));
      if (opening.length === 0 && rows.length > 0) ctx.notes.push("Nakit/banka türünde hesap bakiyesi bulunamadığı için açılış nakdi 0 kabul edildi; account kaydı (type: cash/bank, balance) ekleyin.");
      return done(ctx, rows, configs);
    }
    case "shift_coverage": {
      const recs = await ctx.fx.convertRecs(requireFields(get("shift"), ["slot", "required_staff", "scheduled_staff"], "vardiyada", ctx), { label: "vardiya", dateOf: () => today(), amountFields: ["hourly_cost"] });
      track(recs);
      return done(ctx, recs.map((r) => ({ slot: str(r.fields.slot), location: str(r.fields.location) || null, required_staff: num(r.fields.required_staff), scheduled_staff: num(r.fields.scheduled_staff), slot_hours: num(r.fields.slot_hours), hourly_cost: num(r.fields.hourly_cost) })), configs);
    }
    case "metric_anomaly": {
      const recs = requireFields(get("measurement"), ["metric", "observed_at", "value"], "ölçümde", ctx);
      track(recs);
      return done(ctx, recs.map((r) => ({ date: str(r.fields.observed_at), metric: str(r.fields.metric), value: num(r.fields.value) })), configs);
    }
    case "water_balance": {
      const recs = await ctx.fx.convertRecs(requireFields(get("zone_balance"), ["zone", "system_input", "billed"], "bölge kaydında", ctx), { label: "bölge kaydı", dateOf: (r) => str(r.fields.period_end) || today(), amountFields: ["unit_value"] });
      const latest = new Map<string, Rec>();
      for (const r of recs) {
        const z = str(r.fields.zone);
        const cur = latest.get(z);
        if (!cur || (parseDay(r.fields.period_end) ?? 0) >= (parseDay(cur.fields.period_end) ?? 0)) latest.set(z, r);
      }
      if (latest.size < recs.length) ctx.notes.push(`Aynı bölgenin birden çok dönemi var; bölge başına son dönem kullanıldı (${recs.length - latest.size} eski dönem kaydı hesaba girmedi).`);
      track([...latest.values()]);
      return done(ctx, [...latest.values()].map((r) => ({ zone: str(r.fields.zone), system_input: num(r.fields.system_input), billed: num(r.fields.billed), unbilled_authorized: num(r.fields.unbilled_authorized), length_km: num(r.fields.length_km), days: num(r.fields.period_days), unit_value: num(r.fields.unit_value) })), configs);
    }
  }
}
