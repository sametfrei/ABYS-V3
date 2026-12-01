import { DAY_MS, emptyResult, fmt, parseRows, round, toDateMs, type SolutionTool } from "./framework";

type ArRow = { customer: string; invoice_id: string | null; amount: number; due_date: number; paid: number | null };

const METHOD =
  "Açık bakiye = tutar − ödenen. Gecikme günü = analiz tarihi − vade. Yaşlandırma kovaları: vadesi gelmemiş, 1-30, 31-60, 61-90, 90+ gün. " +
  "Müşteri yoğunlaşması = en büyük müşterinin vadesi geçmiş bakiyedeki payı. Tahsilat önceliği = vadesi geçmiş tutar × gecikme günü.";

export const receivablesRiskTool: SolutionTool = {
  id: "receivables_risk",
  name: "Alacak riski ve tahsilat önceliği",
  problem: "Geç ödenen faturalar nakit akışını sıkıştırıyor; hangi müşteriden önce tahsilat yapılacağı belirsiz.",
  method: METHOD,
  successKpi: "Vadesi geçmiş alacak tutarı ve 90+ gün oranı",
  outcomeMetric: { key: "overdue_ratio", direction: "lower_is_better" },
  columns: [
    { key: "customer", label: "Müşteri", aliases: ["musteri", "müşteri", "cari", "client", "customer", "kurum", "bayi", "kiraci", "kiracı", "abone", "isveren", "işveren", "ogrenci", "öğrenci", "veli"], type: "string", required: true, description: "Müşteri adı/kodu" },
    { key: "invoice_id", label: "Fatura no", aliases: ["fatura", "fatura_no", "invoice"], type: "string", required: false, description: "" },
    { key: "amount", label: "Fatura tutarı", aliases: ["tutar", "tutar_tl", "total"], type: "number", required: true, description: "TL" },
    { key: "due_date", label: "Vade tarihi", aliases: ["vade", "vade_tarihi", "due"], type: "date", required: true, description: "YYYY-AA-GG veya GG.AA.YYYY" },
    { key: "paid", label: "Ödenen", aliases: ["odenen", "ödenen", "paid_amount"], type: "number", required: false, description: "Kısmi ödeme, TL" },
  ],
  sampleRows: () => [
    { customer: "Anadolu Gıda", invoice_id: "F-101", amount: 180000, due_date: "2026-08-15", paid: 0 },
    { customer: "Anadolu Gıda", invoice_id: "F-118", amount: 95000, due_date: "2026-10-10", paid: 20000 },
    { customer: "Ege Market", invoice_id: "F-120", amount: 42000, due_date: "2026-11-05", paid: 0 },
    { customer: "Marmara Toptan", invoice_id: "F-097", amount: 310000, due_date: "2026-07-01", paid: 150000 },
    { customer: "Karadeniz Dağıtım", invoice_id: "F-131", amount: 64000, due_date: "2026-12-20", paid: 0 },
    { customer: "Ege Market", invoice_id: "F-133", amount: 28000, due_date: "2026-11-25", paid: 0 },
  ],
  run(raw, options) {
    const parsed = parseRows<ArRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(METHOD, parsed.issues, parsed.rejected);
    const asOf = toDateMs(options?.asOf) ?? Date.now();
    const asOfDay = Math.floor(asOf / DAY_MS) * DAY_MS;
    const open = parsed.rows
      .map((r) => ({ ...r, balance: r.amount - (r.paid ?? 0), daysLate: Math.floor((asOfDay - r.due_date) / DAY_MS) }))
      .filter((r) => r.balance > 0.005);
    const buckets = { current: 0, d30: 0, d60: 0, d90: 0, d90p: 0 };
    for (const r of open) {
      if (r.daysLate <= 0) buckets.current += r.balance;
      else if (r.daysLate <= 30) buckets.d30 += r.balance;
      else if (r.daysLate <= 60) buckets.d60 += r.balance;
      else if (r.daysLate <= 90) buckets.d90 += r.balance;
      else buckets.d90p += r.balance;
    }
    const total = open.reduce((s, r) => s + r.balance, 0);
    const overdue = total - buckets.current;
    const byCustomer = new Map<string, { overdue: number; priority: number; maxLate: number; invoices: number }>();
    for (const r of open.filter((x) => x.daysLate > 0)) {
      const c = byCustomer.get(r.customer) ?? { overdue: 0, priority: 0, maxLate: 0, invoices: 0 };
      c.overdue += r.balance;
      c.priority += r.balance * r.daysLate;
      c.maxLate = Math.max(c.maxLate, r.daysLate);
      c.invoices++;
      byCustomer.set(r.customer, c);
    }
    const ranked = [...byCustomer].sort((a, b) => b[1].priority - a[1].priority);
    const topShare = overdue > 0 && ranked.length > 0 ? Math.max(...ranked.map(([, c]) => c.overdue)) / overdue : 0;
    const overdueInvoices = open.filter((r) => r.daysLate > 0).length;
    const findings: ReturnType<SolutionTool["run"]>["findings"] = [];
    if (overdue > 0) {
      findings.push({
        severity: buckets.d90p > 0 ? "critical" : "warning",
        title: `${fmt(overdue)} TL vadesi geçmiş alacak (açık bakiyenin %${round((overdue / total) * 100)})`,
        detail: `${overdueInvoices}/${open.length} açık fatura gecikmede; 90+ gün: ${fmt(buckets.d90p)} TL.`,
        evidence: ranked.slice(0, 5).map(([name, c]) => `${name}: ${fmt(c.overdue)} TL, en uzun gecikme ${c.maxLate} gün`),
      });
    }
    if (topShare >= 0.4) {
      findings.push({
        severity: "warning",
        title: `Vadesi geçmiş alacağın %${round(topShare * 100)}'i tek müşteride`,
        detail: "Tek müşteri yoğunlaşması, o müşterinin ödeme sorunu yaşaması halinde nakit riskini büyütür.",
        evidence: [ranked.find(([, c]) => c.overdue / overdue === topShare)?.[0] ?? ""].filter(Boolean),
      });
    }
    if (findings.length === 0) findings.push({ severity: "info", title: "Vadesi geçmiş alacak yok", detail: "Tüm açık faturalar vadesinde.", evidence: [] });
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: parsed.rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "open_balance", label: "Açık alacak", value: round(total, 0), unit: "TL" },
        { key: "overdue", label: "Vadesi geçmiş", value: round(overdue, 0), unit: "TL" },
        { key: "overdue_ratio", label: "Vadesi geçmiş oranı", value: total > 0 ? round((overdue / total) * 100) : 0, unit: "%" },
        { key: "over_90", label: "90+ gün", value: round(buckets.d90p, 0), unit: "TL" },
        { key: "top_customer_share", label: "En büyük müşteri payı (gecikmiş)", value: round(topShare * 100), unit: "%" },
      ],
      findings,
      recommendation: overdue > 0
        ? {
            title: "Tahsilat önceliği listesine göre aranacak müşteriler",
            detail:
              "Tablodaki sıralamayla (tutar × gecikme) tahsilat görüşmesi planla; 90+ gün bakiyeli müşterilerde yeni sevkiyatı ödeme planına bağla ve kredi limitini gözden geçir.",
            ownerRole: "Finans / tahsilat sorumlusu",
            dueInDays: 7,
            successKpi: this.successKpi,
            target: `Vadesi geçmiş bakiyeyi ${fmt(overdue)} TL'den aşağı çekmek; 90+ gün kovasını (${fmt(buckets.d90p)} TL) öncelikle kapatmak`,
          }
        : null,
      table: {
        columns: ["Öncelik", "Müşteri", "Vadesi geçmiş (TL)", "En uzun gecikme (gün)", "Fatura"],
        rows: ranked.slice(0, 15).map(([name, c], i) => [i + 1, name, round(c.overdue, 0), c.maxLate, c.invoices]),
      },
      financialImpact: overdue > 0 ? { label: "Vadesi geçmiş alacak", value: round(overdue, 0), unit: "TL" } : null,
      method: METHOD,
    };
  },
};
