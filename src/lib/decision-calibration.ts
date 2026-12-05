import type { ConfidenceBucketSummary } from "./decision-economics";

/**
 * Kapalı döngü kalibrasyon — gerçekleşen karar sonuçlarını, sistemin ilan
 * ettiği güven düzeyine geri besler.
 *
 * Bu modül istatistiksel bir garanti üretmez. Yalnızca kendi kayıtlı
 * sonuçlarımızdan gözlenen iyileşme oranını, ilan edilen güven aralığıyla
 * karşılaştırır ve yeterli örnek varsa sönümlemeli bir düzeltme önerir.
 * Sönümleme: (n·gözlem + k·ilan) / (n + k); k = önceki örnek ağırlığı.
 */

export const MIN_CALIBRATION_SAMPLES = 5;
export const CALIBRATION_PRIOR_SAMPLES = 5;
export const CALIBRATION_ALIGNMENT_TOLERANCE = 0.1;

export type CalibrationDirection = "overconfident" | "aligned" | "underconfident";

export interface CalibrationBucket {
  key: string;
  label: string;
  min: number;
  max: number;
  /** Aralığın orta noktası — ilan edilen güvenin temsil değeri. */
  statedConfidence: number;
  withOutcome: number;
  improvedRate: number | null;
  rangeHitRate: number | null;
  status: "measured" | "insufficient_evidence";
  /** Gözlenen iyileşme oranı − ilan edilen güven (0–1 ölçeği). */
  gap: number | null;
  direction: CalibrationDirection | null;
  /** Sönümlemeli, 0–100 aralığına sıkıştırılmış düzeltilmiş güven. */
  adjustedConfidence: number | null;
  samplesNeeded: number;
}

