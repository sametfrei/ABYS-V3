import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied, apiErrorText, publicErrorText, localizedServerText } from "@/lib/api-i18n";
import { parseTable } from "@/lib/data/parse-table";
import {
  KPI_UPLOAD_MAX_ENTRIES,
  KPI_UPLOAD_MAX_ROWS,
  applyKpiMapping,
  suggestKpiMapping,
  validateMapping,
  type KpiColumnMapping,
  type KpiEntry,
  type KpiRowError,
} from "@/lib/data/kpi-column-mapping";
import { listKpiPoints, recordKpiValues } from "@/lib/db/repos/kpi-values";
import { withOrgLock } from "@/lib/db/org-lock";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { runKpiIntelligenceSafely } from "@/lib/connectors/kpi-intelligence";
import { runPostIngest } from "@/lib/learning/post-ingest";

export const UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
const MAX_REPORTED_ERRORS = 100;

const mappingSchema = z.object({
  format: z.enum(["long", "wide"]),
  dateColumn: z.string().min(1).max(200),
  labelColumn: z.string().min(1).max(200).optional(),
  valueColumn: z.string().min(1).max(200).optional(),
  valueColumns: z.array(z.string().min(1).max(200)).max(200).optional(),
  fixedLabel: z.string().trim().max(120).optional(),
  numberFormat: z.enum(["auto", "tr", "en"]).optional(),
});

function safeFileName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
}

/**
 * POST /api/datasets/upload — KPI zaman serisi dosyası (CSV/TSV/XLSX).
 * multipart alanları: file, mode=preview|commit (varsayılan preview),
 * mapping (JSON, yoksa başlıklardan önerilir).
 * Deterministik (AI yok). Hepsi-ya-hiç: tek satır hatası varsa 400 + satır
 * numaraları, hiçbir şey yazılmaz. Aynı etiket+zaman+değer zaten varsa atlanır
 * (aynı dosyanın tekrar yüklenmesi çoğaltmaz). org_id yalnızca oturumdan gelir.
 */
