import { actionDueAtFrom, resolveActionDueDays } from "./action-deadline";
import { inferKpiDirection, type KpiDirection } from "./kpi-direction";

/**
 * Karar ölçüm planı — onaylanan bir vakanın sonucunun HANGİ KPI ile, HANGİ
 * baz değere göre, HANGİ yönde ve NE ZAMAN ölçüleceğini onay anında sabitler.
 *
 * Saf ve deterministiktir: veritabanı okumaları (baz gözlem, KPI tanımı)
 * çağıran tarafından yapılır ve buraya girdi olarak verilir. Plan, karar
 * kaydının mevcut JSONB `payload.measurementPlan` alanında saklanır (migration
 * gerekmez). KPI'ya bağlanamayan vakalarda açıkça "no_measurable_kpi" yazılır;
 * sessizce plan atlanmaz.
 */

export const MEASUREMENT_PLAN_VERSION = 1;

export type MeasurementPlanStatus =
  /** KPI + baz gözlem var; measureAfter sonrası ölçülebilir. */
  | "planned"
  /** KPI belli ama onay anında sayısal baz gözlem yok. */
  | "awaiting_baseline"
  /** Vaka ölçülebilir bir KPI'ya bağlanamıyor. */
  | "no_measurable_kpi";

export type MeasurementKpiSource = "kpi_signal" | "sector_solution";

export interface MeasurementBaseline {
  value: number;
  observedAt: string;
  datasetId: string | null;
  observationId: string | null;
}

/**
 * Ölçümün sabitlendiği KPI kaynak kapsamı. Sonuç ölçümü (kpi-outcomes) aynı
 * kapsamdaki gözlemleri karşılaştırır; farklı ERP/veri kümesinden gelen aynı
 * etiketli değerler karşılaştırılmaz. Eski planlarda alan yoktur.
 */
export interface MeasurementSeriesScope {
  /** "org" | "connector:<datasetId>" · null: tek kaynaklı etiketin tamamı (mevcut davranış). */
  scope: string | null;
  basis:
    /** Vakayı doğuran sinyalin veri kümesi. */
    | "signal_dataset"
    /** Etiket tek kaynaktan geliyor. */
    | "single_source"
    /** Birden fazla konnektör, sözleşme yok: kapsam seçilemez. */
    | "ambiguous_sources"
    /** Açık birleştirme sözleşmesi: birleşik seri ham gözlem değildir, kaynak gerekli. */
    | "merge_contract";
  sourceLabel: string | null;
}

/** KPI sinyalinden doğan vakanın sinyal veri kümesi (varsa). */
export function kpiOriginDatasetId(payload: unknown): string | null {
  const origin = record(record(payload)?.origin);
  if (!origin || (origin.kind !== "kpi_signal" && origin.kind !== "kpi_risk_signal")) return null;
  return nonEmpty(origin.datasetId);
}

export interface MeasurementKpiDefinition {
  id: string;
  warn: number | null;
  critical: number | null;
  target: number | null;
}

