import { NextRequest, NextResponse } from "next/server";
import { getOrgExposure, normalizeExposure, OSV_ECOSYSTEMS, saveOrgExposure } from "@/lib/db/repos/external-exposure";
import { SECTORS } from "@/lib/external/sectors";
import { requireSession } from "../../sector-intel/session";
import { apiErrorText } from "@/lib/api-i18n";

/** GET — kurumun beyan ettiği maruziyet profili (yalnızca bu kurum). */
export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  return NextResponse.json({ exposure: await getOrgExposure(auth.session.orgId), sectors: SECTORS.map((s) => ({ id: s.id, label: s.labelTr })), ecosystems: OSV_ECOSYSTEMS });
}

/** PUT — maruziyet profili (ingest_data). org_id oturumdan; gövdedeki org alanları yok sayılır. */
export async function PUT(req: NextRequest) {
  const auth = await requireSession(["ingest_data"]);
  if (auth.error) return auth.error;
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > 64_000) return NextResponse.json({ error: await apiErrorText("api.err.bodyTooLarge") }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: await apiErrorText("api.err.invalidJson") }, { status: 400 });
  }
  const n = normalizeExposure(body);
  if (!n.ok) return NextResponse.json({ error: await apiErrorText("api.err.exposureInvalid"), details: n.errors }, { status: 400 });
  if (n.exposure.extraSectors.some((s) => !SECTORS.some((x) => x.id === s))) return NextResponse.json({ error: await apiErrorText("api.err.unknownSectorId") }, { status: 400 });
  await saveOrgExposure(auth.session.orgId, n.exposure, auth.session.displayName);
  return NextResponse.json({ exposure: await getOrgExposure(auth.session.orgId) });
}
