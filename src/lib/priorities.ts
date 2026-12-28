import type { Finding, FindingKind } from "@/lib/intelligence/business-pulse";
import type { KpiTitleParts } from "@/lib/signal-title";

/**
 * Yönetici öncelik kuyruğu — deterministik, kural tabanlı puanlama (AI değil).
 *
 * Her kayıt kalıcı veriden (vaka, sinyal, aksiyon, gözden geçirme, onay) gelir;
 * puan 0–100 arası, açıklanabilir faktörlerin toplamıdır. Kurallar sürümlüdür
 * (`PRIORITY_METHOD`) ve arayüzde aynen gösterilir.
 */

export const PRIORITY_METHOD = "rules_v4";
export const PRIORITY_DUE_SOON_DAYS = 3;
export const PRIORITY_MAX_ITEMS = 25;

export type PriorityKind =
  | "action_overdue"
  | "action_due_soon"
  | "action_blocked"
  | "decision_case"
  | "signal"
  | "review_overdue"
  | "review_due_soon"
  | "execution_approval"
  | "kpi_approval"
  | "business_finding";

export type FactorCode =
  | `finding_${FindingKind}`
  | "finding_impact"
  | "case_critical"
  | "case_warning"
  | "case_info"
  | "signal_critical"
  | "signal_warning"
  | "action_overdue"
  | "action_overdue_days"
  | "action_due_soon"
  | "review_overdue"
  | "review_overdue_days"
  | "review_due_soon"
  | "approval_execution"
  | "approval_kpi"
  | "waiting_days"
  | "age_days"
  | "confidence"
  | "life_safety"
  | "assigned_to_you"
  | "decide_by_overdue"
  | "decide_by_soon"
  | "action_blocked"
  | "blocked_days";

export interface PriorityFactor {
  code: FactorCode;
  points: number;
  value?: number;
}

export interface PriorityItem {
  id: string;
  kind: PriorityKind;
  refId: string;
  title: string;
  kpi: KpiTitleParts | null;
  /** Kâr Merkezi bulgusu: başlık kullanıcının dilinde yeniden kurulur. */
  finding?: Finding;
  score: number;
  factors: PriorityFactor[];
  href: string;
  occurredAt: string;
  dueAt: string | null;
  owner: string | null;
  /** Ölçeklemeden önceki ham faktör toplamı; `score`dan büyükse faktörler 100'e orantılı ölçeklenmiştir. */
  rawScore: number;
}

const DAY = 86_400_000;

/** Tam gün farkı (taban). */
export function wholeDaysSince(at: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - at.getTime()) / DAY));
}

export const PRIORITY_SCORE_CAP = 100;

/**
 * Faktör puanlarını üst sınıra orantılı ölçekler (en büyük kalan yöntemi).
 * Ham toplam ≤ 100 ise faktörler aynen kalır. Aksi halde her faktör
 * `taban(p × 100 / ham)` alır; kalan puanlar kesir kısmı en büyük olan faktörlere
 * birer birer verilir (eşitlikte listede önce gelen). Faktör sırası korunur,
 * negatif veya gizli faktör eklenmez; gösterilen puanların toplamı her zaman `score`dur.
 */
