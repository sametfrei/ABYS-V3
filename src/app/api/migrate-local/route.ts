import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db/client";
import { getSession } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { insertCases } from "@/lib/db/repos/decisions";
import type { AiDecisionCase } from "@/lib/ai/provider";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { localizedError } from "@/lib/api-i18n";
import { getSector } from "@/lib/sectors";
import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const localId = z.string().trim().min(1).max(120);

/** Prototip vaka yükü: yalnızca beklenen alanlar, sınırlı boyutlarla (P0.9). */
const caseSchema = z
  .object({
    categoryId: text(80),
    categoryLabel: text(200),
    severity: z.enum(["critical", "warning", "info", "healthy"]),
    title: text(300),
    businessImpact: z.string().max(4000).default(""),
    confidence: z.number().min(0).max(100),
    confidenceRationale: z.string().max(4000).default(""),
    evidence: z.array(z.object({}).passthrough()).max(50).default([]),
    assumptions: z.array(z.string().max(1000)).max(50).default([]),
    historicalComparison: z.string().max(4000).default(""),
    counterfactual: z.object({}).passthrough().default({}),
    options: z.array(z.object({}).passthrough()).max(20).default([]),
    recommendedOptionRank: z.number().int().min(0).max(20).default(0),
  })
  .strip();

const bodySchema = z.object({
  sectorId: z.string().trim().min(1).max(40),
  cases: z.array(z.object({ localId, case: caseSchema, status: z.string().max(40).optional() })).max(200).default([]),
  auditEvents: z
    .array(
      z.object({
        localId,
        type: z.string().max(80).optional(),
        actor: z.string().max(120).optional(),
        summary: text(500),
        detail: z.string().max(2000).optional(),
      })
    )
    .max(1000)
    .default([]),
});
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * Prototip (localStorage) verisinin tek seferlik sunucu göçü.
 * Oturum zorunlu; her şey oturumdaki kuruma yazılır. Idempotent: aynı
 * localId ikinci kez gönderilirse atlanır (audit detail üzerinden izlenir).
 */
export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "ingest_data")) {
    return NextResponse.json({ error: permissionError("ingest_data") }, { status: 403 });
  }

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Gövde çok büyük." }, { status: 413 });
  }
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return localizedError(req, "api.common.invalidBody", 400);
  }
  if (!raw || typeof raw !== "object" || typeof (raw as { sectorId?: unknown }).sectorId !== "string") {
    return localizedError(req, "api.common.sectorIdRequired", 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return localizedError(req, "api.common.invalidBody", 400);
  const body = parsed.data;
  const sectorId = getSector(body.sectorId)?.id;
  if (!sectorId) return localizedError(req, "api.common.sectorIdRequired", 400);
  const caseItems = body.cases;
  const auditItems = body.auditEvents;

  const db = getDb();
  // Daha önce göçmüş localId'ler (migration audit kayıtlarının detail alanında)
  const prior = await db.query<{ detail: string }>(
    "SELECT detail FROM audit_events WHERE org_id = $1 AND type = 'local_migration' AND detail IS NOT NULL",
    [session.orgId]
  );
  const migrated = new Set(prior.rows.map((r) => r.detail));

  let cases = 0;
  for (const item of caseItems) {
    if (!item.localId || migrated.has(item.localId)) continue;
    await insertCases(session.orgId, sectorId, [item.case as unknown as AiDecisionCase]);
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.displayName,
      type: "local_migration",
      summary: "Prototip vakası taşındı",
      detail: item.localId,
    });
    cases++;
  }

  let audits = 0;
  for (const ev of auditItems) {
    if (!ev.localId || migrated.has(ev.localId)) continue;
    await recordAuditEvent({
      orgId: session.orgId,
      // P0.9: denetim olayının yazarı daima oturumdaki kullanıcıdır; istemcinin
      // bildirdiği aktör yalnızca özet içinde etiket olarak taşınır.
      actor: session.displayName,
      type: "local_migration",
      summary: `[prototip${ev.actor ? ` · ${ev.actor.trim().slice(0, 80)}` : ""}] ${ev.summary}`,
      detail: ev.localId,
    });
    audits++;
  }

  return NextResponse.json({ migrated: { cases, audits }, skipped: migrated.size });
}
