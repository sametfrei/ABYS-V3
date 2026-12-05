import { randomBytes } from "crypto";
import { getDb, migrate } from "../client";
import {
  evaluateForecastSnapshot,
  scopeMismatchEvaluation,
  summarizeForecastCalibration,
  type ForecastSnapshotEvaluation,
} from "@/lib/forecast-calibration";
import { NUMERIC_VALUE_REGEX, getKpiSeries, type KpiSeries } from "./forecast";
import { CONNECTOR_DATASET_INGESTED_BY, connectorDatasetId } from "./connector-dataset";
import { getKpiSeriesMergeContract } from "./kpi-series-merge";
import { excludeValueIdsSql, listInvalidAggregates } from "./kpi-aggregate-freshness";

/**
 * Tahmin anlık görüntüleri — üretilen tahminin ilk adımı saklanır ve sonraki
 * gerçek KPI gözlemiyle karşılaştırılır. Tüm sorgular org_id kapsamlıdır.
 */

export interface ForecastSnapshotRecord {
  id: string;
  label: string;
  model: string;
  evidence: string;
  horizon: number;
  seriesPoints: number;
  p10: number;
  p50: number;
  p90: number;
  lastObservedAt: string;
  createdBy: string;
  createdAt: string;
  evaluation: ForecastSnapshotEvaluation;
  sourceScope: ForecastSnapshotSourceCheck;
}

/**
 * Gerçekleşen değerin anlık görüntü kapsamıyla eşleşme durumu:
 * - verified: gerçekleşen değer sabitlenen kapsamdan
 * - legacy_single_source: kapsamı kayıtlı olmayan eski görüntü; etiket o ana
 *   kadar tek kaynaktan geldiği için eşleşme kanıtlı
 * - legacy_unverified: eski görüntü, kaynak eşleşmesi kanıtlanamıyor
 * - actual_from_other_source: sonraki gözlem yalnızca başka kaynaktan
 * - merge_contract_changed: birleşik seri, sözleşme değişti veya kaldırıldı
 */
export type ForecastSnapshotScopeCheck =
  | "verified"
  | "legacy_single_source"
  | "legacy_unverified"
  | "actual_from_other_source"
  | "merge_contract_changed";

export interface ForecastSnapshotSourceCheck {
  seriesScope: string | null;
  resolution: string | null;
  sourceScopes: string[];
  datasetId: string | null;
  mergeContract: ForecastSnapshotSource["mergeContract"];
  check: ForecastSnapshotScopeCheck;
  /** Kapsam dışı gerçekleşen değerin kaynağı (uyuşmazlıkta). */
  actualSource: { scope: string; sourceLabel: string } | null;
  detail: string | null;
}

/** Toplu yakalamada aynı etiket + aynı kaynak kapsamı için ikinci görüntü bu süre içinde alınmaz. */
export const CAPTURE_IDEMPOTENCY_HOURS = 20;

/**
 * Otomatik anlık görüntü yakalama yollarının (toplu capture ve veri girişi
 * sonrası) ortak kurum kilidi: kontrol + kayıt bu kilit altında yapılır, aynı
 * kapsam için eşzamanlı iki yakalama çift kayıt üretemez.
 */
export const FORECAST_CAPTURE_LOCK = "forecast-snapshot-capture";

/**
 * Kanonik kaynak kapsamı anahtarı: seri kapsamı + seriye katılan kapsamlar +
 * birleştirme sözleşmesinin yöntemi ve konnektörleri. Diziler sıralanır ve
 * yinelenenler atılır; anahtar nesne değil dizi olduğundan özellik sırası
 * sonucu etkilemez. Sözleşme kimliği (id) anahtara girmez: aynı yöntem ve
 * aynı konnektörlerle yeniden oluşturulan sözleşme aynı kapsamdır.
 */
