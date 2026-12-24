import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied, resolveServerLocale } from "@/lib/api-i18n";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { getConnectorConfig } from "@/lib/db/repos/connectors";
import { loadSalesReport } from "@/lib/db/repos/sales-report";
import { readErp12RangeTotals } from "@/lib/connectors/erp12-direct";
import { assertSameErp12Source } from "@/lib/connectors/erp12-source-guard";
import { ERP12_CONNECTION_ENV } from "@/lib/connectors/templates/erp12-sqlserver";
import { compareLive, MAX_REPORT_DAYS, REPORT_GROUPS, type ReportGroup } from "@/lib/reports/sales-report";
import { salesReportXlsx } from "@/lib/reports/sales-report-xlsx";
import { dayDiff } from "@/lib/intelligence/business-pulse";

const isDay = (v: string | null): v is string => v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
/** Canlı okuma ERP'nin kendi sunucusunda çalışır: kurum başına dakikada bir. */
const LIVE_EVERY_MS = 60_000;
const lastLive = new Map<string, number>();

/**
 * GET /api/sales-report?from&to&group=day|week|month — satış raporu.
 * `format=xlsx`: Excel dosyası (denetim kaydı yazılır). `live=1`: aynı aralık ERP12'den
 * yeniden okunup karşılaştırılır (yalnızca SELECT). org_id oturumdan gelir.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");

  const params = req.nextUrl.searchParams;
  const [from, to] = [params.get("from"), params.get("to")];
  const group = (params.get("group") ?? "day") as ReportGroup;
  if (!isDay(from) || !isDay(to) || from > to || dayDiff(to, from) >= MAX_REPORT_DAYS || !REPORT_GROUPS.includes(group)) {
    return localizedError(req, "api.salesReport.invalidParams", 400);
  }
  const loaded = await loadSalesReport(session.orgId, from, to, group);
  if (!loaded) return NextResponse.json({ available: null, report: null, canCompare: false });

  const sales = await getConnectorConfig(session.orgId, loaded.source.salesConfigId);
  const canCompare = sales?.connectorId === "sqlserver" && sales.config.kind === "sql" && sales.config.connectionStringEnvVar === ERP12_CONNECTION_ENV;

  if (params.get("live") === "1") {
    if (!sales || !canCompare) return localizedError(req, "api.salesReport.liveUnavailable", 409);
    if (Date.now() - (lastLive.get(session.orgId) ?? 0) < LIVE_EVERY_MS) return localizedError(req, "api.salesReport.liveTooSoon", 429);
    lastLive.set(session.orgId, Date.now());
    try {
      await assertSameErp12Source(sales);
      const erp = await readErp12RangeTotals(sales, from, to);
      const sum = (pick: (d: (typeof erp)[number]) => number) => Math.round(erp.reduce((s, d) => s + pick(d), 0) * 100) / 100;
      return NextResponse.json({
        readAt: new Date().toISOString(),
        comparison: compareLive(loaded.daily, erp, from, to),
        erp: { gross: sum((d) => d.gross), returns: sum((d) => d.returns), withoutProduct: sum((d) => d.withoutProduct), receipts: sum((d) => d.receipts), cancelledReceipts: sum((d) => d.cancelledReceipts) },
      });
    } catch (error) {
      logSafeServerError("sales-report-live", error);
      return localizedError(req, "api.salesReport.liveFailed", 502);
    }
  }
  if (params.get("format") === "xlsx") {
    const file = await salesReportXlsx(loaded.report, await resolveServerLocale(req));
    await recordAuditEvent({ orgId: session.orgId, actor: session.displayName, type: "sales_report_exported", summary: `Satış raporu Excel olarak indirildi (${from} – ${to})`, detail: `group=${group}` });
    return new NextResponse(file, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="abys-satis-raporu-${from}-${to}.xlsx"`,
        "cache-control": "no-store",
      },
    });
  }
  return NextResponse.json({ available: loaded.available, report: loaded.report, canCompare });
}
