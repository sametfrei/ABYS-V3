import { DAY_MS, emptyResult, fmt, parseRows, round, toDateMs, type SolutionTool } from "./framework";

// ------------------------------------------------------------ Proje bütçe/takvim sapması
type ProjRow = {
  project: string;
  budget: number;
  actual_cost: number;
  progress_pct: number;
  planned_end: number;
  forecast_end: number | null;
  planned_start: number | null;
};

const PROJ_METHOD =
  "Kazanılmış değer (EV) = bütçe × tamamlanma oranı. Maliyet performans endeksi CPI = EV / gerçekleşen maliyet (<1 bütçe aşımı). " +
  "Tamamlanma tahmini maliyeti EAC = bütçe / CPI (mevcut verimlilik sürerse). Takvim sapması = tahmini bitiş − planlanan bitiş (gün). " +
  "Planlanan başlangıç verilirse zaman bazlı ilerleme beklentisi = geçen süre / planlanan süre ile karşılaştırılır. " +
  "CPI ve EAC, bugünkü verimliliğin süreceği varsayımına dayanan projeksiyondur; garanti değildir.";

export const projectVarianceTool: SolutionTool = {
  id: "project_variance",
  name: "Proje bütçe ve takvim sapması (kazanılmış değer)",
  problem: "Projeler bitmeden bütçe ve süre aşımı fark edilmiyor; zarar hakediş sonunda ortaya çıkıyor.",
  method: PROJ_METHOD,
  successKpi: "Bütçeyi aşma eğilimindeki proje sayısı (CPI < 0,95) ve toplam tahmini aşım (TL)",
  outcomeMetric: { key: "forecast_overrun", direction: "lower_is_better" },
  columns: [
    { key: "project", label: "Proje / iş", aliases: ["proje", "is", "iş", "santiye", "şantiye", "job", "sozlesme"], type: "string", required: true, description: "" },
    { key: "budget", label: "Bütçe", aliases: ["butce", "bütçe", "sozlesme_bedeli", "budget"], type: "number", required: true, description: "Toplam planlanan maliyet, TL" },
    { key: "actual_cost", label: "Gerçekleşen maliyet", aliases: ["gerceklesen", "gerçekleşen", "harcanan", "actual"], type: "number", required: true, description: "Bugüne kadar, TL" },
    { key: "progress_pct", label: "Tamamlanma (%)", aliases: ["ilerleme", "tamamlanma", "fiziksel_ilerleme", "progress"], type: "number", required: true, description: "0–100" },
    { key: "planned_end", label: "Planlanan bitiş", aliases: ["planlanan_bitis", "bitis", "planned_finish"], type: "date", required: true, description: "" },
    { key: "forecast_end", label: "Tahmini bitiş", aliases: ["tahmini_bitis", "forecast_finish"], type: "date", required: false, description: "Şantiye/proje yöneticisinin güncel tahmini" },
    { key: "planned_start", label: "Planlanan başlangıç", aliases: ["baslangic", "başlangıç", "planned_start"], type: "date", required: false, description: "Zaman bazlı ilerleme kontrolü için" },
  ],
  sampleRows: () => [
    { project: "Konut A blok", budget: 42000000, actual_cost: 27500000, progress_pct: 55, planned_start: "2025-09-01", planned_end: "2026-12-31", forecast_end: "2027-03-15" },
    { project: "Konut B blok", budget: 38000000, actual_cost: 17200000, progress_pct: 48, planned_start: "2025-11-01", planned_end: "2027-02-28", forecast_end: "2027-02-28" },
    { project: "Otopark ve peyzaj", budget: 6500000, actual_cost: 5900000, progress_pct: 70, planned_start: "2026-03-01", planned_end: "2026-12-15", forecast_end: "2027-01-20" },
    { project: "Altyapı bağlantıları", budget: 9200000, actual_cost: 3100000, progress_pct: 40, planned_start: "2026-05-01", planned_end: "2027-01-31", forecast_end: "2027-01-31" },
  ],
  run(raw, options) {
    const parsed = parseRows<ProjRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(PROJ_METHOD, parsed.issues, parsed.rejected);
    const asOf = toDateMs(options?.asOf) ?? Date.now();
    const valid = parsed.rows.filter((r) => r.budget > 0 && r.actual_cost >= 0 && r.progress_pct >= 0 && r.progress_pct <= 100);
    if (valid.length === 0) return emptyResult(PROJ_METHOD, ["Geçerli satır yok (bütçe > 0, ilerleme 0–100 olmalı)."], parsed.rows.length);
    const projects = valid.map((r) => {
      const ev = r.budget * (r.progress_pct / 100);
      const cpi = r.actual_cost > 0 ? ev / r.actual_cost : null;
      const eac = cpi && cpi > 0 ? r.budget / cpi : null;
      const overrun = eac !== null ? eac - r.budget : null;
      const slipDays = r.forecast_end !== null ? Math.round((r.forecast_end - r.planned_end) / DAY_MS) : null;
      const expectedPct =
        r.planned_start !== null && r.planned_end > r.planned_start
          ? Math.min(100, Math.max(0, ((asOf - r.planned_start) / (r.planned_end - r.planned_start)) * 100))
          : null;
      return { ...r, ev, cpi, eac, overrun, slipDays, expectedPct };
    });
    const overBudget = projects.filter((p) => p.cpi !== null && p.cpi < 0.95).sort((a, b) => (b.overrun ?? 0) - (a.overrun ?? 0));
    const late = projects.filter((p) => (p.slipDays ?? 0) > 0 || (p.expectedPct !== null && p.progress_pct < p.expectedPct - 10));
    const totalOverrun = overBudget.reduce((s, p) => s + Math.max(0, p.overrun ?? 0), 0);
    const findings: ReturnType<SolutionTool["run"]>["findings"] = [];
    if (overBudget.length > 0) {
      findings.push({
        severity: "critical",
        title: `${overBudget.length} proje bütçeyi aşma eğiliminde (mevcut verimlilikle tahmini aşım ${fmt(totalOverrun)} TL)`,
        detail: "CPI 0,95'in altında: harcanan her 1 TL karşılığında 0,95 TL'den az iş tamamlanıyor. Aşım tahmini, bugünkü verimliliğin süreceği varsayımına dayanır.",
        evidence: overBudget.slice(0, 5).map((p) => `${p.project}: CPI ${round(p.cpi ?? 0, 2)}, tahmini toplam ${fmt(p.eac ?? 0)} TL (bütçe ${fmt(p.budget)})`),
      });
    }
    if (late.length > 0) {
      findings.push({
        severity: "warning",
        title: `${late.length} proje takvimin gerisinde`,
        detail: "Tahmini bitiş planlanandan sonra veya fiziksel ilerleme zaman bazlı beklentinin 10 puandan fazla gerisinde.",
        evidence: late.slice(0, 5).map((p) => `${p.project}: ${p.slipDays !== null && p.slipDays > 0 ? `${p.slipDays} gün gecikme` : ""}${p.expectedPct !== null ? ` ilerleme %${round(p.progress_pct)} / beklenen %${round(p.expectedPct)}` : ""}`.trim()),
      });
    }
    if (findings.length === 0) findings.push({ severity: "info", title: "Projeler bütçe ve takvim içinde görünüyor", detail: "Tüm projelerde CPI ≥ 0,95 ve gecikme yok.", evidence: [] });
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: projects.length,
      rowsRejected: parsed.rejected + (parsed.rows.length - valid.length),
      metrics: [
        { key: "projects", label: "Proje", value: projects.length },
        { key: "over_budget", label: "Bütçe aşma eğiliminde", value: overBudget.length },
        { key: "forecast_overrun", label: "Tahmini toplam aşım (projeksiyon)", value: round(totalOverrun, 0), unit: "TL" },
        { key: "late", label: "Takvim gerisinde", value: late.length },
      ],
      findings,
      recommendation:
        overBudget.length > 0 || late.length > 0
          ? {
              title: overBudget.length > 0 ? `${overBudget[0].project}: maliyet sapması nedeni ve düzeltme planı` : `${late[0].project}: takvim kurtarma planı`,
              detail:
                "Sapmalı projelerde maliyeti iş kalemine göre ayır (malzeme, taşeron, işçilik), en büyük sapmanın nedenini kaydet; kalan iş için yeniden fiyatlama/hakediş görüşmesi veya kaynak kaydırma kararı al. Haftalık CPI ve takvim sapmasını aynı tabloyla izle.",
              ownerRole: "Proje / şantiye müdürü",
              dueInDays: 14,
              successKpi: this.successKpi,
              target: overBudget.length > 0 ? `CPI'ı 0,95 altında olan ${overBudget.length} projede sapmayı durdurmak` : null,
            }
          : null,
      table: {
        columns: ["Proje", "İlerleme %", "CPI", "Tahmini toplam (TL)", "Bütçe (TL)", "Takvim sapması (gün)"],
        rows: [...projects].sort((a, b) => (a.cpi ?? 9) - (b.cpi ?? 9)).map((p) => [p.project, round(p.progress_pct), p.cpi === null ? null : round(p.cpi, 2), p.eac === null ? null : round(p.eac, 0), round(p.budget, 0), p.slipDays]),
      },
      financialImpact: totalOverrun > 0 ? { label: "Tahmini bütçe aşımı (mevcut verimlilik sürerse)", value: round(totalOverrun, 0), unit: "TL" } : null,
      method: PROJ_METHOD,
    };
  },
};

