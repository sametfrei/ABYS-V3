import { randomBytes } from "node:crypto";
import { getDb, migrate } from "../client";
import { recordAuditEventInTransaction } from "./audit";
import type { AiDecisionCase } from "@/lib/ai/provider";
import type { ToolResult } from "@/lib/sector-intel/tools";

export type FocusScale = "micro" | "small" | "medium" | "large";
export type OperatingModel = "b2b" | "b2c" | "mixed" | "public";

export interface SectorFocus {
  naceCode: string;
  scale: FocusScale;
  operatingModel: OperatingModel;
  priorities: string[];
  updatedBy: string;
  updatedAt: string;
}

function iso(v: string | Date): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

export async function getSectorFocus(orgId: string): Promise<SectorFocus | null> {
  await migrate();
  const r = await getDb().query<{
    nace_code: string;
    scale: FocusScale;
    operating_model: OperatingModel;
    priorities: string[];
    updated_by: string;
    updated_at: string | Date;
  }>("SELECT nace_code, scale, operating_model, priorities, updated_by, updated_at FROM sector_focus WHERE org_id = $1", [orgId]);
  const row = r.rows[0];
  if (!row) return null;
  return {
    naceCode: row.nace_code,
    scale: row.scale,
    operatingModel: row.operating_model,
    priorities: Array.isArray(row.priorities) ? row.priorities : [],
    updatedBy: row.updated_by,
    updatedAt: iso(row.updated_at),
  };
}

