import { DAY_MS, emptyResult, fmt, parseRows, round, type SolutionTool, type ToolFinding } from "./framework";

/* ------------------------------------------------------------------ */
/* Nakit akışı ve likidite pisti                                        */
/* ------------------------------------------------------------------ */

type CashRow = { date: number; inflow: number; outflow: number; opening_cash: number | null; note: string | null };

const CASH_METHOD =
  "Dönemler tarihe göre sıralanır ve aynı tarihli satırlar toplanır. Bakiye(t) = açılış nakdi + Σ(giriş − çıkış). " +
  "Açılış nakdi 'acilis_nakdi' sütunundaki ilk dolu değerdir (yoksa 0 kabul edilir ve bu açıkça bildirilir). " +
  "İlk açık dönemi = bakiyenin ilk kez sıfırın altına indiği tarih; finansman ihtiyacı = en düşük bakiyenin negatif kısmı. " +
  "Güvenlik tamponu = ortalama dönem çıkışı; en düşük bakiye bunun altındaysa uyarı verilir.";

export const cashFlowRunwayTool: SolutionTool = {
  id: "cash_flow_runway",
  name: "Nakit akışı projeksiyonu ve likidite açığı",
  problem: "Kâğıt üzerinde kârlı olsa da ödemeler tahsilatlardan önce geldiğinde nakit açığı oluşur; hangi hafta sıkışılacağı görünmüyor.",
  method: CASH_METHOD,
  successKpi: "En düşük öngörülen nakit bakiyesi ve finansman açığı (TL)",
  outcomeMetric: { key: "min_balance", direction: "higher_is_better" },
  columns: [
    { key: "date", label: "Dönem / tarih", aliases: ["tarih", "hafta", "donem", "dönem", "period", "week", "ay"], type: "date", required: true, description: "Haftalık veya aylık dönem başlangıcı" },
    { key: "inflow", label: "Nakit girişi", aliases: ["giris", "giriş", "tahsilat", "inflow", "nakit_girisi", "gelir"], type: "number", required: true, description: "Beklenen tahsilat, TL" },
    { key: "outflow", label: "Nakit çıkışı", aliases: ["cikis", "çıkış", "odeme", "ödeme", "outflow", "nakit_cikisi", "gider"], type: "number", required: true, description: "Maaş, tedarikçi, vergi, kredi ödemeleri, TL" },
    { key: "opening_cash", label: "Açılış nakdi", aliases: ["acilis_nakdi", "açılış_nakdi", "acilis", "opening_cash", "kasa"], type: "number", required: false, description: "Yalnızca ilk satırda; TL" },
    { key: "note", label: "Açıklama", aliases: ["aciklama", "açıklama", "note", "kalem"], type: "string", required: false, description: "" },
  ],
  sampleRows: () => [
    { date: "2026-12-07", inflow: 420000, outflow: 380000, opening_cash: 250000, note: "Dönem başı" },
    { date: "2026-12-14", inflow: 310000, outflow: 395000, note: "" },
    { date: "2026-12-21", inflow: 280000, outflow: 520000, note: "Maaş + SGK" },
    { date: "2026-12-28", inflow: 350000, outflow: 410000, note: "Yıl sonu tedarikçi ödemeleri" },
    { date: "2027-01-04", inflow: 460000, outflow: 300000, note: "" },
    { date: "2027-01-11", inflow: 390000, outflow: 330000, note: "" },
  ],
  run(raw) {
    const parsed = parseRows<CashRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(CASH_METHOD, parsed.issues, parsed.rejected);
    const opening = parsed.rows.find((r) => r.opening_cash !== null)?.opening_cash ?? null;
    const byDate = new Map<number, { inflow: number; outflow: number }>();
    for (const r of parsed.rows) {
      const c = byDate.get(r.date) ?? { inflow: 0, outflow: 0 };
      c.inflow += r.inflow;
      c.outflow += r.outflow;
      byDate.set(r.date, c);
    }
    const periods = [...byDate].sort((a, b) => a[0] - b[0]);
    let balance = opening ?? 0;
    let minBalance = Infinity;
    let minDate = periods[0][0];
    let firstNegative: number | null = null;
    const lines: { date: number; inflow: number; outflow: number; net: number; balance: number }[] = [];
    for (const [date, c] of periods) {
      balance += c.inflow - c.outflow;
      lines.push({ date, inflow: c.inflow, outflow: c.outflow, net: c.inflow - c.outflow, balance });
      if (balance < minBalance) {
        minBalance = balance;
        minDate = date;
      }
      if (balance < 0 && firstNegative === null) firstNegative = date;
    }
    const avgOutflow = periods.reduce((s, [, c]) => s + c.outflow, 0) / periods.length;
    const totalNet = lines.reduce((s, l) => s + l.net, 0);
    const gap = Math.max(0, -minBalance);
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const findings: ToolFinding[] = [];
    if (opening === null) {
      findings.push({ severity: "info", title: "Açılış nakdi verilmedi; 0 kabul edildi", detail: "Bakiye yalnızca dönem net akışlarından hesaplandı; gerçek kasa/banka bakiyesini 'acilis_nakdi' sütununa ekleyin.", evidence: [] });
    }
    if (firstNegative !== null) {
      findings.push({
        severity: "critical",
        title: `${iso(firstNegative)} döneminde nakit açığı; en büyük açık ${fmt(gap)} TL`,
        detail: `Bakiye ilk kez ${iso(firstNegative)} tarihinde sıfırın altına iniyor; en düşük bakiye ${iso(minDate)} döneminde ${fmt(minBalance)} TL.`,
        evidence: lines.filter((l) => l.balance < 0).slice(0, 5).map((l) => `${iso(l.date)}: giriş ${fmt(l.inflow)}, çıkış ${fmt(l.outflow)}, bakiye ${fmt(l.balance)} TL`),
      });
    } else if (minBalance < avgOutflow) {
      findings.push({
        severity: "warning",
        title: `Bakiye ${iso(minDate)} döneminde güvenlik tamponunun altına iniyor (${fmt(minBalance)} TL)`,
        detail: `En düşük bakiye ortalama bir dönemlik çıkışın (${fmt(avgOutflow)} TL) altında; beklenmeyen bir gecikme açığa dönüşür.`,
        evidence: [],
      });
    }
    const worstNet = [...lines].sort((a, b) => a.net - b.net).slice(0, 3).filter((l) => l.net < 0);
    if (worstNet.length > 0) {
      findings.push({ severity: "info", title: "En büyük net çıkış dönemleri", detail: "Ödeme takvimi bu dönemlerde yoğunlaşıyor.", evidence: worstNet.map((l) => `${iso(l.date)}: net ${fmt(l.net)} TL`) });
    }
    const daysToGap = firstNegative !== null ? Math.max(3, Math.min(30, Math.round((firstNegative - periods[0][0]) / DAY_MS))) : 14;
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: parsed.rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "opening_cash", label: "Açılış nakdi", value: opening === null ? null : round(opening, 0), unit: "TL" },
        { key: "min_balance", label: "En düşük bakiye", value: round(minBalance, 0), unit: "TL" },
        { key: "min_balance_date", label: "En düşük bakiye dönemi", value: iso(minDate) },
        { key: "first_negative", label: "İlk açık dönemi", value: firstNegative === null ? "yok" : iso(firstNegative) },
        { key: "funding_gap", label: "Finansman açığı", value: round(gap, 0), unit: "TL" },
        { key: "net_flow", label: "Dönem boyunca net akış", value: round(totalNet, 0), unit: "TL" },
      ],
      findings,
      recommendation: {
        title: firstNegative !== null ? "Açık döneminden önce nakit açığını kapat" : "Likidite tamponunu koru, ödeme takvimini dengele",
        detail: firstNegative !== null
          ? `${iso(firstNegative)} öncesinde ${fmt(gap)} TL kaynak sağla: vadesi geçmiş alacakları öne çek, ertelenebilir ödemeleri açık döneminin sonrasına taşı, gerekirse kısa vadeli kredi limitini şimdiden ayarla. Projeksiyonu her hafta gerçekleşenle güncelle.`
          : "Büyük çıkış dönemlerinden önce tahsilatı hızlandır, tedarikçi ödemelerini dönemlere yay; projeksiyonu haftalık güncelle.",
        ownerRole: "Finans müdürü / CFO",
        dueInDays: daysToGap,
        successKpi: this.successKpi,
        target: firstNegative !== null ? `En düşük bakiyeyi ${fmt(minBalance)} TL'den en az 0 TL'ye (tercihen ${fmt(avgOutflow)} TL tampona) çıkarmak` : null,
      },
      table: {
        columns: ["Dönem", "Giriş (TL)", "Çıkış (TL)", "Net (TL)", "Bakiye (TL)"],
        rows: lines.map((l) => [iso(l.date), round(l.inflow, 0), round(l.outflow, 0), round(l.net, 0), round(l.balance, 0)]),
      },
      financialImpact: gap > 0 ? { label: "Finansman açığı", value: round(gap, 0), unit: "TL" } : null,
      method: CASH_METHOD,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Vardiya ve personel planlama                                         */
