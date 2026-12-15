import {
  getKpiSeries,
  getRecentScopedKpiObservations,
  loadKpiSources,
  type KpiScopedObservation,
} from "@/lib/db/repos/forecast";
import { listDefinitions, type KpiDefinition } from "@/lib/db/repos/kpi-registry";
import { mergeContractsByLabel } from "@/lib/db/repos/kpi-series-merge";
import { classifyLabelScope } from "@/lib/db/repos/kpi-series-scope";
import { kpiSpecDirection } from "@/lib/industry/kpi-directions";
import { packKpiForDefinition } from "@/lib/industry/packs";
import { inferKpiDirection, type KpiDirection } from "@/lib/kpi-direction";
import { matchKpiLabels } from "./kpi-label-match";
import { forecastSeries, inferSeasonLength } from "@/lib/forecasting";

/**
 * Ask ABYS KPI kanıtı. Soruda kurumun bir KPI etiketi geçiyorsa son değer
 * kaynak kapsamıyla birlikte döner:
 * - tek kaynak: tek değer + kaynak adı
 * - açık birleştirme sözleşmesi: birleşik seri olduğu belirtilir
 * - sözleşmesiz birden fazla konnektör: her kaynak ayrı listelenir ve tek
 *   kurumsal değer olmadığı açıkça söylenir (değerler birleştirilmez)
 * Tüm sorgular oturumdan gelen `orgId` ile sınırlıdır.
 */

export interface AskKpiStatement {
  label: "fact" | "inference";
  text: string;
  source: string;
  /** Sunucunun kayıtlardan yaptığı deterministik hesap (kaynak verisi değil). */
  derived?: true;
}

export interface AskKpiEvidence {
  answer: string;
  statements: AskKpiStatement[];
  sources: { kind: "kpi_series" | "kpi_definition"; ref: string; title: string }[];
  /** Yapılandırılmış hedef/dönem karşılaştırmaları (arayüz ve denetim için). */
  comparisons: KpiComparison[];
}

// ---------------------------------------------------------------------------
// Dönem çözümü ve deterministik karşılaştırma (saf fonksiyonlar)
// ---------------------------------------------------------------------------

export type PeriodGranularity = "year" | "quarter" | "month" | "day";

export interface ResolvedPeriod {
  granularity: PeriodGranularity;
  /** Aynı ayrıntı düzeyinde ardışık dönemler ardışık tamsayıdır. */
  index: number;
  label: string;
  /** Dönem kayıtta açıkça mı verildi, yoksa tanım sıklığı + gözlem tarihinden mi türetildi. */
  basis: "recorded" | "observation_date";
}

const FREQUENCY_GRANULARITY: Record<string, PeriodGranularity> = {
  monthly: "month",
  aylık: "month",
  quarterly: "quarter",
  çeyreklik: "quarter",
  yearly: "year",
  annual: "year",
  annually: "year",
  yıllık: "year",
  daily: "day",
  günlük: "day",
};

/** Tanımın güncelleme sıklığından dönem ayrıntı düzeyi; bilinmiyorsa null (haftalık dahil). */
export function frequencyGranularity(frequency: string | null | undefined): PeriodGranularity | null {
  if (!frequency) return null;
  return FREQUENCY_GRANULARITY[frequency.trim().toLocaleLowerCase("tr-TR")] ?? null;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** "2026", "2026-Q3", "2026-11", "2026-11-30" biçimlerini çözer; diğerleri null. */
export function parsePeriodLabel(label: string | null | undefined): ResolvedPeriod | null {
  if (!label) return null;
  const s = label.trim().toUpperCase();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const t = Date.UTC(y, mo - 1, d);
    const check = new Date(t);
    if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    return { granularity: "day", index: t / 86_400_000, label: `${m[1]}-${m[2]}-${m[3]}`, basis: "recorded" };
  }
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) {
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return null;
    return { granularity: "month", index: Number(m[1]) * 12 + mo - 1, label: `${m[1]}-${m[2]}`, basis: "recorded" };
  }
  m = /^(\d{4})[- ]?Q([1-4])$/.exec(s);
  if (m) return { granularity: "quarter", index: Number(m[1]) * 4 + Number(m[2]) - 1, label: `${m[1]}-Q${m[2]}`, basis: "recorded" };
  m = /^(\d{4})$/.exec(s);
  if (m) return { granularity: "year", index: Number(m[1]), label: m[1], basis: "recorded" };
  return null;
}

