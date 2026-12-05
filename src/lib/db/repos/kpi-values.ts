import { excludeValueIdsSql, listInvalidAggregates } from "./kpi-aggregate-freshness";
import { randomBytes } from "crypto";
import { getDb, migrate } from "../client";
import { listKpiDefinitionSnapshots } from "./kpi-definition-provenance";

/**
 * KPI zaman serisi girişi — kurumun kendi metrik geçmişini kaydetmesi için
 * genel amaçlı repository. Her giriş bir `datasets` kaydına bağlanır (veri
 * soyu); aynı org için tek bir "Manuel KPI girişi" veri seti yeniden kullanılır.
 *
 * Tüm sorgular org_id kapsamlıdır; başka kurumun satırı okunamaz/silinemez.
 */

export const MANUAL_KPI_SOURCE_LABEL = "Manuel KPI girişi";
/**
 * Dosya (CSV/TSV/XLSX) içe aktarımlarının veri seti. Elle girişten ayrıdır, ama
 * yüklemeler arasında sabittir: sonuç ölçümü önce/sonra gözlemlerinin aynı veri
 * kaynağından gelmesini şart koşar; her dosyaya ayrı veri seti bu karşılaştırmayı
 * imkânsız kılardı. Dosya adı ve satır sayısı denetim kaydında tutulur.
 */
export const FILE_UPLOAD_KPI_SOURCE_LABEL = "KPI dosya yüklemesi";

export type KpiEntrySource = "manual" | "file_upload";

export interface KpiPoint {
  id: string;
  label: string;
  value: number;
  observedAt: string;
  period: string | null;
}

export interface KpiEntryInput {
  label: string;
  value: number;
  observedAt: string;
  /** Gözlem dönemi (ör. "2026-Q1"). Bilinmiyorsa null; raporlama sıklığı değildir. */
  period?: string | null;
}

