import { NextResponse } from "next/server";
import { getOrgScenarios } from "@/lib/external/scenarios";
import { requireSession } from "../../sector-intel/session";

/** GET — sektör etki senaryoları (nitel; kanıt yoksa sonuç üretilmez; sayısal tahmine girmez). */
export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  try {
    return NextResponse.json({ scenarios: await getOrgScenarios(auth.session.orgId), numericForecastAffected: false });
  } catch {
    return NextResponse.json({ scenarios: [], numericForecastAffected: false, note: "Senaryolar şu an hesaplanamadı." });
  }
}
