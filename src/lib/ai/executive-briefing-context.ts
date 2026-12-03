import { getDb, migrate } from "@/lib/db/client";
import { loadRiskScoreInputs } from "@/lib/db/repos/forecast-signals";
import { buildRiskResponse } from "@/lib/risk/response";
import { loadSectorContext, type SectorContextSummary } from "./ask-sector-context";
import type {
  BriefingLocale,
  ExecutiveBriefingEvidence,
  ExecutiveBriefingParams,
  OrganizationBriefingFacts,
  SectorBriefingRefs,
} from "./executive-briefing";

/**
 * Günlük yönetici brifingi bağlamı. Tüm sorgular oturumdan gelen tek bir
 * `orgId` ile sınırlıdır; istemciden gelen "bulgu" metni kullanılmaz.
 * Şirket olguları kayıtlardan ve kodda çalışan motorlardan (risk skoru)
 * gelir; LLM hiçbir KPI veya tahmin üretmez. Sektör bağlamı Ask ABYS ile
 * aynı `loadSectorContext` kaynağından yüklenir.
 */
export interface ExecutiveBriefingContext {
  params: ExecutiveBriefingParams;
  sector: SectorContextSummary;
}

type CasePayload = {
  businessImpact?: string;
  counterfactual?: { projectedImpact?: string; timeHorizon?: string };
  options?: { title: string; rank: number; feasible: boolean }[];
  recommendedOptionRank?: number;
};

