import type { KpiDefinitionSnapshot } from "@/lib/kpi-definition-provenance";
import type { PeriodGranularity } from "./period";
import type { KpiAggregationContract, StockDenominatorDescriptor, UnsupportedAggregation } from "./types";

/**
 * Kesit paydalı KPI'lar için KURUM TANIMLI payda yapılandırması.
 *
 * Bazı KPI'larda pay bir akıştır (dönemde üretilen süt, kesinti dakikası,
 * alınan talep) ama payda bir kesittir (sağmal hayvan, hizmet verilen abone,
 * dönem sonu açık talep). Kayıtları toplamak kesiti çift sayar. Kesitin nasıl
 * okunacağı (dönem sonu kesiti mi, dönem ortalaması mı; ortalama aritmetik
 * mi, hangi alanla ağırlıklı mı; hangi kapsamda tekilleştirilecek) kurumun
 * kararıdır. ABYS bu kararı VARSAYMAZ: yapılandırma yoksa, eksikse, geçersizse
 * veya KPI tanımı değiştiyse KPI `requires_configuration` kalır ve sayı
 * üretilmez. Varsayılan değer, benchmark veya eşik yoktur.
 *
 * Tek, genel sözleşme: KPI'ya özgü hesap kodu yoktur. Hangi alanın akış,
 * hangisinin kesit olduğu KPI formülünün tanımından gelir
 * (`StockDenominatorDescriptor`, kpi-contracts içinde).
 */

export const STOCK_DENOMINATOR_SCHEMA_VERSION = 1 as const;

export type StockDenominatorMode = "period_end_snapshot" | "period_average";
export type StockAveraging = "none" | "arithmetic" | "weighted";

export interface StockDenominatorConfig {
  schemaVersion: typeof STOCK_DENOMINATOR_SCHEMA_VERSION;
  /** `packId:kpiId` */
  contractKey: string;
  /** Yapılandırmanın bağlandığı KPI tanımı ve onun parmak izi. Tanım değişirse yapılandırma bayatlar. */
  definitionId: string;
  definitionHash: string;
  denominatorMode: StockDenominatorMode;
  /** Kesitte "none"; dönem ortalamasında "arithmetic" veya "weighted" zorunlu. */
  averaging: StockAveraging;
  /** Ağırlıklı ortalamada zorunlu (ör. gözlemin kapsadığı gün sayısı); diğer durumlarda null. */
  weightField: string | null;
  /**
   * Dönem sonu kesitinde zorunlu (1–31 tam gün): kapsamın dönemdeki son kesit
   * gözlemi dönem sonuna (saat dilimine göre) en fazla bu kadar uzak olabilir;
   * aşılırsa dönem `stale_snapshot` ile hesaplanmaz. Dönem ortalamasında null.
   * Varsayılan yoktur; kurum açıkça seçer.
   */
  snapshotMaxAgeDays: number | null;
  /** Kesitin tekilleştirildiği kapsam alanı (ör. birim, kuyruk, bölge). null = kurum genelinde tek kapsam. */
  scopeField: string | null;
  /** Kesitin ölçü birimi; KPI formülündeki kesit alanının birimiyle (descriptor) aynı olmalı. */
  stockUnit: string;
  /** Yapılandırmanın geçerli olduğu dönem tipi; toplulaştırma dönemiyle aynı olmalı. */
  granularity: PeriodGranularity;
  /** Kurumun gerekçesi (ör. "aylık ortalama sağmal hayvan, günlük sayım kaydından"). */
  rationale: string;
}

export type StockConfigIssue =
  | "missing"
  | "invalid_schema"
  | "not_configurable"
  | "org_mismatch"
  | "definition_missing"
  | "definition_stale"
  | "unit_mismatch"
  | "mode_mismatch"
  | "period_mismatch"
  | "averaging_mismatch"
  | "weight_field_required"
  | "weight_field_forbidden"
  | "snapshot_max_age_required"
  | "snapshot_max_age_forbidden"
  | "field_conflict";

export type StockConfigResolution =
  | { ok: true; contract: KpiAggregationContract; config: StockDenominatorConfig }
  | { ok: false; issue: StockConfigIssue };

const FIELD = /^[a-z][a-z0-9_]{0,63}$/;
const MODES: StockDenominatorMode[] = ["period_end_snapshot", "period_average"];
const AVERAGING: StockAveraging[] = ["none", "arithmetic", "weighted"];
const GRANULARITIES: PeriodGranularity[] = ["day", "month"];
export const SNAPSHOT_MAX_AGE_LIMIT_DAYS = 31;
const MAX_AGE_BY_GRANULARITY: Record<PeriodGranularity, number> = { day: 1, month: SNAPSHOT_MAX_AGE_LIMIT_DAYS };

