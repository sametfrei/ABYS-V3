import { detectAnomalies } from "@/lib/anomaly";
import { forecastSeries, MIN_FORECAST_POINTS, inferSeasonLength } from "@/lib/forecasting";
import { DAY_MS, emptyResult, fmt, parseRows, round, type SolutionTool } from "./framework";

// ---------------------------------------------------------------- OEE
type OeeRow = { line: string; planned_minutes: number; downtime_minutes: number; ideal_cycle_seconds: number; total_units: number; good_units: number };
const OEE_METHOD =
  "Kullanılabilirlik = (planlı süre − duruş) / planlı süre; Performans = (ideal çevrim × toplam adet) / çalışma süresi; Kalite = sağlam / toplam; " +
  "OEE = K × P × Ka. %85 yaygın 'dünya standardı' referansıdır (Nakajima, TPM literatürü) — kanıt değil, karşılaştırma ölçütüdür. " +
  "Kayıp payı = bileşenin 1'den uzaklığı; en büyük kayıp bileşeni önceliklendirilir.";

export const productionEfficiencyTool: SolutionTool = {
  id: "production_efficiency",
  name: "Üretim verimliliği (OEE) ve en büyük kayıp",
  problem: "Hatlar planlı kapasitenin altında çalışıyor; kaybın duruştan mı, hızdan mı, kaliteden mi geldiği bilinmiyor.",
  method: OEE_METHOD,
  successKpi: "Hat bazında OEE ve en büyük kayıp bileşeni",
  outcomeMetric: { key: "oee", direction: "higher_is_better" },
  columns: [
    { key: "line", label: "Hat / makine", aliases: ["hat", "makine", "machine", "station", "ekipman", "equipment", "line"], type: "string", required: true, description: "" },
    { key: "planned_minutes", label: "Planlı süre (dk)", aliases: ["planli_sure", "planned_time"], type: "number", required: true, description: "" },
    { key: "downtime_minutes", label: "Duruş (dk)", aliases: ["durus", "duruş", "downtime"], type: "number", required: true, description: "" },
    { key: "ideal_cycle_seconds", label: "İdeal çevrim (sn/adet)", aliases: ["ideal_cevrim", "cycle_time"], type: "number", required: true, description: "" },
    { key: "total_units", label: "Toplam üretim (adet)", aliases: ["toplam_adet", "total_count"], type: "number", required: true, description: "" },
    { key: "good_units", label: "Sağlam üretim (adet)", aliases: ["saglam_adet", "good_count"], type: "number", required: true, description: "" },
  ],
  sampleRows: () => [
    { line: "Hat 1 — Pres", planned_minutes: 2400, downtime_minutes: 420, ideal_cycle_seconds: 12, total_units: 8900, good_units: 8600 },
    { line: "Hat 2 — Kaynak", planned_minutes: 2400, downtime_minutes: 150, ideal_cycle_seconds: 30, total_units: 3600, good_units: 3550 },
    { line: "Hat 3 — Boya", planned_minutes: 2400, downtime_minutes: 200, ideal_cycle_seconds: 20, total_units: 6200, good_units: 5450 },
    { line: "Hat 4 — Montaj", planned_minutes: 2400, downtime_minutes: 90, ideal_cycle_seconds: 45, total_units: 2900, good_units: 2880 },
  ],
  run(raw) {
    const parsed = parseRows<OeeRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(OEE_METHOD, parsed.issues, parsed.rejected);
    const valid = parsed.rows.filter((r) => r.planned_minutes > 0 && r.downtime_minutes >= 0 && r.downtime_minutes < r.planned_minutes && r.total_units > 0 && r.good_units <= r.total_units && r.ideal_cycle_seconds > 0);
    const lines = valid.map((r) => {
      const run = r.planned_minutes - r.downtime_minutes;
      const a = run / r.planned_minutes;
      const p = Math.min(1, (r.ideal_cycle_seconds * r.total_units) / (run * 60));
      const q = r.good_units / r.total_units;
      const losses = [
        { k: "Duruş (kullanılabilirlik)", v: 1 - a },
        { k: "Hız (performans)", v: 1 - p },
        { k: "Kalite (fire/hurda)", v: 1 - q },
      ].sort((x, y) => y.v - x.v);
      const lostUnits = Math.max(0, Math.floor((r.planned_minutes * 60) / r.ideal_cycle_seconds) - r.good_units);
      return { ...r, a, p, q, oee: a * p * q, main: losses[0].k, lostUnits };
    }).sort((x, y) => x.oee - y.oee);
    if (lines.length === 0) return emptyResult(OEE_METHOD, ["Geçerli satır yok (duruş < planlı süre, sağlam ≤ toplam olmalı)."], parsed.rows.length);
    const plannedTotal = lines.reduce((s, l) => s + l.planned_minutes, 0);
    const weighted = lines.reduce((s, l) => s + l.oee * l.planned_minutes, 0) / plannedTotal;
    const worst = lines[0];
    const lossCounts = new Map<string, number>();
    for (const l of lines) lossCounts.set(l.main, (lossCounts.get(l.main) ?? 0) + 1);
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: lines.length,
      rowsRejected: parsed.rejected + (parsed.rows.length - valid.length),
      metrics: [
        { key: "oee", label: "Ağırlıklı OEE", value: round(weighted * 100), unit: "%" },
        { key: "worst_line", label: "En düşük hat", value: worst.line },
        { key: "worst_oee", label: "En düşük OEE", value: round(worst.oee * 100), unit: "%" },
        { key: "lost_units", label: "İdeale göre kayıp sağlam adet", value: lines.reduce((s, l) => s + l.lostUnits, 0), unit: "adet" },
      ],
      findings: [
        {
          severity: weighted < 0.6 ? "critical" : weighted < 0.85 ? "warning" : "info",
          title: `Ağırlıklı OEE %${round(weighted * 100)}; en zayıf hat ${worst.line} (%${round(worst.oee * 100)})`,
          detail: `${worst.line} hattında en büyük kayıp: ${worst.main}. Bu hatta ideale göre ${fmt(worst.lostUnits)} sağlam adet kayıp.`,
          evidence: lines.map((l) => `${l.line}: K %${round(l.a * 100)} × P %${round(l.p * 100)} × Ka %${round(l.q * 100)} = OEE %${round(l.oee * 100)}`),
        },
        {
          severity: "info",
          title: "Kayıp bileşenlerinin dağılımı",
          detail: [...lossCounts].map(([k, n]) => `${k}: ${n} hat`).join(" · "),
          evidence: [],
        },
      ],
      recommendation: {
        title: `${worst.line}: ${worst.main} kaybına odaklı iyileştirme`,
        detail: worst.main.startsWith("Duruş")
          ? "Duruş kayıtlarını nedene göre (arıza, ayar/kalıp değişimi, malzeme bekleme) sınıflandır; en büyük nedene planlı bakım veya SMED uygula."
          : worst.main.startsWith("Hız")
            ? "İdeal çevrim süresinin altında çalışmanın nedenini (küçük duruşlar, operatör, ayar) gözlemle; hat hızını standartlaştır."
            : "Fire/hurdayı hata tipine göre Pareto'la; ilk iki hata tipine kök neden analizi ve hata önleme (poka-yoke) uygula.",
        ownerRole: "Üretim / bakım müdürü",
        dueInDays: 30,
        successKpi: this.successKpi,
        target: `${worst.line} OEE'sini %${round(worst.oee * 100)} seviyesinden yukarı taşımak (hedef değer ekipman kapasitesine göre yönetimce belirlenir)`,
      },
      table: {
        columns: ["Hat", "Kullanılabilirlik %", "Performans %", "Kalite %", "OEE %", "En büyük kayıp"],
        rows: lines.map((l) => [l.line, round(l.a * 100), round(l.p * 100), round(l.q * 100), round(l.oee * 100), l.main]),
      },
      financialImpact: null,
      method: OEE_METHOD,
    };
  },
};

