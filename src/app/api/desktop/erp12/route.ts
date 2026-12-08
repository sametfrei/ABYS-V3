import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { Erp12InstallError, getErp12Progress, startErp12Install } from "@/lib/connectors/erp12-install";

export const dynamic = "force-dynamic";

/**
 * Masaüstü ERP12 kurulumu (yalnızca ABYS masaüstü ana süreci).
 * ABYS_DESKTOP_TOKEN, masaüstü uygulamasının her açılışta ürettiği rastgele anahtardır;
 * tanımlı değilse (sunucu/Docker kurulumu) bu uç yoktur (404). Kullanıcı oturumu
 * gerektirmez; anahtar yalnızca yerel ana süreçte bulunur, sayfaya verilmez.
 */
function authorized(req: NextRequest): boolean | null {
  const configured = process.env.ABYS_DESKTOP_TOKEN;
  if (!configured || configured.length < 32) return null;
  const supplied = req.headers.get("x-abys-desktop-token") ?? "";
  const a = Buffer.from(configured);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

function deny(result: boolean | null) {
  return result === null
    ? NextResponse.json({ error: "not_found" }, { status: 404 })
    : NextResponse.json({ error: "forbidden" }, { status: 403 });
}

export async function GET(req: NextRequest) {
  const ok = authorized(req);
  if (!ok) return deny(ok);
  return NextResponse.json(getErp12Progress(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const ok = authorized(req);
  if (!ok) return deny(ok);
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
