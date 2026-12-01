import { describe, expect, it } from "vitest";
import { SOLUTION_TOOLS, getTool } from "../src/lib/sector-intel/tools";
import { resolveColumns, toDateMs, toNumber } from "../src/lib/sector-intel/tools/framework";

const metric = (r: ReturnType<NonNullable<ReturnType<typeof getTool>>["run"]>, key: string) =>
  r.metrics.find((m) => m.key === key)?.value;

describe("çözüm aracı çerçevesi", () => {
  it("TR/EN sayı ve tarih biçimlerini çözer", () => {
    expect(toNumber("1.234,5")).toBe(1234.5);
    expect(toNumber("1,234.5")).toBe(1234.5);
    expect(toNumber("%12")).toBe(12);
    expect(toNumber("12.500 TL")).toBe(12500);
    expect(toNumber("abc")).toBeNull();
    expect(toNumber("12,5")).toBe(12.5);
    expect(toNumber("12.5")).toBe(12.5);
    expect(toNumber("1.234.567")).toBe(1234567);
    expect(toDateMs("05.03.2026")).toBe(Date.UTC(2026, 2, 5));
    expect(toDateMs("2026-03-05")).toBe(Date.UTC(2026, 2, 5));
  });

  it("sütunları Türkçe takma adlar ve aksan farkıyla eşler; eksik zorunlu sütunu söyler", () => {
    const { mapping, missing } = resolveColumns(
      [{ "Ürün": "x", "Eldeki Stok": 1, "Günlük Satış": 1, "Tedarik Süresi": 2 }],
      getTool("inventory_health")!.columns
    );
    expect(mapping.get("sku")).toBe("Ürün");
    expect(mapping.get("on_hand")).toBe("Eldeki Stok");
    expect(missing.map((c) => c.key)).toEqual(["unit_cost"]);
  });

  it("her aracın örnek verisi çalışır, örnek veri sonuç üretir ve öneri/KPI taşır", () => {
    for (const tool of SOLUTION_TOOLS) {
      const result = tool.run(tool.sampleRows(), { asOf: "2026-12-01" });
      expect(result.ok, tool.id).toBe(true);
      expect(result.findings.length, tool.id).toBeGreaterThan(0);
      expect(result.recommendation?.successKpi, tool.id).toBeTruthy();
      expect(result.method.length, tool.id).toBeGreaterThan(40);
    }
  });

  it("eksik sütunda sonuç uydurmaz", () => {
    for (const tool of SOLUTION_TOOLS) {
      const result = tool.run([{ alakasiz: 1 }]);
      expect(result.ok, tool.id).toBe(false);
      expect(result.issues.join(" "), tool.id).toMatch(/Eksik zorunlu sütun/);
      expect(result.metrics, tool.id).toEqual([]);
    }
  });
});

describe("stok sağlığı", () => {
  it("stoksuzluk riski, fazla stok ve bağlı sermayeyi doğru hesaplar", () => {
    const r = getTool("inventory_health")!.run([
      { sku: "A", on_hand: 10, avg_daily_sales: 5, lead_time_days: 4, unit_cost: 10, unit_price: 20 }, // kapsama 2 < 4
      { sku: "B", on_hand: 1000, avg_daily_sales: 2, lead_time_days: 10, unit_cost: 50 }, // kapsama 500 > 90
      { sku: "C", on_hand: 100, avg_daily_sales: 4, lead_time_days: 5, unit_cost: 1 }, // 25 gün, dengeli
      { sku: "D", on_hand: "x", avg_daily_sales: 1, lead_time_days: 1, unit_cost: 1 }, // reddedilir
    ]);
    expect(metric(r, "stockout_risk")).toBe(1);
    expect(metric(r, "overstock")).toBe(1);
    // B: hedef kapsama 10+7+14=31 gün → fazla = 1000 − 62 = 938 adet × 50 = 46.900 TL
    expect(metric(r, "tied_capital")).toBe(46900);
    // A: (4 − 2) gün × 5 adet × 20 TL = 200 TL
    expect(metric(r, "sales_at_risk")).toBe(200);
    expect(r.rowsRejected).toBe(1);
    expect(r.table.rows[0][0]).toBe("A");
    // A önerilen sipariş: 5 × 25 − 10 = 115
    expect(r.table.rows[0][4]).toBe(115);
  });
});

