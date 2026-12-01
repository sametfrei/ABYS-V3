import { emptyResult, fmt, parseRows, round, type SolutionTool } from "./framework";

type InvRow = {
  sku: string;
  on_hand: number;
  avg_daily_sales: number;
  lead_time_days: number;
  unit_cost: number;
  unit_price: number | null;
  safety_days: number | null;
};

const METHOD =
  "Kapsama günü = eldeki stok / ortalama günlük satış. Yeniden sipariş noktası = günlük satış × (tedarik süresi + emniyet günü). " +
  "Kapsama < tedarik süresi ise stoksuz kalma riski; kapsama > max(90 gün, 3 × (tedarik + emniyet)) ise fazla stok. " +
  "Fazla stokta bağlı sermaye = (stok − hedef kapsama × günlük satış) × birim maliyet. " +
  "Önerilen sipariş = günlük satış × (tedarik + emniyet + 14 gün gözden geçirme) − eldeki stok.";

export const inventoryHealthTool: SolutionTool = {
  id: "inventory_health",
  name: "Stok sağlığı: stoksuzluk ve fazla stok",
  problem: "Aynı anda stoksuz kalan ürünler (satış kaybı) ve sermaye bağlayan fazla stok.",
  method: METHOD,
  successKpi: "Stoksuzluk riski taşıyan SKU sayısı ve fazla stokta bağlı sermaye (TL)",
  outcomeMetric: { key: "tied_capital", direction: "lower_is_better" },
  columns: [
    { key: "sku", label: "Ürün / SKU", aliases: ["urun", "ürün", "product", "stok_kodu", "item", "malzeme", "material", "ilac", "ilaç", "parca", "parça", "kalem", "hammadde"], type: "string", required: true, description: "Ürün kodu veya adı" },
    { key: "on_hand", label: "Eldeki stok", aliases: ["stok", "stock", "eldeki_stok", "quantity_on_hand"], type: "number", required: true, description: "Adet" },
    { key: "avg_daily_sales", label: "Ort. günlük satış", aliases: ["gunluk_satis", "günlük_satış", "daily_sales"], type: "number", required: true, description: "Son 30-90 gün ortalaması, adet/gün" },
    { key: "lead_time_days", label: "Tedarik süresi (gün)", aliases: ["tedarik_suresi", "lead_time"], type: "number", required: true, description: "Siparişten teslime gün" },
    { key: "unit_cost", label: "Birim maliyet", aliases: ["maliyet", "cost", "birim_maliyet"], type: "number", required: true, description: "TL" },
    { key: "unit_price", label: "Birim satış fiyatı", aliases: ["fiyat", "price", "satis_fiyati"], type: "number", required: false, description: "TL; satış kaybı hesabı için" },
    { key: "safety_days", label: "Emniyet stoku (gün)", aliases: ["emniyet_gunu", "safety_stock_days"], type: "number", required: false, description: "Varsayılan 7 gün" },
  ],
  sampleRows: () => [
    { sku: "Su 0,5 L (koli)", on_hand: 40, avg_daily_sales: 12, lead_time_days: 5, unit_cost: 60, unit_price: 95 },
    { sku: "Deterjan 3 kg", on_hand: 900, avg_daily_sales: 4, lead_time_days: 10, unit_cost: 140, unit_price: 210 },
    { sku: "Çay 1 kg", on_hand: 210, avg_daily_sales: 9, lead_time_days: 7, unit_cost: 180, unit_price: 260 },
    { sku: "Makarna 500 g", on_hand: 30, avg_daily_sales: 25, lead_time_days: 4, unit_cost: 14, unit_price: 22 },
    { sku: "Zeytinyağı 1 L", on_hand: 620, avg_daily_sales: 3, lead_time_days: 14, unit_cost: 310, unit_price: 420 },
    { sku: "Peynir 500 g", on_hand: 70, avg_daily_sales: 11, lead_time_days: 3, unit_cost: 95, unit_price: 145 },
  ],
  run(raw) {
    const parsed = parseRows<InvRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(METHOD, parsed.issues, parsed.rejected);
    const items = parsed.rows
      .filter((r) => r.avg_daily_sales > 0 && r.on_hand >= 0 && r.lead_time_days >= 0)
      .map((r) => {
        const safety = r.safety_days ?? 7;
        const cover = r.on_hand / r.avg_daily_sales;
        const overLimit = Math.max(90, 3 * (r.lead_time_days + safety));
        const targetCover = r.lead_time_days + safety + 14;
        const stockoutRisk = cover < r.lead_time_days;
        const overstock = cover > overLimit;
        const excessUnits = overstock ? r.on_hand - targetCover * r.avg_daily_sales : 0;
        const tiedCapital = Math.max(0, excessUnits) * r.unit_cost;
        const orderQty = Math.max(0, Math.ceil(r.avg_daily_sales * targetCover - r.on_hand));
        const gapDays = stockoutRisk ? r.lead_time_days - cover : 0;
        const salesAtRisk = r.unit_price !== null ? gapDays * r.avg_daily_sales * r.unit_price : null;
        return { ...r, cover, stockoutRisk, overstock, tiedCapital, orderQty, gapDays, salesAtRisk };
      });
    const zeroSales = parsed.rows.length - items.length;
    const risk = items.filter((i) => i.stockoutRisk).sort((a, b) => a.cover - b.cover);
    const over = items.filter((i) => i.overstock).sort((a, b) => b.tiedCapital - a.tiedCapital);
    const tied = over.reduce((s, i) => s + i.tiedCapital, 0);
    const salesRiskKnown = risk.filter((i) => i.salesAtRisk !== null);
    const salesAtRisk = salesRiskKnown.reduce((s, i) => s + (i.salesAtRisk ?? 0), 0);
    const findings: ReturnType<SolutionTool["run"]>["findings"] = [];
    if (risk.length > 0) {
      findings.push({
        severity: "critical",
        title: `${risk.length} üründe tedarik gelmeden stok bitiyor`,
        detail: `Bu ürünlerin kapsaması tedarik süresinden kısa; yeni sipariş bugün verilse bile arada ${fmt(risk.reduce((s, i) => s + i.gapDays, 0), 1)} toplam ürün-günü stoksuz kalınır.`,
        evidence: risk.slice(0, 5).map((i) => `${i.sku}: kapsama ${round(i.cover)} gün < tedarik ${i.lead_time_days} gün`),
      });
    }
    if (over.length > 0) {
      findings.push({
        severity: "warning",
        title: `${over.length} üründe fazla stok, ${fmt(tied)} TL bağlı sermaye`,
        detail: "Kapsama, tedarik süresinin üç katını ve 90 günü aşıyor; bu sermaye nakit akışından çekilmiş durumda.",
        evidence: over.slice(0, 5).map((i) => `${i.sku}: kapsama ${round(i.cover)} gün, bağlı ${fmt(i.tiedCapital)} TL`),
      });
    }
    if (zeroSales > 0) {
      findings.push({ severity: "info", title: `${zeroSales} üründe satış yok`, detail: "Günlük satışı 0 olan ürünlerin kapsaması hesaplanamaz; ölü stok olarak ayrıca incelenmeli.", evidence: [] });
    }
    if (findings.length === 0) {
      findings.push({ severity: "info", title: "Stok dengeli görünüyor", detail: "Kapsama tüm ürünlerde tedarik süresi ile üst sınır arasında.", evidence: [] });
    }
    const priority = [...risk, ...over].slice(0, 15);
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: items.length,
      rowsRejected: parsed.rejected + zeroSales,
      metrics: [
        { key: "skus", label: "İncelenen ürün", value: items.length },
        { key: "stockout_risk", label: "Stoksuzluk riski", value: risk.length, unit: "SKU" },
        { key: "overstock", label: "Fazla stok", value: over.length, unit: "SKU" },
        { key: "tied_capital", label: "Fazla stokta bağlı sermaye", value: round(tied, 0), unit: "TL" },
        { key: "sales_at_risk", label: "Risk altındaki satış (tedarik süresince)", value: salesRiskKnown.length > 0 ? round(salesAtRisk, 0) : null, unit: "TL" },
      ],
      findings,
      recommendation: {
        title: risk.length > 0 ? "Riskli ürünlerde acil sipariş, fazla stokta alımı durdur" : "Fazla stokta alımı durdur ve eritme planı yap",
        detail:
          `${risk.length} riskli üründe tabloda önerilen miktarlarda sipariş ver; ${over.length} fazla stoklu üründe yeni alımı durdurup ` +
          "kampanya/iade/transfer ile hedef kapsamaya indir. Haftalık olarak kapsama gününü yeniden hesapla.",
        ownerRole: "Satın alma / tedarik planlama sorumlusu",
        dueInDays: 7,
        successKpi: this.successKpi,
        target: tied > 0 ? `Bağlı sermayeyi 90 günde ${fmt(tied)} TL'den düşürmek (hedef oran yönetim kararıdır)` : null,
      },
      table: {
        columns: ["Ürün", "Durum", "Kapsama (gün)", "Tedarik (gün)", "Önerilen sipariş", "Bağlı sermaye (TL)"],
        rows: priority.map((i) => [i.sku, i.stockoutRisk ? "Stoksuzluk riski" : "Fazla stok", round(i.cover), i.lead_time_days, i.orderQty, round(i.tiedCapital, 0)]),
      },
      financialImpact: tied > 0 ? { label: "Fazla stokta bağlı sermaye", value: round(tied, 0), unit: "TL" } : salesRiskKnown.length > 0 ? { label: "Risk altındaki satış", value: round(salesAtRisk, 0), unit: "TL" } : null,
      method: METHOD,
    };
  },
};
