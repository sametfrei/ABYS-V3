import { NextResponse } from "next/server";
import { getSectorView } from "@/lib/sector-intel/catalog";
import { requireSession } from "../session";
import { apiErrorText } from "@/lib/api-i18n";

/** GET — tek sektör dosyası: sorunlar, sorular, ihtiyaçlar, fırsatlar, riskler, görünüm, kaynaklar, çözüm araçları. */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const { code } = await params;
  const view = getSectorView(decodeURIComponent(code));
  if (!view) return NextResponse.json({ error: await apiErrorText("api.err.sectorNotFound") }, { status: 404 });
  return NextResponse.json(view);
}
