import { emptyResult, fmt, parseRows, round, type SolutionTool } from "./framework";

type PRow = { product: string; revenue: number; variable_cost: number; quantity: number | null };

const METHOD =
  "Katkı payı = gelir − değişken maliyet; katkı oranı = katkı / gelir. Zarar eden ürün: katkı < 0. " +
  "Pareto: katkıya göre sıralanmış ürünlerde toplam pozitif katkının %80'ine ulaşan ürün sayısı. Sabit gider dağıtımı yapılmaz (keyfi dağıtım yanıltır).";

export const productProfitabilityTool: SolutionTool = {
  id: "product_profitability",
  name: "Hangi ürün/hizmet gerçekten para kazandırıyor?",
  problem: "Ciro yüksek görünen bazı ürünler değişken maliyeti bile karşılamıyor; kâr birkaç üründen geliyor.",
  method: METHOD,
  successKpi: "Toplam katkı payı ve zarar eden ürünlerin katkıya etkisi",
  outcomeMetric: { key: "contribution_pct", direction: "higher_is_better" },
  columns: [
    { key: "product", label: "Ürün / hizmet / proje / müşteri", aliases: ["urun", "ürün", "hizmet", "service", "item", "proje", "project", "kampanya", "campaign", "musteri", "müşteri", "customer", "client", "musteri_kampanya", "is", "job", "sozlesme", "contract", "parca", "part_number", "menu_kalemi"], type: "string", required: true, description: "Kârlılığın ölçüleceği birim: ürün, hizmet, proje, kampanya, müşteri veya sözleşme" },
    { key: "revenue", label: "Gelir", aliases: ["ciro", "gelir", "satis", "sales"], type: "number", required: true, description: "TL, dönem" },
    { key: "variable_cost", label: "Değişken maliyet", aliases: ["maliyet", "cogs", "degisken_maliyet", "cost"], type: "number", required: true, description: "Malzeme, komisyon, kargo vb." },
    { key: "quantity", label: "Adet", aliases: ["adet", "miktar", "qty"], type: "number", required: false, description: "" },
  ],
  sampleRows: () => [
    { product: "Kahvaltı tabağı", revenue: 420000, variable_cost: 190000, quantity: 1400 },
    { product: "Filtre kahve", revenue: 260000, variable_cost: 52000, quantity: 5200 },
    { product: "Paket servis menü", revenue: 380000, variable_cost: 395000, quantity: 1900 },
    { product: "Tatlı", revenue: 150000, variable_cost: 61000, quantity: 2500 },
    { product: "Organizasyon ikramı", revenue: 210000, variable_cost: 178000, quantity: 35 },
    { product: "Taze sıkma meyve suyu", revenue: 90000, variable_cost: 58000, quantity: 1800 },
  ],
  run(raw) {
    const parsed = parseRows<PRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(METHOD, parsed.issues, parsed.rejected);
    const rows = parsed.rows.map((r) => ({ ...r, cm: r.revenue - r.variable_cost, cmPct: r.revenue > 0 ? (r.revenue - r.variable_cost) / r.revenue : null })).sort((a, b) => b.cm - a.cm);
    const totalRev = rows.reduce((s, r) => s + r.revenue, 0);
    const totalCm = rows.reduce((s, r) => s + r.cm, 0);
    const positive = rows.filter((r) => r.cm > 0);
    const posCm = positive.reduce((s, r) => s + r.cm, 0);
    let acc = 0;
    let paretoCount = 0;
    for (const r of positive) {
      acc += r.cm;
      paretoCount++;
      if (acc >= posCm * 0.8) break;
    }
    const losers = rows.filter((r) => r.cm < 0);
    const lossTotal = losers.reduce((s, r) => s + r.cm, 0);
    const findings: ReturnType<SolutionTool["run"]>["findings"] = [];
    if (losers.length > 0) {
      findings.push({
        severity: "critical",
        title: `${losers.length} ürün değişken maliyetini karşılamıyor (${fmt(-lossTotal)} TL negatif katkı)`,
        detail: `Bu ürünler satıldıkça toplam katkıyı azaltıyor; ciroya katkıları %${round((losers.reduce((s, r) => s + r.revenue, 0) / totalRev) * 100)}.`,
        evidence: losers.map((r) => `${r.product}: gelir ${fmt(r.revenue)} TL, değişken maliyet ${fmt(r.variable_cost)} TL`),
      });
    }
    findings.push({
      severity: "info",
      title: `Pozitif katkının %80'i ${paretoCount}/${rows.length} üründen`,
      detail: "Kâr az sayıda üründe yoğunlaşıyor; bu ürünlerde stok, kapasite ve fiyat kararları önceliklidir.",
      evidence: positive.slice(0, paretoCount).map((r) => `${r.product}: katkı ${fmt(r.cm)} TL (%${round((r.cmPct ?? 0) * 100)})`),
    });
    const thin = rows.filter((r) => r.cm >= 0 && r.cmPct !== null && r.cmPct < 0.15);
    if (thin.length > 0) {
      findings.push({ severity: "warning", title: `${thin.length} üründe katkı oranı %15'in altında`, detail: "Maliyet artışında ilk zarara geçecek ürünler.", evidence: thin.map((r) => `${r.product}: %${round((r.cmPct ?? 0) * 100)}`) });
    }
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "revenue", label: "Toplam gelir", value: round(totalRev, 0), unit: "TL" },
        { key: "contribution", label: "Toplam katkı payı", value: round(totalCm, 0), unit: "TL" },
        { key: "contribution_pct", label: "Katkı oranı", value: totalRev > 0 ? round((totalCm / totalRev) * 100) : null, unit: "%" },
        { key: "loss_makers", label: "Zarar eden ürün", value: losers.length },
        { key: "pareto", label: "Katkının %80'ini getiren ürün", value: paretoCount },
      ],
      findings,
      recommendation: losers.length > 0
        ? {
            title: "Zarar eden ürünlerde fiyat / maliyet / devam kararı",
            detail: "Her zarar eden ürün için üç seçeneği değerlendir: fiyat artışı, değişken maliyet düşürme (reçete, tedarikçi, kanal komisyonu) veya üründen çıkış. Diğer ürünlerin satışını tetikleyen ürünleri (sepet etkisi) çıkış kararından önce ayrıca kontrol et.",
            ownerRole: "Genel müdür / ürün sorumlusu",
            dueInDays: 30,
            successKpi: this.successKpi,
            target: `Negatif katkıyı (${fmt(-lossTotal)} TL) sıfıra indirmek`,
          }
        : {
            title: "Kârı getiren ürünlerde kapasite ve fiyat önceliği",
            detail: "Katkının %80'ini getiren ürünlerde stoksuzluk ve kapasite darboğazını önle; ince marjlı ürünlerde maliyet artışlarını fiyata yansıtma eşiğini belirle.",
            ownerRole: "Genel müdür / ürün sorumlusu",
            dueInDays: 30,
            successKpi: this.successKpi,
            target: null,
          },
      table: {
        columns: ["Ürün", "Gelir (TL)", "Değişken maliyet (TL)", "Katkı (TL)", "Katkı oranı (%)"],
        rows: rows.slice(0, 20).map((r) => [r.product, round(r.revenue, 0), round(r.variable_cost, 0), round(r.cm, 0), r.cmPct === null ? null : round(r.cmPct * 100)]),
      },
      financialImpact: losers.length > 0 ? { label: "Zarar eden ürünlerin negatif katkısı", value: round(-lossTotal, 0), unit: "TL" } : null,
      method: METHOD,
    };
  },
};
