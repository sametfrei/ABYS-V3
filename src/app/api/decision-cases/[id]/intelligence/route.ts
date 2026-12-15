import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { getDb, migrate } from "@/lib/db/client";
import { getKpiSeries } from "@/lib/db/repos/forecast";
import { forecastSeries, inferSeasonLength } from "@/lib/forecasting";
import { kpiLabelForCasePayload } from "@/lib/measurement-plan";
import { detectAnomalies } from "@/lib/anomaly";
import { buildDecisionBrief, type BriefCase } from "@/lib/decision-brief";
import { listCaseSignals } from "@/lib/db/repos/decision-signals";
import { listLinkedExternalContext } from "@/lib/db/repos/external-context";
import type { AiDecisionCase } from "@/lib/ai/provider";
import { localizedError, permissionDenied } from "@/lib/api-i18n";

interface CaseRow {
  id: string;
  title: string;
  severity: string;
  confidence: number;
  payload: AiDecisionCase & { metricLabel?: string };
}

/**
 * GET /api/decision-cases/[id]/intelligence — vaka için çok kaynaklı,
 * izlenebilir karar brifingi. Sonuçlar ve nedensel bağlar bu vakaya bağlanır;
 * açık sinyaller vaka ile ilişkilendirilmediği için yalnızca kurum bağlamı
 * olarak raporlanır. Sayılar mevcut deterministik motorlardan gelir. Tahmin
 * yalnızca vaka payload'ında açıkça `metricLabel` varsa üretilir (yanlış
 * metrik eşlemesi yapılmaz).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(_req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }

  const { id } = await params;
  await migrate();
  const db = getDb();

  const caseResult = await db.query<CaseRow>(
    `SELECT id, title, severity, confidence, payload FROM decision_cases
      WHERE org_id = $1 AND id = $2`,
    [session.orgId, id]
  );
  const row = caseResult.rows[0];
  if (!row) return localizedError(_req, "api.cases.notFound", 404);

  const payload = row.payload;
  // Açık metricLabel yoksa, KPI sinyalinden (anomali veya risk motoru) doğan vakalar
  // KPI etiketini origin'de taşır; bu etiket doğrudan o serinin kendisidir.
  const originKpi = kpiLabelForCasePayload(payload);
  const metricLabel =
    typeof payload.metricLabel === "string"
      ? payload.metricLabel
      : originKpi?.source === "kpi_signal"
        ? originKpi.label
        : null;

  const [caseSignals, contextSignalsResult, causalResult, outcomesResult, externalContext] = await Promise.all([
    listCaseSignals(session.orgId, id),
    db.query<{ severity: string; title: string }>(
      `SELECT s.severity, s.title
         FROM signals s
        WHERE s.org_id = $1 AND s.status = 'open'
          AND NOT EXISTS (
            SELECT 1 FROM decision_case_signals l
             WHERE l.org_id = s.org_id AND l.signal_id = s.id
          )
        ORDER BY s.created_at DESC LIMIT 10`,
      [session.orgId]
    ),
    db.query<{
      from_label: string;
      to_label: string;
      relation_status: string;
      confidence: number;
      method: string | null;
      sample_size: number | string | null;
      data_quality: string | null;
      uncertainty: string | null;
    }>(
      `SELECT from_label, to_label, relation_status, confidence,
              method, sample_size, data_quality, uncertainty
         FROM causal_links
        WHERE org_id = $1 AND case_id = $2 ORDER BY created_at DESC LIMIT 10`,
      [session.orgId, id]
    ),
    db.query<{ result: string; lesson: string | null }>(
      `SELECT o.result, o.lesson
         FROM outcomes o
         JOIN decision_records r ON r.id = o.decision_id AND r.org_id = o.org_id
        WHERE o.org_id = $1 AND r.case_id = $2
        ORDER BY o.created_at DESC LIMIT 5`,
      [session.orgId, id]
    ),
    listLinkedExternalContext(session.orgId, id),
  ]);

  let forecast: Parameters<typeof buildDecisionBrief>[0]["forecast"] = null;
  let anomalies: ReturnType<typeof detectAnomalies> = [];
  if (metricLabel) {
    const series = await getKpiSeries(session.orgId, metricLabel);
    const result = forecastSeries(series.values, 1, { seasonLength: inferSeasonLength(series.timestamps) });
    if (result) {
      const point = result.points[0];
      forecast = {
        label: metricLabel,
        model: result.model,
        evidence: result.evidence,
        p10: point.p10,
        p50: point.value,
        p90: point.p90,
        horizon: result.horizon,
        unit: "",
      };
    }
    anomalies = detectAnomalies(series.values, { timestamps: series.timestamps, maxResults: 3 });
  }

  const briefCase: BriefCase = {
    title: row.title,
    severity: row.severity,
    confidence: Number(row.confidence),
    businessImpact: payload.businessImpact ?? "",
    confidenceRationale: payload.confidenceRationale ?? "",
    evidence: Array.isArray(payload.evidence) ? payload.evidence : [],
    assumptions: Array.isArray(payload.assumptions) ? payload.assumptions : [],
    options: Array.isArray(payload.options)
      ? payload.options.map((o) => {
          const raw = o as unknown as Record<string, unknown>;
          return {
            label: String(raw.title ?? raw.label ?? "Seçenek"),
            description: typeof raw.detail === "string" ? raw.detail : typeof raw.description === "string" ? raw.description : undefined,
            projection:
              typeof raw.expectedOutcome === "string"
                ? raw.expectedOutcome
                : typeof raw.projection === "string"
                  ? raw.projection
                  : undefined,
            impact: typeof raw.tradeoffs === "string" ? raw.tradeoffs : typeof raw.impact === "string" ? raw.impact : undefined,
            risk: typeof raw.feasibilityNote === "string" ? raw.feasibilityNote : undefined,
          };
        })
      : [],
    recommendedOptionRank: Number(payload.recommendedOptionRank ?? 1),
  };

  const brief = buildDecisionBrief({
    case: briefCase,
    caseSignals: caseSignals.map((signal) => ({ severity: signal.severity, title: signal.title })),
    contextSignals: contextSignalsResult.rows,
    forecast,
    anomalies,
    causal: causalResult.rows.map((l) => ({
      fromLabel: l.from_label,
      toLabel: l.to_label,
      relationStatus: l.relation_status,
      confidence: Number(l.confidence),
      method: l.method,
      sampleSize: l.sample_size === null ? null : Number(l.sample_size),
      dataQuality: l.data_quality,
      uncertainty: l.uncertainty,
    })),
    outcomes: outcomesResult.rows,
    externalContext: externalContext.map((item) => ({
      provider: item.provider,
      sourceName: item.sourceName,
      topic: item.topic,
      geography: item.geography,
      summary: item.summary,
      publishedAt: item.publishedAt,
      observedAt: item.observedAt,
      retrievedAt: item.retrievedAt,
      relevanceScore: item.relevanceScore,
      confidence: item.confidence,
      licenseId: item.licenseId,
      attributionText: item.attributionText,
      sourceUri: item.sourceObservationUri,
    })),
  });

  return NextResponse.json({
    caseId: id,
    brief,
    sources: {
      metricLabel,
      forecastUsed: forecast !== null,
      anomalyCount: anomalies.length,
      causalCount: causalResult.rows.length,
      outcomeCount: outcomesResult.rows.length,
      externalContextCount: externalContext.length,
      caseSignalCount: caseSignals.length,
      openSignalCount: contextSignalsResult.rows.length,
      openSignalScope: "organization" as const,
      caseSignalScope: "case" as const,
      outcomeScope: "case" as const,
    },
    provenance: {
      engine: "decision-brief.ts (deterministik kanıt birleşimi)",
      note: "Sayılar tahmin/anomali motorlarından gelir; LLM sayı üretmez.",
    },
  });
}