describe("alacak riski", () => {
  it("yaşlandırma, kısmi ödeme ve tahsilat önceliği", () => {
    const r = getTool("receivables_risk")!.run(
      [
        { customer: "X", amount: 1000, due_date: "2026-08-01", paid: 400 }, // 600, 122 gün
        { customer: "Y", amount: 500, due_date: "2026-11-21" }, // 10 gün
        { customer: "Z", amount: 300, due_date: "2026-12-15" }, // vadesi gelmemiş
        { customer: "W", amount: 200, due_date: "2026-09-01", paid: 200 }, // kapalı
      ],
      { asOf: "2026-12-01" }
    );
    expect(metric(r, "open_balance")).toBe(1400);
    expect(metric(r, "overdue")).toBe(1100);
    expect(metric(r, "over_90")).toBe(600);
    expect(r.table.rows[0][1]).toBe("X");
    expect(r.findings[0].severity).toBe("critical");
  });
});

describe("tedarikçi yoğunlaşması", () => {
  it("HHI, en büyük pay ve tek kaynaklı kalem", () => {
    const r = getTool("supplier_concentration")!.run([
      { supplier: "A", item: "k1", spend: 600 },
      { supplier: "B", item: "k2", spend: 300 },
      { supplier: "C", item: "k2", spend: 100 },
    ]);
    // paylar 60/30/10 → HHI 3600+900+100 = 4600
    expect(metric(r, "hhi")).toBe(4600);
    expect(metric(r, "top_share")).toBe(60);
    expect(metric(r, "single_source_items")).toBe(1);
    expect(metric(r, "single_source_spend")).toBe(600);
  });
});

describe("müşteri kaybı", () => {
  it("ritmi bozulan müşteriyi işaretler, düzenli müşteriyi işaretlemez", () => {
    const day = 86400000;
    const asOf = Date.UTC(2026, 11, 1);
    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < 12; i++) rows.push({ customer: "Düzenli", order_date: new Date(asOf - i * 14 * day).toISOString().slice(0, 10), amount: 100 });
    for (const d of [100, 115, 130, 145, 160, 175]) rows.push({ customer: "Kaçan", order_date: new Date(asOf - d * day).toISOString().slice(0, 10), amount: 500 });
    const r = getTool("customer_churn")!.run(rows, { asOf: "2026-12-01" });
    expect(metric(r, "at_risk")).toBe(1);
    expect(r.table.rows[0][0]).toBe("Kaçan");
    expect(metric(r, "revenue_at_risk")).toBe(3000);
  });
});

describe("ürün kârlılığı", () => {
  it("negatif katkıyı ve Pareto'yu hesaplar", () => {
    const r = getTool("product_profitability")!.run([
      { product: "A", revenue: 1000, variable_cost: 200 },
      { product: "B", revenue: 500, variable_cost: 400 },
      { product: "C", revenue: 300, variable_cost: 350 },
    ]);
    expect(metric(r, "contribution")).toBe(850);
    expect(metric(r, "loss_makers")).toBe(1);
    expect(r.financialImpact?.value).toBe(50);
    expect(metric(r, "pareto")).toBe(1); // 800/900 ≥ %80
  });
});

describe("ürün kârlılığı — sektöre göre birim", () => {
  it("proje/kampanya/müşteri başlıklarını kârlılık birimi olarak kabul eder (TR sayı biçimiyle)", () => {
    const r = getTool("product_profitability")!.run([
      { "Müşteri/Kampanya": "Marka A", Gelir: "1.250.000", Maliyet: "910.000" },
      { "Müşteri/Kampanya": "Marka B", Gelir: "480.000", Maliyet: "512.000" },
    ]);
    expect(r.ok).toBe(true);
    expect(r.rowsUsed).toBe(2);
    expect(metric(r, "contribution")).toBe(308000);
    expect(metric(r, "loss_makers")).toBe(1);
  });
});

describe("OEE", () => {
  it("bileşenleri ve en büyük kaybı hesaplar", () => {
    const r = getTool("production_efficiency")!.run([
      { line: "H1", planned_minutes: 100, downtime_minutes: 20, ideal_cycle_seconds: 60, total_units: 60, good_units: 54 },
    ]);
    // K 0,8 × P (60×60)/(80×60)=0,75 × Ka 0,9 = 0,54
    expect(metric(r, "oee")).toBe(54);
    expect(r.table.rows[0][5]).toBe("Hız (performans)");
  });
});

