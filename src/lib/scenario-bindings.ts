import type { ScenarioVariable } from "./scenario-engine";

/**
 * Senaryo değişkeni → gerçek KPI gözlemi eşleşmesi.
 *
 * 1) Yalnızca değişkende AÇIKÇA tanımlı `kpiAliases` ile birebir (büyük/küçük
 *    harf duyarsız, kırpılmış) eşleşme kabul edilir; bulanık eşleştirme yoktur.
 * 2) Gözlem kimliği Migration 40 ile uyumludur: aynı etiket farklı
 *    `datasetId/entity/externalId` serilerinde olabilir. Bir değişkenin
 *    alias'ları birden fazla farklı seriye çıkıyorsa bağlama BELİRSİZDİR ve
 *    yapılmaz; son satır veya alias sırası belirsizliği maskelemez.
 * 3) Bir senaryoda birden fazla değişken ölçülmüş KPI'ya bağlanacaksa hepsinin
 *    açık (boş olmayan) ve birebir aynı `period` değeri ile birebir aynı
 *    `entity` ve `externalId` kapsamı olmalıdır (null-null kabul, null ile
 *    dolu veya farklı değer reddedilir). `datasetId` farklı olabilir. Aksi
 *    halde o senaryodaki ölçülmüş bağlamaların HİÇBİRİ kullanılmaz
 *    (fail-closed); tarih/dönem tahmini yapılmaz.
 * 4) Tek ölçülmüş bağlama başka ölçümle birleştirilmediği için dönemsiz de
 *    kullanılabilir.
 */

export interface NumericKpiPoint {
  label: string;
  value: number;
  observedAt: string;
  numericPoints: number;
  sourceLabels: string[];
  period?: string | null;
  datasetId?: string | null;
  entity?: string | null;
  externalId?: string | null;
}

export interface ScenarioBinding {
  value: number;
  kpiLabel: string;
  observedAt: string;
  numericPoints: number;
  sourceLabels: string[];
  period: string | null;
  datasetId: string | null;
  entity: string | null;
  externalId: string | null;
}

export interface ScenarioBindingScope {
  period: string | null;
  datasetId: string | null;
  entity: string | null;
  externalId: string | null;
}

/** Eşleşmiş ama birlikte kullanılamayan ölçümler (dönem veya kapsam uyumsuz). */
export interface ScenarioBindingMismatch {
  variableIds: string[];
  scopes: Record<string, ScenarioBindingScope>;
  reason: "missing_period" | "different_periods" | "different_entity" | "different_external_id";
}

/** Alias'ı birden fazla gözlem serisine çıkan, bu yüzden bağlanmayan değişken. */
export interface ScenarioBindingAmbiguity {
  variableId: string;
  candidates: (ScenarioBindingScope & { kpiLabel: string })[];
}

export interface ScenarioBindingResult {
  bindings: Record<string, ScenarioBinding | null>;
  periodMismatch: ScenarioBindingMismatch | null;
  scopeMismatch: ScenarioBindingMismatch | null;
  ambiguous: ScenarioBindingAmbiguity[];
}

function normalize(label: string): string {
  return label.trim().toLowerCase();
}

function explicit(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function toBinding(point: NumericKpiPoint): ScenarioBinding {
  return {
    value: point.value,
    kpiLabel: point.label,
    observedAt: point.observedAt,
    numericPoints: point.numericPoints,
    sourceLabels: point.sourceLabels,
    period: explicit(point.period),
    datasetId: explicit(point.datasetId),
    entity: explicit(point.entity),
    externalId: explicit(point.externalId),
  };
}

function scopeOf(binding: ScenarioBinding): ScenarioBindingScope {
  return { period: binding.period, datasetId: binding.datasetId, entity: binding.entity, externalId: binding.externalId };
}

export function bindScenarioVariables(variables: ScenarioVariable[], latest: NumericKpiPoint[]): ScenarioBindingResult {
  const byLabel = new Map<string, NumericKpiPoint[]>();
  for (const point of latest) {
    const key = normalize(point.label);
    const list = byLabel.get(key);
    if (list) list.push(point);
    else byLabel.set(key, [point]);
  }

  const bindings: Record<string, ScenarioBinding | null> = {};
  const ambiguous: ScenarioBindingAmbiguity[] = [];
  for (const variable of variables) {
    // Tüm alias'ların tüm adayları; farklı seri sayısı 1 değilse bağlama yok.
    const candidates = new Map<string, NumericKpiPoint>();
    for (const alias of variable.kpiAliases ?? []) {
      for (const point of byLabel.get(normalize(alias)) ?? []) {
        const b = toBinding(point);
        candidates.set(JSON.stringify([normalize(point.label), b.datasetId, b.entity, b.externalId]), point);
      }
    }
    if (candidates.size === 1) {
      bindings[variable.id] = toBinding([...candidates.values()][0]);
    } else {
      bindings[variable.id] = null;
      if (candidates.size > 1) {
        ambiguous.push({
          variableId: variable.id,
          candidates: [...candidates.values()].map((p) => ({ kpiLabel: p.label, ...scopeOf(toBinding(p)) })),
        });
      }
    }
  }

  const matchedIds = Object.keys(bindings).filter((id) => bindings[id] !== null);
  if (matchedIds.length < 2) return { bindings, periodMismatch: null, scopeMismatch: null, ambiguous };

  const scopes = Object.fromEntries(matchedIds.map((id) => [id, scopeOf(bindings[id]!)]));
  const list = Object.values(scopes);
  const distinct = (key: keyof ScenarioBindingScope) => new Set(list.map((s) => s[key] ?? "\u0000null")).size > 1;

  let periodMismatch: ScenarioBindingMismatch | null = null;
  let scopeMismatch: ScenarioBindingMismatch | null = null;
  if (list.some((s) => s.period === null)) periodMismatch = { variableIds: matchedIds, scopes, reason: "missing_period" };
  else if (distinct("period")) periodMismatch = { variableIds: matchedIds, scopes, reason: "different_periods" };
  if (distinct("entity")) scopeMismatch = { variableIds: matchedIds, scopes, reason: "different_entity" };
  else if (distinct("externalId")) scopeMismatch = { variableIds: matchedIds, scopes, reason: "different_external_id" };

  if (periodMismatch || scopeMismatch) for (const id of matchedIds) bindings[id] = null;
  return { bindings, periodMismatch, scopeMismatch, ambiguous };
}

/** Yalnızca bağlamalar (belirsizlik, dönem ve kapsam politikası uygulanmış). */
export function matchScenarioBindings(
  variables: ScenarioVariable[],
  latest: NumericKpiPoint[]
): Record<string, ScenarioBinding | null> {
  return bindScenarioVariables(variables, latest).bindings;
}