export function snapshotScopeKey(
  source: Pick<ForecastSnapshotSource, "seriesScope" | "sourceScopes" | "mergeContract">
): string {
  const scopes = [...new Set(source.sourceScopes)].sort();
  const contract = source.mergeContract
    ? [source.mergeContract.method, [...new Set(source.mergeContract.configIds)].sort()]
    : null;
  return JSON.stringify([source.seriesScope, scopes, contract]);
}

/**
 * Aynı etiket ve aynı kanonik kaynak kapsamı için koşulu sağlayan görüntü
 * var mı (kurum kapsamlı). `sinceIso`: bu andan sonra alınmış; `coversObservedAt`:
 * bu gözlemi (veya daha yenisini) kapsayan.
 *
 * Kapsamı kayıtlı olmayan eski görüntü (migration 59 öncesi) yalnızca aday
 * seri tek kaynaklı varsayılan seriyse eşleşir; bu, eski etiket bazlı davranışı
 * tek kaynaklı kurumlarda korur. Açık kapsam, birleşik seri veya belirsiz
 * etiketin kaynağı için eski kayıt aynı kapsam kabul edilmez.
 */
export async function findSnapshotForScope(
  orgId: string,
  label: string,
  source: ForecastSnapshotSource,
  condition: { sinceIso: string } | { coversObservedAt: string }
): Promise<string | null> {
  await migrate();
  const [sql, value] =
    "sinceIso" in condition
      ? ["created_at > $3", condition.sinceIso]
      : ["last_observed_at >= $3", condition.coversObservedAt];
  const r = await getDb().query<{
    id: string;
    series_scope: string | null;
    source_scopes: string[] | string | null;
    merge_contract: ForecastSnapshotSource["mergeContract"] | string | null;
  }>(
    `SELECT id, series_scope, source_scopes, merge_contract FROM forecast_snapshots
      WHERE org_id = $1 AND label = $2 AND ${sql}
      ORDER BY created_at DESC, id DESC`,
    [orgId, label, value]
  );
  const key = snapshotScopeKey(source);
  for (const row of r.rows) {
    if (row.series_scope === null) {
      if (source.resolution === "single") return row.id;
      continue;
    }
    const stored = snapshotScopeKey({
      seriesScope: row.series_scope,
      sourceScopes: parseJson<string[]>(row.source_scopes) ?? [],
      mergeContract: parseJson<NonNullable<ForecastSnapshotSource["mergeContract"]>>(row.merge_contract),
    });
    if (stored === key) return row.id;
  }
  return null;
}

const parseJson = <T>(value: T | string | null): T | null =>
  value === null ? null : typeof value === "string" ? (JSON.parse(value) as T) : value;

/** Anlık görüntü anında sabitlenen kaynak kapsamı. */
export interface ForecastSnapshotSource {
  seriesScope: string;
  resolution: "single" | "explicit" | "merged";
  sourceScopes: string[];
  datasetId: string | null;
  mergeContract: { id: string; method: string; configIds: string[] } | null;
}

export class ForecastSnapshotScopeError extends Error {}

/**
 * Tahmin serisinden anlık görüntü kapsamını türetir. Belirsiz/boş seri için
 * anlık görüntü alınamaz (hangi kaynağın tahmin edildiği bilinmez).
 */
export function snapshotSourceFromSeries(
  orgId: string,
  series: Pick<KpiSeries, "scope" | "resolution" | "rowScopes" | "mergeContract">
): ForecastSnapshotSource {
  const resolution = series.resolution;
  if (resolution !== "single" && resolution !== "explicit" && resolution !== "merged") {
    throw new ForecastSnapshotScopeError(`Kaynak kapsamı belirsiz seri için anlık görüntü alınamaz (${resolution}).`);
  }
  if (!series.scope || (resolution !== "merged" && series.rowScopes.length === 0)) {
    throw new ForecastSnapshotScopeError("Anlık görüntü için kaynak kapsamı yok.");
  }
  const contract = resolution === "merged" ? series.mergeContract : null;
  const contractScopes = (contract?.configIds ?? []).map(
    (configId) => `connector:${connectorDatasetId(orgId, configId)}`
  );
  const sourceScopes = [...new Set([...series.rowScopes, ...contractScopes])].sort();
  const connectors = sourceScopes.filter((scope) => scope.startsWith("connector:"));
  return {
    seriesScope: series.scope,
    resolution,
    sourceScopes,
    datasetId: resolution !== "merged" && connectors.length === 1 ? connectors[0].slice("connector:".length) : null,
    mergeContract: contract
      ? { id: contract.id, method: contract.method, configIds: [...contract.configIds].sort() }
      : null,
  };
}