export async function getManualDatasetId(orgId: string, source: KpiEntrySource = "manual"): Promise<string> {
  await migrate();
  const db = getDb();
  const sourceLabel = source === "file_upload" ? FILE_UPLOAD_KPI_SOURCE_LABEL : MANUAL_KPI_SOURCE_LABEL;
  const existing = await db.query<{ id: string }>(
    "SELECT id FROM datasets WHERE org_id = $1 AND source_label = $2 ORDER BY created_at ASC LIMIT 1",
    [orgId, sourceLabel]
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const sector = await db.query<{ sector_id: string }>(
    "SELECT sector_id FROM organizations WHERE id = $1",
    [orgId]
  );
  const datasetId = randomBytes(8).toString("hex");
  await db.query(
    `INSERT INTO datasets (id, org_id, sector_id, source_label, raw_content, ingested_by)
     VALUES ($1, $2, $3, $4, $5, 'kullanici')`,
    [
      datasetId,
      orgId,
      sector.rows[0]?.sector_id ?? "other",
      sourceLabel,
      JSON.stringify({
        description:
          source === "file_upload"
            ? "Dosyadan içe aktarılan KPI zaman serisi (dosya adları denetim kaydında)"
            : "Kullanıcı tarafından kaydedilen KPI zaman serisi",
        valueOrder: "kpi_values.created_at = gözlem zamanı",
      }),
    ]
  );
  return datasetId;
}

/**
 * Tek veya toplu KPI noktası yazar. Girdi doğrulaması çağıran katmanda yapılır.
 * `source` gözlemin kaynak türünü (elle giriş / dosya) veri soyunda ayırır.
 */
export async function recordKpiValues(
  orgId: string,
  entries: KpiEntryInput[],
  source: KpiEntrySource = "manual"
): Promise<number> {
  if (entries.length === 0) return 0;
  const datasetId = await getManualDatasetId(orgId, source);
  // Toplu giriş atomiktir: bir satır başarısız olursa hiçbiri yazılmaz
  // (yarım seri anomali/tahmin hesaplarını bozardı).
  await getDb().transaction(async (db) => {
    const definitions = await listKpiDefinitionSnapshots(db, orgId);
    for (const entry of entries) {
      const definition = definitions.get(entry.label);
      await db.query(
        `INSERT INTO kpi_values
           (id, org_id, dataset_id, label, value, created_at,
            definition_id, definition_hash, definition_version, period)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          randomBytes(8).toString("hex"),
          orgId,
          datasetId,
          entry.label,
          String(entry.value),
          entry.observedAt,
          definition?.id ?? null,
          definition?.formulaHash ?? null,
          definition?.sourceRef ?? null,
          // Tanımın update_frequency değeri raporlama sıklığıdır; gözlem dönemi
          // yalnızca çağıran açıkça verdiyse yazılır.
          entry.period ?? null,
        ]
      );
    }
  });
  return entries.length;
}

export async function listKpiPoints(orgId: string, label: string, limit = 200): Promise<KpiPoint[]> {
  await migrate();
  const invalid = await listInvalidAggregates(getDb(), orgId);
  const r = await getDb().query<{ id: string; label: string; value: string; created_at: string | Date; period: string | null }>(
    `SELECT v.id, v.label, v.value, v.created_at, v.period
       FROM kpi_values v
      WHERE v.org_id = $1 AND v.label = $2 AND v.value ~ '^[+-]?[0-9]+(\\.[0-9]+)?$'
        AND ${excludeValueIdsSql("v", 4)}
      ORDER BY v.created_at ASC
      LIMIT $3`,
    [orgId, label, limit, JSON.stringify(invalid.valueIds)]
  );
  const points: KpiPoint[] = [];
  for (const row of r.rows) {
    const value = Number(row.value);
    if (!Number.isFinite(value)) continue;
    points.push({
      id: row.id,
      label: row.label,
      value,
      observedAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      period: row.period,
    });
  }
  return points;
}

export async function deleteKpiPoint(orgId: string, id: string): Promise<boolean> {
  await migrate();
  const r = await getDb().query("DELETE FROM kpi_values WHERE id = $1 AND org_id = $2", [id, orgId]);
  return (r.affectedRows ?? 0) > 0;
}

export interface KpiObservationSummary {
  label: string;
  observationCount: number;
  /** Sayısal olarak ayrıştırılabilen gözlem sayısı; geçersiz değerler de sayılır. */
  numericCount: number;
  latestValue: string | null;
  latestObservedAt: string | null;
  /** Gözlemlerin geldiği veri setleri (köken). */
  sourceLabels: string[];
  /** Tanımın kaynağı: 'manual' veya 'industry-pack'. */
  definitionSource: string | null;
  definitionSourceRef: string | null;
  formulaText: string | null;
}

/**
 * Org kapsamlı KPI gözlem özeti. "KPI hesaplanabilir" ile "KPI gerçekten
 * hesaplandı" ayrımını kanıtla göstermek için kullanılır: etiket başına
 * gözlem sayısı, son değer/zaman ve veri kökeni. Başka kurumun satırı sayılmaz.
 */
export async function listKpiObservationSummaries(
  orgId: string
): Promise<KpiObservationSummary[]> {
  await migrate();
  const r = await getDb().query<{
    label: string;
    observation_count: number;
    numeric_count: number;
    latest_value: string | null;
    latest_observed_at: string | Date | null;
    source_labels: string[] | null;
    definition_source: string | null;
    definition_source_ref: string | null;
    formula_text: string | null;
  }>(
    `SELECT v.label,
            count(*)::int AS observation_count,
            count(*) FILTER (WHERE v.value ~ '^[+-]?[0-9]+(\\.[0-9]+)?$')::int AS numeric_count,
            (array_agg(v.value ORDER BY v.created_at DESC, v.id DESC))[1] AS latest_value,
            max(v.created_at) AS latest_observed_at,
            array_agg(DISTINCT d.source_label)
              FILTER (WHERE d.source_label IS NOT NULL) AS source_labels,
            max(kd.source) AS definition_source,
            max(kd.source_ref) AS definition_source_ref,
            max(kd.formula_text) AS formula_text
       FROM kpi_values v
       LEFT JOIN datasets d ON d.id = v.dataset_id AND d.org_id = v.org_id
       LEFT JOIN kpi_definitions kd ON kd.org_id = v.org_id AND kd.name = v.label
      WHERE v.org_id = $1 AND ${excludeValueIdsSql("v", 2)}
      GROUP BY v.label
      ORDER BY v.label`,
    [orgId, JSON.stringify((await listInvalidAggregates(getDb(), orgId)).valueIds)]
  );
  return r.rows.map((row) => ({
    label: row.label,
    observationCount: Number(row.observation_count),
    numericCount: Number(row.numeric_count),
    latestValue: row.latest_value,
    latestObservedAt:
      row.latest_observed_at === null
        ? null
        : row.latest_observed_at instanceof Date
          ? row.latest_observed_at.toISOString()
          : String(row.latest_observed_at),
    sourceLabels: row.source_labels ?? [],
    definitionSource: row.definition_source,
    definitionSourceRef: row.definition_source_ref,
    formulaText: row.formula_text,
  }));
}

export interface LatestNumericKpi {
  label: string;
  value: number;
  observedAt: string;
  /** Aynı seri ve aynı dönemdeki sayısal gözlem sayısı (başka kapsam/dönem karışmaz). */
  numericPoints: number;
  sourceLabels: string[];
  /** Değer ve zamanla AYNI (en güncel) satırın gözlem dönemi; bilinmiyorsa null. */
  period: string | null;
  datasetId: string | null;
  entity: string | null;
  externalId: string | null;
}

/**
 * Org kapsamlı, SERİ başına en güncel SAYISAL KPI gözlemi. Seri kimliği
 * Migration 40 ile uyumludur: `label + dataset_id + entity + external_id`
 * (dönem gözlemin özelliğidir ve en güncel satırdan taşınır). Farklı veri
 * kaynağı, varlık veya dış kimlikteki aynı etiketli gözlemler tek satırda
 * birleştirilmez; değer, zaman, dönem ve kaynak aynı satırdan gelir. Dönemsel
 * toplulaştırma satırlarının dönemi bağlı gözlem kaydının `period_key`'idir. Sayım
 * yalnızca o serinin o dönemindeki sayısal gözlemleri kapsar. Geçersiz
 * değerler ve başka kurumun satırları dışlanır.
 */
export async function listLatestNumericKpis(orgId: string): Promise<LatestNumericKpi[]> {
  await migrate();
  const r = await getDb().query<{
    label: string;
    value: string;
    created_at: string | Date;
    period: string | null;
    dataset_id: string | null;
    entity: string | null;
    external_id: string | null;
    numeric_points: number;
    source_label: string | null;
  }>(
    `WITH base AS (
       SELECT v.id, v.org_id, v.label, v.value, v.created_at,
              -- Dönemsel toplulaştırma satırı period'u seri bölünmesin diye boş yazar;
              -- dönemi kendi gözlem kaydından (aynı kurum, tam gözlem) okunur, tahmin edilmez.
              COALESCE(
                NULLIF(btrim(v.period), ''),
                (SELECT o.period_key
                   FROM kpi_aggregate_observations o
                  WHERE o.org_id = v.org_id AND o.kpi_value_id = v.id AND o.status = 'complete'
                  ORDER BY o.period_start DESC
                  LIMIT 1)
              ) AS period,
              v.dataset_id, v.entity, v.external_id
         FROM kpi_values v
        WHERE v.org_id = $1 AND v.value ~ '^[+-]?[0-9]+(\\.[0-9]+)?$'
          AND ${excludeValueIdsSql("v", 2)}
     ),
     numeric_rows AS (
       SELECT v.id, v.org_id, v.label, v.value, v.created_at, v.period,
              v.dataset_id, v.entity, v.external_id,
              row_number() OVER (
                PARTITION BY v.label, v.dataset_id, v.entity, v.external_id
                ORDER BY v.created_at DESC, v.id DESC
              ) AS rn,
              count(*) OVER (
                PARTITION BY v.label, v.dataset_id, v.entity, v.external_id, v.period
              )::int AS numeric_points
         FROM base v
     )
     SELECT n.label, n.value, n.created_at, n.period, n.dataset_id, n.entity,
            n.external_id, n.numeric_points, d.source_label
       FROM numeric_rows n
       LEFT JOIN datasets d ON d.id = n.dataset_id AND d.org_id = n.org_id
      WHERE n.rn = 1
      ORDER BY n.label, n.dataset_id NULLS FIRST, n.entity NULLS FIRST, n.external_id NULLS FIRST`,
    [orgId, JSON.stringify((await listInvalidAggregates(getDb(), orgId)).valueIds)]
  );
  const out: LatestNumericKpi[] = [];
  for (const row of r.rows) {
    const value = Number(row.value);
    if (!Number.isFinite(value)) continue;
    out.push({
      label: row.label,
      value,
      observedAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      numericPoints: Number(row.numeric_points),
      sourceLabels: row.source_label ? [row.source_label] : [],
      period: row.period ?? null,
      datasetId: row.dataset_id ?? null,
      entity: row.entity ?? null,
      externalId: row.external_id ?? null,
    });
  }
  return out;
}

export interface KpiObservationRow {
  label: string;
  value: string | null;
  createdAt: string;
}

/**
 * Veri kalitesi skoru için ham gözlemler. Sayısal filtre UYGULANMAZ: geçersiz
 * değerler de dönmeli ki "geçerlilik" boyutu gerçekten ölçülebilsin.
 * Kurum kapsamlıdır ve üst sınırla korunur.
 */
export async function listKpiObservations(
  orgId: string,
  options: { label?: string; limit?: number } = {}
): Promise<KpiObservationRow[]> {
  await migrate();
  const limit = Math.min(2000, Math.max(1, options.limit ?? 1000));
  const r = await getDb().query<{ label: string; value: string | null; created_at: string | Date }>(
    `SELECT v.label, v.value, v.created_at
       FROM kpi_values v
      WHERE v.org_id = $1
        AND ($2::text IS NULL OR v.label = $2)
        AND ${excludeValueIdsSql("v", 4)}
      ORDER BY v.created_at DESC, v.id DESC
      LIMIT $3`,
    [orgId, options.label ?? null, limit, JSON.stringify((await listInvalidAggregates(getDb(), orgId)).valueIds)]
  );
  return r.rows.map((row) => ({
    label: row.label,
    value: row.value,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }));
}
