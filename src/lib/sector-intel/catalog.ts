import { NACE_BY_CODE, NACE_NODES, childrenOf } from "./nace";
import { SECTION_DOSSIERS } from "./dossiers-sections";
import { SUBSECTOR_DOSSIERS } from "./dossiers-subsectors";
import { SOURCE_BY_ID, sourceFreshness } from "./sources";
import { TOOL_BY_ID, describeTool } from "./tools";
import type { Finding, NaceNode, SectorDossier, SourceRef } from "./types";

const SECTION_BY_CODE = new Map(SECTION_DOSSIERS.map((d) => [d.code, d]));
const SUB_BY_CODE = new Map(SUBSECTOR_DOSSIERS.map((d) => [d.code, d]));

/** Benzer yapıdaki bölümler aynı alt sektör dosyasını paylaşır. */
const ALIASES: Record<string, string> = {
  "14": "13",
  "15": "13",
  "otomotiv-yan-sanayi": "29",
  turizm: "I",
  "55": "I",
  "11": "10",
  biyoteknoloji: "21",
  "58": "medya-reklam",
  "59": "medya-reklam",
  "60": "medya-reklam",
  "73": "medya-reklam",
  "ik-ise-alim": "78",
};

export interface ResolvedDossier {
  node: NaceNode;
  dossier: SectorDossier;
  /** Dosya bu düğüme mi özgü, yoksa bölüm/benzer alt sektörden mi devralındı? */
  scope: "specific" | "shared" | "section";
  scopeFrom: NaceNode | undefined;
}

export function resolveDossier(code: string): ResolvedDossier | null {
  const node = NACE_BY_CODE.get(code);
  if (!node) return null;
  const own = SUB_BY_CODE.get(code) ?? (node.level === "section" ? SECTION_BY_CODE.get(code) : undefined);
  if (own) return { node, dossier: own, scope: "specific", scopeFrom: node };
  const alias = ALIASES[code];
  if (alias) {
    const shared = SUB_BY_CODE.get(alias) ?? SECTION_BY_CODE.get(alias);
    if (shared) return { node, dossier: shared, scope: "shared", scopeFrom: NACE_BY_CODE.get(alias) };
  }
  const section = SECTION_BY_CODE.get(node.section);
  if (!section) return null;
  // Tek alt bölümlü bölümlerde (D→35, L→68, O→84, P→85, U→99) bölüm dosyası
  // tam olarak o alt bölümün dosyasıdır.
  const divisions = NACE_NODES.filter((n) => n.section === node.section && n.level === "division");
  if (node.level === "division" && divisions.length === 1) {
    return { node, dossier: section, scope: "specific", scopeFrom: node };
  }
  return { node, dossier: section, scope: "section", scopeFrom: NACE_BY_CODE.get(node.section) };
}

function collectFindings(d: SectorDossier): Finding[] {
  return [...d.problems, ...d.questions, ...d.unmetNeeds, ...d.opportunities, ...d.risks, ...d.outlook];
}

/** Dosyada atıf yapılan kaynaklar, güncellik durumuyla. */
export function dossierSources(d: SectorDossier, now: Date = new Date()): (SourceRef & { freshness: ReturnType<typeof sourceFreshness> })[] {
  const ids = new Set(collectFindings(d).flatMap((f) => f.sourceIds ?? []));
  return [...ids]
    .map((id) => SOURCE_BY_ID.get(id))
    .filter((s): s is SourceRef => Boolean(s))
    .sort((a, b) => a.tier - b.tier || b.publishedAt.localeCompare(a.publishedAt))
    .map((s) => ({ ...s, freshness: sourceFreshness(s.publishedAt, now) }));
}

export function evidenceCounts(d: SectorDossier) {
  const all = collectFindings(d);
  return {
    verified: all.filter((f) => f.evidence === "verified").length,
    inference: all.filter((f) => f.evidence === "inference").length,
    hypothesis: all.filter((f) => f.evidence === "hypothesis").length,
  };
}

/** Katalog listesi: her düğüm için dosya kapsamı ve kanıt özeti. */
export function listCatalog() {
  return NACE_NODES.map((node) => {
    const resolved = resolveDossier(node.code);
    return {
      code: node.code,
      section: node.section,
      level: node.level,
      nameTr: node.nameTr,
      nameEn: node.nameEn,
      naceRefs: node.naceRefs ?? null,
      searchAliases: node.searchAliases ?? [],
      scope: resolved?.scope ?? null,
      problemCount: resolved?.dossier.problems.length ?? 0,
      evidence: resolved ? evidenceCounts(resolved.dossier) : { verified: 0, inference: 0, hypothesis: 0 },
    };
  });
}

/** Tek sektörün tam görünümü (API yanıtı). */
export function getSectorView(code: string, now: Date = new Date()) {
  const resolved = resolveDossier(code);
  if (!resolved) return null;
  const { node, dossier, scope, scopeFrom } = resolved;
  const toolIds = new Set([...dossier.problems.flatMap((p) => p.toolIds), ...dossier.questions.flatMap((q) => q.toolIds ?? [])]);
  return {
    node,
    scope,
    scopeFrom: scopeFrom ? { code: scopeFrom.code, nameTr: scopeFrom.nameTr } : null,
    children: node.level === "section" ? childrenOf(node.code).map((c) => ({ code: c.code, nameTr: c.nameTr, level: c.level })) : [],
    dossier,
    evidence: evidenceCounts(dossier),
    sources: dossierSources(dossier, now),
    tools: [...toolIds].map((id) => TOOL_BY_ID.get(id)).filter((t) => t !== undefined).map(describeTool),
  };
}
