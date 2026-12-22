import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { localizedError, permissionDenied } from "@/lib/api-i18n";
import { listSourceRecords, listSourceSummaries, sourceBelongsToOrg } from "@/lib/db/repos/source-records";
import { CANONICAL_ENTITY_NAMES } from "@/lib/connectors/types";

const ENTITIES = new Set<string>(CANONICAL_ENTITY_NAMES);

/**
 * GET /api/source-records — ERP/kaynak sistemden alınan kayıtları işlenmemiş
 * haliyle listeler. Parametresiz: kaynak ve tür özetleri. `configId` + `entity`
 * ile: o türün kayıtları (`q` arama, `limit` ≤ 100, `offset` ≤ 50.000).
 * org_id oturumdan gelir; salt okunurdur.
 */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) return await permissionDenied("view_decisions");

  const params = req.nextUrl.searchParams;
  const configId = params.get("configId");
  const entity = params.get("entity");
  // Özet (tüm kayıtlarda gruplama) yalnızca parametresiz istekte hesaplanır; sayfa istekleri hızlı kalır.
  if (configId === null && entity === null) return NextResponse.json({ sources: await listSourceSummaries(session.orgId) });

  const limit = Number(params.get("limit") ?? 50);
  const offset = Number(params.get("offset") ?? 0);
  const query = params.get("q") ?? "";
  if (
    !configId ||
    !/^[A-Za-z0-9:_-]{1,100}$/.test(configId) ||
    !entity ||
    !ENTITIES.has(entity) ||
    !Number.isInteger(limit) || limit < 1 || limit > 100 ||
    !Number.isInteger(offset) || offset < 0 || offset > 50_000 ||
    query.length > 80
  ) {
    return localizedError(req, "api.sourceRecords.invalidParams", 400);
  }
  // Başka kurumun bağlantı kimliği bu kurumun özetinde bulunmaz: 404.
  if (!(await sourceBelongsToOrg(session.orgId, configId))) return localizedError(req, "api.sourceRecords.unknownSource", 404);
  const page = await listSourceRecords(session.orgId, { configId, entity, query, limit, offset });
  return NextResponse.json({ configId, entity, offset, limit, ...page });
}
