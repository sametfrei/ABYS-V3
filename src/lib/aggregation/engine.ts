import { createHash } from "node:crypto";
import { calculateKpiSpec } from "@/lib/industry/kpi-calculators";
import type { KpiSpec } from "@/lib/industry/types";
import {
  DEFAULT_AGGREGATION_GRANULARITY,
  DEFAULT_AGGREGATION_TIMEZONE,
  periodBucket,
  type PeriodBucket,
  type PeriodGranularity,
} from "./period";
import type {
  AggregationRecord,
  ExclusionReason,
  KpiAggregationContract,
  MeasureContext,
  MeasureOutcome,
} from "./types";

/**
 * Ortak KPI toplulaştırma motoru (saf, deterministik, I/O yok).
 *
 * Ham kayıtlar → (tekilleştirme) → dönem kovası → kayıt başına ölçü vektörü
 * → kova içinde ölçülerin toplanması → KPI hesaplayıcısı (kpi-calculators).
 * Oranlar her zaman toplamların oranıdır; kayıt oranlarının ortalaması
 * alınmaz. Eksik/geçersiz/negatif/uyumsuz birimli kayıt sayıya katılmaz ve
 * gözlemi "partial" yapar; geçerli kayıt yoksa veya payda sıfırsa sayı
 * üretilmez ("not_calculable").
 */

export type AggregateStatus = "complete" | "partial" | "not_calculable";

export interface AggregatedGroup {
  group: Record<string, string>;
  value: number | null;
  recordsUsed: number;
}

export interface AggregatedObservation {
  contractKey: string;
  period: PeriodBucket;
  status: AggregateStatus;
  value: number | null;
  /** Hesaplayıcıya giden toplulaştırılmış girdiler (pay/payda toplamları). */
  measures: Record<string, number>;
  /**
   * Toplanabilir ham ölçü toplamları (finalize öncesi). Kaynaklar arası açık
   * birleştirme sözleşmesinde dönem değerini yeniden hesaplamak için kullanılır.
   */
  sums: Record<string, number>;
  recordsUsed: number;
  recordsExcluded: number;
  recordsOutsidePopulation: number;
  /** Snapshot yönteminde dönem sonundan önceki, kullanılmayan kayıtlar. */
  recordsSuperseded: number;
  exclusions: Partial<Record<ExclusionReason, number>>;
  /** İnsan tarafından okunabilir değil, makine kodları (UI çevirir). */
  reasons: string[];
  currency: string | null;
  sourceRecordCount: number;
  /** İlk 200 kaynak kayıt kimliği (sıralı); tamamı hash ile doğrulanır. */
  sourceRecordIds: string[];
  sourceRecordsHash: string;
  groups: AggregatedGroup[];
  calculation: {
    functionName: string;
    denominatorZero: boolean;
    rejectedReason: string | null;
    missingFields: string[];
  };
}

export interface AggregationRunResult {
  observations: AggregatedObservation[];
  /** Hiçbir döneme atanamayan kayıtlar (zaman alanı yok/geçersiz). */
  unassigned: { count: number; reasons: Partial<Record<ExclusionReason, number>> };
  duplicatesCollapsed: number;
}

export interface AggregationOptions {
  /** Hesaplama anı: bu andan sonra biten dönemler açık (geçici) sayılır. */
  asOf: string;
  granularity?: PeriodGranularity;
  timezone?: string;
  /** Kaynak kayıt yüklemesi sınıra takıldıysa tüm gözlemler kısmi sayılır. */
  coverageTruncated?: boolean;
}

const MAX_SOURCE_IDS = 200;
const MAX_GROUPS = 50;

// ---------------------------------------------------------------------------
// Temel işlemler (diğer modüller ve testler için dışa açık)
// ---------------------------------------------------------------------------

