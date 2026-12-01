import { NextResponse } from "next/server";
import { getExternalStatus } from "@/lib/external/status";
import { listRuns } from "@/lib/db/repos/external-settings";
import { requireSession } from "../../sector-intel/session";

/** GET — sağlayıcı durumu (yalnızca oturumdaki kurum). Anahtar DEĞERİ asla dönmez; yalnızca var/yok bilgisi. */
export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const providers = await getExternalStatus(auth.session.orgId);
  const runs = await listRuns(auth.session.orgId, 15);
  return NextResponse.json({ providers, runs, externalDataOptional: true });
}
