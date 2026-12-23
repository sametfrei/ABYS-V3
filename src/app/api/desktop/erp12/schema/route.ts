import { NextRequest, NextResponse } from "next/server";
import { denyUnlessDesktop } from "@/lib/desktop-auth";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { Erp12InstallError, resolveDesktopOrgId } from "@/lib/connectors/erp12-install";
import { ERP12_CONNECTION_ENV } from "@/lib/connectors/templates/erp12-sqlserver";
import { readErp12SchemaMap } from "@/lib/connectors/erp12-direct";
import { listConnectorConfigs } from "@/lib/db/repos/connectors";

export const dynamic = "force-dynamic";

/** GET — ERP12 tablo haritası (yalnızca masaüstü ana süreci). Dosyayı kullanıcı kaydeder; hiçbir yere gönderilmez. */
export async function GET(req: NextRequest) {
  const denied = denyUnlessDesktop(req);
  if (denied) return denied;
  try {
    const row = (await listConnectorConfigs(await resolveDesktopOrgId())).find((c) => c.connectorId === "sqlserver" && c.config.kind === "sql" && c.config.connectionStringEnvVar === ERP12_CONNECTION_ENV);
    if (!row) return NextResponse.json({ error: "not_connected" }, { status: 409 });
    return NextResponse.json(await readErp12SchemaMap(row), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Erp12InstallError) return NextResponse.json({ error: error.code }, { status: 400 });
    logSafeServerError("desktop-erp12-schema", error);
    return NextResponse.json({ error: "erp12_schema_failed" }, { status: 500 });
  }
}