/** Türkiye 2016'dan beri sabit UTC+3: gözlem anının yerel takvim dönemi. */
const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

/** Gözlem anının İstanbul takvim tarihi (UTC dilimi bir gün önceyi gösterebilir). */
export function localDateLabel(observedAt: string): string {
  const ms = Date.parse(observedAt);
  if (!Number.isFinite(ms)) return observedAt.slice(0, 10);
  return new Date(ms + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);
}

/** Metinde gösterilecek değer: kayan nokta kuyruğu olmadan, ölçeğe uygun basamakla. */
export function displayNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 1 : abs >= 1 ? 2 : abs === 0 ? 0 : Math.min(6, 2 + Math.ceil(-Math.log10(abs)));
  return String(Number(value.toFixed(digits)));
}

function periodFromObservation(observedAt: string, granularity: PeriodGranularity): ResolvedPeriod | null {
  const ms = Date.parse(observedAt);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + ISTANBUL_OFFSET_MS);
  const [y, mo, day] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
  const base = { granularity, basis: "observation_date" as const };
  switch (granularity) {
    case "year":
      return { ...base, index: y, label: String(y) };
    case "quarter": {
      const q = Math.floor((mo - 1) / 3) + 1;
      return { ...base, index: y * 4 + q - 1, label: `${y}-Q${q}` };
    }
    case "month":
      return { ...base, index: y * 12 + mo - 1, label: `${y}-${pad(mo)}` };
    case "day":
      return { ...base, index: Date.UTC(y, mo - 1, day) / 86_400_000, label: `${y}-${pad(mo)}-${pad(day)}` };
  }
}

/**
 * Gözlemin dönemi: kayıtta dönem etiketi varsa yalnızca o kullanılır (çözülemezse
 * null; tarihten tahmin edilmez). Etiket yoksa ve tanımın sıklığı biliniyorsa
 * gözlem tarihinden türetilir. Hiçbiri yoksa dönem bilinmez.
 */
export function resolveObservationPeriod(
  observation: Pick<KpiScopedObservation, "observedAt" | "period">,
  frequency: string | null | undefined
): ResolvedPeriod | null {
  if (observation.period && observation.period.trim()) return parsePeriodLabel(observation.period);
  const granularity = frequencyGranularity(frequency);
  return granularity ? periodFromObservation(observation.observedAt, granularity) : null;
}

export type KpiComparisonOmission =
  | "no_target"
  | "target_not_positive"
  | "no_previous"
  | "previous_zero"
  | "previous_negative"
  | "period_unknown"
  | "period_not_comparable"
  | "multiple_sources";

export interface KpiComparisonPoint {
  value: number;
  observedAt: string;
  period: string | null;
  periodBasis: ResolvedPeriod["basis"] | null;
}

