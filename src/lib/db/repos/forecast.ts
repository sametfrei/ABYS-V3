import { excludeValueIdsSql, listInvalidAggregates } from "./kpi-aggregate-freshness";
import { getDb, migrate } from "../client";
import { getKpiAggregation } from "@/lib/aggregation/kpi-contracts";
import { isAggregationContract } from "@/lib/aggregation/types";
import { calculateKpiSpec } from "@/lib/industry/kpi-calculators";
import { getPack } from "@/lib/industry/packs";
import { CONNECTOR_DATASET_INGESTED_BY, connectorDatasetId } from "./connector-dataset";
import {
  getKpiSeriesMergeContract,
  mergeContractsByLabel,
  type KpiSeriesMergeContract,
} from "./kpi-series-merge";

/**
 * Tahmin verisi repository'si. Yalnızca sayısal olarak ayrıştırılabilen KPI
 * değerleri kullanılır; metin/para birimi karışık değerler sessizce dışarıda
 * bırakılmaz — kaç değerin kullanıldığı ve kaçının dışlandığı raporlanır.
 * Tüm sorgular org_id kapsamlıdır.
 *
 * Seri kimliği yalnızca etiket değildir. Org + etiket + kaynak kapsamıdır:
 * - `org`: elle girilen, dosya/analiz yüklemesi ile gelen değerler. Kurumun
 *   kendi derlediği tek seri; yüklemeler zaman içinde aynı seriyi sürdürür.
 * - `connector:<datasetId>`: her konnektör yapılandırmasının kendi serisi.
 *   Aynı veri kümesinde toplulaştırılmış (aggregate:%) seri varsa kayıt
 *   başına satırlar o seriye katılmaz.
 * Varsayılan seri: en fazla bir konnektör kapsamı varsa `org` + o konnektör
 * (tek kaynaklı mevcut davranış). İki veya daha fazla konnektör aynı etiketi
 * üretiyorsa açık birleştirme sözleşmesi (kpi_series_merge_contracts) yoksa
 * seri **belirsizdir** ve hiçbir kaynak birleştirilmez; kapsam açıkça seçilir.
 * KPI tanımı org + etiket başına tektir (kpi_definitions), bu nedenle seri
 * kimliğine ayrıca eklenmez.
 */

export const NUMERIC_VALUE_REGEX = "^[+-]?[0-9]+(\\.[0-9]+)?$";

export const ORG_SERIES_SCOPE = "org";
export const MERGED_SERIES_SCOPE = "merged";

export interface KpiSeriesSource {
  /** "org" veya "connector:<datasetId>" */
  scope: string;
  kind: "org" | "connector";
  datasetId: string | null;
  sourceLabel: string;
  numericPoints: number;
  totalPoints: number;
  lastAt: string | null;
}

export type KpiSeriesResolution =
  /** Tek kaynak (org ve/veya tek konnektör): mevcut davranış. */
  | "single"
  /** Açık birleştirme sözleşmesiyle birden fazla konnektör. */
  | "merged"
  /** Çağıran tarafından açıkça seçilmiş kapsam. */
  | "explicit"
  /** Birden fazla konnektör, sözleşme yok: varsayılan seri üretilmez. */
  | "ambiguous"
  /** Bu etiket/kapsam için veri yok. */
  | "empty";

export interface KpiLabelSummary {
  label: string;
  /** Varsayılan serinin sayısal nokta sayısı (belirsizse 0). */
  numericPoints: number;
  /** Etiketin tüm kaynaklardaki toplam nokta sayısı. */
  totalPoints: number;
  lastAt: string | null;
  resolution: KpiSeriesResolution;
  ambiguous: boolean;
  sources: KpiSeriesSource[];
}

