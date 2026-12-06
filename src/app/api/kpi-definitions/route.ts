import { NextRequest, NextResponse } from "next/server";
import { packDefinitionEnglish } from "@/lib/industry/packs";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { parseBody } from "@/lib/validation";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { upsertDefinition, listDefinitions, definitionsWithLatestRevisionBy } from "@/lib/db/repos/kpi-registry";
import { getGovernancePolicy } from "@/lib/db/repos/governance-policy";
import { localizedError, localizedErrorFromCookies, permissionDenied } from "@/lib/api-i18n";

const postSchema = z.object({
  name: z.string().trim().min(1).max(300),
  description: z.string().trim().max(20000).optional(),
  unit: z.string().trim().max(100).optional(),
  formulaText: z.string().trim().max(20000).optional(),
  owner: z.string().trim().max(300).optional(),
  department: z.string().trim().max(300).optional(),
  target: z.number().optional(),
  warnThreshold: z.number().optional(),
  criticalThreshold: z.number().optional(),
  updateFrequency: z.string().trim().max(100).optional(),
});

/** KPI kayıt defteri: org'a ait KPI tanımlarını listeler. */
export async function GET() {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return await localizedErrorFromCookies("api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }

  const [definitions, policy, authoredByMe] = await Promise.all([
    listDefinitions(session.orgId),
    getGovernancePolicy(session.orgId),
    definitionsWithLatestRevisionBy(session.orgId, session.userId),
  ]);
  // Yalnızca değiştirilmemiş paket kaynaklı tanımlara EN ad/formül eklenir;
  // kullanıcının oluşturduğu veya düzenlediği tanımlara dokunulmaz.
  // Dört göz: yalnız oturum sahibine göre bir işaret döner; başka kullanıcı kimliği verilmez.
  return NextResponse.json({
    definitions: definitions.map((definition) => ({
      ...definition,
      ...packDefinitionEnglish(definition),
      latestRevisionByCurrentUser: authoredByMe.has(definition.id),
    })),
    capabilities: {
      canValidate: hasPermission(session.role, "validate_kpi_definition"),
      canApprove: hasPermission(session.role, "approve_kpi_definition"),
      fourEyesKpiApproval: policy.fourEyesKpiApproval,
    },
  });
}

/**
 * Yeni KPI tanımı ekler veya aynı isimdeki tanımı günceller (upsert).
 *
 * İzin `edit_kpi`: KPI ekranını gören ve seri kaydedebilen roller tanım da
 * önerebilir. Tanım bu aşamada yalnızca "hesaplanabilir"dir; sınıflandırmaya
 * katılması için ayrıca yapısal doğrulama ve `approve_kpi_definition`
 * yetkili insan onayı gerekir. Mevcut onaylı tanımın güncellenmesi onayı
 * düşürür (veritabanı tetikleyicisi).
 */
export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "edit_kpi")) {
    return await permissionDenied("edit_kpi");
  }

  const parsed = await parseBody(req, postSchema);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  const id = await upsertDefinition({
    orgId: session.orgId,
    name: body.name,
    description: body.description,
    unit: body.unit,
    formulaText: body.formulaText,
    owner: body.owner,
    department: body.department,
    target: body.target,
    warnThreshold: body.warnThreshold,
    criticalThreshold: body.criticalThreshold,
    updateFrequency: body.updateFrequency,
    actorId: session.userId,
    actorName: session.displayName,
  });

  return NextResponse.json({ id });
}
