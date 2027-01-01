import type { SafetyHazard } from "@/lib/safety-hazards";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb, migrate } from "@/lib/db/client";
import { getSession } from "@/lib/auth/core";
import { getConfidenceCalibration } from "@/lib/db/repos/decision-ledger";
import { isOverdue, overdueDays } from "@/lib/action-deadline";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { localizedErrorFromCookies, permissionDenied } from "@/lib/api-i18n";
import { describeAiProviderConfig, withAiReachability } from "@/lib/operations/status";
import type { DataStatus, SignalItem } from "@/lib/command-center/model";
import { kpiTitleParts } from "@/lib/signal-title";
import { loadRiskScoreInputs } from "@/lib/db/repos/forecast-signals";
import { buildRiskResponse } from "@/lib/risk/response";
import { shownConfidenceSql } from "@/lib/db/repos/decisions";

type SignalRow = {
  id: string;
  title: string;
  severity: string;
  created_at: string;
  payload: Record<string, unknown> | null;
};

/** Ham yük yanıta konmaz; yalnızca başlığı yerelleştirmek için gereken parçalar. */
function toSignalItem(row: SignalRow): SignalItem & { created_at: string } {
  return {
    id: row.id,
    title: row.title,
    severity: row.severity,
    created_at: row.created_at,
    kpi: kpiTitleParts(row.payload),
  };
}

/**
 * Yönetim Komuta Merkezi veri omurgası (Faz 4).
 * Yöneticinin ~30 saniyede kurumu kavraması için tüm özet TEK sorgu setinde,
 * org-izolasyonlu döner. Her sayı kaynağına (vaka/sinyal/aksiyon/sonuç)
 * izlenebilir; UI kanıta tıkla-gör için bu id'leri kullanır.
 */
