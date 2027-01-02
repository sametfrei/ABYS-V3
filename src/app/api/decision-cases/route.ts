import { assessSafety, isMinorDefect } from "@/lib/ai/assess-safety";
import { DEFECT_RULE } from "@/lib/ai/safety-prompt";
import { completeWorkCalculations, decisionFactsForPrompt } from "@/lib/decision-facts";
import { fixedSafetyCase } from "@/lib/safety-steps";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { cookies } from "next/headers";
import { activePolicy } from "@/lib/ai/provider";
import { getSector } from "@/lib/sectors";
import { streamedJsonResponse } from "@/lib/ai/stream-route";
import { buildKnowledgeBlock } from "@/lib/domain-knowledge";
import { NO_CONSTRAINTS_TEXT, verifyDecisionCases } from "@/lib/ai/verify-cases";
import { listDefinitions } from "@/lib/db/repos/kpi-registry";
import { kpiLabelsForDefinitions } from "@/lib/ai/definition-labels";
import type { KpiLabel } from "@/lib/ai/number-claims";
import { assessCalculations } from "@/lib/ai/assess-calculations";
import { customerRoleForPrompt } from "@/lib/customer-role";
import { decisionReadingForPrompt, readDecision, thinkThrough } from "@/lib/ai/decision-reading";
import { modelCalculationsForPrompt, type ModelCalculations, withAdded } from "@/lib/model-calculations";
import { calculateFromText, calculationsForPrompt } from "@/lib/text-calculations";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { enforceAiRate } from "@/lib/ai/rate";
import { AiGateError } from "@/lib/ai/gate";
import { checkAnonymousRate } from "@/lib/rate-limit";
import { isPublicDemoEnabled } from "@/lib/public-demo";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { insertCases, listCasesForOrg, buildServerMemory } from "@/lib/db/repos/decisions";
import { getConfidenceCalibration } from "@/lib/db/repos/decision-ledger";
import { withCalibratedConfidence } from "@/lib/decision-calibration";
import { logModelRun } from "@/lib/db/repos/model-runs";
import { collectAiUsage } from "@/lib/ai/usage";
import { getGatedAnonymousProvider, getGatedProvider, modelForProvider } from "@/lib/ai/instrumented";
import { getDb } from "@/lib/db/client";
import { parseBody } from "@/lib/validation";
import { localizedError, localizedErrorWith, permissionDenied, rateLimitText } from "@/lib/api-i18n";

/** Kurumun kayıtlı vakaları (oturum gerekli; org daima oturumdan). */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  const sectorId = req.nextUrl.searchParams.get("sectorId") ?? undefined;
  const [cases, calibration] = await Promise.all([
    listCasesForOrg(session.orgId, sectorId),
    getConfidenceCalibration(session.orgId),
  ]);
  const db = getDb();
  // Karar sahibi özeti: yalnız ad, son tarih ve oturum sahibine atanıp atanmadığı (başka kullanıcı kimliği verilmez).
  const owners = new Map(
    (
      await db.query<{ id: string; assignee_id: string | null; assignee_name: string | null; decide_by: string | Date | null }>(
        "SELECT id, assignee_id, assignee_name, decide_by FROM decision_cases WHERE org_id = $1 AND id = ANY($2) AND assignee_id IS NOT NULL",
        [session.orgId, cases.map((c) => c.id)]
      )
    ).rows.map((row) => [
      row.id,
      {
        name: row.assignee_name ?? "",
        decideBy: row.decide_by ? new Date(row.decide_by).toISOString().slice(0, 10) : null,
        assignedToMe: row.assignee_id === session.userId,
      },
    ])
  );
  const enriched = await Promise.all(
    cases.map(async (storedCase) => {
      const record = await db.query<{ id: string }>(
        "SELECT id FROM decision_records WHERE org_id = $1 AND case_id = $2 ORDER BY created_at ASC LIMIT 1",
        [session.orgId, storedCase.id]
      );
      return { ...storedCase, decisionId: record.rows[0]?.id, owner: owners.get(storedCase.id) ?? null };
    })
  );
  return NextResponse.json({ cases: enriched, calibration });
}

export const maxDuration = 600;

const MAX_DATA_LEN = 12000;

/**
 * POST /api/decision-cases gövdesi. `org_id` ve bilinmeyen alanlar zod
 * tarafından sessizce atılır — kurum kimliği yalnızca oturumdan gelir.
 * `data` trim edilir; boşluktan ibaret veri 400 döner. `constraints` ve
 * `decisionMemory` isteğe bağlıdır ve mevcut varsayılan davranış korunur.
 */
