import { getDb, migrate } from "../client";
import { recordAuditEventInTransaction } from "./audit";

/**
 * P0.8 — test kalıntısı karar vakalarını SİLMEDEN arşivleme.
 *
 * Seçenek A'nın güvenli biçimi: vakalar `status = 'archived'` olur, gerekçe ve
 * köken kanıtı `payload.archive` altında saklanır, her vaka için audit olayı
 * yazılır (hash zinciri korunur). Hiçbir satır silinmez; solution_runs, audit ve
 * diğer tablolar değişmez. Geri alma: `status = 'open'` + `payload.archive`
 * kaldırma (yeni bir audit olayıyla).
 *
 * Güvenlik kilitleri — biri bile tutmazsa hiçbir şey yazılmaz:
 *  - aday sayısı `expectedCount` ile birebir eşleşmeli;
 *  - adaylar `open` olmalı ve bağlı karar kaydı / aksiyon / sinyal bağı olmamalı;
 *  - kapsam yalnızca verilen org + kategori öneki + oluşturulma zaman aralığıdır.
 */
export const TEST_RESIDUE_ARCHIVE_VERSION = "p08-test-residue-archive-v1";

export interface TestResidueCriteria {
  orgId: string;
  categoryPrefix: string;
  createdFrom: string;
  createdTo: string;
  expectedCount: number;
}

export interface TestResidueCandidate {
  id: string;
  categoryId: string;
  status: string;
  confidence: number;
  createdAt: string;
  title: string;
  decisionRecords: number;
  actions: number;
  signalLinks: number;
  sources: string[];
}

export interface TestResidueArchiveResult {
  dryRun: boolean;
  archived: number;
  candidates: TestResidueCandidate[];
  blockers: string[];
}

class DryRunRollback extends Error {
  constructor(readonly result: TestResidueArchiveResult) {
    super("dry-run rollback");
  }
}

export async function archiveTestResidueCases(
  criteria: TestResidueCriteria,
  options: { dryRun?: boolean; actor: string; reason: string; evidenceRef: string; now?: Date }
): Promise<TestResidueArchiveResult> {
  await migrate();
  // Önek sabit metin olarak karşılaştırılır (LIKE kullanılmaz); boş önek tüm vakaları kapsardı.
  if (!criteria.categoryPrefix.trim()) throw new Error("categoryPrefix boş olamaz.");
  const dryRun = options.dryRun ?? true;
  const now = (options.now ?? new Date()).toISOString();
  try {
    return await getDb().transaction(async (tx) => {
      const rows = await tx.query<{
        id: string; category_id: string; status: string; confidence: number; created_at: string | Date; title: string;
        recs: number; acts: number; links: number; sources: string[] | null;
      }>(
        `SELECT c.id, c.category_id, c.status, c.confidence, c.created_at, c.title,
                (SELECT count(*)::int FROM decision_records r WHERE r.org_id = c.org_id AND r.case_id = c.id) AS recs,
                (SELECT count(*)::int FROM actions a JOIN decision_records r ON r.id = a.decision_id AND r.org_id = a.org_id
                  WHERE a.org_id = c.org_id AND r.case_id = c.id) AS acts,
                (SELECT count(*)::int FROM decision_case_signals l WHERE l.org_id = c.org_id AND l.case_id = c.id) AS links,
                (SELECT array_agg(coalesce(s.data_source, '?') || ':' || coalesce(s.source_name, '?') ORDER BY s.created_at)
                   FROM solution_runs s WHERE s.org_id = c.org_id AND s.case_id = c.id) AS sources
           FROM decision_cases c
          WHERE c.org_id = $1
            AND left(c.category_id, length($2)) = $2
            AND c.created_at >= $3::timestamptz AND c.created_at <= $4::timestamptz
            AND c.status <> 'archived'
          ORDER BY c.created_at, c.id
          FOR UPDATE OF c`,
        [criteria.orgId, criteria.categoryPrefix, criteria.createdFrom, criteria.createdTo]
      );
      const candidates: TestResidueCandidate[] = rows.rows.map((r) => ({
        id: r.id,
        categoryId: r.category_id,
        status: r.status,
        confidence: Number(r.confidence),
        createdAt: new Date(r.created_at).toISOString(),
        title: r.title,
        decisionRecords: Number(r.recs),
        actions: Number(r.acts),
        signalLinks: Number(r.links),
        sources: r.sources ?? [],
      }));
      const blockers: string[] = [];
      if (candidates.length !== criteria.expectedCount) {
        blockers.push(`aday sayısı ${candidates.length}, beklenen ${criteria.expectedCount}`);
      }
      for (const c of candidates) {
        if (c.status !== "open") blockers.push(`${c.id}: durum ${c.status}`);
        if (c.decisionRecords > 0) blockers.push(`${c.id}: ${c.decisionRecords} karar kaydı bağlı`);
        if (c.actions > 0) blockers.push(`${c.id}: ${c.actions} aksiyon bağlı`);
        if (c.signalLinks > 0) blockers.push(`${c.id}: ${c.signalLinks} sinyal bağı`);
      }
      const result: TestResidueArchiveResult = { dryRun, archived: 0, candidates, blockers };
      if (blockers.length > 0) throw new DryRunRollback(result);

      for (const c of candidates) {
        const archive = {
          version: TEST_RESIDUE_ARCHIVE_VERSION,
          reason: options.reason,
          evidenceRef: options.evidenceRef,
          archivedAt: now,
          archivedBy: options.actor,
          previousStatus: c.status,
          sources: c.sources,
        };
        await tx.query(
          `UPDATE decision_cases
              SET status = 'archived', payload = jsonb_set(payload, '{archive}', $3::jsonb, true)
            WHERE org_id = $1 AND id = $2 AND status = 'open'`,
          [criteria.orgId, c.id, JSON.stringify(archive)]
        );
        await recordAuditEventInTransaction(tx, {
          orgId: criteria.orgId,
          actor: options.actor,
          type: "test_residue_archived",
          summary: `Test kalıntısı vaka arşivlendi (silinmedi): ${c.title}`,
          detail: JSON.stringify({ caseId: c.id, categoryId: c.categoryId, ...archive }),
        });
        result.archived++;
      }
      if (dryRun) throw new DryRunRollback(result);
      return result;
    });
  } catch (error) {
    if (error instanceof DryRunRollback) return error.result;
    throw error;
  }
}