// ---------------------------------------------------------------- Capacity
type CapRow = { date: number; capacity: number; used: number; revenue: number | null };
const CAP_METHOD =
  "Doluluk = kullanılan / kapasite. Kapasite başına gelir = gelir / kapasite (konaklamada RevPAR, sağlıkta yatak başı gelir vb.). " +
  "Ortalama fiyat = gelir / kullanılan birim (konaklamada ADR). Haftanın günü deseni ve düşük doluluklu günler raporlanır. " +
  "Yüksek doluluk eşiği %85 (sağlıkta sık kullanılan üst sınır — OECD Health at a Glance 2025, NICE 2018 atfı).";

const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

export const capacityUtilizationTool: SolutionTool = {
  id: "capacity_utilization",
  name: "Kapasite kullanımı ve kapasite başına gelir",
  problem: "Oda/yatak/araç/masa kapasitesi bazı günler boş kalırken bazı günler talep karşılanamıyor.",
  method: CAP_METHOD,
  successKpi: "Ortalama doluluk ve kapasite başına gelir",
  outcomeMetric: { key: "occupancy", direction: "higher_is_better" },
  columns: [
    { key: "date", label: "Tarih", aliases: ["tarih", "gun", "day"], type: "date", required: true, description: "" },
    { key: "capacity", label: "Kapasite (birim)", aliases: ["kapasite", "oda_sayisi", "yatak", "available", "yatak_sayisi", "arac", "araç", "koltuk", "kontenjan", "masa", "randevu_kapasitesi"], type: "number", required: true, description: "Satılabilir oda/yatak/araç" },
    { key: "used", label: "Kullanılan (birim)", aliases: ["dolu", "kullanilan", "sold", "occupied", "dolu_yatak", "satilan", "satılan", "kayitli", "kayıtlı", "dolu_randevu"], type: "number", required: true, description: "" },
    { key: "revenue", label: "Gelir", aliases: ["gelir", "ciro", "revenue"], type: "number", required: false, description: "TL" },
  ],
  sampleRows: () => {
    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < 28; i++) {
      const d = new Date(Date.UTC(2026, 9, 1) + i * DAY_MS);
      const wd = d.getUTCDay();
      const used = wd === 5 || wd === 6 ? 78 + (i % 3) : wd === 0 ? 55 : 34 + (i % 5) * 2;
      rows.push({ date: d.toISOString().slice(0, 10), capacity: 80, used, revenue: used * (wd === 5 || wd === 6 ? 3400 : 2600) });
    }
    return rows;
  },
  run(raw) {
    const parsed = parseRows<CapRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(CAP_METHOD, parsed.issues, parsed.rejected);
    const rows = parsed.rows.filter((r) => r.capacity > 0 && r.used >= 0 && r.used <= r.capacity * 1.05).sort((a, b) => a.date - b.date);
    const cap = rows.reduce((s, r) => s + r.capacity, 0);
    const used = rows.reduce((s, r) => s + r.used, 0);
    const withRev = rows.filter((r) => r.revenue !== null);
    const rev = withRev.reduce((s, r) => s + (r.revenue ?? 0), 0);
    const byWd = new Map<number, { cap: number; used: number }>();
    for (const r of rows) {
      const wd = new Date(r.date).getUTCDay();
      const x = byWd.get(wd) ?? { cap: 0, used: 0 };
      x.cap += r.capacity;
      x.used += r.used;
      byWd.set(wd, x);
    }
    const wdRates = [...byWd].map(([wd, x]) => ({ wd, rate: x.used / x.cap })).sort((a, b) => a.rate - b.rate);
    const low = rows.filter((r) => r.used / r.capacity < 0.5);
    const full = rows.filter((r) => r.used / r.capacity >= 0.85);
    const occ = used / cap;
    const idleUnits = cap - used;
    const avgRate = withRev.length ? rev / withRev.reduce((s, r) => s + r.used, 0) : null;
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: rows.length,
      rowsRejected: parsed.rejected + (parsed.rows.length - rows.length),
      metrics: [
        { key: "occupancy", label: "Ortalama doluluk", value: round(occ * 100), unit: "%" },
        { key: "rev_per_capacity", label: "Kapasite başına gelir", value: withRev.length ? round(rev / withRev.reduce((s, r) => s + r.capacity, 0), 0) : null, unit: "TL" },
        { key: "avg_rate", label: "Kullanılan birim başına ort. fiyat", value: avgRate === null ? null : round(avgRate, 0), unit: "TL" },
        { key: "low_days", label: "%50 altı günler", value: low.length },
        { key: "full_days", label: "%85+ günler", value: full.length },
      ],
      findings: [
        {
          severity: occ < 0.6 ? "warning" : "info",
          title: `Ortalama doluluk %${round(occ * 100)}; ${fmt(idleUnits)} birim-gün boş kapasite`,
          detail: `En zayıf gün: ${WEEKDAYS[wdRates[0].wd]} (%${round(wdRates[0].rate * 100)}), en güçlü gün: ${WEEKDAYS[wdRates[wdRates.length - 1].wd]} (%${round(wdRates[wdRates.length - 1].rate * 100)}).`,
          evidence: wdRates.map((x) => `${WEEKDAYS[x.wd]}: %${round(x.rate * 100)}`),
        },
        ...(full.length > 0
          ? [{ severity: "warning" as const, title: `${full.length} gün %85 ve üzeri doluluk`, detail: "Bu günlerde talep kapasiteyi zorluyor; fiyat ve kapasite planlaması için sinyal.", evidence: full.slice(0, 5).map((r) => new Date(r.date).toISOString().slice(0, 10)) }]
          : []),
      ],
      recommendation: {
        title: `${WEEKDAYS[wdRates[0].wd]} ve düşük doluluklu günler için talep/fiyat aksiyonu`,
        detail: "Zayıf günlerde hedefli kampanya veya kurumsal/grup anlaşması, yoğun günlerde dinamik fiyat ve minimum konaklama/rezervasyon kuralı uygula; etkisini aynı gün tipinde 4 hafta boyunca ölç.",
        ownerRole: "Gelir / operasyon müdürü",
        dueInDays: 14,
        successKpi: this.successKpi,
        target: `${WEEKDAYS[wdRates[0].wd]} doluluğunu %${round(wdRates[0].rate * 100)} seviyesinden yukarı taşımak`,
      },
      table: {
        columns: ["Gün", "Doluluk %"],
        rows: wdRates.map((x) => [WEEKDAYS[x.wd], round(x.rate * 100)]),
      },
      financialImpact: avgRate !== null ? { label: "Boş kapasitenin ort. fiyatla değeri (teorik üst sınır)", value: round(idleUnits * avgRate, 0), unit: "TL" } : null,
      method: CAP_METHOD,
    };
  },
};

