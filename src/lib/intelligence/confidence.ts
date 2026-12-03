import type { DecisionCalibration } from "@/lib/decision-calibration";

/**
 * Deterministik, açıklanabilir güven modeli. Sabit sayı yoktur; her skor
 * girdilerinden yeniden türetilebilir. Model hiçbir şeyin doğruluğunu garanti
 * etmez: skor "kanıt ve veri durumunun gücü"dür, tahmin doğruluğu değildir.
 *
 * Formül (v1):
 *   kanıt      = ortalama(ağırlık[güvenilirlik] × kapsam[org=1, sektör=0.5]) × min(1, n/4)
 *   kapsam     = mevcut KPI / gerekli KPI (× kullanılan satır oranı, varsa)
 *   tazelik    = max(0.2, 1 − yaş / (2 × maxYaş))      (bilinmiyorsa 0.5)
 *   uyum       = ((destek − çelişki)/(destek + çelişki) + 1) / 2   (sinyal yoksa 0.5)
 *   ham        = 100 × (0.40·kanıt + 0.25·kapsam + 0.15·tazelik + 0.20·uyum), en çok 95
 * Tavanlar: kanıt yok 20; yalnız sektör kanıtı 45; yalnız hipotez 50; kapsam < 0.5 → 60.
 * Kalibrasyon: ilgili kovada ölçülmüş düzeltilmiş güven varsa skor ile 50/50 harmanlanır.
 */

export const CONFIDENCE_MODEL_VERSION = "confidence-v1";

export type EvidenceReliability = "verified" | "inference" | "hypothesis";
export type EvidenceScope = "organization" | "sector";
export type ConfidenceBand = "low" | "medium" | "high";

export interface ConfidenceEvidence {
  reliability: EvidenceReliability;
  scope: EvidenceScope;
}

export interface ConfidenceInput {
  evidence: ConfidenceEvidence[];
  coverage?: { requiredKpis: number; presentKpis: number; rowsUsed?: number; rowsRejected?: number } | null;
  /** Verinin yaşı (gün); bilinmiyorsa null. */
  dataAgeDays?: number | null;
  /** Bu yaştan sonra tazelik düşmeye devam eder; varsayılan 45 gün. */
  maxAgeDays?: number;
  /** Aynı yönü gösteren / çelişen bağımsız sinyal sayıları. */
  agreement?: { supports: number; contradicts: number } | null;
  calibration?: DecisionCalibration | null;
}

export interface ConfidenceFactors {
  evidence: number;
  coverage: number | null;
  freshness: number | null;
  agreement: number | null;
  evidenceCount: number;
  organizationEvidenceCount: number;
  sectorEvidenceCount: number;
  rawScore: number;
  caps: Array<{ id: string; limit: number }>;
  calibration: { applied: boolean; bucketKey: string | null; adjusted: number | null };
}

export interface ConfidenceResult {
  score: number;
  band: ConfidenceBand;
  rationale: string[];
  factors: ConfidenceFactors;
  modelVersion: string;
}

const RELIABILITY_WEIGHT: Record<EvidenceReliability, number> = { verified: 1, inference: 0.55, hypothesis: 0.25 };
const SCOPE_WEIGHT: Record<EvidenceScope, number> = { organization: 1, sector: 0.5 };
const MAX_RAW = 95;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

export function bandFor(score: number): ConfidenceBand {
  return score < 35 ? "low" : score < 60 ? "medium" : "high";
}