/* ------------------------------------------------------------------ */

type ShiftRow = { slot: string; location: string | null; required_staff: number; scheduled_staff: number; slot_hours: number | null; hourly_cost: number | null };

const SHIFT_METHOD =
  "Her vardiya/saat dilimi için açık = gereken − planlanan personel. Eksik personel-saat = Σ max(açık,0) × dilim saati; " +
  "fazla personel-saat = Σ max(−açık,0) × dilim saati (dilim saati verilmezse 8). Kapsama oranı = Σ min(planlanan, gereken) / Σ gereken. " +
  "Fazla personel maliyeti = fazla personel-saat × saatlik maliyet (verildiyse). Taşınabilir kapasite = min(toplam eksik, toplam fazla) personel-dilim; " +
  "yeniden dağıtım aynı lokasyon ve yetkinlik varsayımıyla yapılır.";

export const shiftCoverageTool: SolutionTool = {
  id: "shift_coverage",
  name: "Vardiya kapsaması: eksik ve fazla personel",
  problem: "Bazı vardiyalar eksik personelle hizmet aksatırken başkaları fazla personelle maliyet yaratıyor; plan talebe göre yapılmıyor.",
  method: SHIFT_METHOD,
  successKpi: "Vardiya kapsama oranı ve eksik personel-saat",
  outcomeMetric: { key: "coverage", direction: "higher_is_better" },
  columns: [
    { key: "slot", label: "Vardiya / saat dilimi", aliases: ["vardiya", "dilim", "saat_dilimi", "shift", "slot", "gun_vardiya"], type: "string", required: true, description: "ör. Pzt 08-16" },
    { key: "location", label: "Lokasyon / birim", aliases: ["lokasyon", "birim", "sube", "şube", "servis", "nokta", "location", "departman"], type: "string", required: false, description: "" },
    { key: "required_staff", label: "Gereken personel", aliases: ["gereken", "ihtiyac", "ihtiyaç", "talep", "required", "gereken_personel", "norm"], type: "number", required: true, description: "Talep/standarda göre kişi" },
    { key: "scheduled_staff", label: "Planlanan personel", aliases: ["planlanan", "mevcut", "scheduled", "planlanan_personel", "atanan"], type: "number", required: true, description: "Kişi" },
    { key: "slot_hours", label: "Dilim saati", aliases: ["saat", "sure", "süre", "hours", "dilim_saati"], type: "number", required: false, description: "Varsayılan 8" },
    { key: "hourly_cost", label: "Saatlik maliyet", aliases: ["saatlik_maliyet", "saat_ucreti", "hourly_cost", "ucret"], type: "number", required: false, description: "TL, işveren maliyeti" },
  ],
  sampleRows: () => [
    { slot: "Pzt 08-16", location: "Acil", required_staff: 9, scheduled_staff: 7, slot_hours: 8, hourly_cost: 420 },
    { slot: "Pzt 16-24", location: "Acil", required_staff: 8, scheduled_staff: 8, slot_hours: 8, hourly_cost: 420 },
    { slot: "Pzt 00-08", location: "Acil", required_staff: 5, scheduled_staff: 7, slot_hours: 8, hourly_cost: 460 },
    { slot: "Sal 08-16", location: "Poliklinik", required_staff: 6, scheduled_staff: 8, slot_hours: 8, hourly_cost: 380 },
    { slot: "Sal 16-24", location: "Poliklinik", required_staff: 4, scheduled_staff: 3, slot_hours: 8, hourly_cost: 380 },
    { slot: "Cmt 08-16", location: "Acil", required_staff: 11, scheduled_staff: 8, slot_hours: 8, hourly_cost: 450 },
  ],
  run(raw) {
    const parsed = parseRows<ShiftRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(SHIFT_METHOD, parsed.issues, parsed.rejected);
    const rows = parsed.rows.filter((r) => r.required_staff >= 0 && r.scheduled_staff >= 0);
    const items = rows.map((r) => {
      const hours = r.slot_hours && r.slot_hours > 0 ? r.slot_hours : 8;
      const gap = r.required_staff - r.scheduled_staff;
      return { ...r, hours, gap, underHours: Math.max(0, gap) * hours, overHours: Math.max(0, -gap) * hours, overCost: r.hourly_cost !== null ? Math.max(0, -gap) * hours * r.hourly_cost : null };
    });
    const required = items.reduce((s, i) => s + i.required_staff, 0);
    const covered = items.reduce((s, i) => s + Math.min(i.scheduled_staff, i.required_staff), 0);
    const coverage = required > 0 ? covered / required : 1;
    const under = items.filter((i) => i.gap > 0).sort((a, b) => b.underHours - a.underHours);
    const over = items.filter((i) => i.gap < 0).sort((a, b) => b.overHours - a.overHours);
    const underHours = under.reduce((s, i) => s + i.underHours, 0);
    const overHours = over.reduce((s, i) => s + i.overHours, 0);
    const costKnown = over.filter((i) => i.overCost !== null);
    const overCost = costKnown.reduce((s, i) => s + (i.overCost ?? 0), 0);
    const transferable = Math.min(under.reduce((s, i) => s + i.gap, 0), over.reduce((s, i) => s - i.gap, 0));
    const label = (i: (typeof items)[number]) => `${i.location ? `${i.location} · ` : ""}${i.slot}`;
    const findings: ToolFinding[] = [];
    if (under.length > 0) {
      findings.push({
        severity: coverage < 0.9 ? "critical" : "warning",
        title: `${under.length} vardiyada eksik personel; toplam ${fmt(underHours)} personel-saat`,
        detail: `Kapsama oranı %${round(coverage * 100)}. Eksik vardiyalarda hizmet seviyesi ve iş güvenliği riski artar.`,
        evidence: under.slice(0, 5).map((i) => `${label(i)}: gereken ${i.required_staff}, planlanan ${i.scheduled_staff} (−${i.gap})`),
      });
    }
    if (over.length > 0) {
      findings.push({
        severity: "warning",
        title: `${over.length} vardiyada fazla personel; ${fmt(overHours)} personel-saat${costKnown.length > 0 ? `, ${fmt(overCost)} TL` : ""}`,
        detail: transferable > 0 ? `${transferable} personel-dilim eksik vardiyalara kaydırılabilir (aynı lokasyon/yetkinlik varsayımıyla).` : "Fazla kapasite eksik vardiyaları karşılamıyor.",
        evidence: over.slice(0, 5).map((i) => `${label(i)}: gereken ${i.required_staff}, planlanan ${i.scheduled_staff} (+${-i.gap})`),
      });
    }
    if (findings.length === 0) findings.push({ severity: "info", title: "Plan talebi karşılıyor", detail: "Tüm vardiyalarda planlanan personel gereken sayıya eşit.", evidence: [] });
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: items.length,
      rowsRejected: parsed.rejected + (parsed.rows.length - rows.length),
      metrics: [
        { key: "coverage", label: "Kapsama oranı", value: round(coverage * 100), unit: "%" },
        { key: "under_hours", label: "Eksik personel-saat", value: round(underHours, 0), unit: "saat" },
        { key: "over_hours", label: "Fazla personel-saat", value: round(overHours, 0), unit: "saat" },
        { key: "over_cost", label: "Fazla personel maliyeti", value: costKnown.length > 0 ? round(overCost, 0) : null, unit: "TL" },
        { key: "transferable", label: "Kaydırılabilir personel-dilim", value: transferable },
      ],
      findings,
      recommendation: under.length > 0 || over.length > 0
        ? {
            title: "Vardiya planını talebe göre yeniden dağıt",
            detail: `Fazla personelli ${over.length} vardiyadan ${transferable} personel-dilimi eksik vardiyalara kaydır; kalan açık için ek vardiya/geçici personel kararını ver. Gereken personel normunu (talep verisi) her dönem güncelle.`,
            ownerRole: "Operasyon / vardiya planlama sorumlusu",
            dueInDays: 7,
            successKpi: this.successKpi,
            target: `Kapsama oranını %${round(coverage * 100)}'den %100'e, eksik personel-saati ${fmt(underHours)}'ten 0'a indirmek`,
          }
        : null,
      table: {
        columns: ["Lokasyon", "Vardiya", "Gereken", "Planlanan", "Fark", "Eksik saat", "Fazla saat"],
        rows: [...under, ...over].slice(0, 20).map((i) => [i.location ?? "", i.slot, i.required_staff, i.scheduled_staff, -i.gap, i.underHours, i.overHours]),
      },
      financialImpact: costKnown.length > 0 && overCost > 0 ? { label: "Fazla personel maliyeti (plan dönemi)", value: round(overCost, 0), unit: "TL" } : null,
      method: SHIFT_METHOD,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Operasyonel anomali ve erken uyarı                                   */
/* ------------------------------------------------------------------ */

type AnomalyRow = { date: number; metric: string; value: number };

const ANOMALY_METHOD =
  "Her gösterge kendi geçmişiyle karşılaştırılır. Her nokta için önceki en çok 28 gözlemin medyanı ve medyan mutlak sapması (MAD) hesaplanır; " +
  "sağlam z = 0,6745 × (değer − medyan) / MAD (Iglewicz–Hoaglin). |z| > 3,5 aykırı kabul edilir. En az 7 geçmiş gözlem gerekir. " +
  "MAD = 0 ise (sabit seri) medyandan her sapma aykırı sayılır. Son tarihteki aykırılıklar 'güncel uyarı' olarak işaretlenir. Nedensellik iddia edilmez.";

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const metricAnomalyTool: SolutionTool = {
  id: "metric_anomaly",
  name: "Operasyonel anomali ve erken uyarı",
  problem: "Arıza, kayıp, şikâyet veya tüketim göstergelerindeki olağandışı sıçramalar fark edildiğinde iş işten geçmiş oluyor.",
  method: ANOMALY_METHOD,
  successKpi: "Güncel aykırı gösterge sayısı ve uyarıdan aksiyona geçen süre",
  outcomeMetric: { key: "current_anomalies", direction: "lower_is_better" },
  columns: [
    { key: "date", label: "Tarih", aliases: ["tarih", "gun", "gün", "date", "donem", "dönem"], type: "date", required: true, description: "" },
    { key: "metric", label: "Gösterge", aliases: ["gosterge", "gösterge", "metric", "kpi", "olcum", "ölçüm", "seri", "sensor", "sensör"], type: "string", required: true, description: "ör. Günlük arıza çağrısı" },
    { key: "value", label: "Değer", aliases: ["deger", "değer", "value", "miktar", "adet"], type: "number", required: true, description: "" },
  ],
  sampleRows: () => {
    const base = [118, 121, 117, 123, 119, 122, 120, 118, 124, 121, 119, 122, 120, 181];
    const comp = [14, 15, 13, 16, 14, 15, 14, 13, 15, 14, 16, 15, 14, 15];
    return base.flatMap((v, i) => {
      const d = new Date(Date.UTC(2026, 10, 18 + i)).toISOString().slice(0, 10);
      return [
        { date: d, metric: "Şebeke arıza çağrısı (adet)", value: v },
        { date: d, metric: "Müşteri şikâyeti (adet)", value: comp[i] },
      ];
    });
  },
  run(raw) {
    const parsed = parseRows<AnomalyRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(ANOMALY_METHOD, parsed.issues, parsed.rejected);
    const series = new Map<string, AnomalyRow[]>();
    for (const r of parsed.rows) series.set(r.metric, [...(series.get(r.metric) ?? []), r]);
    const latest = Math.max(...parsed.rows.map((r) => r.date));
    const anomalies: { metric: string; date: number; value: number; baseline: number; z: number }[] = [];
    const tooShort: string[] = [];
    for (const [metric, rows] of series) {
      const s = [...rows].sort((a, b) => a.date - b.date);
      if (s.length < 8) {
        tooShort.push(metric);
        continue;
      }
      for (let i = 7; i < s.length; i++) {
        const hist = s.slice(Math.max(0, i - 28), i).map((r) => r.value);
        const med = median(hist);
        const mad = median(hist.map((x) => Math.abs(x - med)));
        const z = mad > 0 ? (0.6745 * (s[i].value - med)) / mad : s[i].value === med ? 0 : Math.sign(s[i].value - med) * Infinity;
        if (Math.abs(z) > 3.5) anomalies.push({ metric, date: s[i].date, value: s[i].value, baseline: med, z });
      }
    }
    const current = anomalies.filter((a) => a.date === latest);
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const zText = (z: number) => (Number.isFinite(z) ? fmt(z, 1) : "sabit seriden sapma");
    const findings: ToolFinding[] = [];
    if (current.length > 0) {
      findings.push({
        severity: "critical",
        title: `${current.length} gösterge son tarihte (${iso(latest)}) olağandışı`,
        detail: "Bu sapmalar kendi geçmişlerine göre istatistiksel olarak olağandışı; neden henüz bilinmiyor ve sahada doğrulanmalı.",
        evidence: current.map((a) => `${a.metric}: ${fmt(a.value, 1)} (olağan ≈ ${fmt(a.baseline, 1)}, z = ${zText(a.z)})`),
      });
    }
    const past = anomalies.filter((a) => a.date !== latest);
    if (past.length > 0) {
      findings.push({ severity: "warning", title: `Geçmişte ${past.length} aykırı gözlem`, detail: "Tekrarlayan aykırılıklar kalıcı bir soruna işaret edebilir.", evidence: past.slice(-5).map((a) => `${iso(a.date)} ${a.metric}: ${fmt(a.value, 1)} (z = ${zText(a.z)})`) });
    }
    if (tooShort.length > 0) findings.push({ severity: "info", title: `${tooShort.length} gösterge için yetersiz geçmiş`, detail: "Aykırılık için en az 8 gözlem gerekir.", evidence: tooShort.slice(0, 5) });
    if (anomalies.length === 0 && tooShort.length < series.size) findings.push({ severity: "info", title: "Olağandışı sapma yok", detail: "Tüm göstergeler kendi geçmiş aralığında.", evidence: [] });
    return {
      ok: tooShort.length < series.size,
      issues: tooShort.length === series.size ? [...parsed.issues, "Hiçbir göstergede en az 8 gözlem yok."] : parsed.issues,
      rowsUsed: parsed.rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "series", label: "İncelenen gösterge", value: series.size },
        { key: "current_anomalies", label: "Güncel uyarı", value: current.length },
        { key: "all_anomalies", label: "Toplam aykırı gözlem", value: anomalies.length },
        { key: "latest", label: "Son tarih", value: iso(latest) },
      ],
      findings,
      recommendation: current.length > 0
        ? {
            title: "Güncel aykırılıkları sahada doğrula ve kök nedeni bul",
            detail: "Uyarı veren göstergelerin sorumlusu 24 saat içinde sahada doğrulama yapsın; gerçek sorun ise kök neden ve düzeltici aksiyonu kaydetsin, yanlış alarmsa veri kaynağı düzeltilsin.",
            ownerRole: "Operasyon müdürü",
            dueInDays: 2,
            successKpi: this.successKpi,
            target: `${current.length} güncel uyarının tamamını 2 gün içinde doğrulanmış/kapatılmış duruma getirmek`,
          }
        : null,
      table: {
        columns: ["Tarih", "Gösterge", "Değer", "Olağan (medyan)", "Sağlam z"],
        rows: [...anomalies].sort((a, b) => b.date - a.date).slice(0, 20).map((a) => [iso(a.date), a.metric, round(a.value, 2), round(a.baseline, 2), Number.isFinite(a.z) ? round(a.z, 1) : null]),
      },
      financialImpact: null,
      method: ANOMALY_METHOD,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Su dengesi ve gelir getirmeyen su (NRW)                              */
/* ------------------------------------------------------------------ */

type WaterRow = { zone: string; system_input: number; billed: number; unbilled_authorized: number | null; length_km: number | null; days: number | null; unit_value: number | null };

const WATER_METHOD =
  "IWA su dengesi: Gelir getirmeyen su (NRW) = sisteme giren su − faturalanan yetkili tüketim; NRW oranı = NRW / sisteme giren su. " +
  "Su kayıpları = sisteme giren − faturalanan − faturalanmayan yetkili tüketim (görünür + fiziki kayıp; ayrıştırma sayaç/hırsızlık tahmini gerektirir). " +
  "Kayıp / şebeke km / gün = su kayıpları / şebeke uzunluğu / dönem günü (uzunluk verilirse; dönem varsayılan 30 gün). " +
  "Parasal değer = NRW m³ × birim değer (verilirse; satış tarifesi veya üretim maliyeti — hangisi olduğu yönetim kararıdır). Bölgeler kayıp hacmine göre sıralanır.";

export const waterBalanceTool: SolutionTool = {
  id: "water_balance",
  name: "Su dengesi: kayıp-kaçak ve gelir getirmeyen su",
  problem: "Üretilen suyun önemli bir kısmı faturalanmıyor; hangi bölgede fiziki kayıp, hangisinde sayaç/kaçak sorunu olduğu bilinmiyor.",
  method: WATER_METHOD,
  successKpi: "Gelir getirmeyen su oranı (%) ve bölge bazında kayıp hacmi (m³)",
  outcomeMetric: { key: "nrw_rate", direction: "lower_is_better" },
  columns: [
    { key: "zone", label: "Bölge / DMA", aliases: ["bolge", "bölge", "dma", "zone", "izole_bolge", "mahalle", "hat"], type: "string", required: true, description: "İzole ölçüm bölgesi" },
    { key: "system_input", label: "Sisteme giren su (m³)", aliases: ["sisteme_giren", "giris_hacmi", "uretim", "üretim", "system_input", "verilen_su"], type: "number", required: true, description: "Dönem toplamı" },
    { key: "billed", label: "Faturalanan tüketim (m³)", aliases: ["faturalanan", "tahakkuk", "billed", "faturali", "satilan", "satılan"], type: "number", required: true, description: "" },
    { key: "unbilled_authorized", label: "Faturalanmayan yetkili tüketim (m³)", aliases: ["faturasiz_yetkili", "ucretsiz", "ücretsiz", "unbilled_authorized", "kamu_kullanim", "yangin"], type: "number", required: false, description: "İtfaiye, park, ibadethane vb." },
    { key: "length_km", label: "Şebeke uzunluğu (km)", aliases: ["sebeke_km", "şebeke_km", "uzunluk", "length_km", "hat_km"], type: "number", required: false, description: "" },
    { key: "days", label: "Dönem (gün)", aliases: ["gun", "gün", "days", "donem_gun"], type: "number", required: false, description: "Varsayılan 30" },
    { key: "unit_value", label: "Birim değer (TL/m³)", aliases: ["tarife", "birim_fiyat", "birim_maliyet", "unit_value", "tl_m3"], type: "number", required: false, description: "Tarife veya üretim maliyeti" },
  ],
  sampleRows: () => [
    { zone: "DMA-01 Merkez", system_input: 182000, billed: 121000, unbilled_authorized: 4000, length_km: 64, days: 30, unit_value: 38 },
    { zone: "DMA-02 Sanayi", system_input: 96000, billed: 84000, unbilled_authorized: 1000, length_km: 22, days: 30, unit_value: 38 },
    { zone: "DMA-03 Eski Çarşı", system_input: 74000, billed: 39000, unbilled_authorized: 2500, length_km: 31, days: 30, unit_value: 38 },
    { zone: "DMA-04 Yeni Konut", system_input: 128000, billed: 109000, unbilled_authorized: 1500, length_km: 48, days: 30, unit_value: 38 },
  ],
  run(raw) {
    const parsed = parseRows<WaterRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(WATER_METHOD, parsed.issues, parsed.rejected);
    const valid = parsed.rows.filter((r) => r.system_input > 0 && r.billed >= 0 && r.billed <= r.system_input * 1.05);
    const invalid = parsed.rows.length - valid.length;
    const zones = valid.map((r) => {
      const nrw = Math.max(0, r.system_input - r.billed);
      const losses = Math.max(0, nrw - (r.unbilled_authorized ?? 0));
      const days = r.days && r.days > 0 ? r.days : 30;
      const perKmDay = r.length_km && r.length_km > 0 ? losses / r.length_km / days : null;
      return { ...r, nrw, nrwRate: nrw / r.system_input, losses, perKmDay, value: r.unit_value !== null ? nrw * r.unit_value : null };
    }).sort((a, b) => b.losses - a.losses);
    const input = zones.reduce((s, z) => s + z.system_input, 0);
    const nrw = zones.reduce((s, z) => s + z.nrw, 0);
    const losses = zones.reduce((s, z) => s + z.losses, 0);
    const rate = input > 0 ? nrw / input : 0;
    const valued = zones.filter((z) => z.value !== null);
    const value = valued.reduce((s, z) => s + (z.value ?? 0), 0);
    const top = zones.filter((z) => z.nrwRate > rate);
    const findings: ToolFinding[] = [
      {
        severity: rate >= 0.3 ? "critical" : rate >= 0.15 ? "warning" : "info",
        title: `Gelir getirmeyen su %${round(rate * 100)} (${fmt(nrw)} m³)`,
        detail: `Toplam su kaybı (yetkili faturasız tüketim düşüldükten sonra) ${fmt(losses)} m³. Eşikler (%15 uyarı, %30 kritik) yönetimce değiştirilebilir varsayılanlardır.`,
        evidence: zones.slice(0, 5).map((z) => `${z.zone}: NRW %${round(z.nrwRate * 100)}, kayıp ${fmt(z.losses)} m³${z.perKmDay !== null ? `, ${fmt(z.perKmDay, 1)} m³/km/gün` : ""}`),
      },
    ];
    if (top.length > 0) {
      findings.push({ severity: "warning", title: `${top.length} bölge ortalamanın üzerinde kayıp oranına sahip`, detail: "Önce bu bölgelerde gece minimum debisi ölçümü ve aktif kaçak taraması yapılmalı; sayaç yaşı/doğruluğu ayrıca kontrol edilmeli.", evidence: top.map((z) => `${z.zone}: %${round(z.nrwRate * 100)}`) });
    }
    if (invalid > 0) findings.push({ severity: "info", title: `${invalid} bölge satırı tutarsız`, detail: "Faturalanan hacim sisteme girenden fazla veya giriş sıfır; ölçüm/okuma dönemi uyumsuzluğu olabilir.", evidence: [] });
    return {
      ok: zones.length > 0,
      issues: zones.length > 0 ? parsed.issues : [...parsed.issues, "Geçerli bölge satırı yok."],
      rowsUsed: zones.length,
      rowsRejected: parsed.rejected + invalid,
      metrics: [
        { key: "system_input", label: "Sisteme giren su", value: round(input, 0), unit: "m³" },
        { key: "nrw", label: "Gelir getirmeyen su", value: round(nrw, 0), unit: "m³" },
        { key: "nrw_rate", label: "NRW oranı", value: round(rate * 100), unit: "%" },
        { key: "water_losses", label: "Su kayıpları", value: round(losses, 0), unit: "m³" },
        { key: "nrw_value", label: "NRW parasal değeri", value: valued.length > 0 ? round(value, 0) : null, unit: "TL" },
      ],
      findings,
      recommendation: {
        title: "Kayıp hacmi en yüksek bölgelerde kaçak tespiti ve sayaç kontrolü",
        detail: `İlk ${Math.min(3, zones.length)} bölgede (${zones.slice(0, 3).map((z) => z.zone).join(", ")}) gece minimum debi ölçümü, aktif kaçak taraması ve basınç yönetimi; büyük abonelerde sayaç doğruluk testi. Aynı aracı bir sonraki dönem verisiyle yeniden çalıştırıp oranı karşılaştır.`,
        ownerRole: "Su kayıpları / şebeke işletme müdürü",
        dueInDays: 30,
        successKpi: this.successKpi,
        target: `NRW oranını %${round(rate * 100)}'den düşürmek; ilk hedef en yüksek kayıplı bölgedeki ${fmt(zones[0]?.losses ?? 0)} m³ kaybı azaltmak (hedef oran yönetim kararıdır)`,
      },
      table: {
        columns: ["Bölge", "Giren (m³)", "Faturalanan (m³)", "NRW (%)", "Kayıp (m³)", "m³/km/gün", "Değer (TL)"],
        rows: zones.slice(0, 20).map((z) => [z.zone, round(z.system_input, 0), round(z.billed, 0), round(z.nrwRate * 100), round(z.losses, 0), z.perKmDay === null ? null : round(z.perKmDay, 1), z.value === null ? null : round(z.value, 0)]),
      },
      financialImpact: valued.length > 0 ? { label: "Gelir getirmeyen suyun değeri (dönem)", value: round(value, 0), unit: "TL" } : null,
      method: WATER_METHOD,
    };
  },
};
