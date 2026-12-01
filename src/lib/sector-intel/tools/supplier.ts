import { emptyResult, fmt, parseRows, round, type SolutionTool } from "./framework";

type SupRow = { supplier: string; item: string | null; spend: number; lead_time_days: number | null; on_time: number | null };

const METHOD =
  "Harcama payı = tedarikçi harcaması / toplam. HHI = Σ(pay%)² (0-10.000). Rekabet otoritelerinin piyasa yoğunlaşması eşiklerinden uyarlanmış " +
  "sezgisel sınıflama: <1.500 düşük, 1.500-2.500 orta, >2.500 yüksek yoğunlaşma (tedarik riski için kural, kanıt değil). " +
  "Tek kaynaklı kalem = yalnızca bir tedarikçiden alınan kalem. Zamanında teslim oranı = on_time ortalaması.";

export const supplierConcentrationTool: SolutionTool = {
  id: "supplier_concentration",
  name: "Tedarikçi bağımlılığı ve tek kaynak riski",
  problem: "Tek bir tedarikçiye aşırı bağımlılık; kesinti halinde üretim/satış durur.",
  method: METHOD,
  successKpi: "En büyük tedarikçi payı, HHI ve tek kaynaklı kritik kalem sayısı",
  outcomeMetric: { key: "top_share", direction: "lower_is_better" },
  columns: [
    { key: "supplier", label: "Tedarikçi", aliases: ["tedarikci", "tedarikçi", "vendor"], type: "string", required: true, description: "" },
    { key: "item", label: "Kalem / malzeme", aliases: ["kalem", "malzeme", "urun", "material"], type: "string", required: false, description: "Tek kaynak analizi için" },
    { key: "spend", label: "Harcama", aliases: ["harcama", "tutar", "amount"], type: "number", required: true, description: "TL, dönem toplamı" },
    { key: "lead_time_days", label: "Tedarik süresi (gün)", aliases: ["tedarik_suresi", "lead_time"], type: "number", required: false, description: "" },
    { key: "on_time", label: "Zamanında teslim (0/1 veya %)", aliases: ["zamaninda", "otd"], type: "number", required: false, description: "1=zamanında, 0=geç; veya yüzde" },
  ],
  sampleRows: () => [
    { supplier: "Delta Metal", item: "Sac levha", spend: 2400000, lead_time_days: 21, on_time: 0.72 },
    { supplier: "Delta Metal", item: "Profil", spend: 900000, lead_time_days: 18, on_time: 0.8 },
    { supplier: "Kuzey Kimya", item: "Boya", spend: 450000, lead_time_days: 10, on_time: 0.95 },
    { supplier: "Ege Ambalaj", item: "Koli", spend: 300000, lead_time_days: 7, on_time: 0.9 },
    { supplier: "Marmara Elektrik", item: "Motor", spend: 650000, lead_time_days: 45, on_time: 0.6 },
    { supplier: "Ege Ambalaj", item: "Streç", spend: 120000, lead_time_days: 7, on_time: 0.92 },
    { supplier: "Batı Ambalaj", item: "Koli", spend: 90000, lead_time_days: 9, on_time: 0.88 },
  ],
  run(raw) {
    const parsed = parseRows<SupRow>(raw, this.columns);
    if (parsed.rows.length === 0) return emptyResult(METHOD, parsed.issues, parsed.rejected);
    const rows = parsed.rows.filter((r) => r.spend > 0);
    const total = rows.reduce((s, r) => s + r.spend, 0);
    const bySup = new Map<string, { spend: number; lead: number[]; otd: number[]; items: Set<string> }>();
    const itemSup = new Map<string, Set<string>>();
    const itemSpend = new Map<string, number>();
    for (const r of rows) {
      const s = bySup.get(r.supplier) ?? { spend: 0, lead: [], otd: [], items: new Set<string>() };
      s.spend += r.spend;
      if (r.lead_time_days !== null) s.lead.push(r.lead_time_days);
      if (r.on_time !== null) s.otd.push(r.on_time > 1 ? r.on_time / 100 : r.on_time);
      if (r.item) {
        s.items.add(r.item);
        const set = itemSup.get(r.item) ?? new Set<string>();
        set.add(r.supplier);
        itemSup.set(r.item, set);
        itemSpend.set(r.item, (itemSpend.get(r.item) ?? 0) + r.spend);
      }
      bySup.set(r.supplier, s);
    }
    const shares = [...bySup].map(([name, s]) => ({
      name,
      share: s.spend / total,
      spend: s.spend,
      lead: s.lead.length ? s.lead.reduce((a, b) => a + b, 0) / s.lead.length : null,
      otd: s.otd.length ? s.otd.reduce((a, b) => a + b, 0) / s.otd.length : null,
    })).sort((a, b) => b.share - a.share);
    const hhi = shares.reduce((s, x) => s + (x.share * 100) ** 2, 0);
    const top3 = shares.slice(0, 3).reduce((s, x) => s + x.share, 0);
    const singleSource = [...itemSup].filter(([, set]) => set.size === 1).map(([item, set]) => ({ item, supplier: [...set][0], spend: itemSpend.get(item) ?? 0 })).sort((a, b) => b.spend - a.spend);
    const singleSpend = singleSource.reduce((s, x) => s + x.spend, 0);
    const lowOtd = shares.filter((s) => s.otd !== null && s.otd < 0.85);
    const level = hhi > 2500 ? "yüksek" : hhi >= 1500 ? "orta" : "düşük";
    const findings: ReturnType<SolutionTool["run"]>["findings"] = [];
    if (shares[0].share >= 0.4 || hhi > 2500) {
      findings.push({
        severity: "critical",
        title: `En büyük tedarikçi (${shares[0].name}) harcamanın %${round(shares[0].share * 100)}'i`,
        detail: `HHI ${fmt(hhi)} (${level} yoğunlaşma); ilk 3 tedarikçi %${round(top3 * 100)}.`,
        evidence: shares.slice(0, 3).map((s) => `${s.name}: ${fmt(s.spend)} TL (%${round(s.share * 100)})`),
      });
    }
    if (singleSource.length > 0) {
      findings.push({
        severity: "warning",
        title: `${singleSource.length} kalem tek tedarikçiye bağlı (${fmt(singleSpend)} TL)`,
        detail: "Alternatif kaynağı olmayan kalemde tedarikçi kesintisi doğrudan üretim/satış kesintisine dönüşür.",
        evidence: singleSource.slice(0, 5).map((x) => `${x.item} → ${x.supplier} (${fmt(x.spend)} TL)`),
      });
    }
    if (lowOtd.length > 0) {
      findings.push({
        severity: "warning",
        title: `${lowOtd.length} tedarikçinin zamanında teslim oranı %85'in altında`,
        detail: "Geç teslim, emniyet stoğu ihtiyacını ve stoksuzluk riskini artırır.",
        evidence: lowOtd.map((s) => `${s.name}: %${round((s.otd ?? 0) * 100)}`),
      });
    }
    if (findings.length === 0) findings.push({ severity: "info", title: "Tedarik yoğunlaşması düşük", detail: `HHI ${fmt(hhi)}.`, evidence: [] });
    return {
      ok: true,
      issues: parsed.issues,
      rowsUsed: rows.length,
      rowsRejected: parsed.rejected + (parsed.rows.length - rows.length),
      metrics: [
        { key: "suppliers", label: "Tedarikçi", value: shares.length },
        { key: "top_share", label: "En büyük tedarikçi payı", value: round(shares[0].share * 100), unit: "%" },
        { key: "hhi", label: "HHI", value: round(hhi, 0) },
        { key: "single_source_items", label: "Tek kaynaklı kalem", value: singleSource.length },
        { key: "single_source_spend", label: "Tek kaynaklı harcama", value: round(singleSpend, 0), unit: "TL" },
      ],
      findings,
      recommendation: {
        title: singleSource.length > 0 ? "Tek kaynaklı kalemlere ikinci tedarikçi onayı" : "Yoğunlaşmayı azaltmak için alternatif tedarikçi değerlendirmesi",
        detail:
          "En yüksek harcamalı tek kaynaklı kalemlerden başlayarak alternatif tedarikçi teklifi ve numune onayı al; en büyük tedarikçi için kesinti senaryosunda kaç günlük stok olduğunu hesapla ve sözleşmeye teslim performansı şartı ekle.",
        ownerRole: "Satın alma müdürü",
        dueInDays: 30,
        successKpi: this.successKpi,
        target: singleSource.length > 0 ? `${singleSource.length} tek kaynaklı kalemin en az ilk ${Math.min(3, singleSource.length)} tanesine ikinci kaynak` : null,
      },
      table: {
        columns: ["Tedarikçi", "Harcama (TL)", "Pay (%)", "Ort. tedarik (gün)", "Zamanında teslim (%)"],
        rows: shares.slice(0, 15).map((s) => [s.name, round(s.spend, 0), round(s.share * 100), s.lead === null ? null : round(s.lead), s.otd === null ? null : round(s.otd * 100)]),
      },
      financialImpact: singleSpend > 0 ? { label: "Tek kaynaklı tedarik harcaması (risk altındaki hacim)", value: round(singleSpend, 0), unit: "TL" } : null,
      method: METHOD,
    };
  },
};