export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "edit_kpi")) {
    return await permissionDenied("edit_kpi");
  }

  if (Number(req.headers.get("content-length") ?? 0) > UPLOAD_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: await apiErrorText("api.err.file2mbLimit") }, { status: 413 });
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
  if (file.size > UPLOAD_MAX_BYTES) {
    return NextResponse.json({ error: await apiErrorText("api.err.file2mbLimit") }, { status: 413 });
  }
  const mode = form.get("mode") === "commit" ? "commit" : "preview";

  let headers: string[];
  let rows: Record<string, unknown>[];
  try {
    const table = parseTable(Buffer.from(await file.arrayBuffer()), file.type || "", file.name);
    headers = table.headers.map((h) => h.trim());
    const duplicate = headers.find((h, i) => h && headers.indexOf(h) !== i);
    if (duplicate) {
      return NextResponse.json({ error: await apiErrorText("api.err.duplicateHeaderColumn", { value: duplicate }) }, { status: 400 });
    }
    rows = table.rows
      .filter((cells) => cells.some((c) => String(c ?? "").trim() !== ""))
      .map((cells) => {
        const row: Record<string, unknown> = {};
        headers.forEach((h, i) => {
          if (h) row[h] = cells[i] === undefined || cells[i] === "" ? null : cells[i];
        });
        return row;
      });
  } catch (err) {
    return NextResponse.json(
      { error: await publicErrorText(err, "api.err.fileParseFailed") },
      { status: 400 }
    );
  }
  if (rows.length === 0) return NextResponse.json({ error: await apiErrorText("api.err.fileNoRows") }, { status: 400 });
  if (rows.length > KPI_UPLOAD_MAX_ROWS) {
    return NextResponse.json({ error: await apiErrorText("api.err.maxUploadRows", { value: KPI_UPLOAD_MAX_ROWS }) }, { status: 413 });
  }

  let mapping: KpiColumnMapping | null;
  const rawMapping = form.get("mapping");
  if (typeof rawMapping === "string" && rawMapping.trim()) {
    let json: unknown;
    try {
      json = JSON.parse(rawMapping);
    } catch {
      return NextResponse.json({ error: await apiErrorText("api.err.mappingJsonInvalid") }, { status: 400 });
    }
    const parsed = mappingSchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: await apiErrorText("api.err.mappingFormatInvalid") }, { status: 400 });
    mapping = parsed.data;
  } else {
    mapping = suggestKpiMapping(headers, rows.slice(0, 50));
    if (!mapping) {
      return NextResponse.json(
        { error: await apiErrorText("api.err.columnsNotAutoMapped"), headers },
        { status: 400 }
      );
    }
  }
  const mappingError = validateMapping(mapping, headers);
  if (mappingError) return NextResponse.json({ error: mappingError, headers, mapping }, { status: 400 });

  const result = applyKpiMapping(rows, mapping);
  const errors: KpiRowError[] = [...result.errors];

  // Dosya içi mükerrer (etiket + zaman) satırları belirsizdir: reddedilir.
  const seen = new Map<string, number>();
  const candidates: KpiEntry[] = [];
  for (const entry of result.entries) {
    const key = `${entry.label}\u0000${entry.observedAt}`;
    if (seen.has(key)) {
      errors.push({
        row: entry.row,
        column: entry.label,
        message: `Aynı KPI ve tarih için satır ${seen.get(key)} ile çakışıyor.`,
      });
      continue;
    }
    seen.set(key, entry.row);
    candidates.push(entry);
  }

  if (candidates.length + errors.length > KPI_UPLOAD_MAX_ENTRIES) {
    return NextResponse.json({ error: await apiErrorText("api.err.maxKpiPoints", { value: KPI_UPLOAD_MAX_ENTRIES }) }, { status: 413 });
  }

  // Mevcut noktalarla karşılaştır: aynı değer → atla, farklı değer → çakışma.
  let fresh: KpiEntry[] = [];
  let alreadyPresent = 0;
  const reconcile = async () => {
    fresh = [];
    alreadyPresent = 0;
    const existing = new Map<string, Map<string, number>>();
    for (const label of new Set(candidates.map((c) => c.label))) {
      const points = await listKpiPoints(session.orgId, label, 100_000);
      existing.set(label, new Map(points.map((p) => [new Date(p.observedAt).toISOString(), p.value])));
    }
    for (const entry of candidates) {
      const prior = existing.get(entry.label)?.get(entry.observedAt);
      if (prior === undefined) fresh.push(entry);
      else if (prior === entry.value) alreadyPresent += 1;
      else {
        errors.push({
          row: entry.row,
          column: entry.label,
          message: `Bu KPI ve tarih için kayıtlı farklı bir değer var (${prior}); üzerine yazılmaz.`,
        });
      }
    }
  };

  // Commit'te "var mı" kontrolü ve yazım aynı kurum kilidi altında yapılır: eşzamanlı
  // iki yükleme ikisi de "yok" görüp çift yazamaz.
  let written = 0;
  if (mode === "commit") {
    await withOrgLock(session.orgId, "kpi-upload", async () => {
      if (errors.length === 0) await reconcile();
      if (errors.length === 0 && fresh.length > 0) {
        written = await recordKpiValues(
          session.orgId,
          fresh.map((e) => ({ label: e.label, value: e.value, observedAt: e.observedAt })),
          "file_upload"
        );
      }
    });
  } else if (errors.length === 0) {
    await reconcile();
  }

  const summary = {
    rows: rows.length,
    labels: result.labels,
    entries: candidates.length,
    newEntries: fresh.length,
    alreadyPresent,
    skippedEmpty: result.skippedEmpty,
    errorCount: errors.length,
  };

  // Satır hata metinleri istemci diline çevrilir (bilinen şablonlar); satır/sütun alanları aynen kalır.
  const reportedErrors = await Promise.all(
    errors.slice(0, MAX_REPORTED_ERRORS).map(async (e) => ({ ...e, message: await localizedServerText(e.message) }))
  );

  if (mode === "preview") {
    return NextResponse.json({
      mode,
      headers,
      mapping,
      sample: rows.slice(0, 5),
      summary,
      errors: reportedErrors,
    });
  }

  if (errors.length > 0) {
    return NextResponse.json(
      {
        error: await apiErrorText("api.err.fileHasInvalidRows"),
        summary,
        errors: reportedErrors,
      },
      { status: 400 }
    );
  }
  if (fresh.length === 0) {
    return NextResponse.json({ mode, written: 0, summary, intelligence: null, postIngest: null });
  }

  await recordAuditEvent({
    orgId: session.orgId,
    actor: session.displayName,
    type: "kpi_values_recorded",
    summary: `KPI dosyası içe aktarıldı: ${written} nokta, ${result.labels.length} KPI`,
    detail: JSON.stringify({
      source: "file_upload",
      file: safeFileName(file.name),
      count: written,
      labels: result.labels.slice(0, 50),
      alreadyPresent,
    }),
  });

  // Önce tahmin anlık görüntüsü + risk sinyalleri + ölçüm (post-ingest), sonra anomali
  // zekâ hattı: anomali vakalarının izinde o veriye ait tahmin adımı görünür.
  const postIngest = await runPostIngest(session.orgId, { actor: session.displayName });
  const intelligence = await runKpiIntelligenceSafely(session.orgId, session.displayName, written);

  return NextResponse.json({ mode, written, summary, intelligence, postIngest });
}
