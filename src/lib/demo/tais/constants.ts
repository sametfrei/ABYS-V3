/**
 * TAIS IKF MMC demosu icin paylasilan sabitler.
 *
 * Neden ayri dosya: seed.ts ve decisions.ts birbirinin fonksiyonlarini
 * cagirir (seed.ts karar+aksiyon zincirini de kurmak icin decisions.ts'e,
 * decisions.ts referans sabitleri icin seed.ts'e ihtiyac duyardi) — bu
 * dongusel importu onlemek icin sabitler tek, notrl bir modulde tutulur.
 * seed.ts geriye donuk uyumluluk icin bunlari yeniden disa aktarir.
 */

import { createHash, timingSafeEqual } from "crypto";

export const TAIS_ORG_CODE = "tais-ikf-demo";
export const TAIS_ORG_NAME = "TAIS IKF MMC";
/** sectors.ts SectorId listesinde "Integrated Facility Management" yok — sentetik varsayim. */
export const TAIS_SECTOR_ID = "other";
export const TAIS_SEED = 20260722;
/** Demo "bugun"u — tum senaryo tarihleri buna gore hesaplanir. */
export const TAIS_REFERENCE_NOW = "2026-07-20T09:00:00.000Z";

/** TAIS demo girisi icin varsayilan hesap — bootstrap.ts bunu env degiskenleriyle gecersiz kilabilir. */
export const TAIS_DEMO_EMAIL = "ceo@tais.demo";
export const TAIS_DEMO_PASSWORD = "abys-demo-2026";

/** decisions.ts'in urettigi decision_cases.category_id degerlerinin sabit on eki (idempotency + wipe icin). */
export const TAIS_DECISION_MARKER_PREFIX = "tais-decision:";

/**
 * Demo yönetici parolası artık koddan gelmez: TAIS_DEMO_ADMIN_PASSWORD (en az 16 karakter)
 * zorunludur. Sabit değer yalnızca test ortamında (VITEST) kullanılır; böylece herkesçe
 * bilinen parolayla yeni bir demo hesabı oluşturulamaz.
 */
export function resolveTaisDemoPassword(explicit?: string): string {
  const candidate = explicit ?? process.env.TAIS_DEMO_ADMIN_PASSWORD;
  if (candidate && candidate.length >= 16) return candidate;
  if (process.env.VITEST && (!candidate || candidate === TAIS_DEMO_PASSWORD)) return TAIS_DEMO_PASSWORD;
  throw new Error("TAIS demo için TAIS_DEMO_ADMIN_PASSWORD (en az 16 karakter) ayarlanmalı; bilinen demo parolası kullanılmaz.");
}

/**
 * M8: Eski "TAIS ABYS" masaüstü kurulumlarının veri klasöründe herkesçe bilinen
 * demo parolasıyla oluşturulmuş bir yönetici hesabı kalmış olabilir. Girişte
 * gönderilen düz metin parolanın bu bilinen değer olup olmadığını sabit zamanlı
 * karşılaştırır (her iki taraf önce SHA-256 ile eşit uzunluğa indirgenir).
 * Değerin kendisi hiçbir yanıtta/logda yer almaz.
 */
export function isKnownDemoPassword(candidate: string): boolean {
  const given = createHash("sha256").update(candidate, "utf8").digest();
  const known = createHash("sha256").update(TAIS_DEMO_PASSWORD, "utf8").digest();
  return timingSafeEqual(given, known);
}
