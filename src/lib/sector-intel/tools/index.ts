import type { SolutionTool } from "./framework";
import { inventoryHealthTool } from "./inventory";
import { receivablesRiskTool } from "./receivables";
import { supplierConcentrationTool } from "./supplier";
import { customerChurnTool } from "./churn";
import { productProfitabilityTool } from "./profitability";
import {
  capacityUtilizationTool,
  deliveryReliabilityTool,
  demandForecastTool,
  productionEfficiencyTool,
} from "./operations";
import { assetReliabilityTool, costPassThroughTool, projectVarianceTool, workforceTurnoverTool } from "./projects";
import { CONNECTED_REQUIREMENTS, supportsConnectedData } from "../connected-data";
import { cashFlowRunwayTool, metricAnomalyTool, shiftCoverageTool, waterBalanceTool } from "./planning";

export const SOLUTION_TOOLS: SolutionTool[] = [
  inventoryHealthTool,
  receivablesRiskTool,
  supplierConcentrationTool,
  customerChurnTool,
  productProfitabilityTool,
  productionEfficiencyTool,
  capacityUtilizationTool,
  deliveryReliabilityTool,
  demandForecastTool,
  projectVarianceTool,
  workforceTurnoverTool,
  costPassThroughTool,
  assetReliabilityTool,
  cashFlowRunwayTool,
  shiftCoverageTool,
  metricAnomalyTool,
  waterBalanceTool,
];

export const TOOL_BY_ID = new Map(SOLUTION_TOOLS.map((t) => [t.id, t]));

export function getTool(id: string): SolutionTool | undefined {
  return TOOL_BY_ID.get(id);
}

/** API/arayüz için araç tanımı (çalıştırılabilir fonksiyonlar hariç). */
export function describeTool(tool: SolutionTool) {
  return {
    id: tool.id,
    name: tool.name,
    problem: tool.problem,
    method: tool.method,
    successKpi: tool.successKpi,
    outcomeMetric: tool.outcomeMetric,
    /** Konnektörle senkronlanmış kanonik veriden çalışabiliyorsa gereken varlıklar. */
    connected: supportsConnectedData(tool.id) ? CONNECTED_REQUIREMENTS[tool.id] : null,
    columns: tool.columns,
    /** Örnek CSV indirme için (gerçek işletme verisi değildir). */
    sample: tool.sampleRows(),
  };
}

export type { SolutionTool, ToolResult, Row } from "./framework";
