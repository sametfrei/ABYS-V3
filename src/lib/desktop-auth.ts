import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

/**
 * Yalnızca ABYS masaüstü ana sürecinin çağırdığı yerel uçların anahtar denetimi.
 * ABYS_DESKTOP_TOKEN her açılışta rastgele üretilir ve sayfaya verilmez; tanımlı
 * değilse (sunucu/Docker kurulumu) bu uçlar yoktur (404).
 * İzinliyse null, değilse dönülecek yanıt.
 */
export function denyUnlessDesktop(req: NextRequest): NextResponse | null {
  const configured = process.env.ABYS_DESKTOP_TOKEN;
  if (!configured || configured.length < 32) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const a = Buffer.from(configured);
  const b = Buffer.from(req.headers.get("x-abys-desktop-token") ?? "");
  return a.length === b.length && timingSafeEqual(a, b) ? null : NextResponse.json({ error: "forbidden" }, { status: 403 });
}