export interface DecisionCalibration {
  status: "measured" | "partial" | "insufficient_evidence";
  totalWithOutcome: number;
  threshold: number;
  buckets: CalibrationBucket[];
  note: string;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function directionOf(gap: number): CalibrationDirection {
  if (gap > CALIBRATION_ALIGNMENT_TOLERANCE) return "underconfident";
  if (gap < -CALIBRATION_ALIGNMENT_TOLERANCE) return "overconfident";
  return "aligned";
}

/**
 * Güven kovalarını (bkz. summarizeDecisionLearning) kalibrasyon profiline
 * çevirir. Yetersiz örnekte düzeltme üretilmez; `null` döner.
 */
export function buildDecisionCalibration(
  buckets: ConfidenceBucketSummary[]
): DecisionCalibration {
  const mapped: CalibrationBucket[] = buckets.map((bucket) => {
    const statedConfidence = clampPercent((bucket.min + bucket.max) / 2);
    const measured = bucket.withOutcome >= MIN_CALIBRATION_SAMPLES && bucket.improvedRate !== null;
    if (!measured || bucket.improvedRate === null) {
      return {
        key: bucket.key,
        label: bucket.label,
        min: bucket.min,
        max: bucket.max,
        statedConfidence,
        withOutcome: bucket.withOutcome,
        improvedRate: bucket.improvedRate,
        rangeHitRate: bucket.rangeHitRate,
        status: "insufficient_evidence",
        gap: null,
        direction: null,
        adjustedConfidence: null,
        samplesNeeded: Math.max(0, MIN_CALIBRATION_SAMPLES - bucket.withOutcome),
      };
    }
    const empirical = bucket.improvedRate;
    const gap = empirical - statedConfidence / 100;
    const n = bucket.withOutcome;
    const adjusted =
      (n * empirical * 100 + CALIBRATION_PRIOR_SAMPLES * statedConfidence) /
      (n + CALIBRATION_PRIOR_SAMPLES);
    return {
      key: bucket.key,
      label: bucket.label,
      min: bucket.min,
      max: bucket.max,
      statedConfidence,
      withOutcome: bucket.withOutcome,
      improvedRate: empirical,
      rangeHitRate: bucket.rangeHitRate,
      status: "measured",
      gap,
      direction: directionOf(gap),
      adjustedConfidence: clampPercent(adjusted),
      samplesNeeded: 0,
    };
  });

  const measuredCount = mapped.filter((bucket) => bucket.status === "measured").length;
  const totalWithOutcome = mapped.reduce((sum, bucket) => sum + bucket.withOutcome, 0);
  const status: DecisionCalibration["status"] =
    measuredCount === 0 ? "insufficient_evidence" : measuredCount === mapped.length ? "measured" : "partial";

  return {
    status,
    totalWithOutcome,
    threshold: MIN_CALIBRATION_SAMPLES,
    buckets: mapped,
    note:
      "Kalibrasyon yalnızca kendi kayıtlı sonuçlarımızdan türetilir: her güven kovasında gözlenen " +
      `iyileşme oranı, ilan edilen güvenle karşılaştırılır; en az ${MIN_CALIBRATION_SAMPLES} sonuç ` +
      `yoksa düzeltme üretilmez. Düzeltilmiş güven, örnek sayısı ağırlıklı sönümlemedir (önceki ağırlık ` +
      `${CALIBRATION_PRIOR_SAMPLES}). Bu bir istatistiksel garanti değildir.`,
  };
}

/** Verilen güven yüzdesinin düştüğü kalibrasyon kovasını döndürür. */
export function calibrationForConfidence(
  confidence: number,
  calibration: DecisionCalibration
): CalibrationBucket | null {
  if (!Number.isFinite(confidence)) return null;
  const value = Math.max(0, Math.min(100, confidence));
  return (
    calibration.buckets.find((bucket) => value >= bucket.min && value <= bucket.max) ?? null
  );
}

/** Kalibrasyonun bir vakada güveni en fazla ne kadar düşürebileceği (puan). */
export const CALIBRATION_MAX_DECREASE = 20;
/** Kalibrasyonun güveni en fazla ne kadar yükseltebileceği (puan). */
export const CALIBRATION_MAX_INCREASE = 5;
/**
 * Güveni YÜKSELTMEK için gereken en az ölçülmüş sonuç. Bunun altındaki
 * (ama MIN_CALIBRATION_SAMPLES üstündeki) kanıt yalnızca düşürmeye yeter:
 * ince kanıtla güven asla ham değerin üstüne çıkmaz.
 */
export const CALIBRATION_RAISE_MIN_SAMPLES = 20;

export interface CalibratedConfidence {
  /** Motorun/modelin ürettiği ham güven (0–100, yuvarlanmış). */
  rawConfidence: number;
  /** Kalibrasyon sonrası güven (0–100, tam sayı). */
  confidence: number;
  applied: boolean;
  /** confidence − rawConfidence. */
  delta: number;
  bucketKey: string | null;
  /** Kovadaki ölçülmüş sonuç sayısı. */
  samples: number;
  observedImprovedRate: number | null;
  /** Kısa Türkçe açıklama (vaka payload'ına yazılır). */
  explanation: string;
}

function pct(rate: number): string {
  return `%${Math.round(rate * 100)}`;
}

/**
 * Ham güvene kurumun kendi ölçülmüş karar sonuçlarından türetilen düzeltmeyi
 * uygular. Saf ve deterministiktir; kalibrasyon profili çağırana aittir
 * (kurum izolasyonu: profil yalnızca aynı org'un kayıtlarından kurulmalıdır).
 *
 * Kurallar:
 * - Kovada en az MIN_CALIBRATION_SAMPLES ölçülmüş sonuç yoksa değişiklik yok.
 * - Kova "aligned" ise (tolerans içinde) değişiklik yok.
 * - Düşüş en fazla CALIBRATION_MAX_DECREASE puan.
 * - Yükseltme yalnızca CALIBRATION_RAISE_MIN_SAMPLES ölçümle ve en fazla
 *   CALIBRATION_MAX_INCREASE puan; daha ince kanıtta güven ham değerde kalır.
 */
export function calibrateConfidence(
  raw: number,
  calibration: DecisionCalibration | null | undefined
): CalibratedConfidence {
  const rawConfidence = Number.isFinite(raw) ? clampPercent(raw) : 0;
  const unchanged = (
    explanation: string,
    bucket: CalibrationBucket | null = null
  ): CalibratedConfidence => ({
    rawConfidence,
    confidence: rawConfidence,
    applied: false,
    delta: 0,
    bucketKey: bucket?.key ?? null,
    samples: bucket?.withOutcome ?? 0,
    observedImprovedRate: bucket?.improvedRate ?? null,
    explanation,
  });

  if (!Number.isFinite(raw)) {
    return unchanged("Kalibrasyon uygulanmadı: ham güven geçersiz.");
  }
  if (!calibration) {
    return unchanged("Kalibrasyon uygulanmadı: kurumun kalibrasyon profili yok.");
  }
  const bucket = calibrationForConfidence(rawConfidence, calibration);
  if (!bucket) {
    return unchanged("Kalibrasyon uygulanmadı: güven için kalibrasyon aralığı bulunamadı.");
  }
  if (
    bucket.status !== "measured" ||
    bucket.withOutcome < MIN_CALIBRATION_SAMPLES ||
    bucket.adjustedConfidence === null ||
    bucket.improvedRate === null
  ) {
    return unchanged(
      `Kalibrasyon uygulanmadı: %${bucket.label} güven aralığında ${bucket.withOutcome} ölçülmüş ` +
        `sonuç var; en az ${MIN_CALIBRATION_SAMPLES} gerekir.`,
      bucket
    );
  }
  const observed = pct(bucket.improvedRate);
  const history =
    `bu kurumda %${bucket.label} güven aralığında ölçülen ${bucket.withOutcome} kararda ` +
    `iyileşme oranı ${observed} (ilan edilen ~%${bucket.statedConfidence})`;
  if (bucket.direction === "aligned") {
    return unchanged(`Güven değişmedi: ${history}; sonuçlar ilan edilen güvenle uyumlu.`, bucket);
  }

  const shift = bucket.adjustedConfidence - bucket.statedConfidence;
  let delta = 0;
  if (shift < 0) {
    delta = Math.max(shift, -CALIBRATION_MAX_DECREASE);
  } else if (shift > 0) {
    if (bucket.withOutcome < CALIBRATION_RAISE_MIN_SAMPLES) {
      return unchanged(
        `Güven yükseltilmedi: ${history}; yükseltme için en az ` +
          `${CALIBRATION_RAISE_MIN_SAMPLES} ölçülmüş sonuç gerekir.`,
        bucket
      );
    }
    delta = Math.min(shift, CALIBRATION_MAX_INCREASE);
  }
  const confidence = clampPercent(rawConfidence + delta);
  const applied = confidence !== rawConfidence;
  if (!applied) {
    return unchanged(`Güven değişmedi: ${history}.`, bucket);
  }
  const verb = confidence < rawConfidence ? "düşürüldü" : "yükseltildi";
  const cap = confidence < rawConfidence ? CALIBRATION_MAX_DECREASE : CALIBRATION_MAX_INCREASE;
  return {
    rawConfidence,
    confidence,
    applied: true,
    delta: confidence - rawConfidence,
    bucketKey: bucket.key,
    samples: bucket.withOutcome,
    observedImprovedRate: bucket.improvedRate,
    explanation:
      `Güven ${rawConfidence} → ${confidence} ${verb}: ${history}. ` +
      `Düzeltme en fazla ${cap} puanla sınırlıdır; istatistiksel garanti değildir.`,
  };
}

/** Vaka payload'ında saklanan kalibrasyon izi. */
export interface CaseConfidenceCalibration {
  applied: boolean;
  delta: number;
  bucketKey: string | null;
  samples: number;
  observedImprovedRate: number | null;
  explanation: string;
}

/**
 * Bir vakanın güvenini kalibre eder: `confidence` kalibre değer olur,
 * `rawConfidence` ve `confidenceCalibration` payload'a eklenir. Uygulanan
 * düzeltme gerekçeye de yazılır. Girdi nesnesi değiştirilmez.
 */
export function withCalibratedConfidence<
  T extends { confidence: number; confidenceRationale?: string },
>(
  decisionCase: T,
  calibration: DecisionCalibration | null | undefined
): T & { rawConfidence: number; confidenceCalibration: CaseConfidenceCalibration } {
  const result = calibrateConfidence(decisionCase.confidence, calibration);
  const rationale =
    result.applied && typeof decisionCase.confidenceRationale === "string"
      ? `${decisionCase.confidenceRationale} Kalibrasyon: ${result.explanation}`.trim()
      : decisionCase.confidenceRationale;
  return {
    ...decisionCase,
    ...(rationale !== undefined ? { confidenceRationale: rationale } : {}),
    confidence: result.confidence,
    rawConfidence: result.rawConfidence,
    confidenceCalibration: {
      applied: result.applied,
      delta: result.delta,
      bucketKey: result.bucketKey,
      samples: result.samples,
      observedImprovedRate: result.observedImprovedRate,
      explanation: result.explanation,
    },
  };
}
