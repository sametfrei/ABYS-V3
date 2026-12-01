import { NextResponse } from "next/server";
import { listCatalog } from "@/lib/sector-intel/catalog";
import { SOURCES } from "@/lib/sector-intel/sources";
import { SOLUTION_TOOLS, describeTool } from "@/lib/sector-intel/tools";
import { getSectorFocus, listMeasurableBaselines, listSolutionRuns } from "@/lib/db/repos/sector-intel";
import { requireSession } from "./session";

/** GET — NACE sektör kataloğu, kurumun sektör odağı ve son çözüm çalıştırmaları. */
export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const [focus, runs, measurable] = await Promise.all([
    getSectorFocus(auth.session.orgId),
    listSolutionRuns(auth.session.orgId, 10),
    listMeasurableBaselines(auth.session.orgId),
  ]);
  return NextResponse.json({
    catalog: listCatalog(),
    focus,
    recentRuns: runs.map((r) => ({ id: r.id, toolId: r.toolId, naceCode: r.naceCode, dataSource: r.dataSource, ok: r.ok, caseId: r.caseId, createdAt: r.createdAt })),
    measurableBaselines: measurable,
    tools: SOLUTION_TOOLS.map(describeTool),
    sourceCount: SOURCES.length,
  });
}