describe("kapasite, teslimat, talep", () => {
  it("kapasite doluluğu ve haftanın günü deseni", () => {
    const r = getTool("capacity_utilization")!.run([
      { date: "2026-11-02", capacity: 100, used: 40, revenue: 4000 },
      { date: "2026-11-06", capacity: 100, used: 90, revenue: 9900 },
    ]);
    expect(metric(r, "occupancy")).toBe(65);
    expect(metric(r, "full_days")).toBe(1);
    expect(metric(r, "low_days")).toBe(1);
  });

  it("zamanında teslim ve taşıyıcı kırılımı", () => {
    const r = getTool("delivery_reliability")!.run([
      { order_id: "1", promised_date: "2026-11-01", delivered_date: "2026-11-01", carrier: "A" },
      { order_id: "2", promised_date: "2026-11-01", delivered_date: "2026-11-04", carrier: "B" },
      { order_id: "3", promised_date: "2026-11-01", delivered_date: "2026-10-31", carrier: "A" },
      { order_id: "4", promised_date: "2026-11-01", delivered_date: "2026-11-02", carrier: "B" },
    ]);
    expect(metric(r, "otd")).toBe(50);
    expect(r.table.rows[0][0]).toBe("B");
  });

  it("talep tahmini yetersiz veride uydurmaz; son dönem kırılmasını işaretler", () => {
    const short = getTool("demand_forecast")!.run([{ date: "2026-01-01", value: 1 }, { date: "2026-02-01", value: 2 }]);
    expect(short.ok).toBe(false);
    expect(short.issues[0]).toMatch(/en az/);
    const full = getTool("demand_forecast")!.run(getTool("demand_forecast")!.sampleRows());
    expect(full.findings[0].title).toMatch(/beklenmedik artış/);
  });
});

describe("yeni araçlar (proje, personel, fiyat yansıtma, ekipman)", () => {
  it("proje sapması: CPI, EAC ve takvim", () => {
    const r = getTool("project_variance")!.run(
      [
        { project: "P1", budget: 1000, actual_cost: 600, progress_pct: 50, planned_end: "2026-12-31", forecast_end: "2027-01-30" },
        { project: "P2", budget: 1000, actual_cost: 400, progress_pct: 50, planned_end: "2026-12-31" },
      ],
      { asOf: "2026-12-01" }
    );
    // P1: EV 500, CPI 0,83 → EAC 1200 → aşım 200; 30 gün gecikme. P2: CPI 1,25.
    expect(metric(r, "over_budget")).toBe(1);
    expect(metric(r, "forecast_overrun")).toBe(200);
    expect(metric(r, "late")).toBe(1);
    expect(r.table.rows[0][0]).toBe("P1");
  });

  it("personel devir hızı: 12 ay, ortalama çalışan, erken ayrılma", () => {
    const r = getTool("workforce_turnover")!.run(
      [
        { employee: "1", unit: "A", start_date: "2024-01-01" },
        { employee: "2", unit: "A", start_date: "2024-01-01", end_date: "2026-06-01" },
        { employee: "3", unit: "A", start_date: "2026-03-01", end_date: "2026-04-15" },
        { employee: "4", unit: "B", start_date: "2024-01-01" },
      ],
      { asOf: "2026-12-01" }
    );
    // A: başta 2 (1,2), sonda 1 → ort 1,5; ayrılan 2 (biri 45 günde) → %133
    expect(metric(r, "leavers")).toBe(2);
    expect(metric(r, "early_share")).toBe(50);
    expect(r.table.rows[0]).toEqual(["A", 1, 2, 1, 133.3]);
  });

  it("maliyet-fiyat yansıtma ve marj erimesi", () => {
    const r = getTool("cost_pass_through")!.run([
      { product: "X", period: "2026-01-01", unit_cost: 100, unit_price: 150 },
      { product: "X", period: "2026-04-01", unit_cost: 130, unit_price: 165 },
    ]);
    // maliyet +30, fiyat +15 → yansıtma 0,5; marj %33,3 → %21,2
    expect(metric(r, "avg_pass_through")).toBe(0.5);
    expect(metric(r, "eroded")).toBe(1);
    expect(r.table.rows[0]).toEqual(["X", 30, 10, 0.5, 33.3, 21.2]);
  });

  it("ekipman güvenilirliği: duruş, MTTR, neden Pareto'su", () => {
    const r = getTool("asset_reliability")!.run([
      { asset: "M1", failure_start: "2026-01-01T00:00:00Z", failure_end: "2026-01-01T10:00:00Z", cause: "Hidrolik" },
      { asset: "M1", failure_start: "2026-01-20T00:00:00Z", failure_end: "2026-01-20T06:00:00Z", cause: "Hidrolik" },
      { asset: "M2", failure_start: "2026-01-10T00:00:00Z", failure_end: "2026-01-10T02:00:00Z", cause: "Elektrik" },
    ]);
    expect(metric(r, "downtime_h")).toBe(18);
    expect(metric(r, "worst_asset")).toBe("M1");
    expect(metric(r, "top_cause")).toBe("Hidrolik");
    expect(r.table.rows[0]).toEqual(["M1", 2, 16, 8, 352]); // pencere 30 gün=720 saat; (720−16)/2
  });
});

