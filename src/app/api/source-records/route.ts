import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, localizedErrorWith, permissionDenied, resolveServerLocale } from "@/lib/api-i18n";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { csvRows, toCsv } from "@/lib/csv-export";
import { t } from "@/lib/i18n";
import { fieldLabel, SORTABLE } from "@/lib/source-record-fields";
import { exportSourceRecords, listSourceRecords, MAX_EXPORT_ROWS, listSourceSummaries, sourceBelongsToOrg } from "@/lib/db/repos/source-records";
import { CANONICAL_ENTITY_NAMES } from "@/lib/connectors/types";

/** Takvimde olan gün mü? (2026-02-31 reddedilir.) */
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const ENTITIES = new Set<string>(CANONICAL_ENTITY_NAMES);

/**
 * GET /api/source-records — ERP/kaynak sistemden alınan kayıtları işlenmemiş
 * haliyle listeler. Parametresiz: kaynak ve tür özetleri. `configId` + `entity`
 * ile: o türün kayıtları (`q` arama, `limit` ≤ 100, `offset` ≤ 50.000).
 * `from`/`to` gün aralığı, `sort` + `dir` sıralama. `format=csv`: süzgece uyan bütün
 * kayıtlar tek dosyada (en fazla 300.000 satır; denetim kaydı yazılır).
 * org_id oturumdan gelir; salt okunurdur.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");

  const params = req.nextUrl.searchParams;
  const configId = params.get("configId");
  const entity = params.get("entity");
  // Özet (tüm kayıtlarda gruplama) yalnızca parametresiz istekte hesaplanır; sayfa istekleri hızlı kalır.
  if (configId === null && entity === null) return NextResponse.json({ sources: await listSourceSummaries(session.orgId) });

  const limit = Number(params.get("limit") ?? 50);
  const offset = Number(params.get("offset") ?? 0);
  const query = params.get("q") ?? "";
  const from = params.get("from") || undefined;
  const to = params.get("to") || undefined;
  const sort = params.get("sort") || undefined;
  const dir = params.get("dir") === "asc" ? "asc" : "desc";
  if (
    !configId ||
    !/^[A-Za-z0-9:_-]{1,100}$/.test(configId) ||
    !entity ||
    !ENTITIES.has(entity) ||
    !Number.isInteger(limit) || limit < 1 || limit > 100 ||
    !Number.isInteger(offset) || offset < 0 || offset > 50_000 ||
    query.length > 80 ||
    (from !== undefined && !isDay(from)) ||
    (to !== undefined && !isDay(to)) ||
    (sort !== undefined && !SORTABLE.has(sort))
  ) {
    return localizedError(req, "api.sourceRecords.invalidParams", 400);
  }
  // Başka kurumun bağlantı kimliği bu kurumun özetinde bulunmaz: 404.
  if (!(await sourceBelongsToOrg(session.orgId, configId))) return localizedError(req, "api.sourceRecords.unknownSource", 404);
  if (params.get("format") === "csv") {
    const locale = await resolveServerLocale(req);
    const out = await exportSourceRecords(session.orgId, { configId, entity, query, from, to });
    if (out.total > MAX_EXPORT_ROWS) return localizedErrorWith(req, "api.sourceRecords.tooMany", 413, { count: out.total.toLocaleString(locale), max: MAX_EXPORT_ROWS.toLocaleString(locale) });
    const head = [t(locale, "erpData.id"), ...out.columns.map((c) => fieldLabel(locale, c)), ...(out.withProductName ? [t(locale, "erpData.productName")] : []), t(locale, "erpData.updated")];
    const parts = [toCsv([head], locale)];
    for await (const rows of out.rows) {
      parts.push("\r\n", csvRows(rows.map((r) => [r.externalId, ...out.columns.map((c) => r.fields[c]), ...(out.withProductName ? [r.productName] : []), r.sourceUpdatedAt]), locale));
    }
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.displayName,
      type: "source_records_exported",
      summary: `${out.total} kaynak kaydı CSV olarak dışa aktarıldı (${entity})`,
      detail: `config=${configId} from=${from ?? "-"} to=${to ?? "-"}`,
    });
    return new NextResponse(new Blob(parts), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="abys-${entity}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  const page = await listSourceRecords(session.orgId, { configId, entity, query, from, to, sort, dir, limit, offset });
  return NextResponse.json({ configId, entity, offset, limit, ...page });
}
