import { NACE_BY_CODE } from "@/lib/sector-intel/nace";
import { INDUSTRY_PACKS } from "./packs";
import type { IndustryPack } from "./types";

/**
 * NACE kodu → sektör paketi eşlemesi (saf, deterministik).
 *
 * Kayıtlı NACE odağı yalnızca ZAYIF bir keşif ipucudur: KPI aktivasyonu
 * tek başına NACE ile yapılmaz, veri sinyali ve gerektiğinde yönetici onayı
 * gerekir. Eşleme en özgül kodu tercih eder: "52.23" (havalimanı/hava
 * taşımacılığı destek) havacılığa, "52" lojistiğe gider; eşit özgüllükte
 * birden çok paket dönerse sonuç belirsizdir ve onay ister.
 */

function packCodeMatches(packCode: string, candidate: string): boolean {
  return candidate === packCode || candidate.startsWith(`${packCode}.`);
}

export interface NacePackMatch {
  packIds: string[];
  /** Eşleşmenin dayandığı kod (girilen kod, odak NACE sınıfı veya bölüm harfi). */
  matchedCode: string | null;
  level: "code" | "section" | "none";
  ambiguous: boolean;
}

function bestMatch(candidates: string[], packs: IndustryPack[]): { packIds: string[]; matchedCode: string | null } {
  let bestLength = 0;
  let packIds: string[] = [];
  let matchedCode: string | null = null;
  for (const pack of packs) {
    for (const packCode of pack.naceCodes ?? []) {
      const hit = candidates.find((candidate) => packCodeMatches(packCode, candidate));
      if (!hit) continue;
      if (packCode.length > bestLength) {
        bestLength = packCode.length;
        packIds = [pack.id];
        matchedCode = hit;
      } else if (packCode.length === bestLength && !packIds.includes(pack.id)) {
        packIds.push(pack.id);
      }
    }
  }
  return { packIds, matchedCode };
}

export function packsForNaceCode(code: string | null | undefined, packs: IndustryPack[] = INDUSTRY_PACKS): NacePackMatch {
  const trimmed = (code ?? "").trim();
  if (!trimmed) return { packIds: [], matchedCode: null, level: "none", ambiguous: false };
  const node = NACE_BY_CODE.get(trimmed);
  const specific = [trimmed, ...(node?.naceRefs ?? [])];
  const direct = bestMatch(specific, packs);
  if (direct.packIds.length > 0) {
    return { ...direct, level: "code", ambiguous: direct.packIds.length > 1 };
  }
  const section = node?.section ?? (/^[A-U]$/.test(trimmed) ? trimmed : null);
  if (section) {
    const bySection = bestMatch([section], packs);
    if (bySection.packIds.length > 0) {
      return { ...bySection, level: "section", ambiguous: bySection.packIds.length > 1 };
    }
  }
  return { packIds: [], matchedCode: null, level: "none", ambiguous: false };
}
