import type { AiDecisionCase } from "@/lib/ai/provider";
import type { SolutionRun } from "@/lib/db/repos/sector-intel";
import type { DecisionCalibration } from "@/lib/decision-calibration";
import { computeConfidence } from "@/lib/intelligence/confidence";
import { resolveDossier } from "./catalog";
import { SOURCE_BY_ID } from "./sources";
import { getTool } from "./tools";

/**
 * Çözüm aracı sonucunu deterministik olarak karar vakasına çevirir.
 * Sayılar yalnızca araç hesaplamasından gelir; kullanıcı verisi kanıtı
 * "verified", sektörel kaynak bağlamı da kaynaklıysa "verified" işaretlenir.
 */
export function buildSolutionCase(run: SolutionRun, calibration: DecisionCalibration | null = null): AiDecisionCase & { origin: Record<string, unknown> } {
  const tool = getTool(run.toolId);
  const result = run.result;
  const rec = result.recommendation!;
  const severityRank = { critical: 0, warning: 1, info: 2 } as const;
  const top = [...result.findings].sort((a, b) => severityRank[a.severity] - severityRank[b.severity])[0];
  const severity = top?.severity === "critical" ? "critical" : top?.severity === "warning" ? "warning" : "info";

  const resolved = run.naceCode ? resolveDossier(run.naceCode) : null;
  const problem = resolved?.dossier.problems.find((p) => p.id === run.problemId) ?? null;
  const sectorSources = (problem?.sourceIds ?? []).map((id) => SOURCE_BY_ID.get(id)).filter((s) => s !== undefined);

  const evidence: AiDecisionCase["evidence"] = [
    ...result.findings.slice(0, 4).map((f) => ({
      source: `${tool?.name ?? run.toolId} — ${run.sourceName ?? "yüklenen veri"} (${result.rowsUsed} satır)`,
      fact: `${f.title}. ${f.detail}`,
      reliability: "verified" as const,
    })),
    ...sectorSources.map((s) => ({
      source: `${s.publisher}: ${s.name} (${s.publishedAt})`,
      fact: `Sektörel bağlam: ${s.proves}`,
      reliability: "verified" as const,
    })),
  ];

  // Örnek (sample) veri şirketin verisi değildir: yalnızca sektör düzeyi kanıt sayılır.
  const ownData = run.dataSource !== "sample";
  const metricsPresent = result.metrics.filter((m) => m.value !== null).length;
  const confidence = computeConfidence({
    evidence: [
      ...result.findings.slice(0, 4).map(() => ({ reliability: "verified" as const, scope: ownData ? ("organization" as const) : ("sector" as const) })),
      ...sectorSources.map(() => ({ reliability: "verified" as const, scope: "sector" as const })),
    ],
    coverage: { requiredKpis: result.metrics.length, presentKpis: metricsPresent, rowsUsed: result.rowsUsed, rowsRejected: result.rowsRejected },
    calibration,
  });

  const metricsLine = result.metrics
    .filter((m) => m.value !== null)
    .map((m) => `${m.label}: ${typeof m.value === "number" ? m.value.toLocaleString("tr-TR") : m.value}${m.unit ? ` ${m.unit}` : ""}`)
    .join(" · ");

  return {
    categoryId: `sector_solution:${run.toolId}`,
    categoryLabel: tool?.name ?? run.toolId,
    severity,
    title: rec.title,
    businessImpact: result.financialImpact
      ? `${result.financialImpact.label}: ${result.financialImpact.value.toLocaleString("tr-TR")} ${result.financialImpact.unit}. ${metricsLine}`
      : metricsLine || "Ekonomik etki bu veriden hesaplanamadı.",
    confidence: confidence.score,
    confidenceRationale:
      `${confidence.rationale.join(" ")} Güven kanıt/veri gücünü gösterir; doğruluk garantisi veya nedensellik iddiası değildir.`,
    evidence,
    assumptions: [
      `Yöntem: ${result.method}`,
      "Yüklenen verinin kaynak sistemdeki güncel durumu yansıttığı varsayıldı.",
      ...(problem ? [`Sektörel sorun: ${problem.text} (kanıt düzeyi: ${problem.evidence}).`] : []),
    ],
    historicalComparison: "Bu ilk ölçümdür; aksiyon sonrası aynı araç aynı veri yapısıyla yeniden çalıştırılarak karşılaştırılmalı.",
    counterfactual: {
      narrative: "Aksiyon alınmazsa tespit edilen durumun sürmesi beklenir; etkinin büyüklüğü sonraki ölçümle doğrulanmalıdır.",
      projectedImpact: result.financialImpact ? `${result.financialImpact.label}: ${result.financialImpact.value.toLocaleString("tr-TR")} ${result.financialImpact.unit} risk altında kalır.` : "Ölçülmedi.",
      timeHorizon: `${rec.dueInDays} gün`,
    },
    options: [
      {
        rank: 1,
        title: rec.title,
        detail: rec.detail,
        feasible: true,
        feasibilityNote: `Sorumlu: ${rec.ownerRole}; hedef süre ${rec.dueInDays} gün.`,
        tradeoffs: "Uygulama için sorumlu ekipten zaman ayrılması gerekir.",
        expectedOutcome: rec.target ?? `Başarı ölçütü: ${rec.successKpi}`,
      },
      {
        rank: 2,
        title: "Şimdilik izle, bir sonraki dönemde yeniden ölç",
        detail: `Aynı aracı bir sonraki dönem verisiyle yeniden çalıştırıp ${rec.successKpi} değişimini karşılaştır.`,
        feasible: true,
        feasibilityNote: "Ek kaynak gerektirmez.",
        tradeoffs: "Sorun büyürse müdahale gecikir.",
        expectedOutcome: "Eğilimin kalıcı olup olmadığı netleşir.",
      },
    ],
    recommendedOptionRank: 1,
    origin: {
      kind: "sector_solution",
      runId: run.id,
      toolId: run.toolId,
      naceCode: run.naceCode,
      problemId: run.problemId,
      successKpi: rec.successKpi,
      ownerRole: rec.ownerRole,
      dueInDays: rec.dueInDays,
      sourceIds: problem?.sourceIds ?? [],
    },
  };
}

/** NACE bölümünden ABYS ürün sektör kimliğine (decision_cases.sector_id) eşleme. */
export function productSectorFor(naceCode: string | null): string {
  if (!naceCode) return "other";
  const section = resolveDossier(naceCode)?.node.section;
  switch (section) {
    case "A": return "agri";
    case "C": return "manufacturing";
    case "D": return "energy";
    case "G": return "retail";
    case "H": return naceCode === "51" ? "aviation" : "logistics";
    case "K": return "finance";
    case "Q": return "health";
    default: return "other";
  }
}
