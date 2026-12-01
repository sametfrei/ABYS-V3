import { getKnownBulletins, latestRate, saveBulletin } from "@/lib/db/repos/fx";
import { createEcbProvider } from "./ecb";
import { createFrankfurterProvider } from "./frankfurter";
import { createTcmbProvider } from "./tcmb";
import type { FxLookup, FxProvider, FxProviderDetail, FxRateType, FxSettings } from "./types";

/**
 * Kur servisi: bülten önbelleği + işlem tarihine göre kur seçimi.
 *
 * Seçim kuralı (varsayılan): işlem tarihinden ÖNCEKİ son yayımlanmış bülten (TCMB bülteni 15:30'da
 * yayımlanır ve bir sonraki iş gününden itibaren uygulanır). Hafta sonu ve resmî tatilde bülten
 * olmadığından en yakın önceki iş günü bülteni kullanılır. Bülten, işlem tarihinden
 * `maxStalenessDays`'ten eskiyse kur KULLANILMAZ ("stale"). Geçmiş tarihli işlem asla güncel kurla
 * dönüştürülmez. Gelecek tarihli (planlanan) hareket için son bülten kullanılır ve `projected` işaretlenir.
 */

let providerOverride: FxProvider | null | undefined;
/** Testler ve özel dağıtımlar için sağlayıcı enjeksiyonu (null = sağlayıcı yok). */
export function setFxProviderOverride(p: FxProvider | null | undefined): void {
  providerOverride = p;
}

let routerOverride: ((from: string, to: string) => FxProvider | null) | undefined;
/** Testler için çift bazlı sağlayıcı yönlendirici enjeksiyonu (ağ yok). */
export function setFxProviderRouter(fn: ((from: string, to: string) => FxProvider | null) | undefined): void {
  routerOverride = fn;
}

export function resolveProvider(settingsProvider: string): FxProvider | null {
  if (providerOverride !== undefined) return providerOverride;
  const forced = process.env.ABYS_FX_PROVIDER?.trim().toLowerCase();
  const id = forced || settingsProvider;
  if (id === "none") return null;
  if (id === "tcmb") return createTcmbProvider();
  if (id === "ecb") return createEcbProvider();
  if (id === "frankfurter") return createFrankfurterProvider();
  return null;
}

/**
 * OTOMATİK YÖNLENDİRME (kullanıcı sağlayıcı seçmez): TRY içeren her çift TCMB; TRY içermeyen yabancı para çifti
 * Frankfurter. `settingsProvider` yalnızca geriye dönük uyumluluk için alınır ve yönlendirmeyi DEĞİŞTİRMEZ.
 */
export function resolveProviderForPair(settingsProvider: string, from: string, to: string): FxProvider | null {
  void settingsProvider;
  if (routerOverride) return routerOverride(from, to);
  if (providerOverride !== undefined) return providerOverride;
  if (process.env.ABYS_FX_PROVIDER?.trim().toLowerCase() === "none") return null;
  if (from === "TRY" || to === "TRY") return createTcmbProvider();
  return createFrankfurterProvider();
}

/** Kur geçmişi yenilemesinde otomatik yönlendirmenin ihtiyaç duyduğu sağlayıcılar. */
export function resolveAutomaticProviders(): FxProvider[] {
  if (process.env.ABYS_FX_PROVIDER?.trim().toLowerCase() === "none") return [];
  return [createTcmbProvider(), createFrankfurterProvider()];
}

const DAY = 86_400_000;
const t = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(t(d) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((t(b) - t(a)) / DAY);
const isWeekend = (d: string) => [0, 6].includes(new Date(t(d)).getUTCDay());
export const todayIso = () => iso(Date.now());

const ABSENT_RECHECK_MS = 60 * 60 * 1000;

export interface EnsureResult {
  fetched: number;
  absent: number;
  errors: number;
  /** Alım sınırı nedeniyle denenmeyen tarihler. */
  skipped: number;
  /** Gerçekten yapılan ağ isteği sayısı (hafta sonları hariç). */
  networkCalls: number;
}

/**
 * [from, to] aralığında bilinmeyen iş günleri için bülten alır. Hafta sonları ağa gitmeden "yok"
 * olarak işaretlenir. En fazla `maxFetches` ağ isteği yapılır (sınır aşılırsa kalanlar `skipped`).
 */
export async function ensureBulletins(provider: FxProvider, from: string, to: string, maxFetches = 40): Promise<EnsureResult> {
  const result: EnsureResult = { fetched: 0, absent: 0, errors: 0, skipped: 0, networkCalls: 0 };
  const today = todayIso();
  const known = await getKnownBulletins(provider.id, from, to);
  const need: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (d > today) continue; // gelecek bülten yok
    const k = known.get(d);
    if (k?.status === "published") continue;
    if (k?.status === "absent" && (d < addDays(today, -1) || Date.now() - k.fetchedAt < ABSENT_RECHECK_MS)) continue;
    if (isWeekend(d)) {
      await saveBulletin(provider.id, { date: d, absent: true });
      result.absent++;
      continue;
    }
    need.push(d);
  }
  const batch = need.slice(0, maxFetches);
  result.skipped = need.length - batch.length;
  result.networkCalls = batch.length;
  for (let i = 0; i < batch.length; i += 4) {
    await Promise.all(
      batch.slice(i, i + 4).map(async (d) => {
        try {
          const b = await provider.fetchBulletin(d);
          if (b) {
            await saveBulletin(provider.id, b);
            result.fetched++;
          } else {
            await saveBulletin(provider.id, { date: d, absent: true });
            result.absent++;
          }
        } catch {
          result.errors++; // ağ/ayrıştırma hatası: kaydedilmez, sonraki çalıştırmada yeniden denenir
        }
      })
    );
  }
  return result;
}

