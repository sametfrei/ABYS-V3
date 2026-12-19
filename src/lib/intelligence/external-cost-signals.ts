/**
 * Dış maliyet uyarıları: lisansı onaylanıp toplanmış emtia/enerji fiyat
 * gözlemlerinden (ör. World Bank Pink Sheet) seri başına son değer, aylık ve
 * 3 aylık değişim. Saf ve deterministiktir; dil modeli kullanmaz.
 *
 * Bu sinyaller marj hesabına OTOMATİK girmez: tedarikçi fiyatı dünya fiyatını
 * gecikmeli ve kısmen yansıtır. Kullanıcıya "erken uyarı" olarak kaynak, dönem
 * ve tarihle gösterilir; senaryoya eklemek kullanıcının kararıdır.
 */

export interface PriceObservation {
  provider: string;
  sourceName: string;
  sourceUri: string;
  attributionText: string;
  observedAt: string;
  payload: Record<string, unknown>;
}

export interface ExternalCostSignal {
  seriesKey: string;
  label: string;
  commodities: string[];
  unit: string;
  latest: { period: string; value: number };
  monthlyChangePct: number | null;
  threeMonthChangePct: number | null;
  /** Kurumun kritik girdiler listesiyle eşleşen emtialar. */
  matchedInputs: string[];
  direction: "up" | "down" | "flat";
  stale: boolean;
  source: { provider: string; name: string; uri: string; attribution: string };
}

const PRICE_CATEGORIES = new Set(["commodity_price", "energy_price"]);
const FLAT_THRESHOLD_PCT = 2;
/** Aylık seride son dönem bu kadar günden eskiyse "eski" işaretlenir. */
const STALE_DAYS = 100;

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function periodEnd(period: string): number {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  return m ? Date.UTC(Number(m[1]), Number(m[2]), 0) : NaN;
}

function monthsBetween(a: string, b: string): number | null {
  const x = /^(\d{4})-(\d{2})$/.exec(a);
  const y = /^(\d{4})-(\d{2})$/.exec(b);
  if (!x || !y) return null;
  return (Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 + (Number(x[2]) - Number(y[2]));
}

export function buildExternalCostSignals(
  observations: PriceObservation[],
  options: { inputs?: string[]; now?: number; limit?: number } = {}
): { signals: ExternalCostSignal[]; inputsConfigured: boolean } {
  const inputs = new Set((options.inputs ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean));
  const now = options.now ?? Date.now();
  type Point = { period: string; value: number; obs: PriceObservation; label: string; unit: string; commodities: string[] };
  const bySeries = new Map<string, Map<string, Point>>();

  for (const obs of observations) {
    const signal = obj(obs.payload.signal);
    const metric = obj(signal?.metric);
    if (!signal || !metric || !PRICE_CATEGORIES.has(String(signal.category))) continue;
    const value = Number(metric.value);
    const period = String(metric.period ?? "");
    const unit = String(metric.unit ?? "");
    if (!Number.isFinite(value) || !/^\d{4}-\d{2}$/.test(period) || !unit) continue;
    const commodities = Array.isArray(signal.commodities) ? signal.commodities.filter((c): c is string => typeof c === "string") : [];
    const seriesId = typeof obs.payload.seriesId === "string" ? obs.payload.seriesId : commodities.join("+");
    if (!seriesId) continue;
    const key = `${obs.provider}:${seriesId}`;
    const topic = String(obs.payload.topic ?? "");
    const label = typeof signal.impactNote === "string" ? signal.impactNote.split(":")[0] : topic || seriesId;
    const points = bySeries.get(key) ?? new Map<string, Point>();
    const existing = points.get(period);
    // Aynı dönem için en son alınan gözlem geçerlidir (kaynak revizyonu).
    if (!existing || Date.parse(obs.observedAt) > Date.parse(existing.obs.observedAt)) {
      points.set(period, { period, value, obs, label, unit, commodities });
    }
    bySeries.set(key, points);
  }

  const signals: ExternalCostSignal[] = [];
  for (const [seriesKey, points] of bySeries) {
    const sorted = [...points.values()].sort((a, b) => a.period.localeCompare(b.period));
    const last = sorted[sorted.length - 1];
    const sameUnit = sorted.filter((p) => p.unit === last.unit);
    const find = (months: number) => sameUnit.find((p) => monthsBetween(last.period, p.period) === months);
    const change = (base: Point | undefined) => (base && base.value !== 0 ? round1(((last.value - base.value) / Math.abs(base.value)) * 100) : null);
    let monthly = change(find(1));
    if (monthly === null) {
      // Önceki ay ayrı gözlem olarak saklanmadıysa sağlayıcının kendi aylık değişimi kullanılır.
      const provided = Number(obj(obj(last.obs.payload.signal)?.metric)?.changePct);
      monthly = Number.isFinite(provided) ? round1(provided) : null;
    }
    const threeMonth = change(find(3));
    const ref = threeMonth ?? monthly;
    const matchedInputs = last.commodities.filter((c) => inputs.has(c.toLowerCase()));
    signals.push({
      seriesKey,
      label: last.label,
      commodities: last.commodities,
      unit: last.unit,
      latest: { period: last.period, value: last.value },
      monthlyChangePct: monthly,
      threeMonthChangePct: threeMonth,
      matchedInputs,
      direction: ref === null || Math.abs(ref) < FLAT_THRESHOLD_PCT ? "flat" : ref > 0 ? "up" : "down",
      stale: !(now - periodEnd(last.period) <= STALE_DAYS * 86_400_000),
      source: { provider: last.obs.provider, name: last.obs.sourceName, uri: last.obs.sourceUri, attribution: last.obs.attributionText },
    });
  }

  const magnitude = (s: ExternalCostSignal) => Math.abs(s.threeMonthChangePct ?? s.monthlyChangePct ?? 0);
  signals.sort(
    (a, b) =>
      Number(b.matchedInputs.length > 0) - Number(a.matchedInputs.length > 0) ||
      Number(a.stale) - Number(b.stale) ||
      magnitude(b) - magnitude(a) ||
      a.seriesKey.localeCompare(b.seriesKey)
  );
  return { signals: signals.slice(0, options.limit ?? 8), inputsConfigured: inputs.size > 0 };
}