export function sum(values: number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function count<T>(values: T[]): number {
  return values.length;
}

/**
 * Benzersiz sayım yalnızca güvenilir anahtarla yapılır: boş/null anahtar
 * varsa sonuç null'dır (tahminle sayılmaz).
 */
export function distinctCount(keys: Array<string | null | undefined>): number | null {
  if (keys.some((key) => key === null || key === undefined || key.trim() === "")) return null;
  return new Set(keys).size;
}

export function weightedAverage(pairs: Array<{ value: number; weight: number }>): number | null {
  let weightSum = 0;
  let total = 0;
  for (const { value, weight } of pairs) {
    if (weight < 0) return null;
    weightSum += weight;
    total += value * weight;
  }
  return weightSum === 0 ? null : total / weightSum;
}

export function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

export function percentage(numerator: number, denominator: number): number | null {
  const r = ratio(numerator, denominator);
  return r === null ? null : r * 100;
}

export function min(values: number[]): number | null {
  return values.length === 0 ? null : Math.min(...values);
}

export function max(values: number[]): number | null {
  return values.length === 0 ? null : Math.max(...values);
}

/** İki an arasındaki süre (dakika); bitiş başlangıçtan önceyse null. */
export function durationMinutes(startIso: string, endIso: string): number | null {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return (end - start) / 60_000;
}

/** Gecikme (dakika); erken gerçekleşme negatif döner. */
export function delayMinutes(plannedIso: string, actualIso: string): number | null {
  const planned = Date.parse(plannedIso);
  const actual = Date.parse(actualIso);
  if (!Number.isFinite(planned) || !Number.isFinite(actual)) return null;
  return (actual - planned) / 60_000;
}

/** Girdi ve çıktı miktarından verim yüzdesi. */
export function yieldPercent(output: number, input: number): number | null {
  if (output < 0 || input < 0) return null;
  return percentage(output, input);
}

// ---------------------------------------------------------------------------
// Kayıt okuma yardımcıları
// ---------------------------------------------------------------------------

function readNumber(record: AggregationRecord, field: string): number | "missing" | "invalid" {
  const raw = record.fields[field];
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) return "missing";
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : "invalid";
  if (typeof raw === "string") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : "invalid";
  }
  return "invalid";
}

function readTime(record: AggregationRecord, field: string): string | "missing" | "invalid" {
  const raw = field === "$observedAt" ? record.observedAt ?? null : record.fields[field];
  if (raw === null || raw === undefined || raw === "") return "missing";
  if (typeof raw !== "string" && typeof raw !== "number") return "invalid";
  const ms = typeof raw === "number" ? raw : Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "invalid";
}

function readText(record: AggregationRecord, field: string): string | null {
  const raw = record.fields[field];
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  return text === "" ? null : text;
}

function readBoolean(record: AggregationRecord, field: string): boolean | "missing" | "invalid" {
  const raw = record.fields[field];
  if (raw === null || raw === undefined || raw === "") return "missing";
  if (typeof raw === "boolean") return raw;
  if (raw === 1 || raw === "1" || raw === "true") return true;
  if (raw === 0 || raw === "0" || raw === "false") return false;
  return "invalid";
}

export function measureContext(options: { timezone: string; asOf: string }): MeasureContext {
  return {
    timezone: options.timezone,
    asOf: options.asOf,
    number: readNumber,
    time: readTime,
    text: readText,
    boolean: readBoolean,
  };
}

// ---------------------------------------------------------------------------
// Toplulaştırma
// ---------------------------------------------------------------------------

function newerFirst(a: AggregationRecord, b: AggregationRecord): number {
  const ta = a.sourceUpdatedAt ? Date.parse(a.sourceUpdatedAt) : Number.NEGATIVE_INFINITY;
  const tb = b.sourceUpdatedAt ? Date.parse(b.sourceUpdatedAt) : Number.NEGATIVE_INFINITY;
  return tb - ta;
}

/**
 * Aynı kayıt anahtarı birden çok kez gelirse (yeniden gönderim, güncelleme)
 * yalnızca en güncel sürüm kalır. Eşit zamanda sonraki girdi kazanır.
 */
export function dedupeRecords(records: AggregationRecord[]): { records: AggregationRecord[]; collapsed: number } {
  const byKey = new Map<string, AggregationRecord>();
  let collapsed = 0;
  for (const record of records) {
    const existing = byKey.get(record.recordKey);
    if (!existing) {
      byKey.set(record.recordKey, record);
      continue;
    }
    collapsed++;
    if (newerFirst(record, existing) <= 0) byKey.set(record.recordKey, record);
  }
  const deduped = [...byKey.values()].sort((a, b) => a.recordKey.localeCompare(b.recordKey));
  return { records: deduped, collapsed };
}

interface MeasuredRecord {
  record: AggregationRecord;
  time: string;
  values: Record<string, number>;
  group: Record<string, string>;
  currency: string | null;
}

interface PeriodWork {
  period: PeriodBucket;
  measured: MeasuredRecord[];
  excluded: Partial<Record<ExclusionReason, number>>;
  outside: number;
}

