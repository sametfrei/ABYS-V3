import { createHash, randomBytes } from "node:crypto";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { getDb, migrate } from "../client";
import { discoverBusiness } from "@/lib/industry/classifier";
import { getPack, INDUSTRY_PACKS } from "@/lib/industry/packs";
import { sectorIdForPack } from "@/lib/industry/legacy-sector";
import type { SectorId } from "@/lib/sectors";
import { getSectorFocus } from "./sector-intel";
import { buildKpiDraftSpecs, type KpiDraftSourceKind } from "@/lib/understanding/kpi-drafts";
import { persistKpiDraftsInTransaction } from "@/lib/understanding/kpi-draft-store";
import type { DiscoveryInput, DiscoveryResult, IndustryPack } from "@/lib/industry/types";

export interface ObservedFieldSchema {
  field: string;
  types: Record<string, number>;
  observations: number;
  nulls: number;
}

export interface ObservedEntitySchema {
  entity: string;
  records: number;
  fields: ObservedFieldSchema[];
}

export interface DiscoveryInputSummary {
  sectorId: string | null;
  entityCounts: Record<string, number>;
  fieldNames: string[];
  kpiLabels: string[];
}

export interface DiscoveryBuild {
  result: DiscoveryResult;
  inputs: DiscoveryInputSummary;
  schema: ObservedEntitySchema[];
  fingerprint: string;
}

export interface ActivatedKpiDefinition {
  id: string;
  name: string;
  sourceRef: string;
  created: boolean;
}

export interface KpiActivationResult {
  createdCount: number;
  preservedCount: number;
  definitions: ActivatedKpiDefinition[];
}

export interface BusinessProfileSnapshot {
  schemaVersion: 1;
  kind?: "confirmed";
  discovery: DiscoveryResult;
  inputs: DiscoveryInputSummary;
  observedSchema: ObservedEntitySchema[];
  activation: {
    packId: string;
    packVersion: number;
    subsectorId: string | null;
  };
}

/**
 * Katalogda karşılığı olmayan veya güveni yetersiz bir işletme için taslak.
 * Doğrulanmış profil değildir: KPI aktive etmez, otomatik hesaplamaya girmez
 * ve `getConfirmedBusinessProfile` tarafından döndürülmez.
 */
export interface DraftBusinessProfileSnapshot {
  schemaVersion: 1;
  kind: "draft";
  discovery: DiscoveryResult;
  inputs: DiscoveryInputSummary;
  observedSchema: ObservedEntitySchema[];
  proposal: {
    suggestedPackIds: string[];
    conceptIds: string[];
    businessModelHintIds: string[];
    fieldCount: number;
    entityCount: number;
  };
}

export type StoredBusinessProfileSnapshot =
  | BusinessProfileSnapshot
  | DraftBusinessProfileSnapshot;

export interface ConfirmedBusinessProfile {
  id: string;
  orgId: string;
  version: number;
  status: string;
  industryPackId: string;
  industryPackVersion: number;
  subsectorId: string | null;
  confidence: number;
  sourceFingerprint: string;
  snapshot: StoredBusinessProfileSnapshot;
  createdBy: string;
  createdAt: string;
}

export type BusinessProfileErrorCode =
  | "NO_DISCOVERY_EVIDENCE"
  | "PACK_NOT_DETECTED"
  | "INVALID_SUBSECTOR"
  | "CONFIRMATION_REQUIRED"
  | "PACK_ALREADY_DETECTED";