export interface MeasurementPlan {
  version: typeof MEASUREMENT_PLAN_VERSION;
  status: MeasurementPlanStatus;
  kpiLabel: string | null;
  kpiSource: MeasurementKpiSource | null;
  definitionId: string | null;
  baseline: MeasurementBaseline | null;
  /** İyileşme yönü: lower_is_better → düşüş iyi, higher_is_better → artış iyi. */
  direction: KpiDirection | null;
  directionBasis: "kpi_definition" | "signal_classification" | null;
  approvedAt: string;
  actionDueAt: string;
  /** Bu andan sonra son gözlem bazla karşılaştırılabilir. */
  measureAfter: string;
  dueInDays: number;
  dueInDaysSource: "case" | "default";
  note: string;
  /** Baz ve sonuç gözlemlerinin ait olması gereken kaynak kapsamı (yeni planlarda). */
  seriesScope?: MeasurementSeriesScope | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Vaka payload'ından ölçülecek KPI etiketini çıkarır. KPI sinyalinden doğan
 * vakada sinyal etiketi; çözüm aracı vakasında `successKpi` adaydır (ancak
 * kurumda tanım veya gözlem yoksa ölçülebilir sayılmaz).
 */
export function kpiLabelForCasePayload(
  payload: unknown
): { label: string; source: MeasurementKpiSource } | null {
  const origin = record(record(payload)?.origin);
  if (!origin) return null;
  // Hem anomali (kpi_signal) hem risk motoru (kpi_risk_signal) vakaları KPI etiketini taşır.
  if (origin.kind === "kpi_signal" || origin.kind === "kpi_risk_signal") {
    const label = nonEmpty(origin.label);
    return label ? { label, source: "kpi_signal" } : null;
  }
  if (origin.kind === "sector_solution") {
    const label = nonEmpty(origin.successKpi);
    return label ? { label, source: "sector_solution" } : null;
  }
  return null;
}

/** KPI sinyali vakasında tanım eşikleri yön vermezse sınıflandırmadan yön. */
function directionFromSignal(origin: Record<string, unknown> | null): KpiDirection | null {
  if (!origin || origin.kind !== "kpi_signal") return null;
  const anomaly = origin.direction;
  if (anomaly !== "above" && anomaly !== "below") return null;
  if (origin.classification === "risk") {
    // Risk yönünde sapma: geri dönüş iyidir.
    return anomaly === "above" ? "lower_is_better" : "higher_is_better";
  }
  if (origin.classification === "opportunity") {
    // Fırsat iyi yöndeki sapmadır: aynı yön iyidir.
    return anomaly === "above" ? "higher_is_better" : "lower_is_better";
  }
  return null;
}

export interface MeasurementPlanInput {
  /** decision_cases.payload (origin dahil). */
  casePayload: unknown;
  approvedAt: Date;
  /** Onay anındaki (≤ approvedAt) en son sayısal KPI gözlemi. */
  baseline: MeasurementBaseline | null;
  /** Kurumdaki aynı adlı KPI tanımı. */
  definition: MeasurementKpiDefinition | null;
  /** Kaynak kapsamı kararı; verilmezse kapsam kaydedilmez (eski davranış). */
  seriesScope?: MeasurementSeriesScope | null;
}

export function measurementPlanFor(input: MeasurementPlanInput): MeasurementPlan {
  const origin = record(record(input.casePayload)?.origin);
  const due = resolveActionDueDays(origin?.dueInDays);
  const approvedAt = input.approvedAt.toISOString();
  const actionDueAt = actionDueAtFrom(input.approvedAt, due.days);
  const base = {
    version: MEASUREMENT_PLAN_VERSION,
    approvedAt,
    actionDueAt,
    measureAfter: actionDueAt,
    dueInDays: due.days,
    dueInDaysSource: due.source,
  } as const;

  const kpi = kpiLabelForCasePayload(input.casePayload);
  // Çözüm aracının serbest metin başarı KPI'sı, kurumda tanımı veya gözlemi
  // yoksa ölçülebilir sayılmaz (uydurma eşleşme yapılmaz).
  if (
    !kpi ||
    (kpi.source === "sector_solution" && !input.definition && !input.baseline)
  ) {
    return {
      ...base,
      status: "no_measurable_kpi",
      kpiLabel: kpi?.label ?? null,
      kpiSource: kpi?.source ?? null,
      definitionId: null,
      baseline: null,
      direction: null,
      directionBasis: null,
      note: kpi
        ? `Ölçülebilir KPI yok: "${kpi.label}" için kurumda KPI tanımı veya sayısal gözlem bulunamadı; sonuç insan beyanıyla kaydedilmeli.`
        : "Ölçülebilir KPI yok: vaka bir KPI sinyaline veya tanımlı başarı KPI'sına bağlı değil; sonuç insan beyanıyla kaydedilmeli.",
    };
  }

  const definitionDirection = input.definition
    ? inferKpiDirection(input.definition.warn, input.definition.critical, input.definition.target)
    : null;
  const signalDirection = definitionDirection ? null : directionFromSignal(origin);
  const direction = definitionDirection ?? signalDirection;
  const directionBasis = definitionDirection
    ? "kpi_definition"
    : signalDirection
      ? "signal_classification"
      : null;
  const directionText =
    direction === "lower_is_better"
      ? "düşüş iyileşmedir"
      : direction === "higher_is_better"
        ? "artış iyileşmedir"
        : "iyileşme yönü belirlenemedi";

  const scopeBlocked =
    input.seriesScope?.basis === "ambiguous_sources" || input.seriesScope?.basis === "merge_contract";
  if (scopeBlocked) {
    return {
      ...base,
      status: "awaiting_baseline",
      kpiLabel: kpi.label,
      kpiSource: kpi.source,
      definitionId: input.definition?.id ?? null,
      baseline: null,
      direction,
      directionBasis,
      seriesScope: input.seriesScope ?? null,
      note:
        input.seriesScope?.basis === "ambiguous_sources"
          ? `"${kpi.label}" birden fazla veri kaynağından geliyor ve birleştirme sözleşmesi yok; baz değer hangi kaynağa ait olduğu belirlenmeden seçilmez. Ölçüm için tek kaynaklı KPI sinyali veya kaynak kapsamı gerekir.`
          : `"${kpi.label}" birleştirme sözleşmesiyle birden fazla kaynaktan hesaplanıyor; birleşik değer ham gözlem olmadığından sonuç ölçümü tek kaynak kapsamı gerektirir.`,
    };
  }

  if (!input.baseline) {
    return {
      ...base,
      status: "awaiting_baseline",
      seriesScope: input.seriesScope ?? undefined,
      kpiLabel: kpi.label,
      kpiSource: kpi.source,
      definitionId: input.definition?.id ?? null,
      baseline: null,
      direction,
      directionBasis,
      note: `"${kpi.label}" için onay anında sayısal baz gözlem yok; ölçüm planı baz değer olmadan başlatılamaz (${directionText}).`,
    };
  }

  return {
    ...base,
    status: "planned",
    seriesScope: input.seriesScope ?? undefined,
    kpiLabel: kpi.label,
    kpiSource: kpi.source,
    definitionId: input.definition?.id ?? null,
    baseline: input.baseline,
    direction,
    directionBasis,
    note:
      `"${kpi.label}" baz değeri ${input.baseline.value} (${input.baseline.observedAt}); ` +
      `${due.days} gün sonra (${actionDueAt}) yeni gözlemle karşılaştırılacak; ${directionText}.`,
  };
}

/** decision_records.payload içinden planı güvenli okur. */
export function measurementPlanFromPayload(payload: unknown): MeasurementPlan | null {
  const plan = record(record(payload)?.measurementPlan);
  if (!plan || plan.version !== MEASUREMENT_PLAN_VERSION) return null;
  if (
    plan.status !== "planned" &&
    plan.status !== "awaiting_baseline" &&
    plan.status !== "no_measurable_kpi"
  ) {
    return null;
  }
  return plan as unknown as MeasurementPlan;
}
