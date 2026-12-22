import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { listCostPressureSources, loadCostPressureInputs } from "@/lib/db/repos/cost-pressure";
import { analyzeCostPressure, type CostShock } from "@/lib/intelligence/cost-pressure";
import { loadExternalCostSignals } from "@/lib/db/repos/external-cost-signals";

/**
 * GET /api/cost-pressure — ürün alış fiyatları, stok ve satış hızından ileriye
 * dönük brüt marj projeksiyonu. Senaryo: `shock=<kategori|*>:<yüzde>` (en çok 10),
 * ör. `shock=Kakao:30`. org_id oturumdan gelir; dil modeli kullanılmaz.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");

  const params = req.nextUrl.searchParams;
  const intParam = (key: string, def: number, min: number, max: number): number | null => {
    const raw = params.get(key);
    if (raw === null) return def;
    const n = Number(raw);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  const windowDays = intParam("window", 60, 7, 365);
  const horizonMonths = intParam("horizon", 6, 1, 12);
  const rawShocks = params.getAll("shock");
  const shocks: CostShock[] = [];
  for (const raw of rawShocks) {
    const m = /^(.{1,80}):(-?\d{1,3}(?:\.\d{1,2})?)$/.exec(raw);
    const pct = m ? Number(m[2]) : NaN;
    if (!m || pct <= -100 || pct > 500) return localizedError(req, "api.costPressure.invalidParams", 400);
    shocks.push({ category: m[1] === "*" ? null : m[1].trim(), pct: pct / 100 });
  }
  const configParam = params.get("configId");
  if (windowDays === null || horizonMonths === null || rawShocks.length > 10 || (configParam !== null && !/^[A-Za-z0-9:_-]{1,100}$/.test(configParam))) {
    return localizedError(req, "api.costPressure.invalidParams", 400);
  }

  // Dış fiyat sinyalleri erken uyarıdır, marj hesabına girmez; okunamazsa analiz yine döner.
  const external = await loadExternalCostSignals(session.orgId).catch(() => null);
  const sources = await listCostPressureSources(session.orgId);
  const configId = configParam ?? sources[0]?.configId;
  if (!configId) {
    return NextResponse.json({ sources, result: null, reason: "no_sales_records", external });
  }
  const inputs = await loadCostPressureInputs(session.orgId, configId, windowDays);
  if (!inputs) return localizedError(req, "api.costPressure.unknownSource", 404);
  if (!inputs.latestSaleAt) {
    return NextResponse.json({ sources, source: { configId, name: inputs.configName }, result: null, reason: "no_dated_sales", external });
  }

  // Analiz "bugün" değil son satış gününe göre yapılır: veri eskiyse bu açıkça görünür.
  const result = analyzeCostPressure(inputs.products, inputs.stock, inputs.sales, {
    asOf: inputs.latestSaleAt,
    windowDays,
    horizonMonths,
    shocks,
  });
  const ageDays = Math.floor((Date.now() - Date.parse(inputs.latestSaleAt)) / 86_400_000);
  return NextResponse.json({
    sources,
    source: { configId, name: inputs.configName },
    dataAgeDays: ageDays,
    truncated: inputs.truncated,
    shocks,
    result,
    external,
  });
}
