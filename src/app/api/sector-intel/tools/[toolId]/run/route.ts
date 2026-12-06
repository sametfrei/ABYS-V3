import { NextResponse } from "next/server";
import { FILE_MAX_BYTES, parseUploadedRows } from "@/lib/connectors/file-adapter";
import { resolveDossier } from "@/lib/sector-intel/catalog";
import { getTool, type Row } from "@/lib/sector-intel/tools";
import { recordSolutionRun, type SolutionDataSource } from "@/lib/db/repos/sector-intel";
import { buildConnectedRows, CONNECTED_REQUIREMENTS, supportsConnectedData, withDatasetEvidence, type ConnectedDataset } from "@/lib/sector-intel/connected-data";
import { checkOrgRate } from "@/lib/rate-limit";
import { requireSession } from "../../../session";
import { apiErrorText, rateLimitText } from "@/lib/api-i18n";

const MAX_ROWS = 20_000;
/** Kurum başına dakikada en fazla çalıştırma (5 MB dosya ayrıştırma CPU koruması). */
const RUNS_PER_MINUTE = 30;

/**
 * POST — çözüm aracını çalıştırır.
 * - JSON `{ source: "sample", naceCode?, problemId? }`: açıkça etiketli örnek veriyle.
 * - multipart `file` (CSV/TSV/XLSX/XLS/JSON) + `naceCode`, `problemId`: kullanıcı verisiyle.
 * - JSON `{ source: "connected", naceCode?, problemId? }`: konnektörle senkronlanmış kanonik
 *   veriyle (yalnızca bu kurumun kayıtları; desteklenen araçlar connected-data.ts'te).
 * Sonuç kurum adına kaydedilir; örnek veri sonucu karar vakasına dönüştürülemez.
 */
export async function POST(req: Request, { params }: { params: Promise<{ toolId: string }> }) {
  const auth = await requireSession(["run_analysis", "ingest_data"]);
  if (auth.error) return auth.error;
  const rate = checkOrgRate(auth.session.orgId, "sector-tool-run", RUNS_PER_MINUTE);
  if (!rate.allowed) {
    return NextResponse.json({ error: await rateLimitText(rate) }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } });
  }
  const { toolId } = await params;
  const tool = getTool(toolId);
  if (!tool) return NextResponse.json({ error: await apiErrorText("api.err.solutionToolNotFound") }, { status: 404 });

  let rows: Row[];
  let dataSource: SolutionDataSource;
  let dataset: ConnectedDataset | null = null;
  let sourceName: string | null;
  let naceCode: string | null = null;
  let problemId: string | null = null;
  const contentType = req.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    if (Number(req.headers.get("content-length") ?? 0) > FILE_MAX_BYTES + 64 * 1024) {
      return NextResponse.json({ error: await apiErrorText("api.err.file5mbLimit") }, { status: 413 });
    }
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: await apiErrorText("api.err.multipartUnreadable") }, { status: 400 });
    }
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: await apiErrorText("api.err.fileFieldExpected") }, { status: 400 });
    if (file.size > FILE_MAX_BYTES) return NextResponse.json({ error: await apiErrorText("api.err.file5mbLimit") }, { status: 413 });
    try {
      rows = parseUploadedRows(Buffer.from(await file.arrayBuffer()), file.type || "", file.name).rows;
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : await apiErrorText("api.err.fileParseFailed") }, { status: 400 });
    }
    dataSource = "upload";
    sourceName = file.name.slice(0, 200);
    naceCode = typeof form.get("naceCode") === "string" ? String(form.get("naceCode")) : null;
    problemId = typeof form.get("problemId") === "string" ? String(form.get("problemId")) : null;
  } else {
    const body = (await req.json().catch(() => null)) as { source?: unknown; naceCode?: unknown; problemId?: unknown } | null;
    if (!body || (body.source !== "sample" && body.source !== "connected")) {
      return NextResponse.json({ error: await apiErrorText("api.err.toolSourceRequired") }, { status: 400 });
    }
    if (body.source === "connected") {
      if (!supportsConnectedData(tool.id)) {
        return NextResponse.json({ error: await apiErrorText("api.err.toolConnectedUnsupported"), code: "connected_unsupported" }, { status: 400 });
      }
      dataset = await buildConnectedRows(auth.session.orgId, tool.id);
      if (!dataset || dataset.rows.length === 0) {
        return NextResponse.json({
          error: await apiErrorText("api.err.toolConnectedNoRecords", { value: CONNECTED_REQUIREMENTS[tool.id].description }),
          code: "connected_no_data",
        }, { status: 422 });
      }
      rows = dataset.rows;
      dataSource = "connected";
      sourceName = dataset.sourceName;
    } else {
      rows = tool.sampleRows();
      dataSource = "sample";
      sourceName = "ABYS örnek verisi (gerçek işletme verisi değildir)";
    }
    naceCode = typeof body.naceCode === "string" ? body.naceCode : null;
    problemId = typeof body.problemId === "string" ? body.problemId : null;
  }

  if (rows.length === 0) return NextResponse.json({ error: await apiErrorText("api.err.noDataRows") }, { status: 400 });
  if (rows.length > MAX_ROWS) return NextResponse.json({ error: await apiErrorText("api.err.maxProcessedRows", { value: MAX_ROWS }) }, { status: 400 });
  if (naceCode !== null && !resolveDossier(naceCode)) naceCode = null;
  if (problemId !== null && (problemId.length > 60 || !naceCode || !resolveDossier(naceCode)?.dossier.problems.some((p) => p.id === problemId))) problemId = null;

  // Örnek veri, aynı sonucu her zaman üretmesi için sabit tarihe göre değerlendirilir.
  const computed = tool.run(rows, dataSource === "sample" ? { asOf: "2026-12-01" } : undefined);
  // Bağlı veri dönüşüm notları ve kur kanıtı (kaynak, bülten tarihleri, kurlar) sonucun parçasıdır.
  const result = dataset ? withDatasetEvidence(computed, dataset) : computed;
  const run = await recordSolutionRun({
    orgId: auth.session.orgId,
    actor: auth.session.displayName,
    toolId: tool.id,
    naceCode,
    problemId,
    dataSource,
    sourceName,
    result,
  });
  return NextResponse.json({ run, canCreateCase: dataSource !== "sample" && result.ok && result.recommendation !== null }, { status: result.ok ? 200 : 422 });
}
