import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { getKpiSeries, listKpiLabels } from "@/lib/db/repos/forecast";
import { getDb } from "@/lib/db/client";
import {
  MIN_FORECAST_POINTS,
  forecastSeries,
  MAX_FORECAST_HORIZON, inferSeasonLength } from "@/lib/forecasting";
import { listForecastSnapshots } from "@/lib/db/repos/forecast-snapshots";
import { applyIntervalAdjustment, computeIntervalAdjustment } from "@/lib/forecast-calibration";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { getForecastExternalContext } from "@/lib/external/highlights";

/**
 * GET /api/forecast — KPI serisinden geriye dönük test edilmiş tahmin.
 * `label` yoksa tahmin edilebilir etiketleri döner. org_id oturumdan gelir.
 * Sayılar deterministik Python-benzeri değil, `src/lib/forecasting.ts`
 * içindeki saf TypeScript modellerle hesaplanır.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) {
    return localizedError(req, "api.auth.sessionRequired", 401);
  }
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }

  const label = req.nextUrl.searchParams.get("label");
  const rawHorizon = Number(req.nextUrl.searchParams.get("horizon") ?? "3");
  const horizon = Number.isFinite(rawHorizon)
    ? Math.min(MAX_FORECAST_HORIZON, Math.max(1, Math.round(rawHorizon)))
    : 3;

  if (!label) {
    const labels = await listKpiLabels(session.orgId);
    // Varsayılan seçim (en kritik KPI) için etiket başına açık sinyal sayısı;
    // org_id oturumdan gelir.
    const signalRows = await getDb().query<{ label: string; critical: number; warning: number }>(
      `SELECT payload->>'label' AS label,
              count(*) FILTER (WHERE severity = 'critical')::int AS critical,
              count(*) FILTER (WHERE severity = 'warning')::int AS warning
         FROM signals
        WHERE org_id = $1 AND status = 'open' AND payload->>'label' IS NOT NULL
        GROUP BY payload->>'label'`,
      [session.orgId]
    );
    const signalsByLabel = new Map(signalRows.rows.map((r) => [r.label, r]));
    return NextResponse.json({
      labels: labels.map((l) => ({
        ...l,
        forecastable: l.numericPoints >= MIN_FORECAST_POINTS,
        openSignals: {
          critical: Number(signalsByLabel.get(l.label)?.critical ?? 0),
          warning: Number(signalsByLabel.get(l.label)?.warning ?? 0),
        },
      })),
      minRequired: MIN_FORECAST_POINTS,
    });
  }

  if (label.length > 120) {
    return localizedError(req, "api.forecast.labelTooLong", 400);
  }

  // Seri kapsamı: varsayılan (tek kaynak / açık birleştirme sözleşmesi) ya da
  // açıkça seçilmiş kaynak ("org", "connector:<id>", "merged").
  const rawScope = req.nextUrl.searchParams.get("scope");
  if (rawScope !== null && !/^(org|merged|connector:[0-9a-f]{32})$/.test(rawScope)) {
    return localizedError(req, "api.forecast.invalidScope", 400);
  }
  const scope = rawScope ?? undefined;
  const series = await getKpiSeries(session.orgId, label, 120, { scope });
  const forecast = forecastSeries(series.values, horizon, { seasonLength: inferSeasonLength(series.timestamps) });

  // Aralık kalibrasyonu: bu etiketin geçmiş ölçülmüş tahminleri varsa,
  // P10–P90 gerçekleşen kapsamaya göre ölçeklenir. Ham model çıktısı
  // `forecast.points`, kalibre edilmiş aralıklar `adjustedPoints` içindedir.
  // Yalnızca aynı kaynak kapsamında alınmış anlık görüntüler kullanılır;
  // kapsamı kayıtlı olmayan eski görüntüler yalnızca varsayılan seride ve
  // kaynak eşleşmesi kanıtlıysa (değerlendirilmişse) katılır. Uyuşmazlıklar
  // (`scope_mismatch`) kalibrasyona hiç katılmaz.
  const snapshots = series.scope
    ? (await listForecastSnapshots({ orgId: session.orgId, label, limit: 50 })).filter(
        (item) =>
          item.sourceScope.seriesScope === series.scope || (item.sourceScope.seriesScope === null && !scope)
      )
    : [];
  const intervalAdjustment = computeIntervalAdjustment(snapshots.map((item) => item.evaluation));
  const adjustedPoints =
    forecast && intervalAdjustment.status === "applied"
      ? applyIntervalAdjustment(forecast.points, intervalAdjustment.factor)
      : null;

  // Dış bağlam sayılar hesaplandıktan SONRA, yalnızca bilgi olarak eklenir; hata/kapalı durumda tahmin etkilenmez.
  const externalContext = await getForecastExternalContext(session.orgId);

  return NextResponse.json({
    label,
    history: { values: series.values, timestamps: series.timestamps },
    forecast,
    intervalAdjustment,
    adjustedPoints,
    externalContext,
    insufficientData: forecast === null,
    minRequired: MIN_FORECAST_POINTS,
    // Yetersiz veride neyin eksik olduğu açıkça söylenir; tahmin uydurulmaz.
    series: {
      scope: series.scope,
      resolution: series.resolution,
      ambiguous: series.resolution === "ambiguous",
      sources: series.sources,
      mergeContract: series.mergeContract,
      mergeExcludedPeriods: series.mergeExcludedPeriods,
    },
    insufficiency:
      forecast === null
        ? {
            // Birden fazla konnektör aynı etiketi üretiyor ve birleştirme
            // sözleşmesi yok: kaynaklar karıştırılmaz, kapsam seçilmelidir.
            reason:
              series.resolution === "ambiguous" ? "ambiguous_sources" : "not_enough_numeric_observations",
            have: series.numericPoints,
            need: MIN_FORECAST_POINTS,
            missing: Math.max(0, MIN_FORECAST_POINTS - series.numericPoints),
            excluded: series.excludedPoints,
          }
        : null,
    provenance: {
      numericPoints: series.numericPoints,
      excludedPoints: series.excludedPoints,
      lastAt: series.timestamps[series.timestamps.length - 1] ?? null,
      engine: "forecasting.ts (naive / moving average / SES / linear trend / ridge / seasonal backtest)",
      assumptions: [
        `En az ${MIN_FORECAST_POINTS} sayısal gözlem gerekir; eksikse tahmin üretilmez.`,
        "Geçmiş, ölçüm tarihine göre sıralanır; bitmemiş gün katılmaz.",
        "Aralıklar artık hataların P10–P90 yüzdeliklerinden türetilir; istatistiksel garanti değildir.",
      ],
    },
  });
}
