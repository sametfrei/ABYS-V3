import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied, apiErrorText } from "@/lib/api-i18n";
import { FILE_MAX_BYTES, parseUploadedRows } from "@/lib/connectors/file-adapter";
import { executeConnectorSync } from "@/lib/connectors/sync-execution";
import { ConnectorSyncBusyError, getConnectorConfig, startSyncRun } from "@/lib/db/repos/connectors";

/**
 * POST /api/connectors/[id]/import — dosya konnektörüne CSV / TSV / XLSX /
 * XLS / JSON yükler (multipart, alan adı `file`).
 *
 * Diğer konnektörlerle AYNI yürütme hattı: senkron çalıştırma kaydı →
 * eşleme + sözleşme doğrulaması → reddedilenler karantinaya → geçerliler
 * idempotent kanonik kayda → KPI/olay promosyonu → KPI zekâ hattı → denetim.
 * Aynı dosyanın tekrar yüklenmesi kayıtları çoğaltmaz.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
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
  if (configRow.config.kind !== "file") {
    return NextResponse.json(
      { error: await apiErrorText("api.err.connectorNotFileImport") },
      { status: 400 }
    );
  }

  if (Number(req.headers.get("content-length") ?? 0) > FILE_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: await apiErrorText("api.err.file5mbLimit") }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: await apiErrorText("api.err.multipartExpected") }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: await apiErrorText("api.err.fileFieldExpected") }, { status: 400 });
  }
  if (file.size === 0) return NextResponse.json({ error: await apiErrorText("api.err.fileEmpty") }, { status: 400 });
  if (file.size > FILE_MAX_BYTES) {
    return NextResponse.json({ error: await apiErrorText("api.err.file5mbLimit") }, { status: 413 });
  }

  let rows: Record<string, unknown>[];
  let format: string;
  try {
    const parsed = parseUploadedRows(Buffer.from(await file.arrayBuffer()), file.type || "", file.name);
    rows = parsed.rows;
    format = parsed.format;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : await apiErrorText("api.err.fileParseFailed") },
      { status: 400 }
    );
  }
  if (rows.length === 0) {
    return NextResponse.json({ error: await apiErrorText("api.err.fileNoRows") }, { status: 400 });
  }

  let runId: string;
  try {
    runId = await startSyncRun(session.orgId, configRow.id, { trigger: "manual" });
  } catch (err) {
    if (err instanceof ConnectorSyncBusyError) {
      return NextResponse.json({ error: err.message, code: err.code, runId: err.runId }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : await apiErrorText("api.err.importStartFailed") },
      { status: 500 }
    );
  }

  try {
    const result = await executeConnectorSync({
      configRow,
      runId,
      actor: session.displayName,
      trigger: "manual",
      inlineRows: rows,
    });
    return NextResponse.json({ ...result, source: { fileName: file.name, format, rows: rows.length } });
  } catch (err) {
    const message = err instanceof Error ? err.message : await apiErrorText("api.err.importFailed");
    return NextResponse.json({ runId, status: "failed", error: message }, { status: 422 });
  }
}
