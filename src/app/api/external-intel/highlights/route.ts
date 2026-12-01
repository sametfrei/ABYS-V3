import { NextRequest, NextResponse } from "next/server";
import { getExternalHighlights } from "@/lib/external/highlights";
import { requireSession } from "../../sector-intel/session";

/** GET — en fazla 5 dış gelişme. Yalnızca depolanmış gözlemleri okur; dış API ÇAĞRISI YAPMAZ. */
export async function GET(req: NextRequest) {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const limit = Number(req.nextUrl.searchParams.get("limit") ?? "5") || 5;
  try {
    return NextResponse.json(await getExternalHighlights(auth.session.orgId, { limit }));
  } catch {
    return NextResponse.json({ items: [], totalCandidates: 0, generatedAt: new Date().toISOString(), note: "Dış gelişmeler şu an okunamadı; karar akışı etkilenmez." });
  }
}