// ------------------------------------------------------------ Personel devir hızı
type EmpRow = { employee: string; unit: string | null; start_date: number; end_date: number | null };

const WF_METHOD =
  "Dönem = analiz tarihinden geriye 12 ay. Yıllık devir hızı = dönemde ayrılan / dönemin ortalama çalışan sayısı " +
  "(başlangıç ve bitişteki çalışan sayısının ortalaması). Erken ayrılma = işe girişten sonraki ilk 90 gün içinde ayrılanlar. " +
  "Birim bazında karşılaştırılır; nedensellik iddia edilmez.";

export const workforceTurnoverTool: SolutionTool = {
  id: "workforce_turnover",
  name: "Personel devir hızı ve erken ayrılma",
  problem: "Çalışanlar kısa sürede ayrılıyor; hangi birimde ve ne zaman olduğu görünmüyor, işe alım maliyeti tekrar ediyor.",
  method: WF_METHOD,
  successKpi: "12 aylık devir hızı ve ilk 90 günde ayrılan oranı (birim bazında)",
  outcomeMetric: { key: "turnover", direction: "lower_is_better" },
  columns: [
    { key: "employee", label: "Çalışan (sicil/kod)", aliases: ["calisan", "çalışan", "personel", "sicil", "employee_id"], type: "string", required: true, description: "Kişisel veri yerine sicil/kod kullanın" },
    { key: "unit", label: "Birim / lokasyon", aliases: ["birim", "departman", "lokasyon", "sube", "şube", "department"], type: "string", required: false, description: "" },
    { key: "start_date", label: "İşe giriş", aliases: ["giris", "giriş", "ise_giris", "hire_date"], type: "date", required: true, description: "" },
    { key: "end_date", label: "Ayrılış", aliases: ["cikis", "çıkış", "ayrilis", "ayrılış", "termination_date"], type: "date", required: false, description: "Boşsa çalışmaya devam ediyor" },
  ],
  sampleRows: () => {
    const rows: Record<string, unknown>[] = [];
    const units = ["Depo", "Mağaza", "Merkez"];
    let n = 0;
    const add = (unit: string, start: string, end: string | null) => rows.push({ employee: `P-${++n}`, unit, start_date: start, end_date: end });
    for (let i = 0; i < 10; i++) add(units[0], `2025-0${(i % 9) + 1}-10`, i < 6 ? `2026-0${(i % 9) + 1}-20` : null);
    for (let i = 0; i < 6; i++) add(units[0], `2026-0${i + 2}-01`, i < 4 ? `2026-0${i + 3}-15` : null);
    for (let i = 0; i < 12; i++) add(units[1], `2024-0${(i % 9) + 1}-05`, i < 3 ? `2026-0${(i % 9) + 1}-28` : null);
    for (let i = 0; i < 8; i++) add(units[2], `2023-0${(i % 9) + 1}-01`, i < 1 ? "2026-05-31" : null);
    return rows;
  },
  run(raw, options) {
    const parsed = parseRows<EmpRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(WF_METHOD, parsed.issues, parsed.rejected);
    const asOf = toDateMs(options?.asOf) ?? Date.now();
    const from = asOf - 365 * DAY_MS;
    const rows = parsed.rows.filter((r) => r.end_date === null || r.end_date >= r.start_date);
    const activeAt = (t: number, list: EmpRow[]) => list.filter((r) => r.start_date <= t && (r.end_date === null || r.end_date > t)).length;
    const byUnit = new Map<string, EmpRow[]>();
    for (const r of rows) {
      const k = r.unit ?? "(belirtilmemiş)";
      byUnit.set(k, [...(byUnit.get(k) ?? []), r]);
    }
    const stats = [...byUnit].map(([unit, list]) => {
      const avg = (activeAt(from, list) + activeAt(asOf, list)) / 2;
      const leavers = list.filter((r) => r.end_date !== null && r.end_date > from && r.end_date <= asOf);
      const early = leavers.filter((r) => (r.end_date! - r.start_date) / DAY_MS <= 90);
      return { unit, avg, leavers: leavers.length, early: early.length, rate: avg > 0 ? leavers.length / avg : null, headcount: activeAt(asOf, list) };
    }).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0));
    const totAvg = (activeAt(from, rows) + activeAt(asOf, rows)) / 2;
    const totLeavers = stats.reduce((s, x) => s + x.leavers, 0);
    const totEarly = stats.reduce((s, x) => s + x.early, 0);
    const rate = totAvg > 0 ? totLeavers / totAvg : null;
    const worst = stats[0];
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: rows.length,
      rowsRejected: parsed.rejected + (parsed.rows.length - rows.length),
      metrics: [
        { key: "headcount", label: "Güncel çalışan", value: activeAt(asOf, rows) },
        { key: "leavers", label: "Son 12 ayda ayrılan", value: totLeavers },
        { key: "turnover", label: "Yıllık devir hızı", value: rate === null ? null : round(rate * 100), unit: "%" },
        { key: "early_share", label: "Ayrılanlarda ilk 90 gün payı", value: totLeavers > 0 ? round((totEarly / totLeavers) * 100) : 0, unit: "%" },
      ],
      findings: [
        {
          severity: rate !== null && rate >= 0.3 ? "critical" : rate !== null && rate >= 0.15 ? "warning" : "info",
          title: `Son 12 ayda devir hızı %${rate === null ? "—" : round(rate * 100)}; en yüksek: ${worst.unit} (%${worst.rate === null ? "—" : round(worst.rate * 100)})`,
          detail: `${totLeavers} ayrılışın ${totEarly} tanesi ilk 90 gün içinde. Eşikler (%15/%30) bu aracın uyarı sınıflamasıdır, sektör ortalaması değildir.`,
          evidence: stats.map((x) => `${x.unit}: ortalama ${round(x.avg)} kişi, ${x.leavers} ayrılış (${x.early} erken), devir %${x.rate === null ? "—" : round(x.rate * 100)}`),
        },
      ],
      recommendation:
        totLeavers > 0
          ? {
              title: `${worst.unit}: ayrılma nedenlerini kayıt altına al ve ilk 90 gün programını gözden geçir`,
              detail: "Ayrılan çalışanlarla çıkış görüşmesi yap ve nedeni (ücret, vardiya, yönetici, iş yükü, ulaşım) kodla; erken ayrılma yüksekse işe alım kriterlerini ve oryantasyonu güncelle. Üç ay sonra aynı aracı yeniden çalıştırıp birimi karşılaştır.",
              ownerRole: "İK / birim yöneticisi",
              dueInDays: 30,
              successKpi: this.successKpi,
              target: `${worst.unit} devir hızını %${worst.rate === null ? "—" : round(worst.rate * 100)} seviyesinden aşağı çekmek`,
            }
          : null,
      table: {
        columns: ["Birim", "Güncel çalışan", "Ayrılan (12 ay)", "İlk 90 gün", "Devir %"],
        rows: stats.map((x) => [x.unit, x.headcount, x.leavers, x.early, x.rate === null ? null : round(x.rate * 100)]),
      },
      financialImpact: null,
      method: WF_METHOD,
    };
  },
};

