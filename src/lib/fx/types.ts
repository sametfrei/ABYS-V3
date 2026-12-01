/** Sağlayıcıdan bağımsız kur modeli. Kur = 1 birim `currency`'nin `quote` para birimi karşılığı. */

/**
 * forex_buying / forex_selling: TCMB döviz alış/satış kurları.
 * reference: tek yönlü referans kur (ECB resmî euro referans kuru; Frankfurter karma orta referans kuru). Alış/satış, canlı
 * piyasa kuru veya bankanın gerçek işlem kuru DEĞİLDİR.
 */
export type FxRateType = "forex_buying" | "forex_selling" | "reference";

/** Karma sağlayıcıların (Frankfurter) para birimi başına katkı kaydı; denetim izi için korunur. */
export interface FxProviderDetail {
  key: string;
  /** Katkıda bulunan kaynağın gözlem tarihi (YYYY-MM-DD). */
  date: string;
  /** Kaynağın yayımladığı ham kur: 1 EUR = rate yabancı para. */
  rate: number;
  excluded: boolean;
}

export interface FxBulletinRate {
  currency: string;
  /** Kaynağın birim çarpanı (ör. JPY için 100); saklanan kur birim başınadır. */
  unit: number;
  forexBuying: number | null;
  forexSelling: number | null;
  /** Yalnızca tek referans kur yayımlayan sağlayıcılar (ECB); `quoteCurrency` cinsinden birim başına. */
  reference?: number | null;
  /** Yalnızca Frankfurter: bu para birimine ait kaynak katkıları (varsa). */
  providerDetails?: FxProviderDetail[];
}

export interface FxBulletin {
  /** YYYY-MM-DD (bülten tarihi). */
  date: string;
  bulletinNo: string | null;
  sourceUrl: string;
  rates: FxBulletinRate[];
}

export interface FxProvider {
  id: string;
  /** Kurların ifade edildiği para birimi (TCMB: TRY). */
  quoteCurrency: string;
  /** Sağlayıcının yayımladığı kur türleri; ilki, ayardaki tür desteklenmiyorsa kullanılan türdür. */
  rateTypes: FxRateType[];
  /** Bülten yoksa (hafta sonu/resmî tatil) null; ağ/ayrıştırma hatasında fırlatır. */
  fetchBulletin(date: string): Promise<FxBulletin | null>;
}

export interface FxSettings {
  baseCurrency: string;
  provider: string;
  rateType: FxRateType;
  maxStalenessDays: number;
  /** false (varsayılan): işlem tarihinden ÖNCEKİ son bülten; true: aynı gün bülteni de kabul. */
  sameDayRule: boolean;
}

export const DEFAULT_FX_SETTINGS: FxSettings = {
  baseCurrency: "TRY",
  provider: "tcmb",
  rateType: "forex_buying",
  maxStalenessDays: 10,
  sameDayRule: false,
};

export type FxLookup =
  | {
      ok: true;
      from: string;
      to: string;
      rate: number;
      rateType: FxRateType;
      provider: string;
      bulletinDate: string;
      bulletinNo: string | null;
      /** İşlem tarihi ile kullanılan bülten arasındaki gün. */
      ageDays: number;
      /** İşlem tarihi gelecekteyse (planlanan hareket) son bülten kullanılır; açıkça işaretlenir. */
      projected: boolean;
      /** Kullanılan kurun bacağı başına sağlayıcı katkıları (yalnızca Frankfurter; yoksa alan bulunmaz). */
      providerDetails?: { currency: string; contributions: FxProviderDetail[] }[];
    }
  | { ok: false; reason: "no_provider" | "missing" | "stale" | "unsupported"; detail: string };
