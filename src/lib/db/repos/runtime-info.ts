import { getDb } from "../client";
import { TAIS_ORG_CODE } from "@/lib/demo/tais/constants";

/**
 * Oturum kurumunun veri modu girdileri: yerleşik demo kurumu mu ve kaç etkin
 * veri bağlantısı var. Sorgular yalnızca verilen org_id ile sınırlıdır.
 */
export async function getOrgDataModeInputs(
  orgId: string
): Promise<{ isDemoOrg: boolean; enabledConnectors: number }> {
  const db = getDb();
  const org = await db.query<{ code: string | null }>("SELECT code FROM organizations WHERE id = $1", [orgId]);
  const connectors = await db.query<{ n: number | string }>(
    "SELECT COUNT(*)::int AS n FROM connector_configs WHERE org_id = $1 AND enabled = true",
    [orgId]
  );
  return {
    isDemoOrg: org.rows[0]?.code === TAIS_ORG_CODE,
    enabledConnectors: Number(connectors.rows[0]?.n ?? 0),
  };
}
