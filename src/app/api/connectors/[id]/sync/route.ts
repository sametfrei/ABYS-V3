import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { getAdapter } from "@/lib/connectors/registry";
import {
  ConnectorSyncBusyError,
  getConnectorConfig,
  startSyncRun,
} from "@/lib/db/repos/connectors";
import { executeConnectorSync } from "@/lib/connectors/sync-execution";
import { localizedError, permissionDenied, apiErrorText, publicErrorText } from "@/lib/api-i18n";
import { sanitizeDiagnosticText } from "@/lib/server-diagnostics";

/**
 * POST /api/connectors/[id]/sync — konnektörü çalıştırır.
 * Sırlar yalnızca ortam değişkenlerinden okunur. Her çalıştırma denetim
 * kaydına ve senkron geçmişine yazılır; kısmi başarıda kayıtlar idempotent
 * olarak güncellenir, checkpoint yalnızca başarılı çalıştırmada ilerler.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return await permissionDenied("ingest_data");
  }

  const { id } = await params;
  const configRow = await getConnectorConfig(session.orgId, id);
  if (!configRow) return localizedError(req, "api.connectors.notFound", 404);
  if (!configRow.enabled) return localizedError(req, "api.connectors.disabled", 400);

  const adapter = getAdapter(configRow.connectorId);
  if (!adapter) return localizedError(req, "api.connectors.adapterNotFound", 400);
  if (configRow.config.kind === "file") {
    return NextResponse.json(
      { error: await apiErrorText("api.err.fileConnectorUsesImport") },
      { status: 400 }
    );
  }

  let runId: string;
  try {
    runId = await startSyncRun(session.orgId, configRow.id, { trigger: "manual" });
  } catch (err) {
    if (err instanceof ConnectorSyncBusyError) {
      return NextResponse.json(
        { error: await apiErrorText("api.err.syncBusy"), code: err.code, runId: err.runId },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: await publicErrorText(err, "api.err.syncStartFailed") },
      { status: 500 }
    );
  }

  try {
    const result = await executeConnectorSync({
      configRow,
      runId,
      actor: session.displayName,
      trigger: "manual",
    });
    return NextResponse.json(result);
  } catch (err) {
    // Yalnızca ingest_data (data_admin) bu yola ulaşır: maskelenmiş, tek satır, sınırlı teşhis (çalıştırma kaydıyla aynı metin).
    const diagnostic = err instanceof Error ? sanitizeDiagnosticText(err.message) : "";
    const message = diagnostic || (await apiErrorText("api.err.syncFailed"));
    return NextResponse.json({ runId, status: "failed", error: message }, { status: 502 });
  }
}