export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }

  await migrate();
  const db = getDb();
  const org = session.orgId;

  // Dikkat bekleyen kararlar (açık vakalar, en yüksek kritiklik/güven önce)
  const decisions = await db.query<{
    id: string;
    title: string;
    severity: string;
    shown_confidence: number | null;
    payload: {
      businessImpact?: string;
      confidenceRationale?: string;
      counterfactual?: { projectedImpact?: string; timeHorizon?: string };
      evidence?: { fact: string; reliability: string }[];
      options?: { title: string; rank: number; feasible: boolean }[];
      recommendedOptionRank?: number;
      safetyHazards?: SafetyHazard[];
      safetyDefect?: boolean;
    };
    created_at: string;
  }>(
    `SELECT id, title, severity, ${shownConfidenceSql("decision_cases")} AS shown_confidence, payload, created_at FROM decision_cases
     WHERE org_id = $1 AND status = 'open'
     ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 WHEN 'info' THEN 2 ELSE 3 END,
              shown_confidence DESC NULLS FIRST
     LIMIT 5`,
    [org]
  );

  // En kritik açık vakadan yapılandırılmış yönetici brifingi (deterministik,
  // izlenebilir — hepsi kayıttaki gerçek alanlardan; uydurma yok).
  const top = decisions.rows[0];
  const recommended = top?.payload?.options?.find((o) => o.rank === top.payload.recommendedOptionRank && o.feasible)
    ?? top?.payload?.options?.find((o) => o.feasible);
  const hazards = top?.payload?.safetyHazards ?? [];
  const brief = top
    ? {
        caseId: top.id,
        currentCondition: top.title,
        businessImpact: top.payload?.businessImpact ?? "",
        nextDevelopment: top.payload?.counterfactual
          ? `${top.payload.counterfactual.projectedImpact ?? ""}${top.payload.counterfactual.timeHorizon ? ` (${top.payload.counterfactual.timeHorizon})` : ""}`.trim()
          : "",
        // Can güvenliği tehlikesinde model önerisi ana ekrana taşınmaz; yerine sabit uyarı çıkar.
        recommendedAction: hazards.length > 0 ? "" : recommended?.title ?? "",
        safetyHazards: hazards,
        ...(top.payload?.safetyDefect ? { safetyDefect: true } : {}),
        confidence: top.shown_confidence,
        confidenceRationale: hazards.length > 0 ? "" : top.payload?.confidenceRationale ?? "",
        topEvidence: (top.payload?.evidence ?? []).slice(0, 3),
      }
    : null;

  // Sinyaller — kritiklik dağılımı + en önemli birkaçı
  const signalCounts = await db.query<{ severity: string; n: number }>(
    `SELECT severity, count(*)::int AS n FROM signals WHERE org_id = $1 AND status = 'open' GROUP BY severity`,
    [org]
  );
  const topSignals = await db.query<SignalRow>(
    `SELECT id, title, severity, created_at, payload FROM signals WHERE org_id = $1 AND status = 'open'
     ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 WHEN 'info' THEN 2 ELSE 3 END, created_at DESC
     LIMIT 5`,
    [org]
  );

  // Fırsatlar — iyi yönde aykırılık + tanımlı hedef aşımı (KPI motoru
  // `kpi_opportunity` olarak sınıflandırır; severity=info olduğu için kritik
  // sinyal listesine girmez, ayrı gösterilir).
  const [opportunityTop, opportunityTotal] = await Promise.all([
    db.query<SignalRow>(
      `SELECT id, title, severity, created_at, payload FROM signals
        WHERE org_id = $1 AND status = 'open' AND category_id = 'kpi_opportunity'
        ORDER BY created_at DESC LIMIT 5`,
      [org]
    ),
    db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM signals
        WHERE org_id = $1 AND status = 'open' AND category_id = 'kpi_opportunity'`,
      [org]
    ),
  ]);

  // Aksiyonlar — açık/yürütülen sayıları + geciken (vadesi geçmiş) ilkler
  const actionCounts = await db.query<{ status: string; n: number }>(
    `SELECT status, count(*)::int AS n FROM actions WHERE org_id = $1 GROUP BY status`,
    [org]
  );
  const openActions = await db.query<{ id: string; title: string; owner: string; status: string; due_at: string | null }>(
    `SELECT id, title, owner, status, due_at FROM actions WHERE org_id = $1 AND status IN ('open','in_progress')
     ORDER BY (due_at IS NULL), due_at ASC LIMIT 5`,
    [org]
  );
  const [decisionTotal, actionTotals, outcomeTotals] = await Promise.all([
    db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM decision_cases WHERE org_id = $1 AND status = 'open'",
      [org]
    ),
    db.query<{ open: number; overdue: number }>(
      `SELECT count(*) FILTER (WHERE status IN ('open','in_progress'))::int AS open,
              count(*) FILTER (
                WHERE status IN ('open','in_progress') AND due_at IS NOT NULL AND due_at < now()
              )::int AS overdue
         FROM actions WHERE org_id = $1`,
      [org]
    ),
    db.query<{ result: string; n: number }>(
      "SELECT result, count(*)::int AS n FROM outcomes WHERE org_id = $1 GROUP BY result",
      [org]
    ),
  ]);

  // Son ölçülen sonuçlar (aksiyonlarımız işe yarıyor mu?)
  const outcomes = await db.query<{ result: string; note: string; lesson: string | null; created_at: string }>(
    `SELECT result, note, lesson, created_at FROM outcomes WHERE org_id = $1 ORDER BY created_at DESC LIMIT 5`,
    [org]
  );

  // Risk merkezi için kötüleşen sonuçlar — son 5 kayıt içinde kalmasın diye
  // ayrı sorgu; toplam sayı sonuç dağılımından gelir.
  const worsenedOutcomes = await db.query<{ result: string; note: string; lesson: string | null; created_at: string }>(
    `SELECT result, note, lesson, created_at FROM outcomes WHERE org_id = $1 AND result = 'worsened'
     ORDER BY created_at DESC LIMIT 5`,
    [org]
  );

  // Karar merkezi için kötüleşmeyen sonuçlar — aynı kayıt iki modülde
  // görünmesin diye ayrı ve gerçek toplamlı sorgu.
  const nonWorsenedOutcomes = await db.query<{ result: string; note: string; lesson: string | null; created_at: string }>(
    `SELECT result, note, lesson, created_at FROM outcomes WHERE org_id = $1 AND result <> 'worsened'
     ORDER BY created_at DESC LIMIT 5`,
    [org]
  );

  // Son denetim olayları (tazelenme/faaliyet göstergesi)
  const lastAudit = await db.query<{ created_at: string }>(
    `SELECT created_at FROM audit_events WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [org]
  );

  const countMap = (rows: { [k: string]: string | number }[], key: string) =>
    Object.fromEntries(rows.map((r) => [r[key], Number(r.n)]));

  const calibration = await getConfidenceCalibration(org);
  // Birleşik risk skoru: /api/risk ile aynı saf motor; ilk 5 KPI riski.
  const riskResponse = buildRiskResponse(org, await loadRiskScoreInputs(org), 5);

  // Veri durumu — yönetici boş/bayat/başarısız veriyi ekranda dürüstçe görür.
  const [lastObservation, syncState, pendingQuality, undefinedKpis, sectorFocus] = await Promise.all([
    db.query<{ at: string | Date | null }>(
      "SELECT max(created_at) AS at FROM kpi_values WHERE org_id = $1",
      [org]
    ),
    db.query<{ last_success: string | Date | null; failing: number; pipeline_failed: number }>(
      `WITH latest AS (
         SELECT DISTINCT ON (config_id) config_id, status, intelligence_status
           FROM connector_sync_runs WHERE org_id = $1 AND status <> 'running'
          ORDER BY config_id, started_at DESC
       )
       SELECT (SELECT max(finished_at) FROM connector_sync_runs
                WHERE org_id = $1 AND status = 'success') AS last_success,
              (SELECT count(*)::int FROM latest WHERE status = 'failed') AS failing,
              (SELECT count(*)::int FROM latest WHERE intelligence_status = 'failed') AS pipeline_failed`,
      [org]
    ),
    db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM data_quality_issues WHERE org_id = $1 AND status = 'pending'",
      [org]
    ),
    // Açık KPI aykırılık sinyali olup onaylı tanımı olmayan metrikler:
    // bunlar tasarım gereği sınıflandırılmamış kalır.
    db.query<{ label: string; total: number }>(
      `SELECT s.payload->>'label' AS label, count(*) OVER ()::int AS total
         FROM signals s
        WHERE s.org_id = $1 AND s.status = 'open' AND s.category_id = 'kpi_anomaly'
          AND s.payload->>'label' IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM kpi_definitions d
             WHERE d.org_id = s.org_id AND d.name = s.payload->>'label'
               AND d.governance_state = 'approved')
        GROUP BY s.payload->>'label'
        ORDER BY count(*) DESC, s.payload->>'label' ASC
        LIMIT 5`,
      [org]
    ),
    db.query<{ n: number }>("SELECT count(*)::int AS n FROM sector_focus WHERE org_id = $1", [org]),
  ]);
  const aiConfig = await withAiReachability(describeAiProviderConfig());
  const toIso = (value: string | Date | null | undefined) =>
    value ? new Date(value).toISOString() : null;
  const dataStatus: DataStatus = {
    lastObservationAt: toIso(lastObservation.rows[0]?.at),
    lastSuccessfulSyncAt: toIso(syncState.rows[0]?.last_success),
    failingConnectors: Number(syncState.rows[0]?.failing ?? 0),
    pipelineFailures: Number(syncState.rows[0]?.pipeline_failed ?? 0),
    pendingQualityIssues: Number(pendingQuality.rows[0]?.n ?? 0),
    sectorFocus: Number(sectorFocus.rows[0]?.n ?? 0) > 0,
    undefinedKpis: {
      total: Number(undefinedKpis.rows[0]?.total ?? 0),
      labels: undefinedKpis.rows.map((row) => row.label),
    },
    ai: aiConfig.deterministicOnly
      ? "deterministic"
      : aiConfig.reachable === false && !aiConfig.configured
        ? "unreachable"
        : aiConfig.configured
          ? "configured"
          : "not_configured",
  };

  const signalTotals = signalCounts.rows.reduce(
    (acc, row) => acc + Number(row.n),
    0
  );
  const outcomeCounts = countMap(outcomeTotals.rows, "result");
  const nonWorsenedTotal = Object.entries(outcomeCounts).reduce(
    (sum, [result, count]) => (result === "worsened" ? sum : sum + Number(count)),
    0
  );

  return NextResponse.json({
    org: { id: org, viewer: session.displayName, role: session.role },
    brief,
    calibration,
    decisions: decisions.rows.map(({ id, title, severity, shown_confidence }) => ({ id, title, severity, confidence: shown_confidence })),
    decisionsTotal: decisionTotal.rows[0]?.n ?? 0,
    signals: {
      bySeverity: countMap(signalCounts.rows, "severity"),
      top: topSignals.rows.map(toSignalItem),
      total: signalTotals,
    },
    opportunities: {
      total: opportunityTotal.rows[0]?.n ?? 0,
      top: opportunityTop.rows.map(toSignalItem),
    },
    actions: {
      byStatus: countMap(actionCounts.rows, "status"),
      open: openActions.rows.map((row) => ({
        ...row,
        overdue: isOverdue(row.due_at, row.status),
        overdueDays: overdueDays(row.due_at, row.status),
      })),
      openTotal: actionTotals.rows[0]?.open ?? 0,
      overdueCount: actionTotals.rows[0]?.overdue ?? 0,
    },
    outcomes: outcomes.rows,
    outcomesImprovedTotal: outcomeCounts.improved ?? 0,
    outcomesWorsened: worsenedOutcomes.rows,
    outcomesWorsenedTotal: outcomeCounts.worsened ?? 0,
    outcomesNonWorsened: nonWorsenedOutcomes.rows,
    outcomesNonWorsenedTotal: nonWorsenedTotal,
    lastActivityAt: lastAudit.rows[0]?.created_at ?? null,
    dataStatus,
    riskRanking: {
      items: riskResponse.items,
      areas: riskResponse.areas,
      total: riskResponse.total,
    },
  });
}