const MAX_RECORD_TEXT = 220;
const short = (text: string | null | undefined, max = MAX_RECORD_TEXT) => {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

async function loadOrganizationEvidence(orgId: string): Promise<{
  facts: Omit<OrganizationBriefingFacts, "topCase" | "signals" | "topRisk" | "overdueActions" | "freshness"> & {
    topCase: (Omit<NonNullable<OrganizationBriefingFacts["topCase"]>, "ref"> & { id: string }) | null;
    signals: Omit<NonNullable<OrganizationBriefingFacts["signals"]>, "ref"> | null;
    topRisk: Omit<NonNullable<OrganizationBriefingFacts["topRisk"]>, "ref"> | null;
    overdueActions: Omit<NonNullable<OrganizationBriefingFacts["overdueActions"]>, "ref"> & { owner: string } | null;
    freshness: { lastObservationAt: string | null; observations: number } | null;
  };
}> {
  await migrate();
  const db = getDb();
  const [caseRow, signalCounts, topSignal, overdue, observations] = await Promise.all([
    db.query<{ id: string; title: string; severity: string; confidence: number; payload: CasePayload | null }>(
      `SELECT id, title, severity, confidence, payload FROM decision_cases
        WHERE org_id = $1 AND status = 'open'
        ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 WHEN 'info' THEN 2 ELSE 3 END,
                 confidence DESC, created_at DESC
        LIMIT 1`,
      [orgId]
    ),
    db.query<{ critical: number; warning: number; total: number }>(
      `SELECT count(*) FILTER (WHERE severity = 'critical')::int AS critical,
              count(*) FILTER (WHERE severity = 'warning')::int AS warning,
              count(*)::int AS total
         FROM signals WHERE org_id = $1 AND status = 'open'`,
      [orgId]
    ),
    db.query<{ title: string }>(
      `SELECT title FROM signals WHERE org_id = $1 AND status = 'open' AND severity IN ('critical','warning')
        ORDER BY CASE severity WHEN 'critical' THEN 0 ELSE 1 END, created_at DESC LIMIT 1`,
      [orgId]
    ),
    db.query<{ title: string; owner: string; total: number }>(
      `SELECT title, owner, count(*) OVER ()::int AS total FROM actions
        WHERE org_id = $1 AND status IN ('open','in_progress') AND due_at IS NOT NULL AND due_at < now()
        ORDER BY due_at ASC LIMIT 1`,
      [orgId]
    ),
    db.query<{ n: number; at: string | Date | null }>(
      "SELECT count(*)::int AS n, max(created_at) AS at FROM kpi_values WHERE org_id = $1",
      [orgId]
    ),
  ]);

  const risk = buildRiskResponse(orgId, await loadRiskScoreInputs(orgId), 1).items[0] ?? null;
  const top = caseRow.rows[0] ?? null;
  const payload = top?.payload ?? {};
  const recommended =
    payload.options?.find((option) => option.rank === payload.recommendedOptionRank && option.feasible) ??
    payload.options?.find((option) => option.feasible);
  const counts = signalCounts.rows[0] ?? { critical: 0, warning: 0, total: 0 };
  const observationCount = Number(observations.rows[0]?.n ?? 0);
  const lastAt = observations.rows[0]?.at ? new Date(observations.rows[0].at).toISOString() : null;

  const hasOperationalData = Boolean(top) || Number(counts.total) > 0 || observationCount > 0 || Boolean(risk);

  return {
    facts: {
      hasOperationalData,
      topCase: top
        ? {
            id: top.id,
            title: short(top.title, 160),
            severity: top.severity,
            confidence: Math.round(Number(top.confidence)),
            businessImpact: payload.businessImpact ? short(payload.businessImpact) : null,
            projectedImpact: payload.counterfactual?.projectedImpact
              ? short(
                  `${payload.counterfactual.projectedImpact}${payload.counterfactual.timeHorizon ? ` (${payload.counterfactual.timeHorizon})` : ""}`
                )
              : null,
            recommendedAction: recommended?.title ? short(recommended.title, 160) : null,
          }
        : null,
      signals:
        Number(counts.total) > 0
          ? {
              critical: Number(counts.critical),
              warning: Number(counts.warning),
              topTitle: topSignal.rows[0]?.title ? short(topSignal.rows[0].title, 160) : null,
            }
          : null,
      topRisk: risk
        ? { kpiLabel: short(risk.kpiLabel, 120), score: Math.round(risk.score), severity: risk.severity }
        : null,
      overdueActions: overdue.rows[0]
        ? { count: Number(overdue.rows[0].total), firstTitle: short(overdue.rows[0].title, 140), owner: short(overdue.rows[0].owner, 60) }
        : null,
      freshness: hasOperationalData ? { lastObservationAt: lastAt, observations: observationCount } : null,
    },
  };
}

export async function buildExecutiveBriefingContext(params: {
  orgId: string;
  fallbackSectorId?: string | null;
  locale: BriefingLocale;
  companyName: string;
  roleLabel: string;
  roleFocus: string;
}): Promise<ExecutiveBriefingContext> {
  const [{ facts: raw }, sectorContext] = await Promise.all([
    loadOrganizationEvidence(params.orgId),
    loadSectorContext(params.orgId, params.fallbackSectorId).catch(() => {
      console.warn("[briefing] Sektör bağlamı yüklenemedi; yalnızca şirket kayıtları kullanılacak.");
      return { evidence: [], summary: { profile: null, focus: null, fallbackSector: null } as SectorContextSummary };
    }),
  ]);

  const evidence: ExecutiveBriefingEvidence[] = [];
  const push = (item: Omit<ExecutiveBriefingEvidence, "ref">): string => {
    const ref = `E${evidence.length + 1}`;
    evidence.push({ ...item, ref });
    return ref;
  };

  const organization: OrganizationBriefingFacts = {
    hasOperationalData: raw.hasOperationalData,
    topCase: null,
    signals: null,
    topRisk: null,
    overdueActions: null,
    freshness: null,
  };

  if (raw.topCase) {
    const c = raw.topCase;
    const ref = push({
      kind: "organization",
      source: `Karar vakası (kayıt) · ${c.id.slice(0, 8)}`,
      text: [
        `Açık karar vakası: «${c.title}»; kritiklik: ${c.severity}; güven: %${c.confidence}.`,
        c.businessImpact ? `Kayıtlı iş etkisi analizi: ${c.businessImpact}` : "",
        c.projectedImpact ? `Kayıtlı karşı senaryo: ${c.projectedImpact}` : "",
        c.recommendedAction ? `Kayıtlı önerilen seçenek: ${c.recommendedAction}` : "",
      ].filter(Boolean).join("\n"),
    });
    organization.topCase = {
      ref,
      title: c.title,
      severity: c.severity,
      confidence: c.confidence,
      businessImpact: c.businessImpact,
      projectedImpact: c.projectedImpact,
      recommendedAction: c.recommendedAction,
    };
  }
  if (raw.topRisk) {
    const ref = push({
      kind: "organization",
      source: "Risk motoru (kodda hesaplanmış) · en yüksek KPI riski",
      text: `KPI: ${raw.topRisk.kpiLabel}; risk skoru ${raw.topRisk.score}/100; kritiklik: ${raw.topRisk.severity}. Skor ABYS risk motorunca kayıtlı sinyallerden hesaplanmıştır.`,
    });
    organization.topRisk = { ref, ...raw.topRisk };
  }
  if (raw.signals) {
    const ref = push({
      kind: "organization",
      source: "Açık sinyaller (kayıt)",
      text: `Açık sinyaller: ${raw.signals.critical} kritik, ${raw.signals.warning} uyarı.${raw.signals.topTitle ? ` En önemlisi: «${raw.signals.topTitle}».` : ""}`,
    });
    organization.signals = { ref, ...raw.signals };
  }
  if (raw.overdueActions) {
    const ref = push({
      kind: "organization",
      source: "Aksiyonlar (kayıt) · vadesi geçmiş",
      text: `Vadesi geçmiş açık aksiyon: ${raw.overdueActions.count}. İlki: «${raw.overdueActions.firstTitle}» (sorumlu: ${raw.overdueActions.owner}).`,
    });
    organization.overdueActions = { ref, count: raw.overdueActions.count, firstTitle: raw.overdueActions.firstTitle };
  }
  if (raw.freshness) {
    const ref = push({
      kind: "organization",
      source: "Veri durumu (kayıt)",
      text: raw.freshness.lastObservationAt
        ? `Kurumun kayıtlı KPI gözlem sayısı: ${raw.freshness.observations}; son gözlem: ${raw.freshness.lastObservationAt.slice(0, 10)}.`
        : "Kurumun kayıtlı sinyal veya karar vakası var; KPI gözlemi kaydı yok.",
    });
    organization.freshness = { ref };
  }

  // Sektör bağlamı: Ask ABYS ile aynı kanıt öğeleri, sırasıyla ref alır.
  const sectorRefs: SectorBriefingRefs = { profile: null, pack: null, focus: null, priorities: null };
  for (const item of sectorContext.evidence) {
    if (evidence.length >= 20) break;
    const ref = push({ ...item });
    if (item.kind === "sector_profile" && item.source.startsWith("Onaylı işletme profili")) sectorRefs.profile = ref;
    else if (item.kind === "sector_profile" && item.source.startsWith("Kurum sektör odağı")) sectorRefs.focus = ref;
    else if (item.kind === "sector_profile" && !sectorRefs.focus) sectorRefs.focus = ref;
    else if (item.kind === "industry_pack" && !sectorRefs.pack) sectorRefs.pack = ref;
    else if (item.kind === "sector_reference" && item.source.startsWith("Sektörel sorun")) sectorRefs.priorities = ref;
  }

  return {
    sector: sectorContext.summary,
    params: {
      locale: params.locale,
      companyName: params.companyName,
      roleLabel: params.roleLabel,
      roleFocus: params.roleFocus,
      evidence,
      facts: { organization, sector: sectorContext.summary, sectorRefs },
    },
  };
}