// ---------------------------------------------------------------- Delivery
type DelRow = { order_id: string; promised_date: number; delivered_date: number; carrier: string | null };
const DEL_METHOD =
  "Gecikme = teslim tarihi − söz verilen tarih (gün). Zamanında teslim (OTD) = gecikme ≤ 0 olan siparişler / tüm siparişler. " +
  "P90 gecikme = siparişlerin %90'ının altında kaldığı gecikme. Taşıyıcı/rota bazında OTD karşılaştırılır.";

export const deliveryReliabilityTool: SolutionTool = {
  id: "delivery_reliability",
  name: "Zamanında teslim ve gecikme kaynakları",
  problem: "Teslimat sözleri tutulmuyor; hangi taşıyıcı/rota gecikmeyi yarattığı bilinmiyor.",
  method: DEL_METHOD,
  successKpi: "Zamanında teslim oranı (OTD) ve P90 gecikme",
  outcomeMetric: { key: "otd", direction: "higher_is_better" },
  columns: [
    { key: "order_id", label: "Sipariş no", aliases: ["siparis", "sipariş", "order", "sevkiyat", "gorev", "görev", "is_emri", "kilometre_tasi", "teslimat"], type: "string", required: true, description: "" },
    { key: "promised_date", label: "Söz verilen tarih", aliases: ["soz_tarihi", "planlanan", "promised"], type: "date", required: true, description: "" },
    { key: "delivered_date", label: "Teslim tarihi", aliases: ["teslim", "teslim_tarihi", "delivered"], type: "date", required: true, description: "" },
    { key: "carrier", label: "Taşıyıcı / rota", aliases: ["tasiyici", "taşıyıcı", "rota", "route"], type: "string", required: false, description: "" },
  ],
  sampleRows: () => {
    const carriers = ["Hızlı Kargo", "Anadolu Lojistik", "Kendi filo"];
    const delays = [[0, -1, 0, 1, 0, 0, 2, 0, -1, 0], [3, 2, 0, 4, 1, 5, 0, 2, 3, 6], [0, 0, 1, 0, 0, -1, 0, 0, 1, 0]];
    const rows: Record<string, unknown>[] = [];
    carriers.forEach((c, ci) =>
      delays[ci].forEach((d, i) => {
        const promised = Date.UTC(2026, 10, 1) + i * DAY_MS;
        rows.push({ order_id: `S-${ci}${i}`, promised_date: new Date(promised).toISOString().slice(0, 10), delivered_date: new Date(promised + d * DAY_MS).toISOString().slice(0, 10), carrier: c });
      })
    );
    return rows;
  },
  run(raw) {
    const parsed = parseRows<DelRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(DEL_METHOD, parsed.issues, parsed.rejected);
    const rows = parsed.rows.map((r) => ({ ...r, delay: Math.round((r.delivered_date - r.promised_date) / DAY_MS) }));
    const onTime = rows.filter((r) => r.delay <= 0).length;
    const delays = rows.map((r) => Math.max(0, r.delay)).sort((a, b) => a - b);
    const p90 = delays[Math.min(delays.length - 1, Math.ceil(delays.length * 0.9) - 1)];
    const late = rows.filter((r) => r.delay > 0);
    const byCarrier = new Map<string, { n: number; onTime: number; delaySum: number }>();
    for (const r of rows) {
      const k = r.carrier ?? "(belirtilmemiş)";
      const c = byCarrier.get(k) ?? { n: 0, onTime: 0, delaySum: 0 };
      c.n++;
      if (r.delay <= 0) c.onTime++;
      c.delaySum += Math.max(0, r.delay);
      byCarrier.set(k, c);
    }
    const carriers = [...byCarrier].map(([k, c]) => ({ k, otd: c.onTime / c.n, avg: c.delaySum / c.n, n: c.n })).sort((a, b) => a.otd - b.otd);
    const otd = onTime / rows.length;
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "otd", label: "Zamanında teslim", value: round(otd * 100), unit: "%" },
        { key: "late_orders", label: "Geç sipariş", value: late.length },
        { key: "avg_delay", label: "Geç siparişlerde ort. gecikme", value: late.length ? round(late.reduce((s, r) => s + r.delay, 0) / late.length) : 0, unit: "gün" },
        { key: "p90", label: "P90 gecikme", value: p90, unit: "gün" },
      ],
      findings: [
        {
          severity: otd < 0.85 ? "critical" : otd < 0.95 ? "warning" : "info",
          title: `Zamanında teslim %${round(otd * 100)} (${late.length}/${rows.length} sipariş geç)`,
          detail: carriers.length > 1 ? `En düşük performans: ${carriers[0].k} (%${round(carriers[0].otd * 100)}).` : "Taşıyıcı kırılımı için 'carrier' sütunu ekleyin.",
          evidence: carriers.map((c) => `${c.k}: OTD %${round(c.otd * 100)}, ort. gecikme ${round(c.avg)} gün (${c.n} sipariş)`),
        },
      ],
      recommendation: {
        title: carriers.length > 1 ? `${carriers[0].k} için performans görüşmesi ve yük kaydırma` : "Gecikme nedenlerinin sipariş bazında kaydı",
        detail: "En düşük OTD'li taşıyıcı/rotada gecikme nedenlerini (hazırlık, araç, teslim penceresi) ayır; sözleşmeye OTD hedefi ve yaptırım ekle veya hacmi daha iyi performans gösteren seçeneğe kaydır. Müşteriye söz verilen tarihi P90 gecikmeyi dikkate alarak belirle.",
        ownerRole: "Lojistik / sevkiyat müdürü",
        dueInDays: 21,
        successKpi: this.successKpi,
        target: `OTD'yi %${round(otd * 100)} seviyesinden yukarı taşımak`,
      },
      table: { columns: ["Taşıyıcı / rota", "OTD %", "Ort. gecikme (gün)", "Sipariş"], rows: carriers.map((c) => [c.k, round(c.otd * 100), round(c.avg), c.n]) },
      financialImpact: null,
      method: DEL_METHOD,
    };
  },
};

