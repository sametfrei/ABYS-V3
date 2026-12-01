import { NextResponse } from "next/server";
import { getSectorView } from "@/lib/sector-intel/catalog";
import { requireSession } from "../session";

/** GET — tek sektör dosyası: sorunlar, sorular, ihtiyaçlar, fırsatlar, riskler, görünüm, kaynaklar, çözüm araçları. */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const { code } = await params;
  const view = getSectorView(decodeURIComponent(code));
  if (!view) return NextResponse.json({ error: "Sektör bulunamadı." }, { status: 404 });
  return NextResponse.json(view);
}
