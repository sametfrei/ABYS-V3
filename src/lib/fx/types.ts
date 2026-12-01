/** Sağlayıcıdan bağımsız kur modeli. Kur = 1 birim `currency`'nin `quote` para birimi karşılığı. */

export type FxRateType = "forex_buying" | "forex_selling";

export interface FxBulletinRate {
  currency: string;
  /** Kaynağın birim çarpanı (ör. JPY için 100); saklanan kur birim başınadır. */
  unit: number;
  forexBuying: number | null;
  forexSelling: number | null;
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
    }
  | { ok: false; reason: "no_provider" | "missing" | "stale" | "unsupported"; detail: string };
