import { getFxSettings } from "@/lib/db/repos/fx";
import { resolveProviderForPair, lookupRate, roundMoney } from "./service";
import type { FxProviderDetail, FxRateType, FxSettings } from "./types";
import type { Rec } from "@/lib/sector-intel/connected-util";

/**
 * Kayıt düzeyinde para birimi dönüşümü (analiz anında). Kaynak kayıtlar ASLA değiştirilmez:
 * dönüştürülmüş kopya üretilir; orijinal tutar/para birimi ve kullanılan kur `__fx` alanında kalır.
 * İşlem tarihi için o tarihe uygun kur seçilir (bugünkü kurla geçmiş işlem dönüştürülmez).
 */

export interface FxPairSummary {
  from: string;
  to: string;
  count: number;
  rateMin: number;
  rateMax: number;
  bulletinFrom: string;
  bulletinTo: string;
  bulletinNos: string[];
  provider: string;
  rateType: FxRateType;
}

export interface FxSummary {
  baseCurrency: string;
  provider: string | null;
  rateType: FxRateType;
  sameDayRule: boolean;
  maxStalenessDays: number;
  rounding: string;
  converted: number;
  projected: number;
  excludedMissing: number;
  excludedStale: number;
  excludedNoDate: number;
  noCurrency: number;
  budgetExhausted: boolean;
  pairs: FxPairSummary[];
  /** Orijinal para birimi başına dönüştürülen ilk tutar alanının toplamı (izlenebilirlik). */
  originalTotals: Record<string, number>;
}

export interface FxMeta {
  originalCurrency: string;
  original: Record<string, number | null>;
  rate: number;
  rateDate: string;
  bulletinNo: string | null;
  rateType: FxRateType;
  provider: string;
  projected: boolean;
  /** Yalnızca Frankfurter: kurun bacakları için kaynak katkıları (denetim izi). */
  providerDetails?: { currency: string; contributions: FxProviderDetail[] }[];
}

const isoDate = (v: unknown): string | null => {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(typeof v === "string" ? v.trim() : "");
  return m ? m[1] : null;
};

export class FxConverter {
  private lookups = new Map<string, Awaited<ReturnType<typeof lookupRate>>>();
  private budget = { remaining: 60, exhausted: false };
  private pairAgg = new Map<string, { from: string; count: number; min: number; max: number; dates: string[]; nos: Set<string>; provider: string; rateType: FxRateType }>();
  private sum: Omit<FxSummary, "pairs" | "budgetExhausted"> & { activity: boolean };

  private usedProviders = new Set<string>();

  private constructor(private notes: string[], readonly settings: FxSettings) {
    this.sum = {
      baseCurrency: settings.baseCurrency,
      provider: "automatic",
      rateType: settings.rateType,
      sameDayRule: settings.sameDayRule,
      maxStalenessDays: settings.maxStalenessDays,
      rounding: "2 ondalık, sıfırdan uzağa yarım yukarı; kayıt başına",
      converted: 0,
      projected: 0,
      excludedMissing: 0,
      excludedStale: 0,
      excludedNoDate: 0,
      noCurrency: 0,
      originalTotals: {},
      activity: false,
    };
  }

  static async create(orgId: string, notes: string[]): Promise<FxConverter> {
    const settings = await getFxSettings(orgId);
    return new FxConverter(notes, settings);
  }

  get baseCurrency(): string {
    return this.settings.baseCurrency;
  }