/** Ham girdiyi tipli yapılandırmaya çevirir; şema dışı her şey reddedilir (sessiz düzeltme yok). */
export function parseStockDenominatorConfig(raw: unknown): StockDenominatorConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const text = (value: unknown, max = 200) =>
    typeof value === "string" && value.trim() !== "" && value.length <= max ? value.trim() : null;
  const field = (value: unknown) => (value === null || value === undefined ? null : typeof value === "string" && FIELD.test(value) ? value : undefined);
  if (r.schemaVersion !== STOCK_DENOMINATOR_SCHEMA_VERSION) return null;
  const contractKey = text(r.contractKey, 120);
  const definitionId = text(r.definitionId, 120);
  const definitionHash = text(r.definitionHash, 64);
  const stockUnit = text(r.stockUnit, 40);
  const rationale = text(r.rationale, 500);
  const weightField = field(r.weightField);
  const scopeField = field(r.scopeField);
  // Alan şemada zorunludur (null veya 1–31 tam sayı); eksik, 0, negatif, kesirli → şema dışı.
  if (!("snapshotMaxAgeDays" in r)) return null;
  const maxAge = r.snapshotMaxAgeDays;
  if (maxAge !== null && !(Number.isInteger(maxAge) && (maxAge as number) >= 1 && (maxAge as number) <= SNAPSHOT_MAX_AGE_LIMIT_DAYS)) return null;
  if (!contractKey || !definitionId || !definitionHash || !stockUnit || !rationale) return null;
  if (weightField === undefined || scopeField === undefined) return null;
  if (!MODES.includes(r.denominatorMode as StockDenominatorMode)) return null;
  if (!AVERAGING.includes(r.averaging as StockAveraging)) return null;
  if (!GRANULARITIES.includes(r.granularity as PeriodGranularity)) return null;
  return {
    schemaVersion: STOCK_DENOMINATOR_SCHEMA_VERSION,
    contractKey,
    definitionId,
    definitionHash,
    denominatorMode: r.denominatorMode as StockDenominatorMode,
    averaging: r.averaging as StockAveraging,
    weightField,
    snapshotMaxAgeDays: maxAge as number | null,
    scopeField,
    stockUnit,
    granularity: r.granularity as PeriodGranularity,
    rationale,
  };
}

/** Aynı birimin farklı yazımları (ör. "Adet" / "adet") eşit sayılır; farklı birimler eşleştirilmez. */
function sameUnit(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();
}

/**
 * Yapılandırmayı KPI'nın güncel tanımına ve toplulaştırma bağlamına karşı
 * doğrular; geçerliyse çalıştırılabilir toplulaştırma sözleşmesi üretir.
 */
export function resolveStockDenominatorContract(input: {
  entry: UnsupportedAggregation;
  orgId: string;
  /** Saklanan yapılandırmanın ait olduğu kurum. */
  storedOrgId: string | null;
  config: StockDenominatorConfig | null;
  definition: KpiDefinitionSnapshot | undefined;
  granularity: PeriodGranularity;
}): StockConfigResolution {
  const { entry, config, definition } = input;
  const descriptor = entry.configurable;
  if (!descriptor || descriptor.allowedDenominatorModes.length === 0) return { ok: false, issue: "not_configurable" };
  if (!config) return { ok: false, issue: "missing" };
  if (input.storedOrgId !== input.orgId) return { ok: false, issue: "org_mismatch" };
  if (config.contractKey !== entry.key) return { ok: false, issue: "invalid_schema" };
  if (!definition || !definition.formulaHash) return { ok: false, issue: "definition_missing" };
  if (definition.id !== config.definitionId || definition.formulaHash !== config.definitionHash) {
    return { ok: false, issue: "definition_stale" };
  }
  if (!sameUnit(config.stockUnit, descriptor.stockUnit)) return { ok: false, issue: "unit_mismatch" };
  if (config.granularity !== input.granularity) return { ok: false, issue: "period_mismatch" };
  if (!descriptor.allowedDenominatorModes.includes(config.denominatorMode)) return { ok: false, issue: "mode_mismatch" };
  if (config.denominatorMode === "period_end_snapshot" && config.averaging !== "none") return { ok: false, issue: "averaging_mismatch" };
  if (config.denominatorMode === "period_average" && config.averaging === "none") return { ok: false, issue: "averaging_mismatch" };
  if (config.averaging === "weighted" && !config.weightField) return { ok: false, issue: "weight_field_required" };
  if (config.averaging !== "weighted" && config.weightField) return { ok: false, issue: "weight_field_forbidden" };
  if (config.denominatorMode === "period_end_snapshot" && config.snapshotMaxAgeDays === null) {
    return { ok: false, issue: "snapshot_max_age_required" };
  }
  if (config.denominatorMode === "period_average" && config.snapshotMaxAgeDays !== null) {
    return { ok: false, issue: "snapshot_max_age_forbidden" };
  }
  if (config.snapshotMaxAgeDays !== null && config.snapshotMaxAgeDays > MAX_AGE_BY_GRANULARITY[config.granularity]) {
    return { ok: false, issue: "period_mismatch" };
  }
  const kpiFields = new Set([...descriptor.flowFields, descriptor.stockField, ...(descriptor.currency ? ["currency"] : [])]);
  if ((config.weightField && kpiFields.has(config.weightField)) || (config.scopeField && kpiFields.has(config.scopeField))) {
    return { ok: false, issue: "field_conflict" };
  }
  if (config.weightField && config.weightField === config.scopeField) return { ok: false, issue: "field_conflict" };
  return { ok: true, config, contract: buildStockContract(entry, descriptor, config) };
}