export interface KpiComparison {
  label: string;
  unit: string | null;
  /** Değerlerin geldiği seri kaynağı, ör. "kpi:Satış@org". */
  seriesRef: string;
  /** Hedefin geldiği KPI tanımı, ör. "kpi-tanım:Satış"; hedef yoksa null. */
  definitionRef: string | null;
  current: KpiComparisonPoint;
  /** Yalnızca karşılaştırılabilir (ardışık, aynı ayrıntı düzeyinde) önceki dönem. */
  previous: KpiComparisonPoint | null;
  target: number | null;
  /** KPI tanımında hedef dönemi alanı yoktur; uydurulmaz. */
  targetPeriod: null;
  direction: KpiDirection | null;
  /**
   * Gerçekleşen / hedef × 100 (2 ondalık). Düşük değerin iyi olduğu KPI'da
   * "gerçekleşme" yanıltıcı olduğundan üretilmez; sapma kullanılır.
   */
  targetAttainmentPct: number | null;
  /** (gerçekleşen − hedef) / hedef × 100: hedefin yüzde kaç üstünde/altında. */
  targetDeviationPct: number | null;
  /** Gerçekleşen − hedef. */
  targetGap: number | null;
  /** Yön biliniyorsa hedefin karşılanıp karşılanmadığı. */
  targetStatus: "met" | "not_met" | null;
  absoluteChange: number | null;
  /** (güncel − önceki) / önceki × 100 (2 ondalık). */
  percentChange: number | null;
  changeAssessment: "improved" | "worsened" | "unchanged" | null;
  /**
   * Geçen yılın aynı dönemi (çeyreklik/aylık seride). Mevsimsel işlerde ardışık
   * dönem karşılaştırması yanıltıcıdır; yıllık karşılaştırma ayrıca verilir.
   */
  yearAgo?: KpiComparisonPoint | null;
  yoyAbsoluteChange?: number | null;
  yoyPercentChange?: number | null;
  omissions: KpiComparisonOmission[];
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** İkili kayan nokta artığını temizler (0.1 + 0.2 gibi). */
const clean = (n: number) => Number(n.toFixed(10));

function point(observation: KpiScopedObservation, period: ResolvedPeriod | null): KpiComparisonPoint {
  return {
    value: observation.value,
    observedAt: observation.observedAt,
    period: period?.label ?? null,
    periodBasis: period?.basis ?? null,
  };
}

/**
 * Hedef gerçekleşme ve önceki döneme göre değişimi deterministik hesaplar.
 * `observations` en yeniden eskiye sıralıdır ve tek kaynak kapsamındandır.
 * Kurallar: hedef yok/≤0 → oran yok; karşılaştırılabilir önceki dönem yok →
 * değişim yok; önceki değer 0 veya negatif → yüzde değişim yok. Yön yalnızca
 * değerlendirmeyi (karşılandı/iyileşme) etkiler, sayıları değiştirmez.
 */
export function computeKpiComparison(input: {
  label: string;
  unit: string | null;
  seriesRef: string;
  definitionRef: string | null;
  observations: KpiScopedObservation[];
  target: number | null;
  direction: KpiDirection | null;
  frequency: string | null;
}): KpiComparison | null {
  const [latest, ...older] = input.observations;
  if (!latest) return null;
  const omissions: KpiComparisonOmission[] = [];
  const currentPeriod = resolveObservationPeriod(latest, input.frequency);

  let targetAttainmentPct: number | null = null;
  let targetDeviationPct: number | null = null;
  let targetGap: number | null = null;
  let targetStatus: KpiComparison["targetStatus"] = null;
  if (input.target === null) omissions.push("no_target");
  else if (!(input.target > 0)) omissions.push("target_not_positive");
  else {
    if (input.direction !== "lower_is_better") targetAttainmentPct = round2((latest.value / input.target) * 100);
    targetDeviationPct = round2(((latest.value - input.target) / input.target) * 100);
    targetGap = clean(latest.value - input.target);
    if (input.direction) {
      const met = input.direction === "higher_is_better" ? latest.value >= input.target : latest.value <= input.target;
      targetStatus = met ? "met" : "not_met";
    }
  }

  let previous: { observation: KpiScopedObservation; period: ResolvedPeriod } | null = null;
  if (older.length === 0) omissions.push("no_previous");
  else if (!currentPeriod) omissions.push("period_unknown");
  else {
    let sawUnknown = false;
    let sawMismatch = false;
    let nearest: { observation: KpiScopedObservation; period: ResolvedPeriod } | null = null;
    for (const observation of older) {
      const period = resolveObservationPeriod(observation, input.frequency);
      if (!period) {
        sawUnknown = true;
        continue;
      }
      if (period.granularity !== currentPeriod.granularity) {
        sawMismatch = true;
        continue;
      }
      // Aynı dönemin eski kaydı (düzeltme) veya ileri tarihli dönem önceki dönem değildir.
      if (period.index >= currentPeriod.index) continue;
      nearest = { observation, period };
      break;
    }
    if (nearest && currentPeriod.index - nearest.period.index === 1) previous = nearest;
    else if (nearest || sawMismatch) omissions.push("period_not_comparable");
    else omissions.push(sawUnknown ? "period_unknown" : "no_previous");
  }

  let absoluteChange: number | null = null;
  let percentChange: number | null = null;
  let changeAssessment: KpiComparison["changeAssessment"] = null;
  if (previous) {
    const prev = previous.observation.value;
    absoluteChange = clean(latest.value - prev);
    if (prev === 0) omissions.push("previous_zero");
    else if (prev < 0) omissions.push("previous_negative");
    else percentChange = round2(((latest.value - prev) / prev) * 100);
    if (absoluteChange === 0) changeAssessment = "unchanged";
    else if (input.direction) {
      const better = input.direction === "higher_is_better" ? absoluteChange > 0 : absoluteChange < 0;
      changeAssessment = better ? "improved" : "worsened";
    }
  }

  // Geçen yılın aynı dönemi: çeyreklikte 4, aylıkta 12 dönem geri.
  let yearAgo: { observation: KpiScopedObservation; period: ResolvedPeriod } | null = null;
  const perYear = currentPeriod?.granularity === "quarter" ? 4 : currentPeriod?.granularity === "month" ? 12 : 0;
  if (currentPeriod && perYear > 0) {
    for (const observation of older) {
      const period = resolveObservationPeriod(observation, input.frequency);
      if (period && period.granularity === currentPeriod.granularity && period.index === currentPeriod.index - perYear) {
        yearAgo = { observation, period };
        break;
      }
    }
  }
  const yoyAbsoluteChange = yearAgo ? clean(latest.value - yearAgo.observation.value) : null;
  const yoyPercentChange =
    yearAgo && yearAgo.observation.value > 0 ? round2(((latest.value - yearAgo.observation.value) / yearAgo.observation.value) * 100) : null;

  return {
    label: input.label,
    unit: input.unit,
    seriesRef: input.seriesRef,
    definitionRef: input.target === null ? null : input.definitionRef,
    yearAgo: yearAgo ? point(yearAgo.observation, yearAgo.period) : null,
    yoyAbsoluteChange,
    yoyPercentChange,
    current: point(latest, currentPeriod),
    previous: previous ? point(previous.observation, previous.period) : null,
    target: input.target,
    targetPeriod: null,
    direction: input.direction,
    targetAttainmentPct,
    targetDeviationPct,
    targetGap,
    targetStatus,
    absoluteChange,
    percentChange,
    changeAssessment,
    omissions,
  };
}

/** Yön: önce tanımın eşik/hedef konumları, yoksa değiştirilmemiş paket tanımının yönü. */
export function definitionDirection(definition: KpiDefinition | undefined): KpiDirection | null {
  if (!definition) return null;
  const inferred = inferKpiDirection(definition.warnThreshold, definition.criticalThreshold, definition.target);
  if (inferred) return inferred;
  // Paket eşleştirmesi (kaynak + güncel sürüm + TR ad) çeviriyle aynı sözleşmedir.
  const spec = packKpiForDefinition(definition);
  return spec ? kpiSpecDirection(spec) : null;
}

// --- Metin (TR; EN arayüz server-text-i18n kalıplarıyla çevirir) -----------

const DERIVED_PREFIX = "Hesaplanan (sunucu, deterministik): ";

/** "%" birimli KPI'da değer "%2", değişim "yüzde puan"; diğerlerinde "80000 TL". */
function withUnit(value: number, unit: string | null): string {
  const shown = displayNumber(value);
  if (unit === "%") return `%${shown}`;
  return unit ? `${shown} ${unit}` : shown;
}

function signed(value: number): string {
  return value > 0 ? `+${displayNumber(value)}` : displayNumber(value);
}

function changeText(value: number, unit: string | null): string {
  if (unit === "%") return `${signed(value)} yüzde puan`;
  return unit ? `${signed(value)} ${unit}` : signed(value);
}

/** Karşılaştırmanın kanıt ifadeleri: kaynak olguları ve ayrı işaretli türetilmiş hesaplar. */
export function comparisonStatements(c: KpiComparison): AskKpiStatement[] {
  const out: AskKpiStatement[] = [];
  const derivedSource = `hesap:${c.label} ← ${c.seriesRef}`;
  if (c.target !== null) {
    out.push({
      label: "fact",
      text: `${c.label} hedefi (KPI tanımı): ${withUnit(c.target, c.unit)}; tanımda hedef için ayrı dönem belirtilmemiş.`,
      source: `kpi-tanım:${c.label}`,
    });
  }
  if (c.previous) {
    out.push({
      label: "fact",
      text:
        `${c.label} önceki dönem (${c.previous.period}, veri tarihi ${localDateLabel(c.previous.observedAt)}): ` +
        `${withUnit(c.previous.value, c.unit)}; güncel dönem ${c.current.period} (veri tarihi ${localDateLabel(c.current.observedAt)}).`,
      source: c.seriesRef,
    });
  }
  if (c.targetAttainmentPct !== null && c.target !== null) {
    const status = c.targetStatus === "met" ? "; hedef karşılandı" : c.targetStatus === "not_met" ? "; hedef karşılanmadı" : "";
    out.push({
      label: "fact",
      derived: true,
      text: `${DERIVED_PREFIX}${c.label} hedef gerçekleşme oranı %${c.targetAttainmentPct} (${c.current.value} / ${c.target})${status}.`,
      source: `${derivedSource} + ${c.definitionRef}`,
    });
  }
  if (c.direction === "lower_is_better" && c.targetGap !== null && c.targetDeviationPct !== null) {
    const status = c.targetStatus === "met" ? "; hedef karşılandı" : "; hedef karşılanmadı";
    const position =
      c.targetDeviationPct > 0
        ? `hedefin %${c.targetDeviationPct} üzerinde`
        : c.targetDeviationPct < 0
          ? `hedefin %${Math.abs(c.targetDeviationPct)} altında`
          : "hedef seviyesinde";
    out.push({
      label: "fact",
      derived: true,
      text: `${DERIVED_PREFIX}${c.label} hedefe göre fark ${changeText(c.targetGap, c.unit)} (${position}; düşük değer daha iyi)${status}.`,
      source: `${derivedSource} + ${c.definitionRef}`,
    });
  }
  // Yüksek iyi KPI'da hedefe kalan/aşan fark da sunucuda hesaplanır: model
  // "kalan fark" gibi türetilmiş sayıyı kendisi üretmesin.
  if (c.direction === "higher_is_better" && c.targetGap !== null && c.target !== null && c.targetGap !== 0) {
    const gap = Math.abs(c.targetGap);
    const amount = c.unit === "%" ? `${gap} yüzde puan` : withUnit(gap, c.unit);
    out.push({
      label: "fact",
      derived: true,
      text:
        c.targetGap < 0
          ? `${DERIVED_PREFIX}${c.label} hedefe kalan fark ${amount} (${c.target} - ${c.current.value}); hedef karşılanmadı.`
          : `${DERIVED_PREFIX}${c.label} hedefin ${amount} üzerinde (${c.current.value} - ${c.target}); hedef karşılandı.`,
      source: `${derivedSource} + ${c.definitionRef}`,
    });
  }
  if (c.absoluteChange !== null) {
    const pctSign = c.percentChange !== null && c.percentChange > 0 ? "+" : c.percentChange !== null && c.percentChange < 0 ? "-" : "";
    const pct = c.percentChange !== null ? `, yüzde değişim ${pctSign}%${Math.abs(c.percentChange)}` : "";
    const assessment =
      c.changeAssessment === "improved"
        ? "; iyileşme"
        : c.changeAssessment === "worsened"
          ? "; kötüleşme"
          : c.changeAssessment === "unchanged"
            ? "; değişim yok"
            : "";
    out.push({
      label: "fact",
      derived: true,
      text: `${DERIVED_PREFIX}${c.label} önceki döneme göre mutlak değişim ${changeText(c.absoluteChange, c.unit)}${pct}${assessment}.`,
      source: derivedSource,
    });
  }
  if (c.yearAgo && c.yoyAbsoluteChange !== null && c.yoyAbsoluteChange !== undefined) {
    const pct =
      c.yoyPercentChange !== null && c.yoyPercentChange !== undefined
        ? `, yüzde değişim ${c.yoyPercentChange > 0 ? "+" : c.yoyPercentChange < 0 ? "-" : ""}%${Math.abs(c.yoyPercentChange)}`
        : "";
    out.push({
      label: "fact",
      derived: true,
      text:
        `${DERIVED_PREFIX}${c.label} geçen yılın aynı dönemine (${c.yearAgo.period}: ${withUnit(c.yearAgo.value, c.unit)}) göre ` +
        `mutlak değişim ${changeText(c.yoyAbsoluteChange, c.unit)}${pct}. Mevsimsel işlerde bu karşılaştırma ardışık dönemden daha anlamlıdır.`,
      source: derivedSource,
    });
  }
  // Hesaplanmayan değerler de açıkça söylenir: model kendi hesabını yapmasın.
  const notes: Partial<Record<KpiComparisonOmission, string>> = {
    no_target: "KPI tanımında hedef yok; hedef gerçekleşme hesaplanmadı",
    previous_zero: "önceki dönem değeri 0 olduğu için yüzde değişim hesaplanmadı",
    previous_negative: "önceki dönem değeri negatif olduğu için yüzde değişim hesaplanmadı",
    no_previous: "önceki dönem verisi yok; dönemsel değişim hesaplanmadı",
    period_unknown: "ölçüm dönemi belirlenemedi; dönemsel değişim hesaplanmadı",
    period_not_comparable: "karşılaştırılabilir önceki dönem yok; dönemsel değişim hesaplanmadı",
  };
  for (const omission of c.omissions) {
    const note = notes[omission];
    if (note) out.push({ label: "fact", derived: true, text: `${DERIVED_PREFIX}${c.label}: ${note}.`, source: derivedSource });
  }
  return out;
}

interface SourcePoint {
  name: string;
  value: number;
  date: string;
}

/**
 * Birleştirme sözleşmesi olmayan çok kaynaklı KPI: kaynaklar arası fark
 * sunucuda hesaplanır (değerler yine birleştirilmez). Farklı veri
 * tarihlerindeki değerler karşılaştırılmaz; bu durumda neden hesaplanmadığı söylenir.
 */
export function sourceSpreadStatement(label: string, unit: string | null, points: readonly SourcePoint[]): AskKpiStatement {
  const source = `hesap:${label} ← kaynaklar arası`;
  if (points.length < 2) {
    return { label: "fact", derived: true, text: `${DERIVED_PREFIX}${label}: karşılaştırılacak ikinci kaynak değeri yok; kaynaklar arası fark hesaplanmadı.`, source };
  }
  if (new Set(points.map((point) => point.date)).size > 1) {
    return { label: "fact", derived: true, text: `${DERIVED_PREFIX}${label}: kaynak değerleri farklı veri tarihlerine ait; kaynaklar arası fark hesaplanmadı.`, source };
  }
  const sorted = [...points].sort((a, b) => b.value - a.value);
  const high = sorted[0];
  const low = sorted[sorted.length - 1];
  const spread = Number((high.value - low.value).toFixed(10));
  const amount = unit === "%" ? `${spread} yüzde puan` : withUnit(spread, unit);
  return {
    label: "fact",
    derived: true,
    text:
      `${DERIVED_PREFIX}${label} kaynaklar arası fark ${amount} ` +
      `(en yüksek ${high.name}: ${high.value}; en düşük ${low.name}: ${low.value}; veri tarihi ${high.date}); kaynaklar birleştirilmedi.`,
    source,
  };
}

const ORG_SOURCE_LABEL = "Kurum (elle giriş / dosya)";
const MAX_LABELS = 3;

function latest(values: number[], timestamps: string[]): { value: number; at: string } | null {
  if (values.length === 0) return null;
  return { value: values[values.length - 1], at: timestamps[timestamps.length - 1] };
}

export async function buildAskKpiEvidence(orgId: string, question: string): Promise<AskKpiEvidence | null> {
  const allSources = await loadKpiSources(orgId);
  // TR–EN eşleştirme: birebir etiket, paket TR↔EN adı veya kavram sözlüğü.
  // Yalnızca kurumun kayıtlı etiketleri döner; eşleşme yoksa sayı üretilmez.
  const matches = matchKpiLabels(question, [...allSources.keys()], MAX_LABELS);
  const labels = matches.map((m) => m.label);
  if (labels.length === 0) return null;

  const [contracts, definitionList] = await Promise.all([mergeContractsByLabel(orgId), listDefinitions(orgId)]);
  const definitions = new Map(definitionList.map((definition) => [definition.name, definition]));
  const statements: AskKpiStatement[] = [];
  const comparisons: KpiComparison[] = [];
  for (const m of matches) {
    if (m.via === "label") continue;
    statements.push({
      label: "inference",
      text: `Soru, kayıtlı "${m.label}" KPI'sıyla eşleştirildi (${m.via === "pack_alias" ? "sektör paketindeki TR–EN KPI adı" : "TR–EN KPI sözlüğü"}).`,
      source: `kpi-eşleme:${m.label}`,
    });
  }
  const sources: AskKpiEvidence["sources"] = [];
  const summaries: string[] = [];

  for (const label of labels) {
    const scope = classifyLabelScope(label, allSources.get(label) ?? [], contracts.get(label) ?? null);
    if (scope.resolution === "ambiguous") {
      const parts: string[] = [];
      const points: SourcePoint[] = [];
      for (const source of scope.sources) {
        const series = await getKpiSeries(orgId, label, 120, { scope: source.scope });
        const point = latest(series.values, series.timestamps);
        if (!point) continue;
        const name = source.kind === "org" ? ORG_SOURCE_LABEL : source.sourceLabel;
        statements.push({
          label: "fact",
          text: `${label} — ${name}: son değer ${withUnit(point.value, definitions.get(label)?.unit ?? null)} (${localDateLabel(point.at)}).`,
          source: `kpi:${label}@${source.scope}`,
        });
        sources.push({ kind: "kpi_series", ref: `${label}@${source.scope}`, title: `${label} · ${name}` });
        parts.push(`${name}: ${displayNumber(point.value)}`);
        points.push({ name, value: point.value, date: localDateLabel(point.at) });
      }
      statements.push(sourceSpreadStatement(label, definitions.get(label)?.unit ?? null, points));
      statements.push({
        label: "inference",
        text:
          `"${label}" ${scope.sources.length} ayrı veri kaynağından geliyor ve birleştirme sözleşmesi yok; ` +
          "bu değerler tek bir kurumsal değer olarak birleştirilmedi. Kaynakları ayrı değerlendirin veya birleştirme sözleşmesi tanımlayın.",
        source: `kpi-kapsam:${label}`,
      });
      summaries.push(`${label} için tek kurumsal değer yok (kaynaklar ayrı: ${parts.join("; ")})`);
      continue;
    }

    const series = await getKpiSeries(orgId, label);
    const point = latest(series.values, series.timestamps);
    if (!point) continue;
    const sourceText =
      scope.resolution === "merged"
        ? `birleştirme sözleşmesi (${scope.mergeContract!.method}) ile ${scope.sources.length} kaynaktan`
        : scope.sources.map((source) => (source.kind === "org" ? ORG_SOURCE_LABEL : source.sourceLabel)).join(" + ");
    statements.push({
      label: "fact",
      text: `${label}: son değer ${withUnit(point.value, definitions.get(label)?.unit ?? null)} (${localDateLabel(point.at)}); kaynak: ${sourceText}.`,
      source: `kpi:${label}@${series.scope ?? scope.resolution}`,
    });
    sources.push({
      kind: "kpi_series",
      ref: `${label}@${series.scope ?? scope.resolution}`,
      title: `${label} · ${sourceText}`,
    });
    summaries.push(`${label} son değeri ${withUnit(point.value, definitions.get(label)?.unit ?? null)}`);

    // Hedef ve önceki dönem yalnızca tek kaynaklı seride karşılaştırılır:
    // birleşik/çok kaynaklı seride dönem eşlemesi tek bir gözlem zinciri değildir.
    const definition = definitions.get(label);
    const seriesRef = `kpi:${label}@${series.scope ?? scope.resolution}`;
    if (series.rowScopes.length !== 1) {
      statements.push({
        label: "fact",
        derived: true,
        text: `${DERIVED_PREFIX}${label}: birden fazla kaynaktan oluşan seride dönemsel karşılaştırma hesaplanmadı.`,
        source: `hesap:${label} ← ${seriesRef}`,
      });
      continue;
    }
    const comparison = computeKpiComparison({
      label,
      unit: definition?.unit ?? null,
      seriesRef,
      definitionRef: `kpi-tanım:${label}`,
      observations: await getRecentScopedKpiObservations(orgId, label, series.rowScopes[0], 14),
      target: definition?.target ?? null,
      direction: definitionDirection(definition),
      frequency: definition?.updateFrequency ?? null,
    });
    if (!comparison) continue;
    comparisons.push(comparison);
    statements.push(...comparisonStatements(comparison));
    const projection = forecastSeries(series.values, 4, { seasonLength: inferSeasonLength(series.timestamps) });
    if (projection) {
      const unit = definition?.unit ?? null;
      const steps = projection.points
        .map((p) => `${p.step}. dönem ${withUnit(p.value, unit)} (P10–P90: ${displayNumber(p.p10)} – ${displayNumber(p.p90)})`)
        .join("; ");
      statements.push({
        label: "fact",
        derived: true,
        text:
          `${DERIVED_PREFIX}${label} deterministik tahmini (model: ${projection.model}, geriye dönük test MAE ${displayNumber(projection.selectedMae)}, ` +
          `kanıt düzeyi: ${projection.evidence}): ${steps}. Bu bir istatistiksel projeksiyondur, garanti değildir.`,
        source: `hesap:tahmin:${label} ← ${seriesRef}`,
      });
    }
    if (comparison.target !== null) {
      sources.push({ kind: "kpi_definition", ref: `kpi-tanım:${label}`, title: `${label} · KPI tanımı (hedef)` });
    }
  }

  if (statements.length === 0) return null;
  return { answer: `${summaries.join(". ")}.`, statements, sources, comparisons };
}
