import { NextRequest, NextResponse } from "next/server";
import { denyUnlessDesktop } from "@/lib/desktop-auth";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { Erp12InstallError, getErp12Progress, startErp12Install } from "@/lib/connectors/erp12-install";

export const dynamic = "force-dynamic";

/**
 * Masaüstü ERP12 kurulumu (yalnızca ABYS masaüstü ana süreci; bkz. desktop-auth).
 * Kullanıcı oturumu gerektirmez; anahtar yalnızca yerel ana süreçte bulunur.
 */
export async function GET(req: NextRequest) {
  const denied = denyUnlessDesktop(req);
  if (denied) return denied;
  return NextResponse.json(getErp12Progress(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const denied = denyUnlessDesktop(req);
  if (denied) return denied;
  try {
    return NextResponse.json(await startErp12Install(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Erp12InstallError) {
      if (error.code === "invalid_template") logSafeServerError("desktop-erp12", error);
      return NextResponse.json({ error: error.code }, { status: 400 });
    }
    logSafeServerError("desktop-erp12", error);
    return NextResponse.json({ error: "erp12_install_failed" }, { status: 500 });
  }
}