export async function insertForecastSnapshot(params: {
  orgId: string;
  label: string;
  model: string;
  evidence: string;
  horizon: number;
  seriesPoints: number;
  p10: number;
  p50: number;
  p90: number;
  lastObservedAt: string;
  createdBy: string;
  /** Zorunlu: tahminin dayandığı kaynak kapsamı (snapshotSourceFromSeries). */
  source: ForecastSnapshotSource;
}): Promise<string> {
  await migrate();
  const id = randomBytes(8).toString("hex");
  await getDb().query(
    `INSERT INTO forecast_snapshots
       (id, org_id, label, model, evidence, horizon, series_points, p10, p50, p90, last_observed_at, created_by,
        series_scope, scope_resolution, source_scopes, dataset_id, merge_contract)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17::jsonb)`,
    [
      id,
      params.orgId,
      params.label,
      params.model,
      params.evidence,
      params.horizon,
      params.seriesPoints,
      params.p10,
      params.p50,
      params.p90,
      params.lastObservedAt,
      params.createdBy,
      params.source.seriesScope,
      params.source.resolution,
      JSON.stringify(params.source.sourceScopes),
      params.source.datasetId,
      params.source.mergeContract ? JSON.stringify(params.source.mergeContract) : null,
    ]
  );
  return id;
}

interface SnapshotRow {
  id: string;
  label: string;
  model: string;
  evidence: string;
  horizon: number;
  series_points: number;
  p10: number | string;
  p50: number | string;
  p90: number | string;
  last_observed_at: string | Date;
  created_by: string;
  created_at: string | Date;
  series_scope: string | null;
  scope_resolution: string | null;
  source_scopes: string[] | string | null;
  dataset_id: string | null;
  merge_contract: ForecastSnapshotSource["mergeContract"] | string | null;
  scoped_actual: string | null;
  any_actual: string | null;
  any_scope: string | null;
  any_source_label: string | null;
  scopes_until_actual: number | string | null;
}

const json = <T>(value: T | string | null): T | null =>
  value === null ? null : typeof value === "string" ? (JSON.parse(value) as T) : value;

const sameContract = (
  pinned: NonNullable<ForecastSnapshotSource["mergeContract"]>,
  current: { method: string; configIds: string[] } | null
) =>
  current !== null &&
  current.method === pinned.method &&
  JSON.stringify([...current.configIds].sort()) === JSON.stringify([...pinned.configIds].sort());

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

/** kpi_values `v` + datasets `d` satırının kaynak kapsamı (forecast.ts ile aynı kural). */
const ROW_SCOPE = (v: string, d: string) =>
  `(CASE WHEN ${d}.ingested_by = $5 THEN 'connector:' || ${v}.dataset_id ELSE 'org' END)`;

/**
 * Anlık görüntüleri, sonraki ilk sayısal KPI gözlemiyle birlikte döndürür.
 * Gerçekleşen değer yalnızca anlık görüntüde sabitlenen kaynak kapsamından
 * seçilir; birleşik seride sabitlenen sözleşme hâlâ geçerliyse birleşik
 * serinin sonraki noktası kullanılır. Kaynağı kayıtlı olmayan eski görüntü
 * yalnızca etiket o ana kadar tek kaynaktan geldiyse doğrulanmış sayılır.
 */
