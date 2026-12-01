import { DAY_MS, emptyResult, fmt, parseRows, round, toDateMs, type SolutionTool } from "./framework";

type OrderRow = { customer: string; order_date: number; amount: number };

const WINDOW_DAYS = 90;
const METHOD =
  `Analiz tarihi = en son sipariş tarihi (veya verilen tarih). Son ${WINDOW_DAYS} gün ile önceki ${WINDOW_DAYS} gün karşılaştırılır. ` +
  "Müşteri kayıp riski: önceki dönemde ≥2 siparişi varken (a) son siparişinden bu yana geçen süre, kendi medyan sipariş aralığının 2 katını aşmışsa " +
  "veya (b) sipariş sayısı/tutarı %50+ düşmüşse. Risk altındaki gelir = riskli müşterilerin önceki dönem cirosu. Nedensellik iddiası değildir.";

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const customerChurnTool: SolutionTool = {
  id: "customer_churn",
  name: "Kaybedilme riski yüksek müşteriler",
  problem: "Sadık müşteriler sessizce azalıyor; fark edildiğinde geri kazanmak için geç.",
  method: METHOD,
  successKpi: "Risk altındaki müşteri sayısı ve önceki dönem cirosu",
  outcomeMetric: { key: "revenue_at_risk_share", direction: "lower_is_better" },
  columns: [
    { key: "customer", label: "Müşteri", aliases: ["musteri", "müşteri", "client", "cari", "customer", "abone", "uye", "üye", "ogrenci", "öğrenci", "kiraci", "kiracı", "reklamveren", "bayi", "hasta"], type: "string", required: true, description: "" },
    { key: "order_date", label: "Sipariş tarihi", aliases: ["tarih", "siparis_tarihi", "date"], type: "date", required: true, description: "" },
    { key: "amount", label: "Tutar", aliases: ["tutar", "ciro", "total"], type: "number", required: true, description: "TL" },
  ],
  sampleRows: () => {
    const rows: { customer: string; order_date: string; amount: number }[] = [];
    const add = (c: string, days: number[], amt: number) => {
      for (const d of days) rows.push({ customer: c, order_date: new Date(Date.UTC(2026, 10, 30) - d * DAY_MS).toISOString().slice(0, 10), amount: amt });
    };
    add("Kafe Lale", [3, 17, 31, 45, 60, 74, 88, 102, 116, 130, 144, 158], 4200);
    add("Otel Mavi", [70, 98, 112, 126, 140, 154, 168], 18500);
    add("Restoran Çınar", [5, 40, 100, 110, 120, 130, 140, 150, 160, 170], 9600);
    add("Market Ada", [2, 9, 16, 23, 30, 37, 44, 51, 58, 65, 72, 79, 86, 93, 100, 107, 114, 121, 128, 135, 142, 149, 156, 163, 170, 177], 2300);
    add("Pastane Gül", [130, 145, 160, 175], 3100);
    return rows;
  },
  run(raw, options) {
    const parsed = parseRows<OrderRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(METHOD, parsed.issues, parsed.rejected);
    const asOf = toDateMs(options?.asOf) ?? Math.max(...parsed.rows.map((r) => r.order_date));
    const recentStart = asOf - WINDOW_DAYS * DAY_MS;
    const priorStart = asOf - 2 * WINDOW_DAYS * DAY_MS;
    const byCustomer = new Map<string, OrderRow[]>();
    for (const r of parsed.rows) {
      if (r.order_date > asOf) continue;
      const list = byCustomer.get(r.customer) ?? [];
      list.push(r);
      byCustomer.set(r.customer, list);
    }
    const scored = [...byCustomer].map(([customer, orders]) => {
      orders.sort((a, b) => a.order_date - b.order_date);
      const prior = orders.filter((o) => o.order_date > priorStart && o.order_date <= recentStart);
      const recent = orders.filter((o) => o.order_date > recentStart);
      const gaps = orders.slice(1).map((o, i) => (o.order_date - orders[i].order_date) / DAY_MS);
      const medGap = gaps.length ? median(gaps) : null;
      const recency = (asOf - orders[orders.length - 1].order_date) / DAY_MS;
      const priorRev = prior.reduce((s, o) => s + o.amount, 0);
      const recentRev = recent.reduce((s, o) => s + o.amount, 0);
      const eligible = prior.length >= 2;
      const silent = eligible && medGap !== null && medGap > 0 && recency > 2 * medGap;
      const drop = eligible && (recent.length <= prior.length * 0.5 || recentRev <= priorRev * 0.5);
      return { customer, prior: prior.length, recent: recent.length, priorRev, recentRev, recency, medGap, atRisk: silent || drop, silent };
    });
    const atRisk = scored.filter((s) => s.atRisk).sort((a, b) => b.priorRev - a.priorRev);
    const revAtRisk = atRisk.reduce((s, x) => s + x.priorRev, 0);
    const priorTotal = scored.reduce((s, x) => s + x.priorRev, 0);
    const findings: ReturnType<SolutionTool["run"]>["findings"] = [];
    if (atRisk.length > 0) {
      findings.push({
        severity: revAtRisk / Math.max(1, priorTotal) >= 0.2 ? "critical" : "warning",
        title: `${atRisk.length} müşteri kaybedilme riskinde (önceki ${WINDOW_DAYS} günde ${fmt(revAtRisk)} TL ciro)`,
        detail: `Bu müşteriler önceki dönem cirosunun %${round((revAtRisk / Math.max(1, priorTotal)) * 100)}'ini oluşturuyordu.`,
        evidence: atRisk.slice(0, 5).map((s) => `${s.customer}: son sipariş ${round(s.recency, 0)} gün önce` + (s.medGap ? ` (normal aralık ~${round(s.medGap, 0)} gün)` : "") + `, sipariş ${s.prior}→${s.recent}`),
      });
    } else findings.push({ severity: "info", title: "Belirgin kayıp sinyali yok", detail: "Önceki dönemde düzenli olan müşterilerin sipariş ritmi sürüyor.", evidence: [] });
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: parsed.rows.length,
      rowsRejected: parsed.rejected,
      metrics: [
        { key: "customers", label: "Müşteri", value: scored.length },
        { key: "at_risk", label: "Kayıp riskinde", value: atRisk.length },
        { key: "revenue_at_risk", label: "Risk altındaki ciro (önceki dönem)", value: round(revAtRisk, 0), unit: "TL" },
        { key: "revenue_at_risk_share", label: "Ciro payı", value: priorTotal > 0 ? round((revAtRisk / priorTotal) * 100) : 0, unit: "%" },
      ],
      findings,
      recommendation: atRisk.length > 0
        ? {
            title: "Riskli müşterilerle geri kazanma görüşmesi",
            detail: "Tablodaki sırayla (önceki dönem cirosu) müşteri temsilcisi araması yap; sipariş düşüşünün nedenini (fiyat, hizmet, rakip, ihtiyaç) kaydet ve 30 gün sonra sipariş ritmini yeniden ölç.",
            ownerRole: "Satış / müşteri ilişkileri sorumlusu",
            dueInDays: 14,
            successKpi: this.successKpi,
            target: `${atRisk.length} riskli müşteriden geri dönüş oranını ölçmek; risk altındaki ciroyu (${fmt(revAtRisk)} TL) korumak`,
          }
        : null,
      table: {
        columns: ["Müşteri", "Önceki dönem ciro (TL)", "Son dönem ciro (TL)", "Sipariş (önce→son)", "Son siparişten beri (gün)"],
        rows: atRisk.slice(0, 15).map((s) => [s.customer, round(s.priorRev, 0), round(s.recentRev, 0), `${s.prior}→${s.recent}`, round(s.recency, 0)]),
      },
      financialImpact: revAtRisk > 0 ? { label: "Risk altındaki ciro (önceki 90 gün)", value: round(revAtRisk, 0), unit: "TL" } : null,
      method: METHOD,
    };
  },
};