export interface KpiSeries {
  label: string;
  values: number[];
  timestamps: string[];
  numericPoints: number;
  excludedPoints: number;
  /** Seçilen kapsam: "org", "connector:<id>", "merged" ya da varsayılan için birleşik anahtar. */
  scope: string | null;
  resolution: KpiSeriesResolution;
  sources: KpiSeriesSource[];
  mergeContract: Pick<KpiSeriesMergeContract, "id" | "method" | "configIds"> | null;
  /** Birleştirme sözleşmesinde değer üretilemeyen dönem/nokta sayısı. */
  mergeExcludedPeriods: number;
  /** Seriye satırı katılan kaynak kapsamları ("org" | "connector:<id>"). */
  rowScopes: string[];
}

/** Aynı veri kümesinde toplulaştırılmış seri varsa kayıt başına satırları dışlar. */
const PREFER_AGGREGATE_SERIES = (alias: string) => `
  NOT (
    ${alias}.external_id IS NOT NULL
    AND ${alias}.external_id NOT LIKE 'aggregate:%'
    AND EXISTS (
      SELECT 1 FROM kpi_values agg
       WHERE agg.org_id = ${alias}.org_id
         AND agg.label = ${alias}.label
         AND agg.dataset_id = ${alias}.dataset_id
         AND agg.external_id LIKE 'aggregate:%'
    )
  )`;

const SCOPE_SQL = `CASE WHEN d.ingested_by = '${CONNECTOR_DATASET_INGESTED_BY}'
                        THEN 'connector:' || v.dataset_id ELSE '${ORG_SERIES_SCOPE}' END`;

const toIso = (value: string | Date) => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());