export async function listForecastSnapshots(params: {
  orgId: string;
  label?: string;
  limit?: number;
}): Promise<ForecastSnapshotRecord[]> {
  await migrate();
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  // Tanımı değişmiş/doğrulanamayan toplulaştırma değeri gerçekleşen sayılmaz.
  const invalid = await listInvalidAggregates(getDb(), params.orgId);
  const r = await getDb().query<SnapshotRow>(
    `SELECT s.id, s.label, s.model, s.evidence, s.horizon, s.series_points,
            s.p10, s.p50, s.p90, s.last_observed_at, s.created_by, s.created_at,
            s.series_scope, s.scope_resolution, s.source_scopes, s.dataset_id, s.merge_contract,
            m.value AS scoped_actual,
            a.value AS any_actual, a.scope AS any_scope, a.source_label AS any_source_label,
            (SELECT count(DISTINCT ${ROW_SCOPE("c", "cd")})::int
               FROM kpi_values c
               JOIN datasets cd ON cd.id = c.dataset_id AND cd.org_id = c.org_id
              WHERE a.created_at IS NOT NULL
                AND c.org_id = s.org_id AND c.label = s.label
                AND c.value ~ $3 AND c.created_at <= a.created_at
                AND ${excludeValueIdsSql("c", 6)}) AS scopes_until_actual
       FROM forecast_snapshots s
       LEFT JOIN LATERAL (
         SELECT v.value
           FROM kpi_values v
           JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
          WHERE s.source_scopes IS NOT NULL
            AND s.scope_resolution <> 'merged'
            AND v.org_id = s.org_id
            AND v.label = s.label
            AND v.created_at > s.last_observed_at
            AND v.value ~ $3
            AND ${ROW_SCOPE("v", "d")} IN (SELECT jsonb_array_elements_text(s.source_scopes))
            AND ${excludeValueIdsSql("v", 6)}
          ORDER BY v.created_at ASC, v.id ASC
          LIMIT 1
       ) m ON true
       LEFT JOIN LATERAL (
         SELECT v.value, v.created_at, d.source_label, ${ROW_SCOPE("v", "d")} AS scope
           FROM kpi_values v
           JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
          WHERE v.org_id = s.org_id
            AND v.label = s.label
            AND v.created_at > s.last_observed_at
            AND v.value ~ $3
            AND ${excludeValueIdsSql("v", 6)}
          ORDER BY v.created_at ASC, v.id ASC
          LIMIT 1
       ) a ON true
      WHERE s.org_id = $1
        AND ($2::text IS NULL OR s.label = $2)
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT $4`,
    [params.orgId, params.label ?? null, NUMERIC_VALUE_REGEX, limit, CONNECTOR_DATASET_INGESTED_BY, JSON.stringify(invalid.valueIds)]
  );

  // Birleşik seriler: etiket başına bir kez güncel sözleşme ve birleşik seri.
  const mergedByLabel = new Map<
    string,
    { contract: { method: string; configIds: string[] } | null; values: number[]; timestamps: string[] }
  >();
  for (const row of r.rows) {
    if (row.scope_resolution !== "merged" || mergedByLabel.has(row.label)) continue;
    const contract = await getKpiSeriesMergeContract(params.orgId, row.label);
    const series = contract
      ? await getKpiSeries(params.orgId, row.label, Number.MAX_SAFE_INTEGER, { scope: "merged" })
      : { values: [], timestamps: [] };
    mergedByLabel.set(row.label, { contract, values: series.values, timestamps: series.timestamps });
  }

  return r.rows.map((row) => {
    const p10 = Number(row.p10);
    const p50 = Number(row.p50);
    const p90 = Number(row.p90);
    const lastObservedAt = iso(row.last_observed_at);
    const pinnedContract = json<NonNullable<ForecastSnapshotSource["mergeContract"]>>(row.merge_contract);
    const base = {
      seriesScope: row.series_scope,
      resolution: row.scope_resolution,
      sourceScopes: json<string[]>(row.source_scopes) ?? [],
      datasetId: row.dataset_id,
      mergeContract: pinnedContract,
    };
    const anyActual = row.any_actual === null ? null : Number(row.any_actual);
    let actual: number | null = null;
    let sourceScope: ForecastSnapshotSourceCheck;
    let mismatch = false;

    if (row.series_scope === null) {
      // Eski kayıt: kapsam bilinmiyor.
      const singleSource = anyActual !== null && Number(row.scopes_until_actual) === 1;
      if (singleSource) actual = anyActual;
      else if (anyActual !== null) mismatch = true;
      sourceScope = {
        ...base,
        check: singleSource ? "legacy_single_source" : "legacy_unverified",
        actualSource: null,
        detail: singleSource
          ? "Kaynak kapsamı kaydı olmayan eski anlık görüntü; KPI bu ana kadar tek kaynaktan geldiği için eşleşme kanıtlı."
          : "Kaynak kapsamı kaydı olmayan eski anlık görüntü; KPI birden fazla kaynaktan geldiği için gerçekleşen değerin aynı kaynaktan olduğu kanıtlanamıyor.",
      };
    } else if (row.scope_resolution === "merged") {
      const current = mergedByLabel.get(row.label);
      if (pinnedContract && sameContract(pinnedContract, current?.contract ?? null)) {
        const cutoff = Date.parse(lastObservedAt);
        const index = current!.timestamps.findIndex((at) => Date.parse(at) > cutoff);
        actual = index >= 0 ? current!.values[index] : null;
        sourceScope = { ...base, check: "verified", actualSource: null, detail: null };
      } else {
        mismatch = true;
        sourceScope = {
          ...base,
          check: "merge_contract_changed",
          actualSource: null,
          detail: current?.contract
            ? "Birleştirme sözleşmesi anlık görüntüden sonra değişti; gerçekleşen değer aynı birleşik seriyle karşılaştırılamaz."
            : "Birleştirme sözleşmesi kaldırıldı; birleşik serinin gerçekleşen değeri yok.",
        };
      }
    } else if (row.scoped_actual !== null) {
      actual = Number(row.scoped_actual);
      sourceScope = { ...base, check: "verified", actualSource: null, detail: null };
    } else if (anyActual !== null) {
      mismatch = true;
      sourceScope = {
        ...base,
        check: "actual_from_other_source",
        actualSource: { scope: row.any_scope ?? "", sourceLabel: row.any_source_label ?? "" },
        detail: `Sonraki gözlem başka bir kaynaktan (${row.any_source_label ?? row.any_scope}) geldi; tahminin kaynağıyla karşılaştırılmadı.`,
      };
    } else {
      sourceScope = { ...base, check: "verified", actualSource: null, detail: null };
    }

    return {
      id: row.id,
      label: row.label,
      model: row.model,
      evidence: row.evidence,
      horizon: Number(row.horizon),
      seriesPoints: Number(row.series_points),
      p10,
      p50,
      p90,
      lastObservedAt,
      createdBy: row.created_by,
      createdAt: iso(row.created_at),
      evaluation: mismatch
        ? scopeMismatchEvaluation({ p10, p50, p90 })
        : evaluateForecastSnapshot({ p10, p50, p90 }, actual),
      sourceScope,
    };
  });
}

export function summarizeSnapshots(records: ForecastSnapshotRecord[]) {
  return summarizeForecastCalibration(records.map((record) => record.evaluation));
}

export interface ForecastSnapshotLedgerRow {
  id: string;
  label: string;
  createdAt: string;
}

/**
 * Saklama planı için hafif kayıt listesi (yalnızca kimlik, etiket, tarih).
 * Ağır lateral birleşim yapılmaz; tüm satırlar org kapsamındadır.
 */
export async function listForecastSnapshotLedger(
  orgId: string
): Promise<ForecastSnapshotLedgerRow[]> {
  await migrate();
  const r = await getDb().query<{ id: string; label: string; created_at: string | Date }>(
    `SELECT id, label, created_at FROM forecast_snapshots WHERE org_id = $1 ORDER BY created_at DESC, id DESC`,
    [orgId]
  );
  return r.rows.map((row) => ({ id: row.id, label: row.label, createdAt: iso(row.created_at) }));
}
