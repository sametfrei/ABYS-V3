import { NextResponse } from "next/server";
import { createCaseFromSolutionRun, getSolutionRun, SolutionCaseError } from "@/lib/db/repos/sector-intel";
import { buildSolutionCase, productSectorFor } from "@/lib/sector-intel/solution-case";
import { requireSession } from "../../../session";
import { getConfidenceCalibration } from "@/lib/db/repos/decision-ledger";
import { apiErrorText, publicErrorText } from "@/lib/api-i18n";

/**
 * POST — kullanıcı verisiyle yapılan çözüm analizini karar vakasına çevirir.
 * Vaka Karar Merkezi'ne düşer; karar → aksiyon (sorumlu, vade) → sonuç ölçümü
 * mevcut yönetişimli akışla yürür. İdempotent.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSession(["run_analysis"]);
  if (auth.error) return auth.error;
  const session = auth.session;
  const { id } = await params;
  const run = await getSolutionRun(auth.session.orgId, id);
  if (!run) return NextResponse.json({ error: await apiErrorText("api.err.solutionRunNotFound") }, { status: 404 });
  // P1: güven, kurumun ölçülmüş karar sonuçlarıyla kalibre edilir (yetersiz örnekte uygulanmaz).
  const calibration = await getConfidenceCalibration(auth.session.orgId);
  try {
    const out = await createCaseFromSolutionRun({
      orgId: auth.session.orgId,
      runId: id,
      actor: auth.session.displayName,
      // Karar Merkezi vakaları kurumun sektörüne göre listeler; vaka kurum
      // sektörüyle kaydedilir (NACE kökeni payload.origin.naceCode'da kalır).
      sectorId: session.sectorId || productSectorFor(run.naceCode),
      buildCase: (r) => buildSolutionCase(r, calibration),
    });
    return NextResponse.json(out, { status: out.created ? 201 : 200 });
  } catch (err) {
    if (err instanceof SolutionCaseError) {
      return NextResponse.json({ error: await publicErrorText(err, "api.err.solutionCaseFailed"), code: err.code }, { status: err.code === "not_found" ? 404 : 409 });
    }
    throw err;
  }
}