// ------------------------------------------------------------ Maliyet artışını fiyata yansıtma
type PassRow = { product: string; period: number; unit_cost: number; unit_price: number };

const PASS_METHOD =
  "Ürün bazında ilk ve son dönem karşılaştırılır: maliyet değişimi % ve fiyat değişimi %. Birim marj = fiyat − maliyet. " +
  "Yansıtma oranı = fiyat artışı (TL) / maliyet artışı (TL). <1 ise maliyet artışının bir kısmı marjdan karşılanmış demektir. " +
  "Marj erimesi = ilk dönem marj oranı − son dönem marj oranı (puan).";

export const costPassThroughTool: SolutionTool = {
  id: "cost_pass_through",
  name: "Maliyet artışının fiyata yansıtılması (marj erimesi)",
  problem: "Hammadde ve enerji maliyeti arttı ama fiyat aynı oranda artırılmadı; marj sessizce eriyor.",
  method: PASS_METHOD,
  successKpi: "Marjı eriyen ürün sayısı ve ortalama yansıtma oranı",
  outcomeMetric: { key: "avg_pass_through", direction: "higher_is_better" },
  columns: [
    { key: "product", label: "Ürün / ürün grubu", aliases: ["urun", "ürün", "urun_grubu", "item", "sku"], type: "string", required: true, description: "" },
    { key: "period", label: "Dönem", aliases: ["donem", "dönem", "ay", "tarih", "month"], type: "date", required: true, description: "Ay başı tarihi" },
    { key: "unit_cost", label: "Birim maliyet", aliases: ["maliyet", "birim_maliyet", "cost"], type: "number", required: true, description: "TL" },
    { key: "unit_price", label: "Birim satış fiyatı", aliases: ["fiyat", "satis_fiyati", "price"], type: "number", required: true, description: "TL (net)" },
  ],
  sampleRows: () => {
    const rows: Record<string, unknown>[] = [];
    const series: [string, number[], number[]][] = [
      ["PVC boru 110", [100, 108, 118, 127], [140, 142, 146, 150]],
      ["PE film", [60, 63, 66, 70], [85, 90, 94, 99]],
      ["Plastik kasa", [40, 41, 44, 47], [70, 70, 72, 72]],
    ];
    for (const [p, cost, price] of series) cost.forEach((c, i) => rows.push({ product: p, period: `2026-0${i + 6}-01`, unit_cost: c, unit_price: price[i] }));
    return rows;
  },
  run(raw) {
    const parsed = parseRows<PassRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(PASS_METHOD, parsed.issues, parsed.rejected);
    const byProduct = new Map<string, PassRow[]>();
    for (const r of parsed.rows.filter((x) => x.unit_cost > 0 && x.unit_price > 0)) byProduct.set(r.product, [...(byProduct.get(r.product) ?? []), r]);
    const items = [...byProduct]
      .map(([product, list]) => {
        list.sort((a, b) => a.period - b.period);
        const first = list[0];
        const last = list[list.length - 1];
        if (list.length < 2) return null;
        const costUp = last.unit_cost - first.unit_cost;
        const priceUp = last.unit_price - first.unit_price;
        const m0 = (first.unit_price - first.unit_cost) / first.unit_price;
        const m1 = (last.unit_price - last.unit_cost) / last.unit_price;
        return {
          product,
          periods: list.length,
          costPct: (costUp / first.unit_cost) * 100,
          pricePct: (priceUp / first.unit_price) * 100,
          passThrough: costUp > 0 ? priceUp / costUp : null,
          erosion: (m0 - m1) * 100,
          m0: m0 * 100,
          m1: m1 * 100,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.erosion - a.erosion);
    if (items.length === 0) return emptyResult(PASS_METHOD, ["Her ürün için en az iki dönem gerekli."], parsed.rejected);
    const eroded = items.filter((i) => i.erosion > 1);
    const withPt = items.filter((i) => i.passThrough !== null);
    const avgPt = withPt.length ? withPt.reduce((s, i) => s + (i.passThrough ?? 0), 0) / withPt.length : null;
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: parsed.rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "products", label: "Ürün", value: items.length },
        { key: "eroded", label: "Marjı eriyen ürün (>1 puan)", value: eroded.length },
        { key: "avg_pass_through", label: "Ortalama yansıtma oranı", value: avgPt === null ? null : round(avgPt, 2) },
        { key: "max_erosion", label: "En büyük marj erimesi", value: round(items[0].erosion), unit: "puan" },
      ],
      findings: [
        ...(eroded.length > 0
          ? [{
              severity: eroded.some((i) => i.m1 < 0) ? ("critical" as const) : ("warning" as const),
              title: `${eroded.length} üründe marj eridi; maliyet artışı fiyata tam yansıtılmadı`,
              detail: "Yansıtma oranı 1'in altında: maliyetteki her 1 TL artışın bir kısmı marjdan karşılanıyor.",
              evidence: eroded.slice(0, 5).map((i) => `${i.product}: maliyet +%${round(i.costPct)}, fiyat +%${round(i.pricePct)}, marj %${round(i.m0)} → %${round(i.m1)}`),
            }]
          : [{ severity: "info" as const, title: "Marj korunmuş", detail: "Maliyet artışları fiyata yansıtılmış görünüyor.", evidence: [] }]),
      ],
      recommendation:
        eroded.length > 0
          ? {
              title: `${eroded[0].product} başta olmak üzere fiyat güncelleme ve sözleşme endeksleme`,
              detail: "Marjı eriyen ürünlerde hedef marjı koruyacak fiyatı hesapla; uzun vadeli sözleşmelere hammadde/enerji endeksli fiyat maddesi ekle; fiyat artışı mümkün değilse maliyet (reçete, tedarikçi) seçeneklerini değerlendir.",
              ownerRole: "Satış / fiyatlama sorumlusu",
              dueInDays: 21,
              successKpi: this.successKpi,
              target: `Marj erimesini ${eroded.length} üründe durdurmak (hedef marj yönetim kararıdır)`,
            }
          : null,
      table: {
        columns: ["Ürün", "Maliyet değişimi %", "Fiyat değişimi %", "Yansıtma oranı", "Marj ilk %", "Marj son %"],
        rows: items.map((i) => [i.product, round(i.costPct), round(i.pricePct), i.passThrough === null ? null : round(i.passThrough, 2), round(i.m0), round(i.m1)]),
      },
      financialImpact: null,
      method: PASS_METHOD,
    };
  },
};

