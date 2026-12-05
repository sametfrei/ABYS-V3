/**
 * ANLAMA → KPI TASLAĞI eşlemesi (saf, deterministik, I/O yok).
 *
 * Onaylanmış iş profili veya etkinleştirilen sektör paketi, insan onayı
 * bekleyen KPI tanım TASLAKLARINA çevrilir. Bu modül yalnızca taslak
 * spesifikasyonu üretir: sayı uydurmaz, eşik yalnızca paket açıkça
 * tanımladıysa önerilir, yön yalnızca paket/katalog biliyorsa verilir.
 * Hiçbir taslak onaylı doğmaz; doğrulama ve onay kpi-registry akışındadır.
 */

import { kpiSpecDirection } from "@/lib/industry/kpi-directions";
import type { IndustryPack, KpiCategory, KpiSpec, KpiSpecDirection } from "@/lib/industry/types";

export type KpiDraftSourceKind = "business_profile" | "industry_pack";

export interface KpiDraftProvenance {
  source: KpiDraftSourceKind;
  packId: string;
  packVersion: number;
  /** İş profili onayından geldiyse profil sürümü; doğrudan paket aktivasyonunda null. */
  profileVersion: number | null;
}

export interface KpiDraftThresholds {
  warn: number;
  critical: number;
}

export interface KpiDraftSpec {
  /** Org içinde kararlı kavram kimliği: `packId:kpiId` (resolveKpiSpec biçimi). */
  conceptId: string;
  kpiId: string;
  label: string;
  unit: string;
  formula: string;
  category: KpiCategory;
  functionName: string;
  direction: KpiSpecDirection | null;
  /** Yalnızca paket tanımladıysa ve yönle tutarlıysa dolu; aksi halde null. */
  suggestedThresholds: KpiDraftThresholds | null;
  provenance: KpiDraftProvenance;
}

/** kpi_definitions.source değeri — mevcut tüketicilerle uyum için korunur. */
export const KPI_DRAFT_DEFINITION_SOURCE = "industry-pack";

/** Taslak üretimi için denetim olayı tipi. */
export const KPI_DRAFTS_AUDIT_TYPE = "kpi_drafts_generated";

/** Henüz insan doğrulaması/onayı almamış yönetişim durumları. */
export const PENDING_DRAFT_STATES = ["discovered", "mapped", "calculable"] as const;

export function isPendingDraftState(state: string): boolean {
  return (PENDING_DRAFT_STATES as readonly string[]).includes(state);
}

export function kpiDraftConceptId(packId: string, kpiId: string): string {
  return `${packId}:${kpiId}`;
}

export function kpiDraftSourceRef(pack: Pick<IndustryPack, "id" | "version">): string {
  return `${pack.id}@${pack.version}`;
}

/**
 * Paket eşiklerini yalnızca sonlu, birbirinden farklı ve (yön biliniyorsa)
 * yönle tutarlı olduklarında kabul eder. Tutarsız öneri sessizce düşürülür;
 * yanlış eşikle taslak oluşturmak eşiksiz taslaktan daha zararlıdır.
 */
export function sanitizeSuggestedThresholds(
  thresholds: KpiSpec["suggestedThresholds"],
  direction: KpiSpecDirection | null
): KpiDraftThresholds | null {
  if (!thresholds) return null;
  const { warn, critical } = thresholds;
  if (!Number.isFinite(warn) || !Number.isFinite(critical) || warn === critical) return null;
  if (direction === "higher_is_better" && !(critical < warn)) return null;
  if (direction === "lower_is_better" && !(critical > warn)) return null;
  return { warn, critical };
}

export function buildKpiDraftSpec(
  pack: IndustryPack,
  spec: KpiSpec,
  provenance: KpiDraftProvenance
): KpiDraftSpec {
  const direction = kpiSpecDirection(spec);
  return {
    conceptId: kpiDraftConceptId(pack.id, spec.id),
    kpiId: spec.id,
    label: spec.name,
    unit: spec.unit,
    formula: spec.formula,
    category: spec.category,
    functionName: spec.functionName,
    direction,
    suggestedThresholds: sanitizeSuggestedThresholds(spec.suggestedThresholds, direction),
    provenance: { ...provenance },
  };
}

/**
 * Paketin tüm KPI'larını taslak spesifikasyonuna çevirir. Aynı etiket pakette
 * iki kez geçerse ilk tanım alınır (org içinde ad benzersizdir).
 */
export function buildKpiDraftSpecs(input: {
  pack: IndustryPack;
  source: KpiDraftSourceKind;
  profileVersion?: number | null;
}): KpiDraftSpec[] {
  const provenance: KpiDraftProvenance = {
    source: input.source,
    packId: input.pack.id,
    packVersion: input.pack.version,
    profileVersion: input.source === "business_profile" ? input.profileVersion ?? null : null,
  };
  const seen = new Set<string>();
  const specs: KpiDraftSpec[] = [];
  for (const spec of input.pack.kpis) {
    if (seen.has(spec.name)) continue;
    seen.add(spec.name);
    specs.push(buildKpiDraftSpec(input.pack, spec, provenance));
  }
  return specs;
}

/** Denetim kaydı detayında saklanan taslak izi (sağlayıcı bağımsız, sırsız). */
export interface KpiDraftAuditDetail {
  provenance: KpiDraftProvenance;
  drafts: Array<{
    definitionId: string;
    conceptId: string;
    label: string;
    direction: KpiSpecDirection | null;
    suggestedThresholds: KpiDraftThresholds | null;
  }>;
  preservedLabels: string[];
}

/** Denetim detayını güvenle ayrıştırır; beklenmeyen biçimde null döner. */
export function parseKpiDraftAuditDetail(detail: string | null): KpiDraftAuditDetail | null {
  if (!detail) return null;
  try {
    const parsed = JSON.parse(detail) as Partial<KpiDraftAuditDetail>;
    const provenance = parsed.provenance;
    if (
      !provenance ||
      (provenance.source !== "business_profile" && provenance.source !== "industry_pack") ||
      typeof provenance.packId !== "string" ||
      !Array.isArray(parsed.drafts)
    ) {
      return null;
    }
    return {
      provenance,
      drafts: parsed.drafts.filter(
        (draft): draft is KpiDraftAuditDetail["drafts"][number] =>
          typeof draft?.definitionId === "string" && typeof draft?.conceptId === "string"
      ),
      preservedLabels: Array.isArray(parsed.preservedLabels) ? parsed.preservedLabels : [],
    };
  } catch {
    return null;
  }
}