  async convertRecs(
    recs: Rec[],
    opts: { label: string; dateOf: (r: Rec) => string | null; amountFields: string[] }
  ): Promise<Rec[]> {
    const base = this.settings.baseCurrency;
    const out: Rec[] = [];
    const missing = new Map<string, number>();
    let stale = 0;
    let noDate = 0;
    let noCurrency = 0;
    for (const r of recs) {
      const cur = String(r.fields.currency ?? "").trim().toUpperCase();
      if (!cur) {
        noCurrency++;
        out.push(r);
        continue;
      }
      if (cur === base) {
        out.push(r);
        continue;
      }
      this.sum.activity = true;
      const date = isoDate(opts.dateOf(r));
      if (!date) { noDate++; continue; }
      const key = `${cur}>${base}|${date}`;
      let lk = this.lookups.get(key);
      if (!lk) {
        const provider = resolveProviderForPair(this.settings.provider, cur, base);
        lk = await lookupRate({ settings: this.settings, provider, from: cur, to: base, date, budget: this.budget });
        this.lookups.set(key, lk);
      }
      if (!lk.ok) {
        if (lk.reason === "stale") stale++;
        else missing.set(`${cur}: ${lk.detail}`, (missing.get(`${cur}: ${lk.detail}`) ?? 0) + 1);
        continue;
      }
      const original: Record<string, number | null> = {};
      const fields = { ...r.fields };
      for (const f of opts.amountFields) {
        const v = typeof r.fields[f] === "number" ? (r.fields[f] as number) : r.fields[f] !== null && r.fields[f] !== undefined && Number.isFinite(Number(r.fields[f])) ? Number(r.fields[f]) : null;
        original[f] = v;
        if (v !== null) fields[f] = roundMoney(v * lk.rate);
      }
      fields.currency = base;
      const meta: FxMeta = { originalCurrency: cur, original, rate: lk.rate, rateDate: lk.bulletinDate, bulletinNo: lk.bulletinNo, rateType: lk.rateType, provider: lk.provider, projected: lk.projected, ...(lk.providerDetails ? { providerDetails: lk.providerDetails } : {}) };
      fields.__fx = meta;
      out.push({ ...r, fields });
      this.sum.converted++;
      if (lk.projected) this.sum.projected++;
      const first = original[opts.amountFields[0]];
      if (first !== null && first !== undefined) this.sum.originalTotals[cur] = Math.round(((this.sum.originalTotals[cur] ?? 0) + first) * 100) / 100;
      this.usedProviders.add(lk.provider);
      const pk = `${cur}>${base}`;
      const a = this.pairAgg.get(pk) ?? { from: cur, count: 0, min: Infinity, max: -Infinity, dates: [], nos: new Set<string>(), provider: lk.provider, rateType: lk.rateType };
      a.count++;
      a.min = Math.min(a.min, lk.rate);
      a.max = Math.max(a.max, lk.rate);
      a.dates.push(lk.bulletinDate);
      if (lk.bulletinNo) a.nos.add(lk.bulletinNo);
      this.pairAgg.set(pk, a);
    }
    this.sum.noCurrency += noCurrency;
    this.sum.excludedStale += stale;
    this.sum.excludedNoDate += noDate;
    this.sum.excludedMissing += [...missing.values()].reduce((s, n) => s + n, 0);
    if (stale > 0) this.notes.push(`${stale} ${opts.label} için kur çok eski olduğundan (işlem tarihinden ${this.settings.maxStalenessDays} günden eski) dönüştürülemedi ve dışlandı.`);
    if (noDate > 0) this.notes.push(`${noDate} ${opts.label} yabancı para biriminde ama işlem tarihi yok; kur seçilemediği için dışlandı.`);
    for (const [reason, n] of missing) this.notes.push(`${n} ${opts.label} dönüştürülemedi ve dışlandı — kur bulunamadı (${reason}).`);
    return out;
  }

  /** Tek bir tutarı işlem tarihindeki kurla dönüştürür (bulunamazsa null; özet ve notlara işlenir). */
  async convertValue(amount: number, currency: string, date: string, label: string): Promise<number | null> {
    const rec: Rec = { configId: "", externalId: "", fields: { amount, currency }, syncedAt: 0 };
    const [r] = await this.convertRecs([rec], { label, dateOf: () => date, amountFields: ["amount"] });
    return r ? (r.fields.amount as number) : null;
  }

  summary(): FxSummary | null {
    if (!this.sum.activity && this.sum.noCurrency === 0) return null;
    const pairs: FxPairSummary[] = [...this.pairAgg.values()].map((a) => {
      const dates = [...a.dates].sort();
      return { from: a.from, to: this.settings.baseCurrency, count: a.count, rateMin: a.min, rateMax: a.max, bulletinFrom: dates[0], bulletinTo: dates[dates.length - 1], bulletinNos: [...a.nos].slice(0, 20), provider: a.provider, rateType: a.rateType };
    });
    const { activity, ...rest } = this.sum;
    void activity;
    const provider = this.usedProviders.size === 0 ? "automatic" : this.usedProviders.size === 1 ? [...this.usedProviders][0] : [...this.usedProviders].sort().join(" + ");
    return { ...rest, provider, pairs, budgetExhausted: this.budget.exhausted };
  }

  /** Dönüşüm özetini kullanıcıya gösterilecek kısa notlara çevirir (bir kez çağrılır). */
  flushNotes(): void {
    const s = this.summary();
    if (!s) return;
    for (const p of s.pairs) {
      const tag = p.rateType === "forex_buying" ? "döviz alış" : p.rateType === "forex_selling" ? "döviz satış" : p.provider === "frankfurter" ? "karma orta referans kuru (alış/satış, canlı piyasa veya banka işlem kuru değildir)" : "resmî referans kuru (alış/satış veya banka işlem kuru değildir)";
      this.notes.push(
        `${p.count} kayıt ${p.from}→${p.to} dönüştürüldü (kaynak: ${p.provider.toUpperCase()} ${tag}; işlem tarihi itibarıyla bülten ${p.bulletinFrom}${p.bulletinTo !== p.bulletinFrom ? `–${p.bulletinTo}` : ""}; kur ${p.rateMin === p.rateMax ? p.rateMin : `${p.rateMin}–${p.rateMax}`}). Orijinal tutarlar korunur.`
      );
    }
    if (s.projected > 0) this.notes.push(`${s.projected} gelecek tarihli kayıt için en son yayımlanmış kur kullanıldı (tahmini dönüşüm; işlem günü kuru farklı olabilir).`);
    if (s.noCurrency > 0) this.notes.push(`${s.noCurrency} kayıtta para birimi yok; ${s.baseCurrency} kabul edildi.`);
    if (s.budgetExhausted) this.notes.push("Kur geçmişi tek seferde sınırlı sayıda bülten alınabildiği için bazı tarihlerin kuru henüz alınamadı; analizi tekrar çalıştırın veya Kur ayarlarından geçmişi yükleyin.");
  }
}
