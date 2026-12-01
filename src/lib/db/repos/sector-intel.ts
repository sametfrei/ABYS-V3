import { randomBytes } from "node:crypto";
import { getDb, migrate } from "../client";
import { recordAuditEventInTransaction } from "./audit";
import { insertOutcomeInTransaction } from "./actions";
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
  dataSource: SolutionDataSource;
  sourceName: string | null;
  rowsUsed: number;
  rowsRejected: number;
  ok: boolean;
  result: ToolResult;
  caseId: string | null;
  /** İzleme çalıştırmasıysa bağlı olduğu başlangıç çalıştırması. */
  baselineRunId: string | null;
  /** Veriyle ölçülen sonuç kaydı (outcomes.id). */
  outcomeId: string | null;
  createdBy: string;
  createdAt: string;
}

/** sample = ABYS örnek verisi; upload = kullanıcının yüklediği dosya; connected = konnektörle senkronlanmış kanonik veri. */
export type SolutionDataSource = "sample" | "upload" | "connected";

type RunRow = {
  id: string;
  tool_id: string;
  nace_code: string | null;
  problem_id: string | null;
  data_source: SolutionDataSource;
  source_name: string | null;
  rows_used: number;
  rows_rejected: number;
  ok: boolean;
  result: ToolResult;
  case_id: string | null;
  baseline_run_id: string | null;
  outcome_id: string | null;
  created_by: string;
  created_at: string | Date;
};