/** Sorgu yürütücüsü: bağlantı veya açık transaction (PGlite'ta transaction içinden ana bağlantı çağrılamaz). */
export interface KpiQueryExecutor {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/** Org'un (isteğe bağlı tek etiketin) KPI kaynak kapsamları. */
export async function loadKpiSources(
  orgId: string,
  label?: string,
  db: KpiQueryExecutor = getDb()
): Promise<Map<string, KpiSeriesSource[]>> {
  return loadSources(orgId, label, db);
}

async function loadSources(
  orgId: string,
  label?: string,
  db: KpiQueryExecutor = getDb()
): Promise<Map<string, KpiSeriesSource[]>> {
  const invalid = await listInvalidAggregates(db, orgId);
  const params: unknown[] = [orgId, NUMERIC_VALUE_REGEX, JSON.stringify(invalid.valueIds)];
  let labelFilter = "";
  if (label !== undefined) {
    params.push(label);
    labelFilter = "AND v.label = $4";
  }
  const r = await db.query<{
    label: string;
    scope: string;
    source_label: string;
    numeric_points: number;
    total_points: number;
    last_at: string | Date | null;
  }>(
    `SELECT v.label, ${SCOPE_SQL} AS scope,
            min(d.source_label) AS source_label,
            count(*) FILTER (WHERE v.value ~ $2)::int AS numeric_points,
            count(*)::int AS total_points,
            max(v.created_at) AS last_at
       FROM kpi_values v
       JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
      WHERE v.org_id = $1 ${labelFilter} AND ${PREFER_AGGREGATE_SERIES("v")} AND ${excludeValueIdsSql("v", 3)}
      GROUP BY v.label, ${SCOPE_SQL}
      ORDER BY v.label, scope`,
    params
  );
  const out = new Map<string, KpiSeriesSource[]>();
  for (const row of r.rows) {
    const connector = row.scope.startsWith("connector:");
    const list = out.get(row.label) ?? [];
    list.push({
      scope: row.scope,
      kind: connector ? "connector" : "org",
      datasetId: connector ? row.scope.slice("connector:".length) : null,
      sourceLabel: connector ? row.source_label : "Kurum (elle giriş / dosya)",
      numericPoints: Number(row.numeric_points),
      totalPoints: Number(row.total_points),
      lastAt: row.last_at ? toIso(row.last_at) : null,
    });
    out.set(row.label, list);
  }
  return out;
}

interface Selection {
  resolution: KpiSeriesResolution;
  scope: string | null;
  /** Ham satırları okunacak kapsamlar. */
  rowScopes: string[];
  contract: KpiSeriesMergeContract | null;
}

function resolveDefault(orgId: string, sources: KpiSeriesSource[], contract: KpiSeriesMergeContract | null): Selection {
  if (sources.length === 0 && !contract) return { resolution: "empty", scope: null, rowScopes: [], contract: null };
  const org = sources.filter((source) => source.kind === "org").map((source) => source.scope);
  if (contract) {
    const included = contract.configIds.map((configId) => `connector:${connectorDatasetId(orgId, configId)}`);
    return {
      resolution: "merged",
      scope: MERGED_SERIES_SCOPE,
      rowScopes: contract.method === "union" ? [...org, ...included] : org,
      contract,
    };
  }
  const connectors = sources.filter((source) => source.kind === "connector");
  if (connectors.length >= 2) return { resolution: "ambiguous", scope: null, rowScopes: [], contract: null };
  return {
    resolution: "single",
    scope: connectors[0]?.scope ?? ORG_SERIES_SCOPE,
    rowScopes: sources.map((source) => source.scope),
    contract: null,
  };
}

function resolveExplicit(
  orgId: string,
  requested: string,
  sources: KpiSeriesSource[],
  contract: KpiSeriesMergeContract | null
): Selection {
  if (requested === MERGED_SERIES_SCOPE) {
    return contract ? resolveDefault(orgId, sources, contract) : { resolution: "empty", scope: requested, rowScopes: [], contract: null };
  }
  const known = sources.some((source) => source.scope === requested);
  return { resolution: known ? "explicit" : "empty", scope: requested, rowScopes: known ? [requested] : [], contract: null };
}

interface SeriesRow {
  id: string;
  label: string;
  value: string;
  created_at: string;
  scope: string;
  aggregate: boolean;
  external_id: string | null;
}

/** Etiket ve kapsam başına son `limit` satır (SQL'de sınırlanır). */
async function loadRows(orgId: string, limit: number, label?: string): Promise<SeriesRow[]> {
  const invalid = await listInvalidAggregates(getDb(), orgId);
  const params: unknown[] = [orgId, Math.max(1, limit), JSON.stringify(invalid.valueIds)];
  let labelFilter = "";
  if (label !== undefined) {
    params.push(label);
    labelFilter = "AND v.label = $4";
  }
  const r = await getDb().query<{
    id: string;
    label: string;
    value: string;
    created_at: string | Date;
    scope: string;
    external_id: string | null;
  }>(
    `SELECT id, label, value, created_at, scope, external_id
       FROM (
         SELECT v.id, v.label, v.value, v.created_at, v.external_id, ${SCOPE_SQL} AS scope,
                row_number() OVER (
                  PARTITION BY v.label, ${SCOPE_SQL} ORDER BY v.created_at DESC, v.id DESC
                ) AS rn
           FROM kpi_values v
           JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
          WHERE v.org_id = $1 ${labelFilter} AND ${PREFER_AGGREGATE_SERIES("v")} AND ${excludeValueIdsSql("v", 3)}
       ) recent
      WHERE rn <= $2
      ORDER BY label ASC, created_at ASC, id ASC`,
    params
  );
  return r.rows.map((row) => ({
    id: row.id,
    label: row.label,
    value: row.value,
    created_at: toIso(row.created_at),
    scope: row.scope,
    aggregate: (row.external_id ?? "").startsWith("aggregate:"),
    external_id: row.external_id,
  }));
}

interface Point {
  id: string;
  at: string;
  value: number;
}

/**
 * `pooled_measures`: her dönem için sözleşmedeki tüm konnektörlerin TAM
 * gözlemlerinin ham toplamları birleştirilip KPI yeniden hesaplanır.
 */
async function pooledPoints(orgId: string, label: string, contract: KpiSeriesMergeContract): Promise<{ points: Point[]; excluded: number }> {
  const r = await getDb().query<{
    config_id: string;
    contract_key: string;
    granularity: string;
    timezone: string;
    period_key: string;
    period_start: string | Date;
    status: string;
    unit: string;
    currency: string | null;
    detail: { sums?: Record<string, number>; measures?: Record<string, number> } | string;
  }>(
    `SELECT config_id, contract_key, granularity, timezone, period_key, period_start, status, unit, currency, detail
       FROM kpi_aggregate_observations
      WHERE org_id = $1 AND label = $2
        AND config_id IN (SELECT jsonb_array_elements_text($3::jsonb))
        AND id NOT IN (SELECT jsonb_array_elements_text($4::jsonb))`,
    [orgId, label, JSON.stringify(contract.configIds), JSON.stringify((await listInvalidAggregates(getDb(), orgId)).observationIds)]
  );
  const periods = new Map<string, typeof r.rows>();
  for (const row of r.rows) {
    const key = `${row.granularity}|${row.timezone}|${row.period_key}`;
    periods.set(key, [...(periods.get(key) ?? []), row]);
  }
  const points: Point[] = [];
  let excluded = 0;
  for (const [key, rows] of [...periods].sort(([a], [b]) => a.localeCompare(b))) {
    const configs = new Set(rows.map((row) => row.config_id));
    const first = rows[0];
    const compatible =
      rows.length === contract.configIds.length &&
      configs.size === contract.configIds.length &&
      rows.every(
        (row) =>
          row.status === "complete" &&
          row.contract_key === first.contract_key &&
          row.unit === first.unit &&
          (row.currency ?? null) === (first.currency ?? null)
      );
    const [packId, kpiId] = first.contract_key.split(":");
    const entry = getKpiAggregation(packId, kpiId);
    const spec = getPack(packId)?.kpis.find((item) => item.id === kpiId);
    if (!compatible || !entry || !isAggregationContract(entry) || !spec) {
      excluded++;
      continue;
    }
    const sums: Record<string, number> = {};
    let usable = true;
    for (const row of rows) {
      const detail = typeof row.detail === "string" ? JSON.parse(row.detail) : row.detail;
      // Eski satırlarda `sums` yoksa yalnızca finalize'sız sözleşmede measures toplamdır.
      const source = detail.sums ?? (entry.finalize ? undefined : detail.measures);
      if (!source) {
        usable = false;
        break;
      }
      for (const [field, value] of Object.entries(source)) sums[field] = (sums[field] ?? 0) + Number(value);
    }
    const value = usable ? calculateKpiSpec(spec, entry.finalize ? entry.finalize(sums) : sums).value : null;
    if (value === null || !Number.isFinite(value)) {
      excluded++;
      continue;
    }
    points.push({ id: `pooled:${key}`, at: toIso(first.period_start), value });
  }
  return { points, excluded };
}

/**
 * Henüz bitmemiş dönem: bugünün gün ortasındaki satışı tam gün gibi seriye girerse
 * tahmin aşağı kayar ve sahte "düşüş" uyarısı doğar. Yalnızca konnektörden gelen toplu
 * dönemler ve gece yarısı damgalı (gün düzeyinde) günlük seriler için uygulanır.
 */
function isOpenPeriod(row: SeriesRow, previousAt: string | undefined, now: Date): boolean {
  if (!row.scope.startsWith("connector:")) return false;
  const current = aggregatePeriodLabel(row.external_id, now.toISOString());
  if (current !== null) return aggregatePeriodLabel(row.external_id, row.created_at) === current;
  if (!/T(00|21):00:00\.000Z$/.test(row.created_at) || previousAt === undefined) return false;
  const today = aggregatePeriodLabel("aggregate:day", now.toISOString());
  return aggregatePeriodLabel("aggregate:day", row.created_at) === today && Date.parse(row.created_at) - Date.parse(previousAt) <= 4 * 86_400_000;
}

async function buildSeries(
  orgId: string,
  label: string,
  limit: number,
  selection: Selection,
  sources: KpiSeriesSource[],
  rows: SeriesRow[]
): Promise<KpiSeries> {
  const wanted = new Set(selection.rowScopes);
  const picked = rows.filter((row) => row.label === label && wanted.has(row.scope));
  const last = picked[picked.length - 1];
  if (last && isOpenPeriod(last, picked[picked.length - 2]?.created_at, new Date())) picked.pop();
  let points: Point[] = [];
  let excluded = 0;
  let mergeExcluded = 0;

  // union: iki farklı konnektörün aynı döneme ait toplulaştırılmış değerleri tek
  // noktada birleştirilemez; o dönem iki kaynaktan da dışlanır.
  const conflicted = new Set<string>();
  if (selection.contract?.method === "union") {
    const seen = new Map<string, string>();
    for (const row of picked) {
      if (!row.aggregate || row.scope === ORG_SERIES_SCOPE) continue;
      const other = seen.get(row.created_at);
      if (other !== undefined && other !== row.scope) conflicted.add(row.created_at);
      else seen.set(row.created_at, row.scope);
    }
  }
  for (const row of picked) {
    if (conflicted.has(row.created_at) && row.aggregate && row.scope !== ORG_SERIES_SCOPE) {
      mergeExcluded++;
      continue;
    }
    const n = Number(row.value);
    if (!Number.isFinite(n)) {
      excluded++;
      continue;
    }
    points.push({ id: row.id, at: row.created_at, value: n });
  }

  if (selection.contract?.method === "pooled_measures") {
    const pooled = await pooledPoints(orgId, label, selection.contract);
    points.push(...pooled.points);
    mergeExcluded += pooled.excluded;
  }

  points.sort((a, b) => (a.at === b.at ? a.id.localeCompare(b.id) : a.at.localeCompare(b.at)));
  points = points.slice(-Math.max(1, limit));
  return {
    label,
    values: points.map((point) => point.value),
    timestamps: points.map((point) => point.at),
    numericPoints: points.length,
    excludedPoints: excluded,
    scope: selection.scope,
    resolution: selection.resolution,
    sources,
    mergeContract: selection.contract
      ? { id: selection.contract.id, method: selection.contract.method, configIds: selection.contract.configIds }
      : null,
    mergeExcludedPeriods: mergeExcluded,
    rowScopes: [...selection.rowScopes].sort(),
  };
}

export async function getKpiSeries(
  orgId: string,
  label: string,
  limit = 120,
  options: { scope?: string } = {}
): Promise<KpiSeries> {
  await migrate();
  const [sourcesByLabel, contract] = await Promise.all([
    loadSources(orgId, label),
    getKpiSeriesMergeContract(orgId, label),
  ]);
  const sources = sourcesByLabel.get(label) ?? [];
  const selection = options.scope
    ? resolveExplicit(orgId, options.scope, sources, contract)
    : resolveDefault(orgId, sources, contract);
  const rows = selection.rowScopes.length > 0 ? await loadRows(orgId, limit, label) : [];
  return buildSeries(orgId, label, limit, selection, sources, rows);
}

export interface KpiScopedObservation {
  value: number;
  observedAt: string;
  /** Kayıtta açıkça verilmiş gözlem dönemi (ör. "2026-11"); yoksa null. */
  period: string | null;
}

/**
 * Tek bir kaynak kapsamındaki ("org" | "connector:<id>") en yeni sayısal
 * gözlemler, en yeniden eskiye. Seri ile aynı kapsam ve toplu-seri tercihi
 * uygulanır; dönem etiketi olduğu gibi döner (Ask dönem karşılaştırması için).
 */
export async function getRecentScopedKpiObservations(
  orgId: string,
  label: string,
  scope: string,
  limit = 2
): Promise<KpiScopedObservation[]> {
  await migrate();
  const r = await getDb().query<{ value: string; created_at: string | Date; period: string | null; external_id: string | null }>(
    `SELECT v.value, v.created_at, v.period, v.external_id
       FROM kpi_values v
       JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
      WHERE v.org_id = $1 AND v.label = $2 AND ${SCOPE_SQL} = $3
        AND ${PREFER_AGGREGATE_SERIES("v")}
        AND v.value ~ '^[+-]?[0-9]+(\\.[0-9]+)?$'
        AND ${excludeValueIdsSql("v", 5)}
      ORDER BY v.created_at DESC, v.id DESC
      LIMIT $4`,
    [orgId, label, scope, Math.max(1, limit), JSON.stringify((await listInvalidAggregates(getDb(), orgId)).valueIds)]
  );
  return r.rows.map((row) => {
    const observedAt = toIso(row.created_at);
    return { value: Number(row.value), observedAt, period: row.period ?? aggregatePeriodLabel(row.external_id, observedAt) };
  });
}

/**
 * Konnektör toplulaştırma satırı (external_id "aggregate:<ayrıntı>") dönem
 * etiketi taşımaz; zamanı Europe/Istanbul dönem başlangıcıdır. Etiket bu
 * başlangıcın yerel takvim döneminden türetilir (ör. "2026-11"), böylece Ask
 * önceki dönemle karşılaştırabilir. Diğer satırlar için null.
 */
export function aggregatePeriodLabel(externalId: string | null, observedAt: string): string | null {
  const m = /^aggregate:(day|month|quarter|year)$/.exec(externalId ?? "");
  const ms = Date.parse(observedAt);
  if (!m || !Number.isFinite(ms)) return null;
  const d = new Date(ms + 3 * 3_600_000);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (m[1]) {
    case "day":
      return `${y}-${pad(mo)}-${pad(d.getUTCDate())}`;
    case "month":
      return `${y}-${pad(mo)}`;
    case "quarter":
      return `${y}-Q${Math.floor((mo - 1) / 3) + 1}`;
    default:
      return String(y);
  }
}

export async function listKpiLabels(orgId: string): Promise<KpiLabelSummary[]> {
  await migrate();
  const [sourcesByLabel, contracts] = await Promise.all([loadSources(orgId), mergeContractsByLabel(orgId)]);
  const labels = [...new Set([...sourcesByLabel.keys()])].sort();
  const out: KpiLabelSummary[] = [];
  for (const label of labels) {
    const sources = sourcesByLabel.get(label) ?? [];
    const contract = contracts.get(label) ?? null;
    const selection = resolveDefault(orgId, sources, contract);
    let numericPoints = 0;
    if (selection.resolution === "single") {
      numericPoints = sources.reduce((sum, source) => sum + source.numericPoints, 0);
    } else if (selection.resolution === "merged") {
      numericPoints = (await getKpiSeries(orgId, label, Number.MAX_SAFE_INTEGER)).numericPoints;
    }
    const lastAt = sources.reduce<string | null>(
      (latest, source) => (source.lastAt && (!latest || source.lastAt > latest) ? source.lastAt : latest),
      null
    );
    out.push({
      label,
      numericPoints,
      totalPoints: sources.reduce((sum, source) => sum + source.totalPoints, 0),
      lastAt,
      resolution: selection.resolution,
      ambiguous: selection.resolution === "ambiguous",
      sources,
    });
  }
  return out;
}

/**
 * Kurumun tüm etiketleri için varsayılan serinin son `limitPerLabel`
 * sayısal gözlemi. Satırlar SQL'de etiket+kapsam başına sınırlanır. Belirsiz
 * (birden fazla konnektör, sözleşmesiz) etiketler dahil edilmez.
 */
export async function getAllKpiSeries(
  orgId: string,
  limitPerLabel = 120
): Promise<Map<string, { values: number[]; timestamps: string[] }>> {
  await migrate();
  const [sourcesByLabel, contracts, rows] = await Promise.all([
    loadSources(orgId),
    mergeContractsByLabel(orgId),
    // Sınır SQL'de uygulanır: tüm geçmişi JS'e taşıyıp sonra kesmek, KPI tablosu
    // büyüdükçe bellek tüketimini kontrolsüz artırıyordu (dev sunucusunda OOM).
    loadRows(orgId, limitPerLabel),
  ]);
  const out = new Map<string, { values: number[]; timestamps: string[] }>();
  for (const [label, sources] of sourcesByLabel) {
    const selection = resolveDefault(orgId, sources, contracts.get(label) ?? null);
    if (selection.resolution !== "single" && selection.resolution !== "merged") continue;
    const series = await buildSeries(orgId, label, limitPerLabel, selection, sources, rows);
    if (series.values.length === 0) continue;
    out.set(label, { values: series.values.filter(Number.isFinite), timestamps: series.timestamps });
  }
  return out;
}
