import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { localizedError } from "@/lib/api-i18n";
import { parseBody } from "@/lib/validation";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import {
  KPI_SERIES_MERGE_METHODS,
  KpiSeriesMergeError,
  deleteKpiSeriesMergeContract,
  listKpiSeriesMergeContracts,
  upsertKpiSeriesMergeContract,
} from "@/lib/db/repos/kpi-series-merge";

/**
 * KPI seri birleştirme sözleşmeleri. Aynı etiketi üreten farklı konnektörler
 * varsayılan olarak ayrı serilerdir; tek seride birleştirme yalnızca burada
 * açıkça tanımlanan yöntemle yapılır. org_id yalnızca oturumdan gelir.
 * GET: view_decisions. POST/DELETE: approve_kpi_definition (seri anlamını değiştirir).
 */

const postSchema = z.object({
  label: z.string().trim().min(1).max(120),
  method: z.enum(KPI_SERIES_MERGE_METHODS as [string, ...string[]]),
  configIds: z.array(z.string().trim().min(1).max(64)).min(2).max(20),
  rationale: z.string().trim().min(10).max(1000),
});

async function sessionWith(permission: "view_decisions" | "approve_kpi_definition", req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return { error: localizedError(req, "api.auth.sessionRequired", 401) };
  if (!hasPermission(session.role, permission)) {
    return { error: NextResponse.json({ error: permissionError(permission) }, { status: 403 }) };
  }
  return { session };
}

export async function GET(req: NextRequest) {
  const auth = await sessionWith("view_decisions", req);
  if (auth.error) return auth.error;
  return NextResponse.json({ contracts: await listKpiSeriesMergeContracts(auth.session.orgId) });
}

export async function POST(req: NextRequest) {
  const auth = await sessionWith("approve_kpi_definition", req);
  if (auth.error) return auth.error;
  const parsed = await parseBody(req, postSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const contract = await upsertKpiSeriesMergeContract({
      orgId: auth.session.orgId,
      label: parsed.data.label,
      method: parsed.data.method as (typeof KPI_SERIES_MERGE_METHODS)[number],
      configIds: parsed.data.configIds,
      rationale: parsed.data.rationale,
      actor: auth.session.displayName,
    });
    await recordAuditEvent({
      orgId: auth.session.orgId,
      actor: auth.session.displayName,
      type: "kpi_series_merge_contract_saved",
      summary: `KPI seri birleştirme sözleşmesi: ${contract.label} (${contract.method}, ${contract.configIds.length} kaynak)`,
      detail: JSON.stringify({ label: contract.label, method: contract.method, configIds: contract.configIds }),
    });
    return NextResponse.json({ contract });
  } catch (error) {
    if (error instanceof KpiSeriesMergeError) {
      const key =
        error.code === "TOO_FEW_SOURCES"
          ? "api.kpiMerge.tooFewSources"
          : error.code === "UNKNOWN_CONFIG"
            ? "api.kpiMerge.unknownConfig"
            : "api.kpiMerge.invalid";
      return localizedError(req, key, 400);
    }
    throw error;
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await sessionWith("approve_kpi_definition", req);
  if (auth.error) return auth.error;
  const label = req.nextUrl.searchParams.get("label")?.trim() ?? "";
  if (!label || label.length > 120) return localizedError(req, "api.kpiMerge.invalid", 400);
  const removed = await deleteKpiSeriesMergeContract(auth.session.orgId, label);
  if (!removed) return localizedError(req, "api.kpiMerge.notFound", 404);
  await recordAuditEvent({
    orgId: auth.session.orgId,
    actor: auth.session.displayName,
    type: "kpi_series_merge_contract_deleted",
    summary: `KPI seri birleştirme sözleşmesi kaldırıldı: ${label}`,
    detail: JSON.stringify({ label }),
  });
  return NextResponse.json({ removed: true });
}