export function scaleFactors(factors: PriorityFactor[], cap = PRIORITY_SCORE_CAP): PriorityFactor[] {
  const positive = factors
    .map((factor) => ({ ...factor, points: Math.max(0, Math.round(factor.points)) }))
    .filter((factor) => factor.points > 0);
  const total = positive.reduce((sum, factor) => sum + factor.points, 0);
  if (total <= cap) return positive;
  const shares = positive.map((factor, index) => {
    const exact = (factor.points * cap) / total;
    return { index, floor: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let left = cap - shares.reduce((sum, share) => sum + share.floor, 0);
  const order = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  const bonus = new Set<number>();
  for (const share of order) {
    if (left <= 0) break;
    bonus.add(share.index);
    left -= 1;
  }
  return positive
    .map((factor, index) => ({ ...factor, points: shares[index].floor + (bonus.has(index) ? 1 : 0) }))
    .filter((factor) => factor.points > 0);
}

function finish(items: Omit<PriorityItem, "score" | "rawScore">[]): PriorityItem[] {
  return items.map((item) => {
    const rawScore = item.factors.reduce((sum, factor) => sum + Math.max(0, Math.round(factor.points)), 0);
    const factors = scaleFactors(item.factors);
    return { ...item, factors, rawScore, score: factors.reduce((sum, factor) => sum + factor.points, 0) };
  });
}

function base(kind: PriorityKind, refId: string, title: string, href: string, occurredAt: Date) {
  return { id: `${kind}:${refId}`, kind, refId, title, href, occurredAt: occurredAt.toISOString(), kpi: null, dueAt: null, owner: null };
}

export interface CaseOwnership {
  assigneeName: string;
  assignedToViewer: boolean;
  /** Karar son tarihi (YYYY-MM-DD, UTC) ve bugüne göre kalan gün (negatif = geçti). */
  decideBy: string | null;
  decideByDays: number | null;
}

export function scoreCase(
  row: { id: string; title: string; severity: string; confidence: number | null; createdAt: Date; ownership?: CaseOwnership | null },
  now: Date
): PriorityItem {
  const severity: FactorCode = row.severity === "critical" ? "case_critical" : row.severity === "warning" ? "case_warning" : "case_info";
  const severityPoints = severity === "case_critical" ? 55 : severity === "case_warning" ? 35 : 15;
  const age = wholeDaysSince(row.createdAt, now);
  const confidence = Math.max(0, Math.min(100, Number(row.confidence) || 0));
  const own = row.ownership ?? null;
  const factors: PriorityFactor[] = [
    { code: severity, points: severityPoints },
    { code: "age_days", points: Math.min(15, age), value: age },
    row.confidence === null
      ? { code: "life_safety", points: 45 }
      : { code: "confidence", points: Math.min(10, Math.round(confidence / 10)), value: confidence },
  ];
  if (own?.assignedToViewer) factors.push({ code: "assigned_to_you", points: 10 });
  if (own?.decideByDays !== null && own?.decideByDays !== undefined) {
    if (own.decideByDays < 0) factors.push({ code: "decide_by_overdue", points: 20, value: -own.decideByDays });
    else if (own.decideByDays <= PRIORITY_DUE_SOON_DAYS) factors.push({ code: "decide_by_soon", points: 10, value: own.decideByDays });
  }
  return finish([
    {
      ...base("decision_case", row.id, row.title, "/dashboard/decisions", row.createdAt),
      owner: own?.assigneeName ?? null,
      dueAt: own?.decideBy ? `${own.decideBy}T00:00:00.000Z` : null,
      factors,
    },
  ])[0];
}

export function scoreSignal(
  row: { id: string; title: string; severity: string; createdAt: Date; kpi: KpiTitleParts | null },
  now: Date
): PriorityItem | null {
  if (row.severity !== "critical" && row.severity !== "warning") return null;
  const age = wholeDaysSince(row.createdAt, now);
  return finish([
    {
      ...base("signal", row.id, row.title, "/dashboard/alerts", row.createdAt),
      kpi: row.kpi,
      factors: [
        row.severity === "critical" ? { code: "signal_critical", points: 45 } : { code: "signal_warning", points: 25 },
        { code: "age_days", points: Math.min(10, age), value: age },
      ],
    },
  ])[0];
}

export function scoreAction(
  row: { id: string; title: string; owner: string; dueAt: Date | null; createdAt: Date; blockedSince?: Date | null },
  now: Date
): PriorityItem | null {
  const factors: PriorityFactor[] = [];
  let kind: PriorityKind | null = null;
  if (row.dueAt) {
    const diff = row.dueAt.getTime() - now.getTime();
    if (diff < 0) {
      const days = Math.max(1, Math.floor(-diff / DAY));
      kind = "action_overdue";
      factors.push({ code: "action_overdue", points: 60 }, { code: "action_overdue_days", points: Math.min(30, 3 * days), value: days });
    } else {
      const daysLeft = Math.floor(diff / DAY);
      if (daysLeft <= PRIORITY_DUE_SOON_DAYS) {
        kind = "action_due_soon";
        factors.push({ code: "action_due_soon", points: 35 + (PRIORITY_DUE_SOON_DAYS - daysLeft) * 5, value: daysLeft });
      }
    }
  }
  if (row.blockedSince) {
    const blocked = wholeDaysSince(row.blockedSince, now);
    kind ??= "action_blocked";
    factors.push({ code: "action_blocked", points: 40 }, { code: "blocked_days", points: Math.min(15, blocked), value: blocked });
  }
  if (!kind) return null;
  return finish([
    {
      ...base(kind, row.id, row.title, "/dashboard/actions", row.createdAt),
      dueAt: row.dueAt ? row.dueAt.toISOString() : null,
      owner: row.owner,
      factors,
    },
  ])[0];
}

/** `daysUntil`: gözden geçirme tarihine kalan takvim günü (negatif = gecikmiş). */
export function scoreReview(
  row: { decisionId: string; title: string; reviewDate: string; daysUntil: number; scheduledBy: string | null }
): PriorityItem | null {
  const at = new Date(`${row.reviewDate}T00:00:00.000Z`);
  const common = { ...base("review_overdue", row.decisionId, row.title, "/dashboard/decision-ledger", at), dueAt: at.toISOString(), owner: row.scheduledBy };
  if (row.daysUntil < 0) {
    const days = -row.daysUntil;
    return finish([
      {
        ...common,
        factors: [
          { code: "review_overdue", points: 40 },
          { code: "review_overdue_days", points: Math.min(25, 2 * days), value: days },
        ],
      },
    ])[0];
  }
  if (row.daysUntil > PRIORITY_DUE_SOON_DAYS) return null;
  return finish([
    {
      ...common,
      id: `review_due_soon:${row.decisionId}`,
      kind: "review_due_soon",
      factors: [{ code: "review_due_soon", points: 25 + (PRIORITY_DUE_SOON_DAYS - row.daysUntil) * 3, value: row.daysUntil }],
    },
  ])[0];
}

export function scoreExecutionApproval(row: { id: string; title: string; createdAt: Date }, now: Date): PriorityItem {
  const waiting = wholeDaysSince(row.createdAt, now);
  return finish([
    {
      ...base("execution_approval", row.id, row.title, "/dashboard/actions", row.createdAt),
      factors: [
        { code: "approval_execution", points: 50 },
        { code: "waiting_days", points: Math.min(20, 2 * waiting), value: waiting },
      ],
    },
  ])[0];
}

export function scoreKpiApproval(row: { id: string; title: string; waitingSince: Date }, now: Date): PriorityItem {
  const waiting = wholeDaysSince(row.waitingSince, now);
  return finish([
    {
      ...base("kpi_approval", row.id, row.title, "/dashboard/kpi", row.waitingSince),
      factors: [
        { code: "approval_kpi", points: 30 },
        { code: "waiting_days", points: Math.min(10, waiting), value: waiting },
      ],
    },
  ])[0];
}

const FINDING_POINTS: Record<FindingKind, number> = { below_cost: 55, stockout: 45, margin_squeeze: 40, decline: 25, dead_stock: 20 };

/** Etki puanı: bulgunun TL etkisinin aylık ciroya binde oranı (en çok 20). */
export function scoreFinding(finding: Finding, title: string, monthlyRevenue: number, asOf: string): PriorityItem {
  const share = monthlyRevenue > 0 ? Math.min(1000, Math.round((finding.impact / monthlyRevenue) * 1000)) : 0;
  return {
    ...finish([
      {
        ...base("business_finding", `${finding.kind}:${finding.productId}`, title, "/dashboard/profit", new Date(`${asOf}T00:00:00.000Z`)),
        factors: [
          { code: `finding_${finding.kind}`, points: FINDING_POINTS[finding.kind] },
          { code: "finding_impact", points: Math.min(20, share), value: share },
        ],
      },
    ])[0],
    finding,
  };
}

/** Puan azalan; eşitlikte daha eski kayıt önce; sonra kimlik (kararlı sıra). */
export function rankPriorities(items: PriorityItem[], limit = PRIORITY_MAX_ITEMS): PriorityItem[] {
  // Puan 100'de kesildiği için sıra puana bırakılmaz: can güvenliği her işin önündedir.
  const lifeSafety = (item: PriorityItem) => Number(item.factors.some((factor) => factor.code === "life_safety"));
  return [...items]
    .sort((a, b) => lifeSafety(b) - lifeSafety(a) || b.score - a.score || a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
    .slice(0, limit);
}