/** Ayardaki kur türü sağlayıcıda yoksa sağlayıcının kendi türü kullanılır (ör. ECB → reference); asla başka tür uydurulmaz. */
export function effectiveRateType(provider: FxProvider, requested: FxRateType): FxRateType {
  return provider.rateTypes.includes(requested) ? requested : provider.rateTypes[0];
}

async function legRate(provider: FxProvider, currency: string, settings: FxSettings, cutoff: string) {
  if (currency === provider.quoteCurrency) return { rate: 1, bulletinDate: null as string | null, bulletinNo: null as string | null, providerDetails: undefined as FxProviderDetail[] | undefined };
  const r = await latestRate(provider.id, currency, effectiveRateType(provider, settings.rateType), cutoff);
  return r ? { rate: r.rate, bulletinDate: r.bulletinDate, bulletinNo: r.bulletinNo, providerDetails: r.providerDetails } : null;
}

/** Önbellekten (gerekirse bülten alarak) işlem tarihi için kur seçer. */
export async function lookupRate(params: { settings: FxSettings; provider: FxProvider | null; from: string; to: string; date: string; today?: string; maxFetches?: number; budget?: { remaining: number; exhausted: boolean } }): Promise<FxLookup> {
  const { settings, provider, from, to, date } = params;
  const today = params.today ?? todayIso();
  if (from === to) return { ok: true, from, to, rate: 1, rateType: settings.rateType, provider: provider?.id ?? settings.provider, bulletinDate: date, bulletinNo: null, ageDays: 0, projected: false };
  if (!provider) return { ok: false, reason: "no_provider", detail: "Kur sağlayıcısı yapılandırılmamış veya kapalı." };
  if (![from, to].every((c) => c === provider.quoteCurrency || /^[A-Z]{3}$/.test(c))) return { ok: false, reason: "unsupported", detail: `Desteklenmeyen para birimi çifti ${from}/${to}.` };

  const projected = date > today;
  const effective = projected ? today : date;
  const cutoff = projected || settings.sameDayRule ? effective : addDays(effective, -1);
  const cap = params.budget ? Math.max(0, params.budget.remaining) : params.maxFetches ?? 40;
  const ensured = await ensureBulletins(provider, addDays(cutoff, -settings.maxStalenessDays), cutoff, cap);
  if (params.budget) {
    params.budget.remaining -= ensured.networkCalls;
    if (ensured.skipped > 0) params.budget.exhausted = true;
  }

  const a = await legRate(provider, from, settings, cutoff);
  const b = await legRate(provider, to, settings, cutoff);
  if (!a || !b) return { ok: false, reason: "missing", detail: `${!a ? from : to} için ${cutoff} tarihine kadar yayımlanmış kur bulunamadı.` };
  const dates = [a.bulletinDate, b.bulletinDate].filter((x): x is string => x !== null);
  const bulletinDate = dates.sort()[0];
  const ageDays = daysBetween(bulletinDate, effective);
  if (ageDays > settings.maxStalenessDays) {
    return { ok: false, reason: "stale", detail: `En yakın kur ${bulletinDate} tarihli; işlem tarihinden ${ageDays} gün önce (sınır ${settings.maxStalenessDays}).` };
  }
  const providerDetails = [{ currency: from, contributions: a.providerDetails }, { currency: to, contributions: b.providerDetails }]
    .filter((x): x is { currency: string; contributions: FxProviderDetail[] } => !!x.contributions && x.contributions.length > 0);
  return { ok: true, from, to, rate: a.rate / b.rate, rateType: effectiveRateType(provider, settings.rateType), provider: provider.id, bulletinDate, bulletinNo: (a.bulletinNo ?? b.bulletinNo), ageDays, projected, ...(providerDetails.length > 0 ? { providerDetails } : {}) };
}

/** Finansal yuvarlama: iki ondalık, sıfırdan uzağa yarım yukarı (her kayıt kendi tutarında). */
export function roundMoney(x: number): number {
  const sign = x < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(x) + Number.EPSILON) * 100)) / 100;
}