function bump(map: Partial<Record<ExclusionReason, number>>, reason: ExclusionReason): void {
  map[reason] = (map[reason] ?? 0) + 1;
}

function sumMeasures(items: MeasuredRecord[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const item of items) {
    for (const [field, value] of Object.entries(item.values)) totals[field] = (totals[field] ?? 0) + value;
  }
  return totals;
}

function compute(
  contract: KpiAggregationContract,
  spec: Pick<KpiSpec, "functionName" | "requiredFields">,
  items: MeasuredRecord[]
) {
  const sums = sumMeasures(items);
  const inputs = contract.finalize ? contract.finalize(sums) : sums;
  return { sums, inputs, calculation: calculateKpiSpec(spec, inputs) };
}

export function aggregateKpi(
  contract: KpiAggregationContract,
  spec: Pick<KpiSpec, "functionName" | "requiredFields">,
  input: AggregationRecord[],
  options: AggregationOptions
): AggregationRunResult {
  const granularity = options.granularity ?? DEFAULT_AGGREGATION_GRANULARITY;
  const timezone = options.timezone ?? DEFAULT_AGGREGATION_TIMEZONE;
  const ctx = measureContext({ timezone, asOf: options.asOf });
  const { records, collapsed } = dedupeRecords(input);

  const periods = new Map<string, PeriodWork>();
  const unassigned: Partial<Record<ExclusionReason, number>> = {};
  let unassignedCount = 0;

  const workFor = (period: PeriodBucket): PeriodWork => {
    let work = periods.get(period.key);
    if (!work) {
      work = { period, measured: [], excluded: {}, outside: 0 };
      periods.set(period.key, work);
    }
    return work;
  };

  for (const record of records) {
    const time = readTime(record, contract.timeField);
    if (time === "missing" || time === "invalid") {
      // Zamanı olmayan kayıt hiçbir döneme atanamaz; tahminle yerleştirilmez.
      unassignedCount++;
      bump(unassigned, time === "missing" ? "missing_time" : "invalid_time");
      continue;
    }
    const period = periodBucket(time, granularity, timezone);
    if (!period) {
      unassignedCount++;
      bump(unassigned, "invalid_time");
      continue;
    }
    const work = workFor(period);

    if (contract.periodEndField) {
      // Önceden toplulaştırılmış kayıt (ör. birim dönem özeti) tek bir kovaya
      // sığmalı; birden çok döneme yayılan kayıt bölünmez, dışlanır.
      const endTime = readTime(record, contract.periodEndField);
      if (endTime === "missing" || endTime === "invalid") {
        bump(work.excluded, endTime === "missing" ? "missing_time" : "invalid_time");
        continue;
      }
      const endBucket = periodBucket(endTime, granularity, timezone);
      if (Date.parse(endTime) < Date.parse(time)) {
        bump(work.excluded, "invalid_time");
        continue;
      }
      if (!endBucket || endBucket.key !== period.key) {
        bump(work.excluded, "period_spans_buckets");
        continue;
      }
    }

    const outcome: MeasureOutcome = contract.measure(record, ctx);
    if (outcome.kind === "outside_population") {
      work.outside++;
      continue;
    }
    if (outcome.kind === "invalid") {
      bump(work.excluded, outcome.reason);
      continue;
    }
    if (Object.values(outcome.values).some((value) => !Number.isFinite(value))) {
      bump(work.excluded, "invalid_number");
      continue;
    }
    if (Object.values(outcome.values).some((value) => value < 0)) {
      bump(work.excluded, "negative_value");
      continue;
    }
    const currency = contract.currencyField ? ctx.text(record, contract.currencyField)?.toUpperCase() ?? null : null;
    const group: Record<string, string> = {};
    for (const dimension of contract.groupBy) group[dimension] = ctx.text(record, dimension) ?? "∅";
    work.measured.push({ record, time, values: outcome.values, group, currency });
  }

  // Aynı iş anahtarına sahip farklı kayıtlar (ör. aynı uçuşun iki kez farklı
  // kimlikle gelmesi) belirsizdir: hangisinin doğru olduğu bilinmediğinden
  // ikisi de dışlanır.
  if (contract.businessKey) {
    for (const work of periods.values()) {
      const byKey = new Map<string, MeasuredRecord[]>();
      for (const item of work.measured) {
        const key = contract.businessKey(item.record, ctx);
        if (!key) continue;
        byKey.set(key, [...(byKey.get(key) ?? []), item]);
      }
      const ambiguous = new Set<MeasuredRecord>();
      for (const items of byKey.values()) if (items.length > 1) items.forEach((item) => ambiguous.add(item));
      if (ambiguous.size > 0) {
        work.measured = work.measured.filter((item) => !ambiguous.has(item));
        for (let i = 0; i < ambiguous.size; i++) bump(work.excluded, "ambiguous_duplicate");
      }
    }
  }

  const observations: AggregatedObservation[] = [];
  for (const work of [...periods.values()].sort((a, b) => a.period.key.localeCompare(b.period.key))) {
    let used = work.measured;
    let superseded = 0;
    if (contract.mode === "period_end_snapshot" && used.length > 0) {
      // Bakiye/stok metrikleri: dönemin son anındaki kayıtlar (kesit) toplanır;
      // farklı zamanlardaki bakiyeler toplanmaz.
      const latest = used.reduce((acc, item) => (item.time > acc ? item.time : acc), used[0].time);
      superseded = used.filter((item) => item.time !== latest).length;
      used = used.filter((item) => item.time === latest);
    }

    const reasons: string[] = [];
    const recordsExcluded = Object.values(work.excluded).reduce((a, b) => a + (b ?? 0), 0);
    // Dönemde yalnızca popülasyon dışı kayıt varsa (ör. hiç teslimat yok)
    // ölçülecek bir şey yoktur; boş gözlem üretilmez.
    if (used.length === 0 && recordsExcluded === 0) continue;
    const currencies = new Set(used.map((item) => item.currency));
    let currency: string | null = null;
    let currencyConflict = false;
    if (contract.currencyField && used.length > 0) {
      if (currencies.size > 1) currencyConflict = true;
      else currency = [...currencies][0] ?? null;
    }

    const { sums, inputs, calculation } = compute(contract, spec, used);
    let value = currencyConflict ? null : calculation.value;
    if (used.length === 0) value = null;

    let status: AggregateStatus;
    if (value === null) {
      status = "not_calculable";
      if (used.length === 0) reasons.push("no_valid_records");
      if (currencyConflict) reasons.push("incompatible_currency");
      if (!currencyConflict && used.length > 0) {
        if (calculation.missingFields.length > 0) reasons.push("missing_inputs");
        else if (calculation.rejectedReason) reasons.push(calculation.rejectedReason);
        else if (calculation.denominatorZero) reasons.push("zero_denominator");
        else reasons.push("invalid_inputs");
      }
    } else {
      status = "complete";
      if (recordsExcluded > 0) {
        status = "partial";
        reasons.push("records_excluded");
      }
      if (Date.parse(work.period.end) > Date.parse(options.asOf)) {
        status = "partial";
        reasons.push("open_period");
      }
      if (options.coverageTruncated) {
        status = "partial";
        reasons.push("coverage_truncated");
      }
    }

    const groups: AggregatedGroup[] = [];
    if (contract.groupBy.length > 0 && !currencyConflict) {
      const byGroup = new Map<string, MeasuredRecord[]>();
      for (const item of used) {
        const key = JSON.stringify(item.group);
        byGroup.set(key, [...(byGroup.get(key) ?? []), item]);
      }
      for (const [key, items] of [...byGroup.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, MAX_GROUPS)) {
        groups.push({
          group: JSON.parse(key) as Record<string, string>,
          value: compute(contract, spec, items).calculation.value,
          recordsUsed: items.length,
        });
      }
    }

    const sourceIds = used.map((item) => item.record.externalId).sort();
    observations.push({
      contractKey: contract.key,
      period: work.period,
      status,
      value,
      measures: Object.keys(inputs).length > 0 ? inputs : sums,
      sums,
      recordsUsed: used.length,
      recordsExcluded,
      recordsOutsidePopulation: work.outside,
      recordsSuperseded: superseded,
      exclusions: work.excluded,
      reasons,
      currency,
      sourceRecordCount: sourceIds.length,
      sourceRecordIds: sourceIds.slice(0, MAX_SOURCE_IDS),
      sourceRecordsHash: createHash("sha256").update(sourceIds.join("\u001f")).digest("hex"),
      groups,
      calculation: {
        functionName: spec.functionName,
        denominatorZero: calculation.denominatorZero,
        rejectedReason: calculation.rejectedReason,
        missingFields: calculation.missingFields,
      },
    });
  }

  return {
    observations,
    unassigned: { count: unassignedCount, reasons: unassigned },
    duplicatesCollapsed: collapsed,
  };
}