const RUN_COLUMNS =
  "id, tool_id, nace_code, problem_id, data_source, source_name, rows_used, rows_rejected, ok, result, case_id, baseline_run_id, outcome_id, created_by, created_at";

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
    baselineRunId: row.baseline_run_id ?? null,
    outcomeId: row.outcome_id ?? null,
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
  dataSource: SolutionDataSource;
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
    if (run.dataSource === "sample") {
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

export class SolutionOutcomeError extends Error {
  constructor(
    public readonly code:
      | "not_found"
      | "no_case"
      | "no_decision"
      | "decision_not_actionable"
      | "tool_mismatch"
      | "sample_data"
      | "before_decision"
      | "already_measured"
      | "not_measurable",
    message: string
  ) {
    super(message);
  }
}

/**
 * SONUÇ ÖLÇÜMÜ: karar vakasını doğuran başlangıç çalıştırması ile karardan
 * SONRA gerçek veriyle (yükleme/bağlı veri) yapılan izleme çalıştırmasını
 * karşılaştırır ve sonucu karar kaydına bağlar. Karar başına bir kez; dört göz
 * onayı bekleyen veya reddedilen karar ölçülmez. Tek transaction.
 */
export async function recordMeasuredSolutionOutcome(params: {
  orgId: string;
  baselineRunId: string;
  followUpRunId: string;
  actor: string;
  compare: (baseline: SolutionRun, followUp: SolutionRun) => { result: "improved" | "unchanged" | "worsened"; note: string; evidence: Record<string, unknown> };
}): Promise<{ outcomeId: string; decisionId: string; result: "improved" | "unchanged" | "worsened"; note: string }> {
  await migrate();
  return getDb().transaction(async (tx) => {
    const lock = async (id: string) => {
      const r = await tx.query<RunRow>(`SELECT ${RUN_COLUMNS} FROM solution_runs WHERE org_id = $1 AND id = $2 FOR UPDATE`, [params.orgId, id]);
      return r.rows[0] ? mapRun(r.rows[0]) : null;
    };
    const baseline = await lock(params.baselineRunId);
    const followUp = params.followUpRunId === params.baselineRunId ? null : await lock(params.followUpRunId);
    if (!baseline || !followUp) throw new SolutionOutcomeError("not_found", "Başlangıç veya izleme çalıştırması bulunamadı.");
    if (!baseline.caseId) throw new SolutionOutcomeError("no_case", "Başlangıç analizinden karar vakası oluşturulmamış.");
    if (followUp.toolId !== baseline.toolId) throw new SolutionOutcomeError("tool_mismatch", "İzleme analizi başlangıçla aynı araçla yapılmalı.");
    if (followUp.dataSource === "sample") throw new SolutionOutcomeError("sample_data", "Örnek veriyle sonuç ölçülemez; gerçek veriyle yeniden çalıştırın.");
    if (followUp.baselineRunId || followUp.caseId) throw new SolutionOutcomeError("already_measured", "Bu izleme analizi zaten başka bir ölçümde ya da vakada kullanıldı.");
    const decision = await tx.query<{ id: string; choice: string; state: string | null; created_at: string | Date }>(
      `SELECT id, choice, state, created_at FROM decision_records
        WHERE org_id = $1 AND case_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [params.orgId, baseline.caseId]
    );
    const d = decision.rows[0];
    if (!d) throw new SolutionOutcomeError("no_decision", "Bu vaka için henüz karar verilmedi; önce Karar Merkezi'nde karar verin.");
    if (!["accepted", "modified"].includes(d.choice) || (d.state ?? "approved") !== "approved") {
      throw new SolutionOutcomeError("decision_not_actionable", "Reddedilen veya onay bekleyen kararın sonucu ölçülmez.");
    }
    if (new Date(followUp.createdAt).getTime() <= new Date(d.created_at).getTime()) {
      throw new SolutionOutcomeError("before_decision", "İzleme analizi karardan sonra yapılmış olmalı.");
    }
    const existing = await tx.query<{ id: string }>("SELECT id FROM outcomes WHERE org_id = $1 AND decision_id = $2 LIMIT 1", [params.orgId, d.id]);
    if (existing.rows[0]) throw new SolutionOutcomeError("already_measured", "Bu kararın sonucu zaten kaydedildi.");
    let comparison: ReturnType<typeof params.compare>;
    try {
      comparison = params.compare(baseline, followUp);
    } catch (err) {
      throw new SolutionOutcomeError("not_measurable", err instanceof Error ? err.message : "Sonuç ölçülemedi.");
    }
    const outcomeId = await insertOutcomeInTransaction(tx, {
      orgId: params.orgId,
      decisionId: d.id,
      result: comparison.result,
      note: comparison.note,
      recordedBy: params.actor,
      auditType: "solution_outcome_measured",
    });
    await tx.query("UPDATE outcomes SET evidence = $3 WHERE org_id = $1 AND id = $2", [params.orgId, outcomeId, JSON.stringify(comparison.evidence)]);
    await tx.query(
      "UPDATE solution_runs SET baseline_run_id = $3, outcome_id = $4 WHERE org_id = $1 AND id = $2",
      [params.orgId, followUp.id, baseline.id, outcomeId]
    );
    return { outcomeId, decisionId: d.id, result: comparison.result, note: comparison.note };
  });
}

export interface MeasurableBaseline {
  runId: string;
  toolId: string;
  caseId: string;
  caseTitle: string;
  decidedAt: string;
}

/**
 * Sonucu henüz ölçülmemiş, kabul/değişiklikle onaylanmış karara bağlı başlangıç
 * çalıştırmaları (arayüzde "sonucu ölç" önerisi için). Yalnızca bu kurum.
 */
export async function listMeasurableBaselines(orgId: string): Promise<MeasurableBaseline[]> {
  await migrate();
  const r = await getDb().query<{ id: string; tool_id: string; case_id: string; title: string; decided_at: string | Date }>(
    `SELECT DISTINCT ON (r.id) r.id, r.tool_id, r.case_id, c.title, d.created_at AS decided_at
       FROM solution_runs r
       JOIN decision_cases c ON c.org_id = r.org_id AND c.id = r.case_id
       JOIN decision_records d ON d.org_id = r.org_id AND d.case_id = r.case_id
      WHERE r.org_id = $1
        AND d.choice IN ('accepted', 'modified')
        AND COALESCE(d.state, 'approved') = 'approved'
        AND NOT EXISTS (SELECT 1 FROM outcomes o WHERE o.org_id = d.org_id AND o.decision_id = d.id)
      ORDER BY r.id, d.created_at DESC
      LIMIT 50`,
    [orgId]
  );
  return r.rows.map((row) => ({ runId: row.id, toolId: row.tool_id, caseId: row.case_id, caseTitle: row.title, decidedAt: iso(row.decided_at) }));
}
