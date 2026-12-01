import { NextResponse } from "next/server";
import { listProviderObservations } from "@/lib/db/repos/external-context";
import { SOURCE_LICENSES } from "@/lib/external/types";
import { requireSession } from "../../sector-intel/session";

/** GET — saklanan hava gözlemleri (önbellek okuması). Dış API çağrısı YAPMAZ; bayat veri işaretlenir. */
export async function GET() {
  const auth = await requireSession(["view_decisions"]);
  if (auth.error) return auth.error;
  const rows = await listProviderObservations(auth.session.orgId, [SOURCE_LICENSES.weatherapi.provider], 60);
  const now = Date.now();
  const items = rows.map((r) => ({
    id: r.id, topic: r.topic, location: r.geography, summary: r.summary, observedAt: r.observedAt, publishedAt: r.publishedAt, retrievedAt: r.retrievedAt, validTo: r.validTo,
    stale: r.validTo ? Date.parse(r.validTo) < now : now - Date.parse(r.retrievedAt) > 24 * 3_600_000,
    kind: r.payload.kind ?? null, evidenceLevel: r.payload.evidenceLevel ?? "forecast", reviewStatus: r.reviewStatus,
    attributionText: r.attributionText, sourceUri: r.sourceObservationUri,
  }));
  return NextResponse.json({
    items,
    notice: "Bu bir hava TAHMİNİDİR; tek başına iş güvenliği veya operasyonel güvenlik kararı kaynağı olamaz. Resmî meteoroloji uyarılarıyla birlikte değerlendirin.",
  });
}
