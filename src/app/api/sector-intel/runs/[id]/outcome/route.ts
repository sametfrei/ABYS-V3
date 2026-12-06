import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { recordMeasuredSolutionOutcome, SolutionOutcomeError } from "@/lib/db/repos/sector-intel";
import { compareOutcome, describeOutcome } from "@/lib/sector-intel/outcome";
import { getTool } from "@/lib/sector-intel/tools";
import { requireSession } from "../../../session";
import { publicErrorText } from "@/lib/api-i18n";

const schema = z.object({ followUpRunId: z.string().trim().min(1).max(60) });

/**
 * POST — SONUÇ ÖLÇÜMÜ. `[id]` karar vakasını doğuran başlangıç çalıştırması,
 * `followUpRunId` karardan sonra gerçek veriyle yapılan izleme çalıştırmasıdır.
 * Aracın birincil metriği yönüne göre karşılaştırılır; sonuç karar kaydına
 * (outcomes) kanıtıyla bağlanır ve Kurumsal Hafıza/Karar Defteri'ne akar.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSession(["run_analysis"]);
  if (auth.error) return auth.error;
  const parsed = await parseBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const { id } = await params;
  try {
    const out = await recordMeasuredSolutionOutcome({
      orgId: auth.session.orgId,
      baselineRunId: id,
      followUpRunId: parsed.data.followUpRunId,
      actor: auth.session.displayName,
      compare: (baseline, followUp) => {
        const tool = getTool(baseline.toolId);
        if (!tool) throw new Error("Araç bulunamadı.");
        const c = compareOutcome(tool, baseline.result, followUp.result);
        return {
          result: c.result,
          note: describeOutcome(c, { baselineAt: baseline.createdAt, followUpAt: followUp.createdAt, followUpSource: followUp.sourceName ?? followUp.dataSource }),
          evidence: { kind: "solution_run_comparison", toolId: tool.id, baselineRunId: baseline.id, followUpRunId: followUp.id, ...c },
        };
      },
    });
    return NextResponse.json(out, { status: 201 });
  } catch (err) {
    if (err instanceof SolutionOutcomeError) {
      const status = err.code === "not_found" ? 404 : err.code === "already_measured" ? 409 : 422;
      return NextResponse.json({ error: await publicErrorText(err, "api.err.outcomeMeasureFailed"), code: err.code }, { status });
    }
    throw err;
  }
}
