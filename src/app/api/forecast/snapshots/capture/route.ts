import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { getKpiSeries, listKpiLabels } from "@/lib/db/repos/forecast";
import {
  CAPTURE_IDEMPOTENCY_HOURS,
  FORECAST_CAPTURE_LOCK,
  findSnapshotForScope,
  insertForecastSnapshot,
  snapshotSourceFromSeries,
} from "@/lib/db/repos/forecast-snapshots";
import { withOrgLock } from "@/lib/db/org-lock";
import { MIN_FORECAST_POINTS, forecastSeries, inferSeasonLength } from "@/lib/forecasting";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { localizedErrorFromCookies, permissionDenied } from "@/lib/api-i18n";

interface CapturedItem {
  label: string;
  status: "captured" | "skipped_recent" | "insufficient_data" | "not_forecastable";
  /** Seri kapsamı ("org" | "connector:<id>" | "merged"); seri çözülemediyse yok. */
  scope?: string;
  /** single | merged | ambiguous (belirsiz etikette kaynak başına ayrı görüntü). */
  sourceResolution: "single" | "merged" | "ambiguous";
  snapshotId?: string;
}

/**
 * POST /api/forecast/snapshots/capture — tahmin edilebilir tüm KPI serileri
 * için anlık görüntü alır. Cron/zamanlayıcıdan güvenle tekrar çağrılabilir:
 * aynı KPI etiketi + aynı kanonik kaynak kapsamı için 20 saat içinde ikinci
 * kayıt oluşmaz; farklı kaynaklar birbirini engellemez. Birden fazla
 * konnektörden gelen, sözleşmesiz (belirsiz) etikette kaynaklar birleştirilmez:
 * her kaynak kendi açık kapsamıyla ayrı görüntü alır. Kontrol ve kayıt ortak
 * kurum kilidi altındadır (eşzamanlı çağrılar çift kayıt üretmez).
 * Dış sistem çağrısı yok.
 */
export async function POST() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "run_analysis")) {
    return await permissionDenied("run_analysis");
  }

  const orgId = session.orgId;
  const results: CapturedItem[] = await withOrgLock(orgId, FORECAST_CAPTURE_LOCK, async () => {
    const out: CapturedItem[] = [];
    const labels = await listKpiLabels(orgId);
    const since = new Date(Date.now() - CAPTURE_IDEMPOTENCY_HOURS * 60 * 60 * 1000).toISOString();
    for (const label of labels) {
      const sourceResolution = label.ambiguous ? "ambiguous" : label.resolution === "merged" ? "merged" : "single";
      // Belirsiz etiket: varsayılan seri yok; her kaynak kendi açık kapsamında.
      const candidates = label.ambiguous
        ? label.sources.map((source) => ({ scope: source.scope as string | undefined, points: source.numericPoints }))
        : [{ scope: undefined, points: label.numericPoints }];
      for (const candidate of candidates) {
        if (candidate.points < MIN_FORECAST_POINTS) {
          out.push({ label: label.label, status: "insufficient_data", scope: candidate.scope, sourceResolution });
          continue;
        }
        const series = await getKpiSeries(orgId, label.label, 120, candidate.scope ? { scope: candidate.scope } : {});
        if (series.numericPoints < MIN_FORECAST_POINTS) {
          out.push({ label: label.label, status: "insufficient_data", scope: candidate.scope, sourceResolution });
          continue;
        }
        const source = snapshotSourceFromSeries(orgId, series);
        if (await findSnapshotForScope(orgId, label.label, source, { sinceIso: since })) {
          out.push({ label: label.label, status: "skipped_recent", scope: source.seriesScope, sourceResolution });
          continue;
        }
        const forecast = forecastSeries(series.values, 3, { seasonLength: inferSeasonLength(series.timestamps) });
        const first = forecast?.points[0];
        const lastObservedAt = series.timestamps[series.timestamps.length - 1];
        if (!forecast || !first || !lastObservedAt) {
          out.push({ label: label.label, status: "not_forecastable", scope: source.seriesScope, sourceResolution });
          continue;
        }
        const snapshotId = await insertForecastSnapshot({
          orgId,
          label: label.label,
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
        out.push({ label: label.label, status: "captured", scope: source.seriesScope, sourceResolution, snapshotId });
      }
    }
    return out;
  });

  const captured = results.filter((item) => item.status === "captured").length;
  if (captured > 0) {
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.displayName,
      type: "forecast_snapshots_captured",
      summary: `${captured} tahmin anlık görüntüsü yakalandı`,
      detail: `${CAPTURE_IDEMPOTENCY_HOURS}sa idempotans penceresi (KPI + kaynak kapsamı)`,
    });
  }

  return NextResponse.json({
    captured,
    skipped: results.filter((item) => item.status === "skipped_recent").length,
    results,
    idempotencyHours: CAPTURE_IDEMPOTENCY_HOURS,
  });
}