// ------------------------------------------------------------ Ekipman arıza güvenilirliği
type FailRow = { asset: string; failure_start: number; failure_end: number; cause: string | null };

const REL_METHOD =
  "Arıza kaydından: arıza sayısı, toplam duruş (saat), MTTR = toplam onarım süresi / arıza sayısı, " +
  "MTBF = (gözlem dönemi − toplam duruş) / arıza sayısı. Gözlem dönemi = ilk arıza başlangıcı ile son arıza bitişi arası (en az 30 gün kabul edilir). " +
  "Neden bazında duruş Pareto'su çıkarılır.";

export const assetReliabilityTool: SolutionTool = {
  id: "asset_reliability",
  name: "Ekipman arızaları: MTBF, MTTR ve kök neden Pareto'su",
  problem: "Aynı makineler tekrar tekrar arızalanıyor; bakım reaktif yapılıyor, duruşun asıl nedeni bilinmiyor.",
  method: REL_METHOD,
  successKpi: "En çok duruş yaratan ekipmanda MTBF ve toplam arıza saati",
  outcomeMetric: { key: "downtime_h", direction: "lower_is_better" },
  columns: [
    { key: "asset", label: "Ekipman / araç", aliases: ["ekipman", "makine", "arac", "araç", "varlik", "asset", "machine"], type: "string", required: true, description: "" },
    { key: "failure_start", label: "Arıza başlangıcı", aliases: ["ariza_baslangic", "baslangic", "start"], type: "date", required: true, description: "Tarih-saat (YYYY-AA-GGTHH:MM)" },
    { key: "failure_end", label: "Onarım bitişi", aliases: ["ariza_bitis", "bitis", "end"], type: "date", required: true, description: "" },
    { key: "cause", label: "Neden", aliases: ["neden", "ariza_nedeni", "cause", "kategori"], type: "string", required: false, description: "Hidrolik, elektrik, aşınma…" },
  ],
  sampleRows: () => [
    { asset: "Pres 1", failure_start: "2026-09-02T08:00", failure_end: "2026-09-02T14:00", cause: "Hidrolik kaçak" },
    { asset: "Pres 1", failure_start: "2026-09-21T10:00", failure_end: "2026-09-21T19:00", cause: "Hidrolik kaçak" },
    { asset: "Pres 1", failure_start: "2026-10-09T07:00", failure_end: "2026-10-09T12:00", cause: "Elektrik" },
    { asset: "Pres 1", failure_start: "2026-10-30T09:00", failure_end: "2026-10-30T20:00", cause: "Hidrolik kaçak" },
    { asset: "CNC 2", failure_start: "2026-09-15T13:00", failure_end: "2026-09-15T16:00", cause: "Takım kırılması" },
    { asset: "CNC 2", failure_start: "2026-11-05T08:00", failure_end: "2026-11-05T10:00", cause: "Takım kırılması" },
    { asset: "Forklift 3", failure_start: "2026-10-01T08:00", failure_end: "2026-10-03T08:00", cause: "Parça bekleme" },
  ],
  run(raw) {
    const parsed = parseRows<FailRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(REL_METHOD, parsed.issues, parsed.rejected);
    const rows = parsed.rows.filter((r) => r.failure_end > r.failure_start);
    if (rows.length === 0) return emptyResult(REL_METHOD, ["Onarım bitişi başlangıçtan sonra olmalı."], parsed.rows.length);
    const byAsset = new Map<string, FailRow[]>();
    for (const r of rows) byAsset.set(r.asset, [...(byAsset.get(r.asset) ?? []), r]);
    const start = Math.min(...rows.map((r) => r.failure_start));
    const end = Math.max(...rows.map((r) => r.failure_end));
    const windowH = Math.max(30 * 24, (end - start) / 3_600_000);
    const assets = [...byAsset].map(([asset, list]) => {
      const downH = list.reduce((s, r) => s + (r.failure_end - r.failure_start) / 3_600_000, 0);
      return { asset, n: list.length, downH, mttr: downH / list.length, mtbf: (windowH - downH) / list.length };
    }).sort((a, b) => b.downH - a.downH);
    const causes = new Map<string, number>();
    for (const r of rows) causes.set(r.cause ?? "(belirtilmemiş)", (causes.get(r.cause ?? "(belirtilmemiş)") ?? 0) + (r.failure_end - r.failure_start) / 3_600_000);
    const causeRank = [...causes].sort((a, b) => b[1] - a[1]);
    const totalDown = assets.reduce((s, a) => s + a.downH, 0);
    const worst = assets[0];
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: rows.length,
      rowsRejected: parsed.rejected + (parsed.rows.length - rows.length),
      metrics: [
        { key: "failures", label: "Arıza", value: rows.length },
        { key: "downtime_h", label: "Toplam duruş", value: round(totalDown), unit: "saat" },
        { key: "worst_asset", label: "En çok duruş", value: worst.asset },
        { key: "worst_mtbf_h", label: "En çok duruşta MTBF", value: round(worst.mtbf), unit: "saat" },
        { key: "top_cause", label: "En büyük neden", value: causeRank[0][0] },
      ],
      findings: [
        {
          severity: worst.n >= 3 ? "critical" : "warning",
          title: `${worst.asset}: ${worst.n} arıza, ${round(worst.downH)} saat duruş (toplamın %${round((worst.downH / totalDown) * 100)}'i)`,
          detail: `MTBF ${round(worst.mtbf)} saat, MTTR ${round(worst.mttr, 1)} saat. Gözlem penceresi ${round(windowH / 24)} gün.`,
          evidence: assets.slice(0, 5).map((a) => `${a.asset}: ${a.n} arıza, ${round(a.downH)} saat, MTTR ${round(a.mttr, 1)} saat`),
        },
        {
          severity: "info",
          title: `Duruşun en büyük nedeni: ${causeRank[0][0]} (%${round((causeRank[0][1] / totalDown) * 100)})`,
          detail: "Neden bazında duruş saati dağılımı (Pareto).",
          evidence: causeRank.slice(0, 5).map(([c, h]) => `${c}: ${round(h)} saat`),
        },
      ],
      recommendation: {
        title: `${worst.asset} için "${causeRank[0][0]}" nedenine kök neden analizi ve planlı bakım`,
        detail: "En çok duruş yaratan ekipmanda tekrarlayan nedene kök neden analizi yap; planlı bakım aralığını MTBF'nin altına çek ve kritik yedek parçayı stokta tut. Arıza kayıtlarında neden alanını zorunlu hale getir.",
        ownerRole: "Bakım müdürü",
        dueInDays: 30,
        successKpi: this.successKpi,
        target: `${worst.asset} MTBF'sini ${round(worst.mtbf)} saatin üzerine çıkarmak`,
      },
      table: {
        columns: ["Ekipman", "Arıza", "Duruş (saat)", "MTTR (saat)", "MTBF (saat)"],
        rows: assets.map((a) => [a.asset, a.n, round(a.downH), round(a.mttr, 1), round(a.mtbf)]),
      },
      financialImpact: null,
      method: REL_METHOD,
    };
  },
};