describe("planlama ve erken uyarı araçları", () => {
  it("nakit akışı: ilk açık dönemi ve finansman açığını hesaplar", () => {
    const r = getTool("cash_flow_runway")!.run([
      { tarih: "2026-12-07", tahsilat: "100.000", odeme: "50.000", acilis_nakdi: "20.000" },
      { tarih: "2026-12-14", tahsilat: 10000, odeme: 120000 },
      { tarih: "2026-12-21", tahsilat: 90000, odeme: 10000 },
    ]);
    expect(r.ok).toBe(true);
    // 20k +50k = 70k; 70k −110k = −40k; −40k +80k = 40k
    expect(metric(r, "min_balance")).toBe(-40000);
    expect(metric(r, "first_negative")).toBe("2026-12-14");
    expect(metric(r, "funding_gap")).toBe(40000);
    expect(r.findings[0].severity).toBe("critical");
    expect(r.recommendation?.dueInDays).toBe(7);
  });

  it("nakit akışı: açılış nakdi yoksa 0 kabul edildiğini açıkça söyler", () => {
    const r = getTool("cash_flow_runway")!.run([{ tarih: "2026-12-07", giris: 10, cikis: 5 }]);
    expect(metric(r, "opening_cash")).toBeNull();
    expect(r.findings.some((f) => f.title.includes("Açılış nakdi verilmedi"))).toBe(true);
  });

  it("vardiya: kapsama, eksik/fazla saat ve kaydırılabilir kapasite", () => {
    const r = getTool("shift_coverage")!.run([
      { vardiya: "A", gereken: 10, planlanan: 8, saat: 8, saatlik_maliyet: 100 },
      { vardiya: "B", gereken: 5, planlanan: 8, saat: 12, saatlik_maliyet: 100 },
    ]);
    expect(metric(r, "coverage")).toBe(86.7); // (8+5)/15
    expect(metric(r, "under_hours")).toBe(16);
    expect(metric(r, "over_hours")).toBe(36);
    expect(metric(r, "over_cost")).toBe(3600);
    expect(metric(r, "transferable")).toBe(2);
    expect(r.findings[0].severity).toBe("critical");
  });

  it("anomali: sabit gürültülü seride sıçramayı yakalar, olağan seride alarm vermez", () => {
    const rows = [10, 11, 10, 12, 11, 10, 11, 12, 10, 11, 30].map((v, i) => ({ tarih: `2026-11-${String(10 + i).padStart(2, "0")}`, gosterge: "Arıza", deger: v }));
    const calm = [10, 11, 10, 12, 11, 10, 11, 12, 10, 11, 11].map((v, i) => ({ tarih: `2026-11-${String(10 + i).padStart(2, "0")}`, gosterge: "Şikâyet", deger: v }));
    const r = getTool("metric_anomaly")!.run([...rows, ...calm]);
    expect(metric(r, "current_anomalies")).toBe(1);
    expect(r.findings[0].evidence[0]).toMatch(/^Arıza: 30/);
    const short = getTool("metric_anomaly")!.run(rows.slice(0, 5));
    expect(short.ok).toBe(false);
  });

  it("su dengesi: NRW, kayıp ve km başı kayıp; tutarsız satırı reddeder", () => {
    const r = getTool("water_balance")!.run([
      { bolge: "A", sisteme_giren: 1000, faturalanan: 700, ucretsiz: 50, sebeke_km: 10, gun: 30, tarife: 20 },
      { bolge: "B", sisteme_giren: 1000, faturalanan: 900 },
      { bolge: "Hatalı", sisteme_giren: 100, faturalanan: 500 },
    ]);
    expect(metric(r, "nrw")).toBe(400);
    expect(metric(r, "nrw_rate")).toBe(20);
    expect(metric(r, "water_losses")).toBe(350);
    expect(r.table.rows[0][0]).toBe("A");
    expect(r.table.rows[0][5]).toBe(0.8); // 250 / 10 / 30
    expect(r.table.rows[0][6]).toBe(6000);
    expect(r.rowsRejected).toBe(1);
  });
});
