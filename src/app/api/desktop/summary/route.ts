import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { loadBusinessPulse } from "@/lib/db/repos/business-pulse";
import { loadSourceSync } from "@/lib/db/repos/sales-facts";
import { denyUnlessDesktop } from "@/lib/desktop-auth";
import { Erp12InstallError, getErp12Progress, resolveDesktopOrgId } from "@/lib/connectors/erp12-install";

export const dynamic = "force-dynamic";

/**
 * GET — masaüstü bildirimi, sessiz yedek zamanlaması ve tanı dosyası için durum.
 * Tutar veya ürün adı DÖNMEZ: bildirim kasadaki herkese görünebilir.
 * ?part=status yalnızca eşitleme durumunu okur (satış hesabı yapılmaz).
 */
export async function GET(req: NextRequest) {
  const denied = denyUnlessDesktop(req);
  if (denied) return denied;
  let orgId: string;
  try {
    orgId = await resolveDesktopOrgId();
  } catch (error) {
    if (error instanceof Erp12InstallError) return NextResponse.json({ ready: false, busy: false });
    throw error;
  }
  const runs = await getDb().query<{ name: string; status: string; started_at: string | Date; finished_at: string | Date | null; read_count: number; written_count: number; error: string | null }>(
    `SELECT c.name, s.status, s.started_at, s.finished_at, s.read_count, s.written_count, s.error
       FROM connector_sync_runs s JOIN connector_configs c ON c.id = s.config_id AND c.org_id = s.org_id
      WHERE s.org_id = $1 ORDER BY s.started_at DESC LIMIT 30`,
    [orgId]
  );
  const busy = getErp12Progress().state === "running" || runs.rows.some((r) => r.status === "running" && Date.now() - new Date(r.started_at).getTime() < 2 * 60 * 60_000);
  const status = { ready: true, busy, runs: runs.rows };
  if (req.nextUrl.searchParams.get("part") === "status") return NextResponse.json(status);
  const loaded = await loadBusinessPulse(orgId);
  const pulse = loaded?.pulse ?? null;
  return NextResponse.json(
    {
      ...status,
      sync: loaded ? await loadSourceSync(orgId, loaded.source.salesConfigId) : null,
      asOf: pulse?.asOf ?? null,
      dataAgeDays: pulse?.dataAgeDays ?? null,
      counts: pulse ? Object.fromEntries(Object.entries(pulse.totals).map(([kind, t]) => [kind, t.count])) : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