function buildStockContract(
  entry: UnsupportedAggregation,
  descriptor: StockDenominatorDescriptor,
  config: StockDenominatorConfig
): KpiAggregationContract {
  const stockText =
    config.denominatorMode === "period_end_snapshot"
      ? `dönem sonu kesiti: kapsam başına dönemdeki son gözlem (dönem sonuna en fazla ${config.snapshotMaxAgeDays} gün), kapsamlar toplanır`
      : config.averaging === "weighted"
        ? `dönem ortalaması: kapsam başına Σ(değer × ${config.weightField}) / Σ ${config.weightField}, kapsamlar toplanır`
        : `dönem ortalaması: kapsam başına mevcut gözlemlerin aritmetik ortalaması, kapsamlar toplanır`;
  const fields = [...descriptor.flowFields, descriptor.stockField, ...(config.weightField ? [config.weightField] : [])];
  return {
    key: entry.key,
    packId: entry.packId,
    kpiId: entry.kpiId,
    entity: "*",
    mode: "flow",
    timeField: "$observedAt",
    groupBy: [],
    method: "ratio_of_sums",
    ...(descriptor.currency ? { currencyField: "currency" } : {}),
    numerator: `Σ ${descriptor.flowFields.join(" + ")}`,
    denominator: `${descriptor.stockField} (${stockText})`,
    unitRule: `Pay akış olarak toplanır; payda (${descriptor.stockField}, ${config.stockUnit}) kurum yapılandırmasıyla okunur: ${stockText}.`,
    qualityConditions: [
      "Kayıt KPI'nın akış ve kesit alanlarını sayısal olarak taşımalı.",
      ...(descriptor.currency
        ? ["Parasal bileşen (akış ve/veya kesit) var: her kayıt `currency` alanı taşımalı (yoksa dışlanır, tahmin edilmez); dönemde tek para birimi zorunlu, aksi halde değer üretilmez."]
        : []),
      config.scopeField
        ? `Kesit kapsamı \`${config.scopeField}\` alanından okunur; alan boşsa kayıt dışlanır.`
        : "Kesit kurum genelinde tek kapsam olarak okunur.",
      "Aynı kapsam ve aynı gözlem zamanındaki birebir aynı kayıt bir kez sayılır. Kesit aynı, akış farklıysa ayrı akış kaydıdır (akış toplanır, kesit bir kez okunur). Kesit/ağırlık değeri farklıysa dönem hesaplanmaz (çelişen kesit).",
      config.denominatorMode === "period_end_snapshot"
        ? `Kesit tazeliği: kapsamın son kesit gözlemi dönem sonuna (saat dilimine göre) en fazla ${config.snapshotMaxAgeDays} gün uzak olmalı; aşılırsa dönem hesaplanmaz (bayat kesit).`
        : "Ortalama yalnızca dönemde mevcut kesit gözlemlerinden alınır; tam dönem örneklemesi garanti edilmez.",
      `Kurum yapılandırması: ${config.rationale}`,
    ],
    definitionParams: {
      denominatorMode: config.denominatorMode,
      averaging: config.averaging,
      weightField: config.weightField ?? "—",
      scopeField: config.scopeField ?? "—",
      snapshotMaxAgeDays: config.snapshotMaxAgeDays === null ? "—" : String(config.snapshotMaxAgeDays),
      stockUnit: config.stockUnit,
      definitionHash: config.definitionHash,
    },
    measure: (record, ctx) => {
      if (descriptor.currency && !ctx.text(record, "currency")) return { kind: "invalid", reason: "missing_field", field: "currency" };
      const values: Record<string, number> = {};
      for (const field of fields) {
        const value = ctx.number(record, field);
        if (value === "missing") return { kind: "invalid", reason: "missing_field", field };
        if (value === "invalid") return { kind: "invalid", reason: "invalid_number", field };
        values[field] = value;
      }
      if (config.weightField && !(values[config.weightField] > 0)) return { kind: "invalid", reason: "invalid_number", field: config.weightField };
      return { kind: "measures", values };
    },
    stock: {
      field: descriptor.stockField,
      flowFields: descriptor.flowFields,
      mode: config.denominatorMode,
      averaging: config.averaging,
      weightField: config.weightField,
      scopeField: config.scopeField,
      snapshotMaxAgeDays: config.snapshotMaxAgeDays,
    },
  };
}