export function computeConfidence(input: ConfidenceInput): ConfidenceResult {
  const rationale: string[] = [];
  const ev = input.evidence;
  const org = ev.filter((e) => e.scope === "organization");
  const sector = ev.filter((e) => e.scope === "sector");

  const quality = ev.length === 0 ? 0 : ev.reduce((s, e) => s + RELIABILITY_WEIGHT[e.reliability] * SCOPE_WEIGHT[e.scope], 0) / ev.length;
  const evidence = clamp01(quality * Math.min(1, ev.length / 4));
  rationale.push(
    ev.length === 0
      ? "Kanıt yok; güven düşük tutuldu."
      : `${ev.length} kanıt (${org.length} şirket verisi, ${sector.length} sektör referansı); kanıt gücü ${r2(evidence)}.`
  );

  let coverage: number | null = null;
  if (input.coverage) {
    const c = input.coverage;
    const kpiRatio = c.requiredKpis > 0 ? clamp01(c.presentKpis / c.requiredKpis) : 0;
    const total = (c.rowsUsed ?? 0) + (c.rowsRejected ?? 0);
    const rowRatio = c.rowsUsed !== undefined && total > 0 ? clamp01(c.rowsUsed / total) : c.rowsUsed === 0 ? 0 : 1;
    coverage = kpiRatio * rowRatio;
    rationale.push(`Veri kapsamı: ${c.presentKpis}/${c.requiredKpis} gerekli KPI mevcut${c.rowsUsed !== undefined ? `, ${c.rowsUsed} satır kullanıldı, ${c.rowsRejected ?? 0} reddedildi` : ""} (${r2(coverage)}).`);
  } else {
    rationale.push("Veri kapsamı bilinmiyor; nötr (0,5) varsayıldı.");
  }

  const maxAge = input.maxAgeDays && input.maxAgeDays > 0 ? input.maxAgeDays : 45;
  let freshness: number | null = null;
  if (input.dataAgeDays !== undefined && input.dataAgeDays !== null && Number.isFinite(input.dataAgeDays)) {
    freshness = Math.max(0.2, 1 - Math.max(0, input.dataAgeDays) / (2 * maxAge));
    rationale.push(`Veri yaşı ${Math.round(input.dataAgeDays)} gün; tazelik ${r2(freshness)}.`);
  } else {
    rationale.push("Veri tazeliği bilinmiyor; nötr (0,5) varsayıldı.");
  }

  let agreement: number | null = null;
  if (input.agreement && input.agreement.supports + input.agreement.contradicts > 0) {
    const { supports, contradicts } = input.agreement;
    agreement = ((supports - contradicts) / (supports + contradicts) + 1) / 2;
    rationale.push(`Sinyal uyumu: ${supports} destekleyen, ${contradicts} çelişen sinyal (${r2(agreement)}).`);
  } else {
    rationale.push("Karşılaştırılabilir bağımsız sinyal yok; uyum nötr (0,5) varsayıldı.");
  }

  const raw = Math.min(
    MAX_RAW,
    100 * (0.4 * evidence + 0.25 * (coverage ?? 0.5) + 0.15 * (freshness ?? 0.5) + 0.2 * (agreement ?? 0.5))
  );

  const caps: Array<{ id: string; limit: number }> = [];
  if (ev.length === 0) caps.push({ id: "no_evidence", limit: 20 });
  else if (org.length === 0) caps.push({ id: "sector_only", limit: 45 });
  if (ev.length > 0 && ev.every((e) => e.reliability === "hypothesis")) caps.push({ id: "hypothesis_only", limit: 50 });
  if (coverage !== null && coverage < 0.5) caps.push({ id: "low_coverage", limit: 60 });

  let score = raw;
  for (const cap of caps) score = Math.min(score, cap.limit);
  if (caps.some((c) => c.id === "sector_only")) {
    rationale.push("Kanıt yalnızca sektör düzeyinde; şirket performansı hakkında çıkarım yapılamaz, güven en çok 45.");
  }
  if (caps.some((c) => c.id === "no_evidence")) rationale.push("Güven en çok 20 ile sınırlandı (kanıt yok).");
  if (caps.some((c) => c.id === "hypothesis_only")) rationale.push("Tüm kanıtlar hipotez; güven en çok 50.");
  if (caps.some((c) => c.id === "low_coverage")) rationale.push("Kapsam %50'nin altında; güven en çok 60.");

  const calib = { applied: false, bucketKey: null as string | null, adjusted: null as number | null };
  const cal = input.calibration;
  if (cal && cal.status !== "insufficient_evidence") {
    const bucket = cal.buckets.find((b) => b.status === "measured" && b.adjustedConfidence !== null && score >= b.min && score <= b.max);
    if (bucket && bucket.adjustedConfidence !== null) {
      calib.applied = true;
      calib.bucketKey = bucket.key;
      calib.adjusted = bucket.adjustedConfidence;
      score = (score + bucket.adjustedConfidence) / 2;
      rationale.push(`Geçmiş karar sonuçlarına göre kalibrasyon uygulandı (kova ${bucket.label}; düzeltilmiş ${bucket.adjustedConfidence}). Bu bir doğruluk garantisi değildir.`);
    }
  }
  if (!calib.applied) rationale.push("Geçmiş sonuç kalibrasyonu yok veya yetersiz; skor kalibre edilmemiştir.");

  const final = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score: final,
    band: bandFor(final),
    rationale,
    factors: {
      evidence: r2(evidence),
      coverage: coverage === null ? null : r2(coverage),
      freshness: freshness === null ? null : r2(freshness),
      agreement: agreement === null ? null : r2(agreement),
      evidenceCount: ev.length,
      organizationEvidenceCount: org.length,
      sectorEvidenceCount: sector.length,
      rawScore: Math.round(raw),
      caps,
      calibration: calib,
    },
    modelVersion: CONFIDENCE_MODEL_VERSION,
  };
}