export class BusinessProfileError extends Error {
  constructor(
    public readonly code: BusinessProfileErrorCode,
    message: string
  ) {
    super(message);
    this.name = "BusinessProfileError";
  }
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * Gözlenen şema tüm kayıtların tüm alanlarını tarar (yılda 100 bin+ kayıtta ~1 sn).
 * Sonuç, kurumun kayıt sayısı + en son senkron zamanı + en yeni satır sürümü
 * (xmin) imzasıyla süreç içinde önbelleklenir: her ekleme/güncelleme yeni xmin,
 * silme farklı sayı üretir; imza değişmedikçe sonuç aynıdır (imza ~40 ms,
 * tam tarama yılda 100 bin kayıtta ~350 ms+).
 */
const SCHEMA_CACHE = Symbol.for("abys.observedSchemaCache");
type SchemaCacheEntry = { signature: string; value: ObservedEntitySchema[] };
function schemaCache(): Map<string, SchemaCacheEntry> {
  const g = globalThis as unknown as Record<symbol, Map<string, SchemaCacheEntry> | undefined>;
  return (g[SCHEMA_CACHE] ??= new Map());
}

async function loadObservedSchema(orgId: string): Promise<ObservedEntitySchema[]> {
  const sig = await getDb().query<{ n: number; m: string | null; x: string | null }>(
    `SELECT count(*)::int AS n, max(synced_at)::text AS m, max(xmin::text::bigint)::text AS x
       FROM connector_records WHERE org_id = $1`,
    [orgId]
  );
  const signature = `${sig.rows[0]?.n ?? 0}|${sig.rows[0]?.m ?? ""}|${sig.rows[0]?.x ?? ""}`;
  const cache = schemaCache();
  const hit = cache.get(orgId);
  if (hit && hit.signature === signature) return structuredClone(hit.value);
  const value = await scanObservedSchema(orgId);
  if (cache.size >= 64 && !cache.has(orgId)) cache.delete(cache.keys().next().value!);
  cache.set(orgId, { signature, value: structuredClone(value) });
  return value;
}

async function scanObservedSchema(orgId: string): Promise<ObservedEntitySchema[]> {
  const db = getDb();
  const [recordCounts, typeCounts] = await Promise.all([
    db.query<{ entity: string; count: number }>(
      `SELECT entity, count(*)::int AS count
         FROM connector_records WHERE org_id = $1 GROUP BY entity ORDER BY entity`,
      [orgId]
    ),
    db.query<{
      entity: string;
      field: string;
      value_type: string;
      observations: number;
      nulls: number;
    }>(
      `SELECT r.entity,
              f.key AS field,
              coalesce(jsonb_typeof(f.value), 'null') AS value_type,
              count(*)::int AS observations,
              count(*) FILTER (WHERE f.value IS NULL OR f.value = 'null'::jsonb)::int AS nulls
         FROM connector_records r
         CROSS JOIN LATERAL jsonb_each(r.data->'fields') f
        WHERE r.org_id = $1
        GROUP BY r.entity, f.key, jsonb_typeof(f.value)
        ORDER BY r.entity, f.key, value_type`,
      [orgId]
    ),
  ]);

  const byEntity = new Map<string, ObservedEntitySchema>();
  for (const row of recordCounts.rows) {
    byEntity.set(row.entity, { entity: row.entity, records: Number(row.count), fields: [] });
  }
  const fieldMap = new Map<string, ObservedFieldSchema>();
  for (const row of typeCounts.rows) {
    const entity = byEntity.get(row.entity) ?? {
      entity: row.entity,
      records: 0,
      fields: [],
    };
    if (!byEntity.has(row.entity)) byEntity.set(row.entity, entity);
    const key = `${row.entity}\u001f${row.field}`;
    const field = fieldMap.get(key) ?? {
      field: row.field,
      types: {},
      observations: 0,
      nulls: 0,
    };
    const observations = Number(row.observations);
    field.types[row.value_type] = (field.types[row.value_type] ?? 0) + observations;
    field.observations += observations;
    field.nulls += Number(row.nulls);
    fieldMap.set(key, field);
    if (!entity.fields.some((candidate) => candidate.field === row.field)) {
      entity.fields.push(field);
    }
  }
  return [...byEntity.values()].sort((a, b) => a.entity.localeCompare(b.entity));
}

function fingerprint(input: DiscoveryInputSummary, schema: ObservedEntitySchema[]): string {
  const canonical = {
    sectorId: input.sectorId,
    entities: Object.entries(input.entityCounts).sort(([a], [b]) => a.localeCompare(b)),
    fields: [...input.fieldNames].sort(),
    schema: schema.map((entity) => ({
      entity: entity.entity,
      fields: entity.fields.map((field) => ({
        field: field.field,
        types: Object.entries(field.types).sort(([a], [b]) => a.localeCompare(b)),
      })),
    })),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/** Keşif girdisini org'un gerçek konnektör kayıtlarından ve KPI defterinden üretir. */
export async function buildDiscovery(orgId: string): Promise<DiscoveryBuild> {
  await migrate();
  const db = getDb();
  const [orgResult, schema, labelResult, definitionResult, focus] = await Promise.all([
    db.query<{ sector_id: string | null }>(
      "SELECT sector_id FROM organizations WHERE id = $1",
      [orgId]
    ),
    loadObservedSchema(orgId),
    db.query<{ label: string }>(
      "SELECT DISTINCT label FROM kpi_values WHERE org_id = $1 ORDER BY label",
      [orgId]
    ),
    db.query<{ name: string }>(
      "SELECT name FROM kpi_definitions WHERE org_id = $1 ORDER BY name",
      [orgId]
    ),
    getSectorFocus(orgId),
  ]);

  const entityCounts: Record<string, number> = {};
  for (const entity of schema) entityCounts[entity.entity] = entity.records;
  const fieldNames = [...new Set(schema.flatMap((entity) => entity.fields.map((f) => f.field)))].sort();
  const kpiLabels = [
    ...new Set([...labelResult.rows.map((row) => row.label), ...definitionResult.rows.map((row) => row.name)]),
  ].sort();
  const sectorId = orgResult.rows[0]?.sector_id ?? null;
  // KPI kullanılabilirliği varlık bazında değerlendirilir: alanların farklı
  // varlıklara dağılmış olması "hesaplanabilir" sayılmaz.
  const entityFields: Record<string, string[]> = {};
  const entityFieldTypes: Record<string, Record<string, Record<string, number>>> = {};
  for (const entity of schema) {
    entityFields[entity.entity] = entity.fields.map((f) => f.field);
    const fields: Record<string, Record<string, number>> = {};
    for (const field of entity.fields) fields[field.field] = field.types;
    entityFieldTypes[entity.entity] = fields;
  }
  const discoveryInput: DiscoveryInput = {
    sectorId,
    entityCounts,
    fieldNames,
    kpiLabels,
    entityFields,
    entityFieldTypes,
    // NACE odağı zayıf ipucudur; parmak izine girmez (onaylı profillerin
    // idempotens kontrolü geriye uyumlu kalır).
    naceCode: focus?.naceCode ?? null,
  };
  const inputs = { sectorId, entityCounts, fieldNames, kpiLabels };

  return {
    result: discoverBusiness(discoveryInput),
    inputs,
    schema,
    fingerprint: fingerprint(inputs, schema),
  };
}

function mapProfile(row: {
  id: string;
  org_id: string;
  version: number;
  status: string;
  industry_pack_id: string;
  industry_pack_version: number;
  subsector_id: string | null;
  confidence: number;
  source_fingerprint: string;
  snapshot: StoredBusinessProfileSnapshot;
  created_by: string;
  created_at: string | Date;
}): ConfirmedBusinessProfile {
  return {
    id: row.id,
    orgId: row.org_id,
    version: Number(row.version),
    status: row.status,
    industryPackId: row.industry_pack_id,
    industryPackVersion: Number(row.industry_pack_version),
    subsectorId: row.subsector_id,
    confidence: Number(row.confidence),
    sourceFingerprint: row.source_fingerprint,
    snapshot: row.snapshot,
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
  };
}

const PROFILE_COLUMNS =
  "id, org_id, version, status, industry_pack_id, industry_pack_version, subsector_id, confidence, source_fingerprint, snapshot, created_by, created_at";

type QueryExecutor = Pick<PGlite, "query"> | Pick<Transaction, "query">;

async function queryLatestProfile(
  db: QueryExecutor,
  orgId: string
): Promise<ConfirmedBusinessProfile | null> {
  const r = await db.query<Parameters<typeof mapProfile>[0]>(
    `SELECT ${PROFILE_COLUMNS} FROM business_profiles
      WHERE org_id = $1 ORDER BY version DESC LIMIT 1`,
    [orgId]
  );
  return r.rows[0] ? mapProfile(r.rows[0]) : null;
}

async function queryConfirmedBusinessProfile(
  db: QueryExecutor,
  orgId: string
): Promise<ConfirmedBusinessProfile | null> {
  const r = await db.query<Parameters<typeof mapProfile>[0]>(
    `SELECT ${PROFILE_COLUMNS} FROM business_profiles
      WHERE org_id = $1 AND status = 'confirmed'
      ORDER BY version DESC LIMIT 1`,
    [orgId]
  );
  return r.rows[0] ? mapProfile(r.rows[0]) : null;
}

async function queryDraftBusinessProfile(
  db: QueryExecutor,
  orgId: string
): Promise<ConfirmedBusinessProfile | null> {
  const r = await db.query<Parameters<typeof mapProfile>[0]>(
    `SELECT ${PROFILE_COLUMNS} FROM business_profiles
      WHERE org_id = $1 AND status = 'draft'
      ORDER BY version DESC LIMIT 1`,
    [orgId]
  );
  return r.rows[0] ? mapProfile(r.rows[0]) : null;
}

export async function getConfirmedBusinessProfile(
  orgId: string
): Promise<ConfirmedBusinessProfile | null> {
  await migrate();
  return queryConfirmedBusinessProfile(getDb(), orgId);
}

/** Aynı transaction içinde okuma — senkron commit'i kilit yarışına girmeden. */
export async function getConfirmedBusinessProfileInTx(
  tx: Transaction,
  orgId: string
): Promise<ConfirmedBusinessProfile | null> {
  return queryConfirmedBusinessProfile(tx, orgId);
}

/** Onaylanmış profil değildir; yalnızca keşif taslağı olarak sunulur. */
export async function getLatestDraftBusinessProfile(
  orgId: string
): Promise<ConfirmedBusinessProfile | null> {
  await migrate();
  return queryDraftBusinessProfile(getDb(), orgId);
}

/**
 * Katalogda güvenilir karşılığı olmayan işletme verisi için keşif taslağı
 * oluşturur. Taslak KPI aktive etmez ve onaylanmış profil sayılmaz; yönetici
 * kısmi kanıtı açıkça onaylamadan oluşturulamaz.
 */
export async function createDraftBusinessProfile(params: {
  orgId: string;
  actor: string;
  acknowledgeEvidence?: boolean;
}): Promise<{ profile: ConfirmedBusinessProfile; idempotent: boolean }> {
  await migrate();
  const build = await buildDiscovery(params.orgId);
  if (build.inputs.fieldNames.length === 0) {
    throw new BusinessProfileError(
      "NO_DISCOVERY_EVIDENCE",
      "Taslak için bağlı sistemlerden gözlenmiş alan yok."
    );
  }
  if (!build.result.requiresConfirmation) {
    throw new BusinessProfileError(
      "PACK_ALREADY_DETECTED",
      "Keşif güvenilir bir sektör paketi öneriyor; taslak yerine paketi onaylayın."
    );
  }
  if (params.acknowledgeEvidence !== true) {
    throw new BusinessProfileError(
      "CONFIRMATION_REQUIRED",
      "Taslak kısmi kanıta dayanır; açık onay gerekir."
    );
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM organizations WHERE id = $1 FOR UPDATE", [params.orgId]);

    const confirmed = await queryConfirmedBusinessProfile(tx, params.orgId);
    if (confirmed && confirmed.sourceFingerprint === build.fingerprint) {
      throw new BusinessProfileError(
        "PACK_ALREADY_DETECTED",
        "Bu veri kümesi için onaylanmış iş profili zaten var."
      );
    }

    const latest = await queryLatestProfile(tx, params.orgId);
    if (latest && latest.status === "draft" && latest.sourceFingerprint === build.fingerprint) {
      return { profile: latest, idempotent: true };
    }

    const snapshot: DraftBusinessProfileSnapshot = {
      schemaVersion: 1,
      kind: "draft",
      discovery: build.result,
      inputs: build.inputs,
      observedSchema: build.schema,
      proposal: {
        suggestedPackIds: build.result.rankings.map((ranking) => ranking.packId),
        conceptIds: build.result.concepts.map((concept) => concept.id),
        businessModelHintIds: build.result.businessModelHints.map((hint) => hint.id),
        fieldCount: build.inputs.fieldNames.length,
        entityCount: Object.keys(build.inputs.entityCounts).length,
      },
    };
    const id = randomBytes(12).toString("hex");
    const inserted = await tx.query<Parameters<typeof mapProfile>[0]>(
      `INSERT INTO business_profiles
         (id, org_id, version, status, industry_pack_id, industry_pack_version,
          subsector_id, confidence, source_fingerprint, snapshot, created_by)
       VALUES (
         $1, $2,
         (SELECT coalesce(max(version), 0) + 1 FROM business_profiles WHERE org_id = $2),
         'draft', 'unrecognized', 0, NULL, $3, $4, $5, $6
       )
       RETURNING ${PROFILE_COLUMNS}`,
      [
        id,
        params.orgId,
        build.result.confidence,
        build.fingerprint,
        JSON.stringify(snapshot),
        params.actor,
      ]
    );
    return { profile: mapProfile(inserted.rows[0]), idempotent: false };
  });
}

export async function listBusinessProfileVersions(
  orgId: string,
  limit = 20
): Promise<ConfirmedBusinessProfile[]> {
  await migrate();
  const r = await getDb().query<Parameters<typeof mapProfile>[0]>(
    `SELECT ${PROFILE_COLUMNS} FROM business_profiles
      WHERE org_id = $1 ORDER BY version DESC LIMIT $2`,
    [orgId, limit]
  );
  return r.rows.map(mapProfile);
}

/**
 * Paket KPI'larını kayıt defterine insan onayı bekleyen TASLAK olarak ekler.
 * Aynı isimde elle yazılmış/düzenlenmiş/onaylı bir tanım varsa korunur;
 * sektör paketi operatörün sahibi olduğu tanımı ezmez ve hiçbir taslağı
 * onaylamaz. Taslak üretimi `understanding/kpi-drafts` eşlemesinden gelir.
 */
export async function activateIndustryPack(
  orgId: string,
  pack: IndustryPack,
  options: { actor?: string } = {}
): Promise<KpiActivationResult> {
  await migrate();
  return getDb().transaction((tx) =>
    activateIndustryPackWith(tx, orgId, pack, {
      source: "industry_pack",
      profileVersion: null,
      actor: options.actor ?? "Sektör zekâ paketi",
    })
  );
}

async function activateIndustryPackWith(
  tx: Transaction,
  orgId: string,
  pack: IndustryPack,
  origin: { source: KpiDraftSourceKind; profileVersion: number | null; actor: string }
): Promise<KpiActivationResult> {
  const specs = buildKpiDraftSpecs({
    pack,
    source: origin.source,
    profileVersion: origin.profileVersion,
  });
  const result = await persistKpiDraftsInTransaction(tx, {
    orgId,
    pack,
    specs,
    provenance: {
      source: origin.source,
      packId: pack.id,
      packVersion: pack.version,
      profileVersion: origin.source === "business_profile" ? origin.profileVersion : null,
    },
    actor: origin.actor,
  });
  return {
    createdCount: result.createdCount,
    preservedCount: result.preservedCount,
    definitions: result.definitions.map(({ id, name, sourceRef, created }) => ({
      id,
      name,
      sourceRef,
      created,
    })),
  };
}

export async function confirmBusinessProfile(params: {
  orgId: string;
  packId: string;
  subsectorId?: string | null;
  acknowledgeConfidence?: boolean;
  actor: string;
}): Promise<{
  profile: ConfirmedBusinessProfile;
  activation: KpiActivationResult;
  idempotent: boolean;
  /** Onaylı paketle hizalanan organizasyon sektörü; değişmediyse null. */
  sectorChange: { from: string; to: SectorId } | null;
}> {
  await migrate();
  const pack = getPack(params.packId);
  if (!pack) throw new BusinessProfileError("PACK_NOT_DETECTED", "Bilinmeyen sektör paketi.");
  if (params.subsectorId && !pack.subsectors.some((sub) => sub.id === params.subsectorId)) {
    throw new BusinessProfileError("INVALID_SUBSECTOR", "Alt sektör seçilen pakete ait değil.");
  }

  const build = await buildDiscovery(params.orgId);
  const ranking = build.result.rankings.find((candidate) => candidate.packId === pack.id);
  // Kayıtlı sektör/NACE ipucu tek başına yeterli değildir: paket KPI'ları
  // yalnızca bağlı veride en az bir yapısal sinyal varsa etkinleştirilir.
  if (!ranking || !ranking.evidence.some((item) => item.kind !== "sector")) {
    throw new BusinessProfileError(
      "NO_DISCOVERY_EVIDENCE",
      "Seçilen sektör paketini destekleyen yeterli yapısal veri sinyali yok."
    );
  }
  if (build.result.requiresConfirmation && params.acknowledgeConfidence !== true) {
    throw new BusinessProfileError(
      "CONFIRMATION_REQUIRED",
      "Keşif güveni düşük veya alternatifler yakın; düşük güveni açıkça onaylayın."
    );
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    // Aynı org için eşzamanlı onayları sıraya alır. Sürüm max+1 yarışı ve
    // profil insert'i ile KPI aktivasyonunun ayrışması böylece engellenir.
    const orgRow = await tx.query<{ sector_id: string }>(
      "SELECT sector_id FROM organizations WHERE id = $1 FOR UPDATE",
      [params.orgId]
    );
    // Risk, karar, senaryo ve hesaplayıcı ekranları organizasyon sektörünü okur;
    // onaylı paket bu sektörü aynı transaction'da belirler (fırın → "food").
    // Sektör keşif parmak izine girdiği için profil, hizalanmış sektörle
    // hesaplanan parmak iziyle yazılır; aksi halde onaydan hemen sonra
    // "eskimiş" görünürdü. Hizalama gerekiyorsa yeni profil sürümü yazılır
    // (onaylı kayıt sonradan değiştirilmez).
    const currentSector = orgRow.rows[0]?.sector_id;
    const targetSector = sectorIdForPack(pack.id);
    const sectorChange =
      targetSector && currentSector !== undefined && currentSector !== targetSector
        ? { from: currentSector, to: targetSector }
        : null;
    const effectiveInputs = sectorChange ? { ...build.inputs, sectorId: sectorChange.to } : build.inputs;
    const sourceFingerprint = sectorChange ? fingerprint(effectiveInputs, build.schema) : build.fingerprint;

    const previous = await queryConfirmedBusinessProfile(tx, params.orgId);
    if (
      !sectorChange &&
      previous &&
      previous.industryPackId === pack.id &&
      previous.industryPackVersion === pack.version &&
      previous.subsectorId === (params.subsectorId ?? null) &&
      previous.sourceFingerprint === build.fingerprint
    ) {
      return {
        profile: previous,
        activation: { createdCount: 0, preservedCount: pack.kpis.length, definitions: [] },
        idempotent: true,
        sectorChange: null,
      };
    }

    // Onaylanan paket, aynı veri için bekleyen taslakları geçersiz kılar.
    await tx.query(
      "UPDATE business_profiles SET status = 'superseded' WHERE org_id = $1 AND status = 'draft'",
      [params.orgId]
    );

    const snapshot: BusinessProfileSnapshot = {
      schemaVersion: 1,
      discovery: build.result,
      inputs: effectiveInputs,
      observedSchema: build.schema,
      activation: {
        packId: pack.id,
        packVersion: pack.version,
        subsectorId: params.subsectorId ?? null,
      },
    };
    const id = randomBytes(12).toString("hex");
    const inserted = await tx.query<Parameters<typeof mapProfile>[0]>(
      `INSERT INTO business_profiles
         (id, org_id, version, industry_pack_id, industry_pack_version, subsector_id,
          confidence, source_fingerprint, snapshot, created_by)
       VALUES (
         $1, $2,
         (SELECT coalesce(max(version), 0) + 1 FROM business_profiles WHERE org_id = $2),
         $3, $4, $5, $6, $7, $8, $9
       )
       RETURNING ${PROFILE_COLUMNS}`,
      [
        id,
        params.orgId,
        pack.id,
        pack.version,
        params.subsectorId ?? null,
        ranking.score,
        sourceFingerprint,
        JSON.stringify(snapshot),
        params.actor,
      ]
    );
    if (sectorChange) {
      await tx.query("UPDATE organizations SET sector_id = $2 WHERE id = $1", [params.orgId, sectorChange.to]);
    }

    const profile = mapProfile(inserted.rows[0]);
    // Profil önce yazılır ki taslak kökeni gerçek profil sürümünü taşısın;
    // ikisi de aynı transaction'dadır (birlikte commit/rollback).
    const activation = await activateIndustryPackWith(tx, params.orgId, pack, {
      source: "business_profile",
      profileVersion: profile.version,
      actor: params.actor,
    });
    return { profile, activation, idempotent: false, sectorChange };
  });
}

export function listIndustryPackCatalog() {
  return INDUSTRY_PACKS.map((pack) => ({
    id: pack.id,
    label: pack.label,
    labelEn: pack.labelEn ?? null,
    version: pack.version,
    naceCodes: pack.naceCodes ?? [],
    subsectors: pack.subsectors,
    kpis: pack.kpis.length,
  }));
}