// ---------------------------------------------------------------- Demand
type DemRow = { date: number; value: number };
const DEM_METHOD =
  `Mevcut ABYS tahmin motoru: naive, doğrusal trend ve üstel düzleştirme geriye dönük testle karşılaştırılır, en düşük MAE seçilir (en az ${MIN_FORECAST_POINTS} dönem). ` +
  "p10–p90 aralığı artıklardan hesaplanır. Aykırılık: medyan/MAD sağlam z-skoru (pencere 8, eşik 3,5).";

export const demandForecastTool: SolutionTool = {
  id: "demand_forecast",
  name: "Talep değişimini erken fark et (tahmin + aykırılık)",
  problem: "Talep değişimi geç fark ediliyor; plan geçmiş ortalamaya göre yapılıyor.",
  method: DEM_METHOD,
  successKpi: "Tahmin hatası (MAE) ve aralık dışı kalan gerçekleşmeler",
  outcomeMetric: { key: "mae", direction: "lower_is_better" },
  columns: [
    { key: "date", label: "Dönem / tarih", aliases: ["tarih", "donem", "dönem", "week", "period"], type: "date", required: true, description: "Hafta veya ay başı" },
    { key: "value", label: "Talep / satış", aliases: ["deger", "değer", "satis", "talep", "quantity", "sales"], type: "number", required: true, description: "Adet veya TL" },
  ],
  sampleRows: () => {
    const base = [120, 124, 119, 130, 128, 135, 133, 140, 138, 146, 150, 147, 155, 161, 158, 205];
    return base.map((v, i) => ({ date: new Date(Date.UTC(2026, 7, 3) + i * 7 * DAY_MS).toISOString().slice(0, 10), value: v }));
  },
  run(raw) {
    const parsed = parseRows<DemRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(DEM_METHOD, parsed.issues, parsed.rejected);
    const rows = [...parsed.rows].sort((a, b) => a.date - b.date);
    const series = rows.map((r) => r.value);
    const forecast = forecastSeries(series, 4, { seasonLength: inferSeasonLength(rows.map((r) => new Date(r.date).toISOString())) });
    if (!forecast) return emptyResult(DEM_METHOD, [`Tahmin için en az ${MIN_FORECAST_POINTS} dönem gerekli (mevcut ${series.length}). Tahmin uydurulmadı.`], parsed.rejected);
    const anomalies = detectAnomalies(series, { timestamps: rows.map((r) => new Date(r.date).toISOString().slice(0, 10)) });
    const last = series[series.length - 1];
    const next = forecast.points[0];
    const lastAnomaly = anomalies.find((a) => a.index === series.length - 1);
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "last", label: "Son dönem", value: round(last) },
        { key: "next", label: "Gelecek dönem tahmini", value: round(next.value) },
        { key: "range", label: "Gelecek dönem aralığı (p10–p90)", value: `${round(next.p10)} – ${round(next.p90)}` },
        { key: "model", label: "Seçilen model", value: forecast.model },
        { key: "mae", label: "Geriye dönük MAE", value: round(forecast.selectedMae) },
      ],
      findings: [
        ...(lastAnomaly
          ? [{ severity: "warning" as const, title: `Son dönemde ${lastAnomaly.direction === "above" ? "beklenmedik artış" : "beklenmedik düşüş"} (skor ${round(lastAnomaly.score)})`, detail: `Son değer ${round(last)}; önceki dönemlerin medyanı ${round(lastAnomaly.baseline)}. Talep kırılması olabilir; kalıcılığı sonraki dönemle doğrulanmalı.`, evidence: [`Pencere medyanı ${round(lastAnomaly.baseline)}, ölçek ${round(lastAnomaly.scale)}`] }]
          : []),
        {
          severity: "info",
          title: `Gelecek 4 dönem tahmini (${forecast.model}, kanıt düzeyi: ${forecast.evidence})`,
          detail: forecast.note,
          evidence: forecast.points.map((p) => `+${p.step}: ${round(p.value)} (p10 ${round(p.p10)} – p90 ${round(p.p90)})`),
        },
      ],
      recommendation: {
        title: lastAnomaly ? "Talep kırılmasını doğrula ve planı aralığa göre güncelle" : "Planlamayı tahmin aralığına bağla",
        detail: "Satın alma/üretim planını tek sayıya değil p10–p90 aralığına göre yap: emniyet stoğunu p90'a, minimum alımı p10'a göre belirle. Her dönem gerçekleşmeyi aralıkla karşılaştır; aralık dışı iki ardışık dönem modeli yeniden değerlendirme sinyalidir.",
        ownerRole: "Talep planlama / satış operasyon sorumlusu",
        dueInDays: 7,
        successKpi: this.successKpi,
        target: null,
      },
      table: { columns: ["Dönem", "Tahmin", "p10", "p90"], rows: forecast.points.map((p) => [`+${p.step}`, round(p.value), round(p.p10), round(p.p90)]) },
      financialImpact: null,
      method: DEM_METHOD,
    };
  },
};
