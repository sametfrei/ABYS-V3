import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { parseBody } from "@/lib/validation";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { getKpiSeries } from "@/lib/db/repos/forecast";
import {
  insertForecastSnapshot,
  listForecastSnapshots,
  snapshotSourceFromSeries,
  summarizeSnapshots,
} from "@/lib/db/repos/forecast-snapshots";
import { MAX_FORECAST_HORIZON, MIN_FORECAST_POINTS, forecastSeries, inferSeasonLength } from "@/lib/forecasting";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { parseListLimit } from "@/lib/data/route-schemas";
import { localizedError, permissionDenied, apiErrorText, localizedServerText } from "@/lib/api-i18n";

const postSchema = z.object({
  label: z.string().trim().min(1).max(200),
  horizon: z.number().int().min(1).max(MAX_FORECAST_HORIZON).optional(),
  /** Kaynak kapsamı: org | merged | connector:<datasetId>. Verilmezse varsayılan seri. */
  scope: z
    .string()
    .regex(/^(org|merged|connector:[0-9a-f]{32})$/)
    .optional(),
});

/**
 * GET /api/forecast/snapshots — kaydedilmiş tahmin anlık görüntüleri ve
 * sonraki gerçek gözlemle karşılaştırma özeti. Sayılar yalnızca kayıtlı
 * değerlerden türetilir.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  const label = req.nextUrl.searchParams.get("label") ?? undefined;
  if (label && label.length > 200) {
    return localizedError(req, "api.common.invalidLabel", 400);
  }
  const rawLimit = req.nextUrl.searchParams.get("limit");
  let limit: number | undefined;
  if (rawLimit !== null) {
    const parsedLimit = parseListLimit(rawLimit);
    if (!parsedLimit.ok) {
      return NextResponse.json({ error: await apiErrorText("api.err.invalidLimit", { value: await localizedServerText(parsedLimit.error) }) }, { status: 400 });
    }
    limit = parsedLimit.limit;
  }
  const snapshots = await listForecastSnapshots({ orgId: session.orgId, label, limit });
  return NextResponse.json({ snapshots, summary: summarizeSnapshots(snapshots) });
}

/**
 * POST /api/forecast/snapshots — mevcut KPI serisinden tahmin üretip ilk adımı
 * ölçüm için kaydeder. Tahmin üretilemiyorsa (yetersiz veri) kayıt yapılmaz.
 */
export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "run_analysis")) {
    return await permissionDenied("run_analysis");
  }
  const parsed = await parseBody(req, postSchema);
  if (!parsed.ok) return parsed.response;
  const { label, scope } = parsed.data;
  const horizon = parsed.data.horizon ?? 3;

  // Belirsiz (çok kaynaklı, sözleşmesiz) etikette varsayılan seri boştur;
  // anlık görüntü yalnızca açık bir kaynak kapsamıyla alınabilir.
  const series = await getKpiSeries(session.orgId, label, 120, scope ? { scope } : {});
  if (series.numericPoints < MIN_FORECAST_POINTS) {
    return NextResponse.json(
      { error: await apiErrorText("api.err.forecastMinPoints", { value: MIN_FORECAST_POINTS }) },
      { status: 422 }
    );
  }
  const forecast = forecastSeries(series.values, horizon, { seasonLength: inferSeasonLength(series.timestamps) });
  if (!forecast) {
    return localizedError(req, "api.forecast.failed", 422);
  }
  const first = forecast.points[0];
  const lastObservedAt = series.timestamps[series.timestamps.length - 1];
  if (!first || !lastObservedAt) {
    return localizedError(req, "api.forecast.noTimestamp", 422);
  }
  const source = snapshotSourceFromSeries(session.orgId, series);
  const id = await insertForecastSnapshot({
    orgId: session.orgId,
    label,
    model: forecast.model,
    evidence: forecast.evidence,
    horizon: forecast.horizon,
    seriesPoints: series.numericPoints,
    p10: first.p10,
    p50: first.value,
    p90: first.p90,
    lastObservedAt,
    createdBy: session.displayName,
    source,
  });
  await recordAuditEvent({
    orgId: session.orgId,
    actor: session.displayName,
    type: "forecast_snapshot_created",
    summary: `Tahmin anlık görüntüsü: ${label} (${forecast.model}; kapsam ${source.seriesScope})`,
    detail: id,
  });

  return NextResponse.json({
    id,
    model: forecast.model,
    p10: first.p10,
    p50: first.value,
    p90: first.p90,
    seriesScope: source.seriesScope,
  });
}