const decisionCasesBodySchema = z.object({
  sectorId: z.unknown().optional(),
  data: z.unknown(),
  constraints: z.unknown().optional(),
  decisionMemory: z.unknown().optional(),
});


/**
 * Sayı doğrulamasında KPI bağı ve birimi için kurumun KPI tanımları (oturumsuzsa yok).
 * Güncel sektör paketi KPI'larının İngilizce adı aynı KPI'nın takma adıdır.
 */
async function kpiLabels(orgId: string | undefined): Promise<KpiLabel[]> {
  if (!orgId) return [];
  return kpiLabelsForDefinitions(await listDefinitions(orgId).catch(() => []));
}

export async function POST(req: NextRequest) {
  const parsedBody = await parseBody(req, decisionCasesBodySchema);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  if (body.sectorId !== undefined && typeof body.sectorId !== "string") {
    return localizedError(req, "api.cases.sectorString", 400);
  }
  if (typeof body.data !== "string") {
    return localizedError(req, "api.cases.dataRequired", 400);
  }
  const data = body.data.trim();
  if (data.length === 0) {
    return localizedError(req, "api.cases.dataRequired", 400);
  }
  if (data.length > MAX_DATA_LEN) {
    return localizedErrorWith(req, "api.cases.dataTooLong", 400, { max: MAX_DATA_LEN });
  }
  if (body.constraints !== undefined && typeof body.constraints !== "string") {
    return localizedError(req, "api.cases.constraintsString", 400);
  }
  if (body.decisionMemory !== undefined && typeof body.decisionMemory !== "string") {
    return localizedError(req, "api.cases.memoryString", 400);
  }

  const cookieStore = await cookies();
  const session = await getSession(cookieStore.get(SESSION_COOKIE)?.value);
  const sector = getSector(session?.sectorId ?? body.sectorId);

  if (!sector) {
    return localizedError(req, "api.scenarios.invalidSector", 400);
  }

  const constraints =
    body.constraints?.trim() ||
    NO_CONSTRAINTS_TEXT;

  // Kullanıcının sayılarından yapılan hesaplar sektör paketinin önüne konur: model
  // hesabı kendisi yapmaz, hazır değeri alıntılar; sayı doğrulaması da bunları kaynak sayar.
  const calculations = calculateFromText(data);
  if (!session) {
    // Oturumsuz erişim varsayılan olarak kapalıdır — yalnızca ABYS_PUBLIC_DEMO=1
    // ile açık deneme akışı için geri açılır (bkz. src/lib/public-demo.ts).
    if (!isPublicDemoEnabled()) {
      return localizedError(req, "api.auth.sessionRequired", 401);
    }
    // Oturumsuz istekler IP başına sınırlıdır (AI kaynak tüketimine karşı).
    const rate = checkAnonymousRate(req, false);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: await rateLimitText(rate) },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec ?? 60) } }
      );
    }
    // Oturum varsa yetki SUNUCUDA denetlenir (denetçi analiz çalıştıramaz).
  } else if (!hasPermission(session.role, "run_analysis")) {
    return await permissionDenied("run_analysis");
  }
  if (session) {
    // Oturumlu AI çağrıları kurum başına dakikalık sınıra tabidir (maliyet/kota koruması).
    const limited = await enforceAiRate(session.orgId, "decision-cases");
    if (limited) return limited;
  }

  // Oturum varsa hafıza SUNUCUDAKİ gerçek kararlar+sonuçlardan kurulur
  // (org-izolasyonlu, kanıtlanmış dersler öne alınır — öğrenme halkası).
  // Oturum yoksa prototip akışı istemcinin gönderdiği özeti kullanır.
  const decisionMemory = session
    ? await buildServerMemory(session.orgId, sector.id)
    : body.decisionMemory?.trim() || "";
  if (session) {
    console.info(
      `[ogrenme] kurumsal hafiza prompt'a beslendi: ${decisionMemory.length} karakter` +
        (decisionMemory.includes("Ders:") ? " (kayitli ders iceriyor)" : "")
    );
  }

  return streamedJsonResponse(async () => {
    const startedAt = Date.now();
    // P0.5: bu rota kendi model_runs kaydını yazar; AI kapısı yine zorunludur.
    const provider = session ? await getGatedProvider({ orgId: session.orgId }) : await getGatedAnonymousProvider();
    // Teşhis + seçenekler birden çok model çağrısıdır; token/kredi toplamı
    // hata durumunda da tek model_runs kaydına yazılır.
    const safetyHazards = await assessSafety(provider, data);
    const safetyDefect = await isMinorDefect(provider, data, safetyHazards);
    if (safetyHazards.length > 0 && !safetyDefect) {
      // Can güvenliğinde kartı model yazmaz (safety-steps.ts); model koşusu ve kalibrasyon da yoktur.
      const cases = [fixedSafetyCase(data, safetyHazards)];
      if (session) await insertCases(session.orgId, sector.id, cases);
      return { cases, providerId: provider.id, persisted: !!session };
    }
    const notes = await thinkThrough(provider, data);
    const firstCalculations = completeWorkCalculations(data, await assessCalculations(provider, data, calculations, notes));
    const resultsWith = (model: ModelCalculations) =>
      [safetyDefect ? DEFECT_RULE : "", customerRoleForPrompt(data), calculationsForPrompt(calculations), modelCalculationsForPrompt(model), decisionFactsForPrompt(data, model)].filter(Boolean).join("\n\n");
    // Okuma model metnidir; sayı denetiminin kaynakları (domainKnowledge) arasına konmaz. Dayandığı işlem ise kodun hesabıdır.
    const checked = await readDecision(provider, data, resultsWith(firstCalculations), notes);
    const modelCalculations = withAdded(firstCalculations, checked?.added ?? []);
    const results = resultsWith(modelCalculations);
    const decisionReading = decisionReadingForPrompt(checked?.reading ?? null);
    const domainKnowledge = [
      results,
      buildKnowledgeBlock(sector.id),
    ].filter(Boolean).join("\n\n");
    const outcome = await collectAiUsage(() =>
      provider.analyzeDecisionCases({
        sectorLabel: sector.label,
        riskCategories: sector.riskCategories,
        constraints,
        decisionMemory,
        domainKnowledge,
        decisionReading,
        data,
      })
    );
    const usage = outcome.usage;
    if (!outcome.ok) {
      const error = outcome.error;
      // Başarısız sağlayıcı çağrısı da kaydedilir; Operasyon ekranı çöken
      // bir sağlayıcıyı "veri yok" sanmasın. Hata metni kaydedilmez.
      // Kapı reddi gerçek model çağrısı değildir; kaydedilmez (bütçe şişmez).
      if (session && !(error instanceof AiGateError)) {
        await logModelRun({
          orgId: session.orgId,
          taskType: "decision_cases",
          provider: provider.id,
          model: modelForProvider(provider.id),
          policy: activePolicy(),
          latencyMs: Date.now() - startedAt,
          outputValid: false,
          resultCount: 0,
          actor: session.displayName,
          usage,
        }).catch(() => {});
      }
      throw error;
    }
    const rawCases = outcome.value;
    // Deterministik doğrulama: desteksiz sayıları işaretle, yapısal tutarlılığı onar.
    const verified = verifyDecisionCases(rawCases, {
      data,
      constraints,
      domainKnowledge,
      decisionMemory,
    }, { labels: await kpiLabels(session?.orgId), calculations });
    const verifiedCases = verified.cases.map((c) => ({ ...c, calculations, modelCalculations, ...(safetyDefect ? { safetyDefect } : {}) }));
    // Kapalı döngü: kurumun kendi ölçülmüş sonuçlarıyla güven kalibrasyonu.
    // Ham güven ve Türkçe açıklama payload'da saklanır. Oturumsuz akışta
    // kurum yoktur; güven değiştirilmez.
    const calibration = session ? await getConfidenceCalibration(session.orgId) : null;
    const cases = calibration
      ? verifiedCases.map((c) => withCalibratedConfidence(c, calibration))
      : verifiedCases;
    // Oturum varsa: vakalar + model çalışma kaydı kurum adına kalıcılaşır.
    if (session) {
      if (cases.length > 0) await insertCases(session.orgId, sector.id, cases);
      await logModelRun({
        orgId: session.orgId,
        taskType: "decision_cases",
        provider: provider.id,
        model: modelForProvider(provider.id),
        policy: activePolicy(),
        latencyMs: Date.now() - startedAt,
        outputValid: cases.length > 0,
        resultCount: cases.length,
        actor: session.displayName,
        usage,
      }).catch(() => {});
    }
    return { cases, providerId: provider.id, persisted: !!session };
  });
}
