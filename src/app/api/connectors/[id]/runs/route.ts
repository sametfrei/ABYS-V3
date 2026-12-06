import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import {
  countRecordsByEntity,
  getConnectorConfig,
  listSyncRuns,
} from "@/lib/db/repos/connectors";
import { getConnectorPromotionCounts } from "@/lib/db/repos/connector-promotion";
import { classifyConnectorError, summarizeConnectorRuns } from "@/lib/connector-run-health";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { sanitizeDiagnosticText } from "@/lib/server-diagnostics";

/** GET — konnektörün son senkron çalıştırmaları ve kanonik kayıt sayıları. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(_req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }

  const { id } = await params;
  const configRow = await getConnectorConfig(session.orgId, id);
  if (!configRow) return localizedError(_req, "api.connectors.notFound", 404);

  const [runs, records, promotion] = await Promise.all([
    listSyncRuns(session.orgId, configRow.id),
    countRecordsByEntity(session.orgId, configRow.id),
    getConnectorPromotionCounts(session.orgId, configRow.id),
  ]);

  const health = summarizeConnectorRuns(runs);
  // Hata sınıfı (failureKind) ham metinden hesaplanır; metnin kendisi yalnızca konnektör
  // operatörüne (ingest_data: data_admin) maskelenmiş ve sınırlı olarak döner. Diğer rollerde
  // alan biçimi korunur (string|null), değer null. Eski kayıtlar da okumada yeniden maskelenir.
  const canSeeDiagnostics = hasPermission(session.role, "ingest_data");
  const diagnostic = (text: string | null) => (text && canSeeDiagnostics ? sanitizeDiagnosticText(text) : null);
  return NextResponse.json({
    runs: runs.map((run) => ({ ...run, error: diagnostic(run.error) })),
    records,
    promotion,
    health: {
      ...health,
      lastErrorMessage: diagnostic(health.lastErrorMessage),
      failureKind: classifyConnectorError(health.lastErrorMessage),
    },
  });
}
