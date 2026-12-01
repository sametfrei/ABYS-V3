import type { EvidenceLevel, Finding, OutlookItem, ProblemCategory, SectorProblem } from "./types";

/** Kaynaklı bulgu: kaynak kimlikleri zorunlu. */
export const V = (id: string, text: string, ...sourceIds: string[]): Finding => ({ id, text, evidence: "verified", sourceIds });
/** Analitik çıkarım. */
export const I = (id: string, text: string): Finding => ({ id, text, evidence: "inference" });
/** Doğrulanmamış hipotez. */
export const H = (id: string, text: string): Finding => ({ id, text, evidence: "hypothesis" });

export function Q(id: string, text: string, toolIds?: string[]): Finding & { toolIds?: string[] } {
  return { id, text, evidence: "inference", ...(toolIds ? { toolIds } : {}) };
}

export function P(
  id: string,
  category: ProblemCategory,
  text: string,
  evidence: { level: EvidenceLevel; sources?: string[] },
  impact: string,
  cause: string,
  toolIds: string[],
  action: string,
  successKpi: string
): SectorProblem {
  return {
    id,
    category,
    text,
    evidence: evidence.level,
    ...(evidence.sources ? { sourceIds: evidence.sources } : {}),
    impact,
    cause,
    toolIds,
    action,
    successKpi,
  };
}

export const ev = {
  v: (...sources: string[]) => ({ level: "verified" as const, sources }),
  i: { level: "inference" as const },
  h: { level: "hypothesis" as const },
};

export function O(
  id: string,
  horizon: 6 | 12 | 24,
  theme: OutlookItem["theme"],
  text: string,
  level: EvidenceLevel = "hypothesis",
  sourceIds?: string[]
): OutlookItem {
  return { id, horizon, theme, text, evidence: level, ...(sourceIds ? { sourceIds } : {}) };
}

export const K = (name: string, formula: string, why: string) => ({ name, formula, why });