export async function saveSectorFocus(params: {
  orgId: string;
  actor: string;
  naceCode: string;
  scale: FocusScale;
  operatingModel: OperatingModel;
  priorities: string[];
}): Promise<SectorFocus> {
  await migrate();
  await getDb().transaction(async (tx) => {
    await tx.query(
      `INSERT INTO sector_focus (org_id, nace_code, scale, operating_model, priorities, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, now())
       ON CONFLICT (org_id) DO UPDATE SET
         nace_code = EXCLUDED.nace_code, scale = EXCLUDED.scale, operating_model = EXCLUDED.operating_model,
         priorities = EXCLUDED.priorities, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [params.orgId, params.naceCode, params.scale, params.operatingModel, JSON.stringify(params.priorities), params.actor]
    );
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actor,
      type: "sector_focus_updated",
      summary: `Sektör odağı güncellendi: ${params.naceCode}`,
      detail: JSON.stringify({ naceCode: params.naceCode, scale: params.scale, operatingModel: params.operatingModel, priorities: params.priorities }),
    });
  });
  return (await getSectorFocus(params.orgId))!;
}

export interface SolutionRun {
  id: string;
  toolId: string;
  naceCode: string | null;
  problemId: string | null;
  dataSource: "sample" | "upload";
  sourceName: string | null;
  rowsUsed: number;
  rowsRejected: number;
  ok: boolean;
  result: ToolResult;
  caseId: string | null;
  createdBy: string;
  createdAt: string;
}

type RunRow = {
  id: string;
  tool_id: string;
  nace_code: string | null;
  problem_id: string | null;
  data_source: "sample" | "upload";
  source_name: string | null;
  rows_used: number;
  rows_rejected: number;
  ok: boolean;
  result: ToolResult;
  case_id: string | null;
  created_by: string;
  created_at: string | Date;
};

const RUN_COLUMNS =
  "id, tool_id, nace_code, problem_id, data_source, source_name, rows_used, rows_rejected, ok, result, case_id, created_by, created_at";

function mapRun(row: RunRow): SolutionRun {
  return {
    id: row.id,
    toolId: row.tool_id,
    naceCode: row.nace_code,
    problemId: row.problem_id,
    dataSource: row.data_source,
    sourceName: row.source_name,
    rowsUsed: Number(row.rows_used),
    rowsRejected: Number(row.rows_rejected),
    ok: row.ok,
    result: row.result,
    caseId: row.case_id,
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
  };
}

export async function recordSolutionRun(params: {
  orgId: string;
  actor: string;
  toolId: string;
  naceCode: string | null;
  problemId: string | null;
  dataSource: "sample" | "upload";
  sourceName: string | null;
  result: ToolResult;
}): Promise<SolutionRun> {
  await migrate();
  const id = randomBytes(10).toString("hex");
  const r = await getDb().query<RunRow>(
    `INSERT INTO solution_runs (id, org_id, tool_id, nace_code, problem_id, data_source, source_name, rows_used, rows_rejected, ok, result, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
     RETURNING ${RUN_COLUMNS}`,
    [id, params.orgId, params.toolId, params.naceCode, params.problemId, params.dataSource, params.sourceName, params.result.rowsUsed, params.result.rowsRejected, params.result.ok, JSON.stringify(params.result), params.actor]
  );
  return mapRun(r.rows[0]);
}

export async function listSolutionRuns(orgId: string, limit = 20): Promise<SolutionRun[]> {
  await migrate();
  const r = await getDb().query<RunRow>(
    `SELECT ${RUN_COLUMNS} FROM solution_runs WHERE org_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [orgId, Math.min(100, Math.max(1, limit))]
  );
  return r.rows.map(mapRun);
}

export async function getSolutionRun(orgId: string, id: string): Promise<SolutionRun | null> {
  await migrate();
  const r = await getDb().query<RunRow>(`SELECT ${RUN_COLUMNS} FROM solution_runs WHERE org_id = $1 AND id = $2`, [orgId, id]);
  return r.rows[0] ? mapRun(r.rows[0]) : null;
}

export class SolutionCaseError extends Error {
  constructor(public readonly code: "not_found" | "sample_data" | "failed_run" | "no_recommendation", message: string) {
    super(message);
  }
}

/**
 * Kullanıcı verisiyle yapılan çözüm aracı çalıştırmasını karar vakasına
 * dönüştürür (Karar Merkezi → karar → aksiyon → sonuç ölçümü akışına girer).
 * Örnek veriyle yapılan analiz karar vakası olamaz. İdempotenttir.
 */
export async function createCaseFromSolutionRun(params: {
  orgId: string;
  runId: string;
  actor: string;
  sectorId: string;
  buildCase: (run: SolutionRun) => AiDecisionCase & { origin: Record<string, unknown> };
}): Promise<{ caseId: string; created: boolean }> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const r = await tx.query<RunRow>(`SELECT ${RUN_COLUMNS} FROM solution_runs WHERE org_id = $1 AND id = $2 FOR UPDATE`, [params.orgId, params.runId]);
    const row = r.rows[0];
    if (!row) throw new SolutionCaseError("not_found", "Çözüm aracı çalıştırması bulunamadı.");
    const run = mapRun(row);
    if (run.caseId) return { caseId: run.caseId, created: false };
    if (run.dataSource !== "upload") {
      throw new SolutionCaseError("sample_data", "Örnek veriyle yapılan analiz karar vakasına dönüştürülemez; kendi verinizi yükleyin.");
    }
    if (!run.ok) throw new SolutionCaseError("failed_run", "Başarısız analiz karar vakasına dönüştürülemez.");
    if (!run.result.recommendation) throw new SolutionCaseError("no_recommendation", "Bu analiz bir aksiyon önerisi üretmedi.");
    const decisionCase = params.buildCase(run);
    const caseId = randomBytes(8).toString("hex");
    await tx.query(
      `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, title, confidence, payload)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [caseId, params.orgId, params.sectorId, decisionCase.categoryId, decisionCase.severity, decisionCase.title, Math.round(decisionCase.confidence), JSON.stringify(decisionCase)]
    );
    await tx.query("UPDATE solution_runs SET case_id = $3 WHERE org_id = $1 AND id = $2", [params.orgId, params.runId, caseId]);
    await recordAuditEventInTransaction(tx, {
      orgId: params.orgId,
      actor: params.actor,
      type: "solution_case_created",
      summary: `Çözüm aracı sonucundan karar vakası: ${decisionCase.title}`,
      detail: JSON.stringify({ runId: run.id, toolId: run.toolId, caseId }),
    });
    return { caseId, created: true };
  });
}
