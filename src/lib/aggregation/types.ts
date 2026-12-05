import type { CanonicalEntity, CanonicalRecord } from "@/lib/connectors/types";

/** Toplulaştırma motorunun girdisi: tek bir kaynak (konnektör) kaydı. */
export interface AggregationRecord {
  /** Tekilleştirme anahtarı: kaynak + varlık + dış kimlik. */
  recordKey: string;
  entity: string;
  externalId: string;
  sourceUpdatedAt: string | null;
  /** "$observedAt" zaman alanı için (eski paketler): konnektör gözlem zamanı. */
  observedAt?: string | null;
  fields: CanonicalRecord["fields"];
}

export type ExclusionReason =
  | "missing_field"
  | "invalid_number"
  | "invalid_boolean"
  | "negative_value"
  | "missing_time"
  | "invalid_time"
  | "incompatible_unit"
  | "inconsistent_values"
  | "period_spans_buckets"
  | "ambiguous_duplicate";

export type MeasureOutcome =
  /** Kayıt bu KPI'nın pay/paydasına bu ölçülerle katılır. */
  | { kind: "measures"; values: Record<string, number> }
  /** Kayıt KPI popülasyonunda değil (ör. henüz teslim edilmemiş sevkiyat); hata değildir. */
  | { kind: "outside_population" }
  /** Veri kalitesi sorunu: kayıt dışlanır ve gözlem "partial" olur. */
  | { kind: "invalid"; reason: ExclusionReason; field?: string };

export interface MeasureContext {
  timezone: string;
  asOf: string;
  number(record: AggregationRecord, field: string): number | "missing" | "invalid";
  time(record: AggregationRecord, field: string): string | "missing" | "invalid";
  text(record: AggregationRecord, field: string): string | null;
  boolean(record: AggregationRecord, field: string): boolean | "missing" | "invalid";
}

export type AggregationMethod =
  /** Σ pay / Σ payda (oranlar ve yüzdeler). */
  | "ratio_of_sums"
  /** Σ değer / kayıt sayısı (ör. sevkiyat başına maliyet, ortalama süre). */
  | "sum_per_count"
  /** Ağırlıklı ortalama bileşen içeren bileşik formül (ör. OEE). */
  | "weighted_composite"
  /** Dönem sonu kesitindeki bakiyelerin oranı. */
  | "period_end_snapshot_ratio";

export interface KpiAggregationContract {
  /** `packId:kpiId` */
  key: string;
  packId: string;
  kpiId: string;
  /** Kaynak kanonik varlık. "*" = KPI'nın kendi gerekli alanlarını taşıyan herhangi bir varlık (eski paketler). */
  entity: CanonicalEntity | "*";
  /**
   * Sektör varlığında KPI'nın okunduğu kanonik alanlar (keşifte veri
   * uygunluğu için). "*" sözleşmelerde KPI'nın kendi gerekli alanlarıdır.
   */
  sourceFields?: string[];
  method: AggregationMethod;
  mode: "flow" | "period_end_snapshot";
  /** Dönemi belirleyen zaman alanı; "$observedAt" konnektör gözlem zamanıdır. */
  timeField: string;
  /** Önceden toplulaştırılmış kayıtlarda dönem sonu (dahil); kayıt tek kovaya sığmalı. */
  periodEndField?: string;
  numerator: string;
  denominator: string;
  /** Kırılım boyutları (provenance'ta grup değerleri olarak saklanır). */
  groupBy: string[];
  /** Parasal girdilerde dönem içinde tek para birimi zorunludur. */
  currencyField?: string;
  /** Kanonik alan → KPI girdisi dönüşümünün ve birim kurallarının açıklaması. */
  unitRule: string;
  qualityConditions: string[];
  /** Tanımda kullanılan sabit parametreler (eşik değildir), kaynağıyla. */
  definitionParams?: Record<string, string | number>;
  businessKey?: (record: AggregationRecord, ctx: MeasureContext) => string | null;
  measure: (record: AggregationRecord, ctx: MeasureContext) => MeasureOutcome;
  /** Toplamlar → hesaplayıcı girdileri (ör. ağırlıklı ortalama bileşen). */
  finalize?: (sums: Record<string, number>) => Record<string, number>;
}

/** Güvenilir toplulaştırma tanımı olmayan KPI: yapılandırma gerekir. */
export interface UnsupportedAggregation {
  key: string;
  packId: string;
  kpiId: string;
  status: "requires_configuration";
  reason: string;
}

export type KpiAggregationEntry = KpiAggregationContract | UnsupportedAggregation;

export function isAggregationContract(entry: KpiAggregationEntry): entry is KpiAggregationContract {
  return !("status" in entry);
}
