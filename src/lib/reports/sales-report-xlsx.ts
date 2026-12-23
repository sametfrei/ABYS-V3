import { t, type Locale } from "@/lib/i18n";
import type { GroupRow, ReportRow, SalesReport } from "./sales-report";

type Cell = string | number | null;

/** Excel çalışma kitabı: özet, dönemler, kategoriler, ürünler. Metinler formül olarak yazılmaz. */
export async function salesReportXlsx(report: SalesReport, locale: Locale): Promise<ArrayBuffer> {
  const XLSX = await import("xlsx");
  const L = (key: Parameters<typeof t>[1]) => t(locale, key);
  const { total, previous } = report;
  const unknown = L("salesReport.unknown");
  const summary: Cell[][] = [
    [L("salesReport.title")],
    [L("salesReport.range"), `${report.from} – ${report.to}`],
    [L("profit.vatNote")],
    [],
    [L("salesReport.gross"), total.gross ?? unknown],
    [L("salesReport.returns"), total.returns ?? unknown],
    [L("salesReport.net"), total.net],
    [L("salesReport.cost"), total.cost],
    [L("salesReport.costCoverage"), report.costCoveragePct ?? unknown],
    [L("salesReport.grossProfit"), total.grossProfit ?? unknown],
    [L("salesReport.margin"), total.marginPct ?? unknown],
    [L("salesReport.netProfit"), L("salesReport.netProfitMissing")],
    [L("salesReport.receipts"), total.receipts ?? unknown],
    [],
    [L("salesReport.previous"), previous ? `${previous.from} – ${previous.to}` : unknown],
    [L("salesReport.net"), previous?.net ?? unknown],
    [L("salesReport.change"), previous?.netChangePct ?? unknown],
    [],
    [L("salesReport.daysWithoutSales"), report.daysWithoutSales],
    [L("salesReport.reconciliation"), report.reconciliation ? `${report.reconciliation.matched} / ${report.reconciliation.days}` : unknown],
  ];
  const period = (r: ReportRow): Cell[] => [r.from, r.to, r.gross, r.returns, r.net, r.cost, r.grossProfit, r.marginPct, r.units, r.receipts];
  const item = (withId: boolean) => (g: GroupRow): Cell[] => [...(withId ? [g.key] : []), g.name ?? L("profit.noCategory"), g.net, g.sharePct, g.grossProfit, g.marginPct, g.units];
  const itemHead = [L("salesReport.net"), L("profit.col.share"), L("salesReport.grossProfit"), L("salesReport.margin"), L("profit.col.units")];
  const book = XLSX.utils.book_new();
  const add = (name: string, rows: Cell[][], widths: number[]) => {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, sheet, name);
  };
  add(L("salesReport.sheet.summary"), summary, [34, 28]);
  add(L("salesReport.sheet.periods"), [
    [L("salesReport.from"), L("salesReport.to"), L("salesReport.gross"), L("salesReport.returns"), L("salesReport.net"), L("salesReport.cost"), L("salesReport.grossProfit"), L("salesReport.margin"), L("profit.col.units"), L("salesReport.receipts")],
    ...report.rows.map(period),
  ], [12, 12, 14, 12, 14, 14, 14, 10, 10, 10]);
  add(L("salesReport.sheet.categories"), [[L("profit.col.category"), ...itemHead], ...report.categories.map(item(false))], [28, 14, 10, 14, 10, 10]);
  add(L("salesReport.sheet.products"), [["ID", L("profit.col.product"), ...itemHead], ...report.products.map(item(true))], [10, 40, 14, 10, 14, 10, 10]);
  return XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}
